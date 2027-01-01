//! Friends, blocked players, reports and moderation.
use crate::{
    App,
    error::{ErrorCode, Failure, Result},
    extract::{Json, Moderator, User},
    limits::Limit,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
};
use protocol::api::{AddFriend, Friend, FriendState, Report, ReportPlayer, ReportReason, Sanction, SanctionKind};
use protocol::messages::ServerMessage;
use sqlx::{PgPool, Row};
use std::{collections::HashSet, sync::Arc};
use uuid::Uuid;

const ADD_FRIEND: Limit = Limit {
    name: "add_friend",
    count: 30,
    seconds: 3600,
};
const REPORT: Limit = Limit {
    name: "report",
    count: 10,
    seconds: 86_400,
};
const MAX_FRIENDS: i64 = 200;

pub async fn friends(State(app): State<Arc<App>>, user: User) -> Result<axum::Json<Vec<Friend>>> {
    let rows: Vec<(Uuid, String, bool, bool)> = sqlx::query_as(
        "SELECT u.id, u.name::text, f.accepted, f.asked_by = $1 FROM friendships f
         JOIN users u ON u.id = CASE WHEN f.low = $1 THEN f.high ELSE f.low END
         WHERE f.low = $1 OR f.high = $1 ORDER BY u.name",
    )
    .bind(user.id)
    .fetch_all(&app.db)
    .await?;
    let blocked: Vec<(Uuid, String)> = sqlx::query_as(
        "SELECT u.id, u.name::text FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = $1 ORDER BY u.name",
    )
    .bind(user.id)
    .fetch_all(&app.db)
    .await?;
    let friends = rows.into_iter().map(|(id, name, accepted, asked)| {
        let state = match (accepted, asked) {
            (true, _) => FriendState::Friends,
            (false, true) => FriendState::Sent,
            (false, false) => FriendState::Received,
        };
        (id, name, state)
    });
    let blocked = blocked.into_iter().map(|(id, name)| (id, name, FriendState::Blocked));
    let friend = |(id, name, state)| Friend {
        id,
        name,
        state,
        presence: app.hub.presence_for(state, id),
    };
    Ok(axum::Json(friends.chain(blocked).map(friend).collect()))
}

