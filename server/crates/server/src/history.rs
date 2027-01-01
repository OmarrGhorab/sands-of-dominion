//! Finished matches: history, replays and leaderboards.
use crate::{
    App,
    error::{Failure, Result},
    extract::User,
};
use axum::{
    extract::{Path, Query, State},
    http::header,
    response::IntoResponse,
};
use protocol::api::{HistoryEntry, HistoryPlayer, LeaderboardEntry};
use protocol::messages::{EndReason, Mode, Outcome, RatingChange, Style};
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
        "SELECT m.id, m.mode, m.ranked, m.map, m.ticks, m.reason, m.setup->'info'->>'style' AS style, p.outcome, p.rating_before, p.rating_after,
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
         FROM match_players p LEFT JOIN users u ON u.id = p.user_id WHERE p.match_id = ANY($1) ORDER BY p.slot",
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
            rating: rating.0.zip(rating.1).map(|(before, after)| RatingChange { before, after }),
            players: players.remove(&id).unwrap_or_default(),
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

pub async fn leaderboard(State(app): State<Arc<App>>, Query(board): Query<Board>) -> Result<axum::Json<Vec<LeaderboardEntry>>> {
    let page = Page { page: board.page };
    let rows: Vec<(Uuid, String, f64, i32, i32)> = sqlx::query_as(
        "SELECT r.user_id, u.name::text, r.rating, r.games, r.victories FROM rankings r JOIN users u ON u.id = r.user_id
         WHERE r.season_id = (SELECT max(id) FROM seasons) AND r.mode = $1
         ORDER BY r.rating DESC, r.user_id LIMIT $2 OFFSET $3",
    )
    .bind(board.mode.name())
    .bind(PAGE)
    .bind(page.offset())
    .fetch_all(&app.db)
    .await?;
    let entry = |(i, (id, name, rating, games, victories)): (usize, (Uuid, String, f64, i32, i32))| LeaderboardEntry {
        rank: page.offset() as i32 + i as i32 + 1,
        id,
        name,
        rating: rating.round() as i32,
        games,
        victories,
    };
    Ok(axum::Json(rows.into_iter().enumerate().map(entry).collect()))
}
