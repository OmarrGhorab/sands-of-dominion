//! Cloud saves and shared maps. The server checks size and integrity and never looks inside.
use crate::{
    App,
    error::{ErrorCode, Failure, Result},
    extract::{Json, Upload, User},
    limits::{Limit, hex},
};
use axum::{
    extract::{Path, Query, State},
    http::{StatusCode, header},
    response::IntoResponse,
};
use protocol::api::{CloudSave, SharedMap};
use serde::Deserialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::{Row, postgres::PgRow};
use std::sync::Arc;
use uuid::Uuid;

/// Also the limit for the whole request, set on the routes.
pub const MAX_SAVE: usize = 8 << 20;
pub const MAX_MAP: usize = 2 << 20;
const MAX_SAVES: i64 = 20;
const MAX_MAPS: i64 = 50;
const UPLOAD: Limit = Limit {
    name: "upload",
    count: 60,
    seconds: 600,
};

fn check_file(file: &[u8], sha256: &str, max: usize) -> Result<()> {
    if file.is_empty() || file.len() > max {
        return Err(Failure::new(ErrorCode::TooLarge, format!("a file has 1 to {max} bytes")));
    }
    if hex(&Sha256::digest(file)) != sha256 {
        return Err(Failure::new(ErrorCode::Damaged, "the file does not match its checksum"));
    }
    Ok(())
}

fn download(file: Vec<u8>, sha256: &str) -> Result<impl IntoResponse + use<>> {
    if hex(&Sha256::digest(&file)) != sha256 {
        tracing::error!("a stored file does not match its checksum");
        return Err(Failure::new(ErrorCode::Damaged, "the stored file is damaged"));
    }
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CACHE_CONTROL, "private, no-cache"),
        ],
        file,
    ))
}

pub async fn saves(State(app): State<Arc<App>>, user: User) -> Result<axum::Json<Vec<CloudSave>>> {
    let rows = sqlx::query(
        "SELECT slot, sha256, bytes, details, (extract(epoch FROM updated_at) * 1000)::bigint AS updated
         FROM saved_games WHERE user_id = $1 ORDER BY updated_at DESC",
    )
    .bind(user.id)
    .fetch_all(&app.db)
    .await?;
    let save = |row: PgRow| -> Result<CloudSave> {
        Ok(CloudSave {
            slot: row.try_get("slot")?,
            sha256: row.try_get("sha256")?,
            bytes: row.try_get("bytes")?,
            details: row.try_get("details")?,
            updated: row.try_get("updated")?,
        })
    };
    rows.into_iter().map(save).collect::<Result<_>>().map(axum::Json)
}

#[derive(Deserialize)]
pub struct SaveUpload {
    sha256: String,
    details: Value,
}

pub async fn put_save(
    State(app): State<Arc<App>>,
    user: User,
    Path(slot): Path<String>,
    upload: Upload<SaveUpload>,
) -> Result<StatusCode> {
    let named = (1..=32).contains(&slot.len())
        && slot
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    if !named {
        return Err(Failure::invalid(
            "a slot name has 1 to 32 lowercase letters, digits and dashes",
        ));
    }
    check_file(&upload.file, &upload.details.sha256, MAX_SAVE)?;
    app.limiter.take(&UPLOAD, user.id).await?;
    let used: i64 = sqlx::query_scalar("SELECT count(*) FROM saved_games WHERE user_id = $1 AND slot <> $2")
        .bind(user.id)
        .bind(&slot)
        .fetch_one(&app.db)
        .await?;
    if used >= MAX_SAVES {
        return Err(Failure::new(ErrorCode::LimitReached, "every cloud save slot is used"));
    }
    // A new object each time: the old save stays readable until the row points to the new one.
    let key = format!("saves/{}/{}", user.id, Uuid::now_v7());
    let bytes = upload.file.len() as i32;
    app.storage.put(&key, upload.file).await?;
    let old: Option<String> = sqlx::query_scalar(
        "WITH old AS (SELECT object_key FROM saved_games WHERE user_id = $1 AND slot = $2 FOR UPDATE),
         new AS (INSERT INTO saved_games (user_id, slot, object_key, sha256, bytes, details) VALUES ($1, $2, $3, $4, $5, $6)
            ON CONFLICT (user_id, slot) DO UPDATE SET object_key = $3, sha256 = $4, bytes = $5, details = $6, updated_at = now())
         SELECT object_key FROM old",
    )
    .bind(user.id)
    .bind(&slot)
    .bind(&key)
    .bind(&upload.details.sha256)
    .bind(bytes)
    .bind(upload.details.details)
    .fetch_optional(&app.db)
    .await?;
    if let Some(old) = old {
        app.storage.delete(&old).await;
    }
    Ok(StatusCode::NO_CONTENT)
}

pub async fn get_save(State(app): State<Arc<App>>, user: User, Path(slot): Path<String>) -> Result<impl IntoResponse> {
    let (key, sha256): (String, String) =
        sqlx::query_as("SELECT object_key, sha256 FROM saved_games WHERE user_id = $1 AND slot = $2")
            .bind(user.id)
            .bind(slot)
            .fetch_optional(&app.db)
            .await?
            .ok_or_else(|| Failure::not_found("save"))?;
    download(app.storage.get(&key).await?, &sha256)
}