/// Asks for friendship, or accepts when the other one asked first.
pub async fn add_friend(State(app): State<Arc<App>>, user: User, Json(body): Json<AddFriend>) -> Result<StatusCode> {
    app.limiter.take(&ADD_FRIEND, user.id).await?;
    let missing = || Failure::not_found("player");
    let other: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE name = $1::citext")
        .bind(body.name.trim())
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(missing)?;
    if other == user.id {
        return Err(Failure::invalid("you cannot befriend yourself"));
    }
    let blocked: bool =
        sqlx::query_scalar("SELECT EXISTS (SELECT FROM blocks WHERE (user_id, blocked_id) IN (($1, $2), ($2, $1)))")
            .bind(user.id)
            .bind(other)
            .fetch_one(&app.db)
            .await?;
    if blocked {
        return Err(missing());
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM friendships WHERE low = $1 OR high = $1")
        .bind(user.id)
        .fetch_one(&app.db)
        .await?;
    if count >= MAX_FRIENDS {
        return Err(Failure::new(ErrorCode::LimitReached, "the friends list is full"));
    }
    sqlx::query(
        "INSERT INTO friendships (low, high, asked_by) VALUES (least($1, $2), greatest($1, $2), $1)
         ON CONFLICT (low, high) DO UPDATE SET accepted = friendships.accepted OR friendships.asked_by <> $1",
    )
    .bind(user.id)
    .bind(other)
    .execute(&app.db)
    .await?;
    refresh(&app, [user.id, other]).await
}

/// Ends a friendship, or withdraws or declines a request.
pub async fn remove_friend(State(app): State<Arc<App>>, user: User, Path(other): Path<Uuid>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM friendships WHERE low = least($1, $2) AND high = greatest($1, $2)")
        .bind(user.id)
        .bind(other)
        .execute(&app.db)
        .await?;
    refresh(&app, [user.id, other]).await
}

pub async fn block(State(app): State<Arc<App>>, user: User, Path(other): Path<Uuid>) -> Result<StatusCode> {
    let added = sqlx::query(
        "INSERT INTO blocks SELECT $1, id FROM users WHERE id = $2 AND id <> $1
         AND (SELECT count(*) FROM blocks WHERE user_id = $1) < 500 ON CONFLICT DO NOTHING",
    )
    .bind(user.id)
    .bind(other)
    .execute(&app.db)
    .await?;
    if added.rows_affected() == 0 {
        return Ok(StatusCode::NO_CONTENT);
    }
    remove_friend(State(app), user, Path(other)).await
}

pub async fn unblock(State(app): State<Arc<App>>, user: User, Path(other): Path<Uuid>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM blocks WHERE user_id = $1 AND blocked_id = $2")
        .bind(user.id)
        .bind(other)
        .execute(&app.db)
        .await?;
    refresh(&app, [user.id, other]).await
}

async fn refresh(app: &App, users: [Uuid; 2]) -> Result<StatusCode> {
    for user in users {
        if app.hub.is_online(user) {
            app.hub.set_circle(user, Circle::load(&app.db, user).await?);
            app.hub.tell(user, &ServerMessage::FriendsChanged);
        }
    }
    Ok(StatusCode::NO_CONTENT)
}

/// The people around a connected user, kept in memory for presence and chat.
#[derive(Clone, Debug, Default)]
pub struct Circle {
    pub friends: HashSet<Uuid>,
    pub blocked: HashSet<Uuid>,
}

impl Circle {
    pub async fn load(db: &PgPool, user: Uuid) -> Result<Self> {
        let friends: Vec<Uuid> = sqlx::query_scalar(
            "SELECT CASE WHEN low = $1 THEN high ELSE low END FROM friendships WHERE accepted AND (low = $1 OR high = $1)",
        )
        .bind(user)
        .fetch_all(db)
        .await?;
        let blocked: Vec<Uuid> = sqlx::query_scalar("SELECT blocked_id FROM blocks WHERE user_id = $1")
            .bind(user)
            .fetch_all(db)
            .await?;
        Ok(Self {
            friends: friends.into_iter().collect(),
            blocked: blocked.into_iter().collect(),
        })
    }
}

/// Stores an enum under the name it has on the wire.
fn stored_name(value: impl serde::Serialize) -> Result<String> {
    Ok(serde_json::to_value(value)?.as_str().unwrap_or_default().to_owned())
}

pub async fn report(State(app): State<Arc<App>>, user: User, Json(body): Json<ReportPlayer>) -> Result<StatusCode> {
    if body.details.chars().count() > 1000 {
        return Err(Failure::new(ErrorCode::TooLarge, "a report has up to 1000 characters"));
    }
    app.limiter.take(&REPORT, user.id).await?;
    let chat = app.hub.recent_chat(body.user);
    let filed = sqlx::query(
        "INSERT INTO reports (id, reporter_id, user_id, reason, details, chat)
         SELECT $1, $2, id, $4, $5, $6 FROM users WHERE id = $3 AND id <> $2",
    )
    .bind(Uuid::now_v7())
    .bind(user.id)
    .bind(body.user)
    .bind(stored_name(body.reason)?)
    .bind(&body.details)
    .bind(&chat)
    .execute(&app.db)
    .await?;
    if filed.rows_affected() == 0 {
        return Err(Failure::not_found("player"));
    }
    Ok(StatusCode::CREATED)
}

pub async fn reports(State(app): State<Arc<App>>, _moderator: Moderator) -> Result<axum::Json<Vec<Report>>> {
    let rows = sqlx::query(
        "SELECT r.id, coalesce(b.name::text, '') AS by_name, r.user_id, u.name::text AS name, r.reason, r.details, r.chat,
            (extract(epoch FROM r.created_at) * 1000)::bigint AS at
         FROM reports r JOIN users u ON u.id = r.user_id LEFT JOIN users b ON b.id = r.reporter_id
         WHERE r.resolved_at IS NULL ORDER BY r.created_at LIMIT 100",
    )
    .fetch_all(&app.db)
    .await?;
    let report = |row: sqlx::postgres::PgRow| -> Result<Report> {
        let reason: String = row.try_get("reason")?;
        Ok(Report {
            id: row.try_get("id")?,
            by: row.try_get("by_name")?,
            user: row.try_get("user_id")?,
            name: row.try_get("name")?,
            reason: serde_json::from_value(reason.into()).unwrap_or(ReportReason::Other),
            details: row.try_get("details")?,
            chat: row.try_get("chat")?,
            at: row.try_get("at")?,
        })
    };
    rows.into_iter().map(report).collect::<Result<_>>().map(axum::Json)
}

pub async fn dismiss_report(State(app): State<Arc<App>>, Moderator(by): Moderator, Path(id): Path<Uuid>) -> Result<StatusCode> {
    let mut tx = app.db.begin().await?;
    let user: Option<Uuid> =
        sqlx::query_scalar("UPDATE reports SET resolved_at = now() WHERE id = $1 AND resolved_at IS NULL RETURNING user_id")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await?;
    let user = user.ok_or_else(|| Failure::not_found("open report"))?;
    audit(&mut tx, by.id, user, "dismiss", "", None, Some(id)).await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn sanction(State(app): State<Arc<App>>, Moderator(by): Moderator, Json(body): Json<Sanction>) -> Result<StatusCode> {
    if body.reason.trim().is_empty() || body.reason.len() > 1000 || body.hours > 24 * 3650 {
        return Err(Failure::invalid("a sanction needs a reason and at most ten years"));
    }
    let change = match body.kind {
        SanctionKind::Mute => "UPDATE users SET muted_until = now() + make_interval(hours => $2) WHERE id = $1 AND NOT moderator",
        SanctionKind::Ban => "UPDATE users SET banned_until = now() + make_interval(hours => $2) WHERE id = $1 AND NOT moderator",
        SanctionKind::Pardon => "UPDATE users SET muted_until = NULL, banned_until = NULL WHERE id = $1 AND $2 IS NOT NULL",
    };
    let mut tx = app.db.begin().await?;
    let changed = sqlx::query(change)
        .bind(body.user)
        .bind(body.hours as i32)
        .execute(&mut *tx)
        .await?;
    if changed.rows_affected() == 0 {
        return Err(Failure::not_found("player"));
    }
    let hours = Some(body.hours as i32);
    audit(
        &mut tx,
        by.id,
        body.user,
        &stored_name(body.kind)?,
        &body.reason,
        hours,
        body.report,
    )
    .await?;
    sqlx::query("UPDATE reports SET resolved_at = now() WHERE id = $1")
        .bind(body.report)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    // Mutes are looked up for every line of chat, so only a ban needs to reach the open connection.
    if body.kind == SanctionKind::Ban {
        app.hub.disconnect(body.user, ErrorCode::Banned);
    }
    Ok(StatusCode::NO_CONTENT)
}

async fn audit(
    tx: &mut sqlx::PgTransaction<'_>,
    moderator: Uuid,
    user: Uuid,
    action: &str,
    reason: &str,
    hours: Option<i32>,
    report: Option<Uuid>,
) -> Result<()> {
    sqlx::query(
        "INSERT INTO moderation_actions (moderator_id, user_id, action, reason, hours, report_id) VALUES ($1, $2, $3, $4, $5, $6)",
    )
    .bind(moderator)
    .bind(user)
    .bind(action)
    .bind(reason)
    .bind(hours)
    .bind(report)
    .execute(&mut **tx)
    .await?;
    Ok(())
}
