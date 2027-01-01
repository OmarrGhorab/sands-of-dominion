//! A player's own data: profile, settings, campaign, achievements, and deleting all of it.
use crate::{
    App,
    auth::{self, clean_name, taken},
    error::{ErrorCode, Failure, Result},
    extract::{Json, User},
    generated::{PORTRAITS, RANKED_PLACEMENT_MATCHES},
    progression::Merit,
};
use axum::{
    extract::{Path, State},
    http::StatusCode,
};
use protocol::api::{
    Achievement, CampaignMission, DeleteAccount, Earned, PlayerPage, Profile, Rating, Statistics, UpdateProfile,
};
use protocol::messages::Mode;
use serde_json::Value;
use sqlx::{PgPool, Row};
use std::sync::Arc;
use uuid::Uuid;

const MAX_SETTINGS: usize = 32 * 1024;

pub async fn me(State(app): State<Arc<App>>, user: User) -> Result<axum::Json<Profile>> {
    auth::profile(&app.db, user.id, true).await.map(axum::Json)
}

pub async fn update_me(State(app): State<Arc<App>>, user: User, Json(body): Json<UpdateProfile>) -> Result<axum::Json<Profile>> {
    if body.avatar.is_some_and(|avatar| !(0..PORTRAITS as i16).contains(&avatar)) {
        return Err(Failure::invalid("no such portrait"));
    }
    let merit = Merit::of(&app.db, user.id).await?;
    if body.banner.is_some_and(|banner| !merit.may_fly(banner)) || body.title.as_deref().is_some_and(|t| !merit.may_bear(t)) {
        return Err(Failure::new(ErrorCode::Forbidden, "this banner or title has not been earned"));
    }
    let name = body.name.as_deref().map(clean_name).transpose()?;
    sqlx::query("UPDATE users SET name = coalesce($2, name) WHERE id = $1")
        .bind(user.id)
        .bind(name)
        .execute(&app.db)
        .await
        .map_err(taken)?;
    sqlx::query(
        "UPDATE player_profiles SET avatar = coalesce($2, avatar), banner = coalesce($3, banner), title = coalesce($4, title)
         WHERE user_id = $1",
    )
    .bind(user.id)
    .bind(body.avatar)
    .bind(body.banner)
    .bind(body.title)
    .execute(&app.db)
    .await?;
    let profile = auth::profile(&app.db, user.id, true).await?;
    app.hub.set_look(user.id, &profile.look);
    Ok(axum::Json(profile))
}

