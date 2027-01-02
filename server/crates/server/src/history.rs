//! Finished matches: history, replays and leaderboards.
use crate::{
    App,
    error::{Failure, Result},
    extract::User,
    generated::{RANKED_PLACEMENT_MATCHES, RANKED_SEASON_DAYS},
};
use axum::{
    extract::{Path, Query, State},
    http::header,
    response::IntoResponse,
};
use protocol::api::{HistoryEntry, HistoryPlayer, Leaderboard, LeaderboardEntry};
use protocol::messages::{EndReason, Look, Mode, Outcome, RatingChange, Style};
use serde::Deserialize;
use sqlx::{Row, postgres::PgRow};
use std::{collections::HashMap, sync::Arc};
use uuid::Uuid;

#[derive(Deserialize)]
pub struct Page {
    #[serde(default)]
    page: u32,
}

const PAGE: i64 = 25;

impl Page {
    fn offset(&self) -> i64 {
        i64::from(self.page.min(4000)) * PAGE
    }
}

/// Enums are stored under the names they have on the wire.
fn stored<T: serde::de::DeserializeOwned>(row: &PgRow, column: &str) -> Result<T> {
    let name: String = row.try_get(column)?;
    Ok(serde_json::from_value(name.into())?)
}

pub async fn history(
    State(app): State<Arc<App>>,
    _user: User,
    Path(player): Path<Uuid>,
    Query(page): Query<Page>,
) -> Result<axum::Json<Vec<HistoryEntry>>> {
    let rows = sqlx::query(
        "SELECT m.id, m.mode, m.ranked, m.map, m.ticks, m.reason, m.setup->'info'->>'style' AS style,
            m.setup->'info'->'castle'->>'name' AS castle, p.outcome, p.place, p.experience, p.rating_before, p.rating_after,
            (extract(epoch FROM m.ended_at) * 1000)::bigint AS ended,
            EXISTS (SELECT FROM replay_metadata r WHERE r.match_id = m.id) AS replay
         FROM match_players p JOIN matches m ON m.id = p.match_id
         WHERE p.user_id = $1 AND m.status = 'finished' ORDER BY p.match_id DESC LIMIT $2 OFFSET $3",
    )
    .bind(player)
    .bind(PAGE)
    .bind(page.offset())
    .fetch_all(&app.db)
    .await?;
    let ids: Vec<Uuid> = rows
        .iter()
        .map(|row| row.try_get("id"))
        .collect::<std::result::Result<_, _>>()?;
    let mut players: HashMap<Uuid, Vec<HistoryPlayer>> = HashMap::new();
    let lines = sqlx::query(
        "SELECT p.match_id, p.user_id, p.team, p.outcome, coalesce(u.name::text, '') AS name
         FROM match_players p LEFT JOIN users u ON u.id = p.user_id WHERE p.match_id = ANY($1) ORDER BY p.slot, p.chair",
    )
    .bind(&ids)
    .fetch_all(&app.db)
    .await?;
    for row in lines {
        players.entry(row.try_get("match_id")?).or_default().push(HistoryPlayer {
            user: row.try_get("user_id")?,
            name: row.try_get("name")?,
            team: row.try_get::<i16, _>("team")? as u8,
            outcome: stored::<Outcome>(&row, "outcome")?,
        });
    }
    let entry = |row: PgRow| -> Result<HistoryEntry> {
        let id = row.try_get("id")?;
        let rating: (Option<i32>, Option<i32>) = (row.try_get("rating_before")?, row.try_get("rating_after")?);
        Ok(HistoryEntry {
            id,
            mode: stored::<Mode>(&row, "mode")?,
            style: stored::<Style>(&row, "style")?,
            ranked: row.try_get("ranked")?,
            map: row.try_get::<i16, _>("map")? as u8,
            ended: row.try_get("ended")?,
            ticks: row.try_get("ticks")?,
            reason: stored::<EndReason>(&row, "reason")?,
            outcome: stored::<Outcome>(&row, "outcome")?,
            place: row.try_get::<i16, _>("place")? as u8,
            experience: row.try_get("experience")?,
            rating: rating.0.zip(rating.1).map(|(before, after)| RatingChange { before, after }),
            players: players.remove(&id).unwrap_or_default(),
            castle: row.try_get("castle")?,
            replay: row.try_get("replay")?,
        })
    };
    rows.into_iter().map(entry).collect::<Result<_>>().map(axum::Json)
}

/// A gzip-compressed JSON file, see docs/NETWORK_PROTOCOL.md. Sent as it is stored, for the client to keep or play.
pub async fn replay(State(app): State<Arc<App>>, _user: User, Path(id): Path<Uuid>) -> Result<impl IntoResponse> {
    let key: String = sqlx::query_scalar("SELECT object_key FROM replay_metadata WHERE match_id = $1")
        .bind(id)
        .fetch_optional(&app.db)
        .await?
        .ok_or_else(|| Failure::not_found("replay"))?;
    let headers = [
        (header::CONTENT_TYPE, "application/gzip"),
        (header::CACHE_CONTROL, "private, max-age=31536000, immutable"),
    ];
    Ok((headers, app.storage.get(&key).await?))
}

#[derive(Deserialize)]
pub struct Board {
    mode: Mode,
    #[serde(default)]
    page: u32,
}

/// Only players who have finished their placement matches.
pub async fn leaderboard(State(app): State<Arc<App>>, Query(board): Query<Board>) -> Result<axum::Json<Leaderboard>> {
    let page = Page { page: board.page };
    let (season, ends): (i32, i64) = sqlx::query_as(
        "SELECT id, (extract(epoch FROM starts_at + make_interval(days => $1)) * 1000)::bigint FROM seasons
         ORDER BY id DESC LIMIT 1",
    )
    .bind(RANKED_SEASON_DAYS)
    .fetch_one(&app.db)
    .await?;
    let rows = sqlx::query(
        "SELECT r.user_id, u.name::text, p.avatar, p.banner, p.title, r.rating, r.games, r.victories FROM rankings r
         JOIN users u ON u.id = r.user_id JOIN player_profiles p ON p.user_id = r.user_id
         WHERE r.season_id = $1 AND r.mode = $2 AND r.games >= $3 ORDER BY r.rating DESC, r.user_id LIMIT $4 OFFSET $5",
    )
    .bind(season)
    .bind(board.mode.name())
    .bind(RANKED_PLACEMENT_MATCHES)
    .bind(PAGE)
    .bind(page.offset())
    .fetch_all(&app.db)
    .await?;
    let entry = |(i, row): (usize, PgRow)| -> Result<LeaderboardEntry> {
        Ok(LeaderboardEntry {
            rank: page.offset() as i32 + i as i32 + 1,
            id: row.try_get("user_id")?,
            name: row.try_get("name")?,
            avatar: row.try_get("avatar")?,
            look: Look {
                banner: row.try_get("banner")?,
                title: row.try_get("title")?,
            },
            rating: row.try_get::<f64, _>("rating")?.round() as i32,
            games: row.try_get("games")?,
            victories: row.try_get("victories")?,
        })
    };
    let entries = rows.into_iter().enumerate().map(entry).collect::<Result<_>>()?;
    Ok(axum::Json(Leaderboard { season, ends, entries }))
}