pub async fn delete_save(State(app): State<Arc<App>>, user: User, Path(slot): Path<String>) -> Result<StatusCode> {
    let key: Option<String> = sqlx::query_scalar("DELETE FROM saved_games WHERE user_id = $1 AND slot = $2 RETURNING object_key")
        .bind(user.id)
        .bind(slot)
        .fetch_optional(&app.db)
        .await?;
    app.storage.delete(&key.ok_or_else(|| Failure::not_found("save"))?).await;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub struct MapUpload {
    sha256: String,
    name: String,
    description: String,
    size: i32,
    public: bool,
}

pub async fn create_map(
    State(app): State<Arc<App>>,
    user: User,
    upload: Upload<MapUpload>,
) -> Result<(StatusCode, axum::Json<Uuid>)> {
    let MapUpload {
        sha256,
        name,
        description,
        size,
        public,
    } = upload.details;
    let printable = |text: &str, max: usize| text.chars().count() <= max && !text.chars().any(char::is_control);
    let name = name.trim();
    if name.is_empty() || !printable(name, 60) || !printable(&description, 500) || !(16..=512).contains(&size) {
        return Err(Failure::invalid("the name, description or size of the map is not valid"));
    }
    if user.guest && public {
        return Err(Failure::new(ErrorCode::Forbidden, "guests cannot publish maps"));
    }
    check_file(&upload.file, &sha256, MAX_MAP)?;
    app.limiter.take(&UPLOAD, user.id).await?;
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM maps WHERE user_id = $1")
        .bind(user.id)
        .fetch_one(&app.db)
        .await?;
    if count >= MAX_MAPS {
        return Err(Failure::new(
            ErrorCode::LimitReached,
            "you have shared as many maps as you may",
        ));
    }
    let id = Uuid::now_v7();
    let key = format!("maps/{id}");
    let bytes = upload.file.len() as i32;
    app.storage.put(&key, upload.file).await?;
    sqlx::query(
        "INSERT INTO maps (id, user_id, name, description, size, object_key, sha256, bytes, public)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    )
    .bind(id)
    .bind(user.id)
    .bind(name)
    .bind(&description)
    .bind(size)
    .bind(&key)
    .bind(&sha256)
    .bind(bytes)
    .bind(public)
    .execute(&app.db)
    .await?;
    Ok((StatusCode::CREATED, axum::Json(id)))
}

#[derive(Deserialize)]
pub struct MapQuery {
    #[serde(default)]
    search: String,
    #[serde(default)]
    mine: bool,
    #[serde(default)]
    page: u32,
}

const MAP_COLUMNS: &str = "m.id, m.name, m.description, u.name::text AS author, m.size, m.sha256, m.bytes, m.downloads, m.public,
    (extract(epoch FROM m.updated_at) * 1000)::bigint AS updated";

fn shared_map(row: PgRow) -> Result<SharedMap> {
    Ok(SharedMap {
        id: row.try_get("id")?,
        name: row.try_get("name")?,
        description: row.try_get("description")?,
        author: row.try_get("author")?,
        size: row.try_get("size")?,
        sha256: row.try_get("sha256")?,
        bytes: row.try_get("bytes")?,
        downloads: row.try_get("downloads")?,
        public: row.try_get("public")?,
        updated: row.try_get("updated")?,
    })
}

pub async fn maps(State(app): State<Arc<App>>, user: User, Query(query): Query<MapQuery>) -> Result<axum::Json<Vec<SharedMap>>> {
    let sql = format!(
        "SELECT {MAP_COLUMNS} FROM maps m JOIN users u ON u.id = m.user_id
         WHERE (CASE WHEN $2 THEN m.user_id = $1 ELSE m.public END) AND strpos(lower(m.name), lower($3)) > 0
         ORDER BY m.downloads DESC, m.id LIMIT 30 OFFSET $4"
    );
    let rows = sqlx::query(sqlx::AssertSqlSafe(sql))
        .bind(user.id)
        .bind(query.mine)
        .bind(query.search.trim())
        .bind(i64::from(query.page.min(1000)) * 30)
        .fetch_all(&app.db)
        .await?;
    rows.into_iter().map(shared_map).collect::<Result<_>>().map(axum::Json)
}

pub async fn get_map(State(app): State<Arc<App>>, user: User, Path(id): Path<Uuid>) -> Result<impl IntoResponse> {
    let (key, sha256): (String, String) = sqlx::query_as(
        "UPDATE maps SET downloads = downloads + (user_id <> $2)::int WHERE id = $1 AND (public OR user_id = $2)
         RETURNING object_key, sha256",
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(&app.db)
    .await?
    .ok_or_else(|| Failure::not_found("map"))?;
    download(app.storage.get(&key).await?, &sha256)
}

#[derive(Deserialize)]
pub struct MapVisibility {
    public: bool,
}

pub async fn update_map(
    State(app): State<Arc<App>>,
    user: User,
    Path(id): Path<Uuid>,
    Json(body): Json<MapVisibility>,
) -> Result<StatusCode> {
    if user.guest && body.public {
        return Err(Failure::new(ErrorCode::Forbidden, "guests cannot publish maps"));
    }
    let changed = sqlx::query("UPDATE maps SET public = $3 WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user.id)
        .bind(body.public)
        .execute(&app.db)
        .await?;
    if changed.rows_affected() == 0 {
        Err(Failure::not_found("map"))
    } else {
        Ok(StatusCode::NO_CONTENT)
    }
}

/// Owners delete their own maps, moderators any.
pub async fn delete_map(State(app): State<Arc<App>>, user: User, Path(id): Path<Uuid>) -> Result<StatusCode> {
    let key: Option<String> = sqlx::query_scalar("DELETE FROM maps WHERE id = $1 AND (user_id = $2 OR $3) RETURNING object_key")
        .bind(id)
        .bind(user.id)
        .bind(user.moderator)
        .fetch_optional(&app.db)
        .await?;
    app.storage.delete(&key.ok_or_else(|| Failure::not_found("map"))?).await;
    Ok(StatusCode::NO_CONTENT)
}