pub async fn delete_me(State(app): State<Arc<App>>, user: User, Json(body): Json<DeleteAccount>) -> Result<StatusCode> {
    let stored: Option<String> = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = $1")
        .bind(user.id)
        .fetch_one(&app.db)
        .await?;
    let confirmed = match stored {
        Some(hash) => auth::verify_password(body.confirm, Some(hash)).await?,
        None => body.confirm == user.name,
    };
    if !confirmed {
        return Err(Failure::new(ErrorCode::InvalidCredentials, "the confirmation does not match"));
    }
    app.hub.disconnect(user.id, ErrorCode::NotSignedIn);
    delete_user(&app, user.id).await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Foreign keys remove or blank every row about the user. Finished matches stay, without the name.
pub async fn delete_user(app: &App, user: Uuid) -> Result<()> {
    let files: Vec<String> = sqlx::query_scalar(
        "SELECT object_key FROM saved_games WHERE user_id = $1 UNION ALL SELECT object_key FROM maps WHERE user_id = $1",
    )
    .bind(user)
    .fetch_all(&app.db)
    .await?;
    sqlx::query("DELETE FROM users WHERE id = $1")
        .bind(user)
        .execute(&app.db)
        .await?;
    for file in files {
        app.storage.delete(&file).await;
    }
    Ok(())
}

pub async fn settings(State(app): State<Arc<App>>, user: User) -> Result<axum::Json<Option<Value>>> {
    let settings = sqlx::query_scalar("SELECT settings FROM player_settings WHERE user_id = $1")
        .bind(user.id)
        .fetch_optional(&app.db)
        .await?;
    Ok(axum::Json(settings))
}

pub async fn put_settings(State(app): State<Arc<App>>, user: User, Json(settings): Json<Value>) -> Result<StatusCode> {
    if !settings.is_object() {
        return Err(Failure::invalid("settings are an object"));
    }
    if settings.to_string().len() > MAX_SETTINGS {
        return Err(Failure::new(ErrorCode::TooLarge, "the settings are too large"));
    }
    sqlx::query(
        "INSERT INTO player_settings (user_id, settings) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET settings = $2, updated_at = now()",
    )
    .bind(user.id)
    .bind(settings)
    .execute(&app.db)
    .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn campaign(State(app): State<Arc<App>>, user: User) -> Result<axum::Json<Vec<CampaignMission>>> {
    let rows: Vec<(String, i16, Option<i32>)> =
        sqlx::query_as("SELECT mission, stars, best_ticks FROM campaign_progress WHERE user_id = $1 ORDER BY mission")
            .bind(user.id)
            .fetch_all(&app.db)
            .await?;
    let mission = |(mission, stars, best_ticks)| CampaignMission {
        mission,
        stars,
        best_ticks,
    };
    Ok(axum::Json(rows.into_iter().map(mission).collect()))
}

/// Keeps the best of both, so two devices can report in any order.
pub async fn put_campaign(State(app): State<Arc<App>>, user: User, Json(mission): Json<CampaignMission>) -> Result<StatusCode> {
    let named = (1..=64).contains(&mission.mission.len())
        && mission
            .mission
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_');
    if !named || !(0..=3).contains(&mission.stars) || mission.best_ticks.is_some_and(|ticks| ticks <= 0) {
        return Err(Failure::invalid("not a mission result"));
    }
    let stored = sqlx::query(
        "INSERT INTO campaign_progress (user_id, mission, stars, best_ticks)
         SELECT $1, $2, $3, $4 WHERE (SELECT count(*) FROM campaign_progress WHERE user_id = $1) < 200
         ON CONFLICT (user_id, mission) DO UPDATE SET stars = greatest(campaign_progress.stars, $3),
            best_ticks = least(campaign_progress.best_ticks, $4), updated_at = now()",
    )
    .bind(user.id)
    .bind(&mission.mission)
    .bind(mission.stars)
    .bind(mission.best_ticks)
    .execute(&app.db)
    .await?;
    if stored.rows_affected() == 0 {
        return Err(Failure::new(ErrorCode::LimitReached, "too many missions"));
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn achievements(State(app): State<Arc<App>>, user: User) -> Result<axum::Json<Vec<Achievement>>> {
    let rows: Vec<(String, Option<i64>)> = sqlx::query_as(
        "SELECT a.id, (extract(epoch FROM p.earned_at) * 1000)::bigint FROM achievements a
         LEFT JOIN player_achievements p ON p.achievement_id = a.id AND p.user_id = $1 ORDER BY a.id",
    )
    .bind(user.id)
    .fetch_all(&app.db)
    .await?;
    Ok(axum::Json(
        rows.into_iter().map(|(id, earned)| Achievement { id, earned }).collect(),
    ))
}

/// For achievements of the single-player game. Online ones are earned only through the server.
pub async fn claim_achievement(State(app): State<Arc<App>>, user: User, Path(id): Path<String>) -> Result<StatusCode> {
    let online: Option<bool> = sqlx::query_scalar("SELECT online FROM achievements WHERE id = $1")
        .bind(&id)
        .fetch_optional(&app.db)
        .await?;
    match online {
        None => return Err(Failure::not_found("achievement")),
        Some(true) => return Err(Failure::new(ErrorCode::Forbidden, "only the server gives this achievement")),
        Some(false) => {}
    }
    sqlx::query("INSERT INTO player_achievements (user_id, achievement_id) VALUES ($1, $2) ON CONFLICT DO NOTHING")
        .bind(user.id)
        .bind(&id)
        .execute(&app.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub async fn player(State(app): State<Arc<App>>, _user: User, Path(id): Path<Uuid>) -> Result<axum::Json<PlayerPage>> {
    let earned: Vec<(String, i64)> = sqlx::query_as(
        "SELECT achievement_id, (extract(epoch FROM earned_at) * 1000)::bigint FROM player_achievements
         WHERE user_id = $1 ORDER BY earned_at",
    )
    .bind(id)
    .fetch_all(&app.db)
    .await?;
    let profile = auth::profile(&app.db, id, false).await?;
    let merit = Merit::of(&app.db, id).await?;
    Ok(axum::Json(PlayerPage {
        profile,
        statistics: statistics(&app.db, id).await?,
        ratings: ratings(&app.db, id).await?,
        achievements: earned.into_iter().map(|(id, at)| Earned { id, at }).collect(),
        peak: merit.peak.map(|peak| peak.round() as i32),
        full_weeks: merit.full_weeks,
    }))
}

async fn statistics(db: &PgPool, user: Uuid) -> Result<Statistics> {
    let row = sqlx::query("SELECT * FROM player_statistics WHERE user_id = $1")
        .bind(user)
        .fetch_optional(db)
        .await?
        .ok_or_else(|| Failure::not_found("player"))?;
    Ok(Statistics {
        matches: row.try_get("matches")?,
        victories: row.try_get("victories")?,
        defeats: row.try_get("defeats")?,
        draws: row.try_get("draws")?,
        kills: row.try_get("kills")?,
        losses: row.try_get("losses")?,
        buildings_lost: row.try_get("buildings_lost")?,
        seconds_played: row.try_get("seconds_played")?,
    })
}

async fn ratings(db: &PgPool, user: Uuid) -> Result<Vec<Rating>> {
    type Row = (String, f64, f64, i32, i32, Option<i64>);
    let rows: Vec<Row> = sqlx::query_as(
        "SELECT mode, rating, deviation, games, victories, CASE WHEN games >= $2 THEN
            (SELECT 1 + count(*) FROM rankings o WHERE o.season_id = r.season_id AND o.mode = r.mode AND o.games >= $2
                AND o.rating > r.rating) END
         FROM rankings r WHERE user_id = $1 AND season_id = (SELECT max(id) FROM seasons) ORDER BY mode",
    )
    .bind(user)
    .bind(RANKED_PLACEMENT_MATCHES)
    .fetch_all(db)
    .await?;
    let rating = |(mode, rating, deviation, games, victories, rank): Row| {
        Some(Rating {
            mode: Mode::from_name(&mode)?,
            rating: rating.round() as i32,
            deviation: deviation.round() as i32,
            games,
            victories,
            rank: rank.map(|rank| rank as i32),
        })
    };
    Ok(rows.into_iter().filter_map(rating).collect())
}
