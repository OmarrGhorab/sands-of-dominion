//! Accounts and sessions.
//!
//! A browser holds a short-lived access token in memory and a refresh token in an HttpOnly cookie. Both are random and
//! stored hashed. Each refresh replaces the refresh token; an old one that comes back later means it was copied, and
//! ends the session.
use crate::{
    App,
    error::{ErrorCode, Failure, Result},
    extract::{ClientIp, Json, MaybeUser, User},
    limits::{Limit, network},
};
use argon2::{
    Argon2,
    password_hash::{PasswordHasher, PasswordVerifier, phc::PasswordHash},
};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use base64::{Engine as _, prelude::BASE64_URL_SAFE_NO_PAD};
use protocol::api::{self, Guest, Profile, Register, SessionSummary, SignIn};
use protocol::messages::Look;
use rand::Rng;
use sha2::{Digest, Sha256};
use sqlx::{PgPool, Row, postgres::PgRow};
use std::sync::{Arc, LazyLock};
use tokio::sync::Semaphore;
use uuid::Uuid;

const ACCESS_SECONDS: i32 = 30 * 60;
const REFRESH_DAYS: i32 = 60;
const COOKIE: &str = "sod_refresh";
const COOKIE_PATH: &str = "/api/auth";

const REGISTER: Limit = Limit {
    name: "register",
    count: 10,
    seconds: 3600,
};
const GUEST: Limit = Limit {
    name: "guest",
    count: 20,
    seconds: 3600,
};
const SIGN_IN_IP: Limit = Limit {
    name: "sign_in_ip",
    count: 30,
    seconds: 900,
};
const SIGN_IN_LOGIN: Limit = Limit {
    name: "sign_in_login",
    count: 8,
    seconds: 900,
};

pub fn random_token() -> String {
    let mut bytes = [0u8; 32];
    rand::rng().fill_bytes(&mut bytes);
    BASE64_URL_SAFE_NO_PAD.encode(bytes)
}

fn hash(token: &str) -> Vec<u8> {
    Sha256::digest(token).to_vec()
}

/// Argon2 is meant to be slow. Two at a time leave the other cores to running matches.
static HASHING: Semaphore = Semaphore::const_new(2);

async fn hash_password(password: String) -> Result<String> {
    let _permit = HASHING.acquire().await?;
    let hash = tokio::task::spawn_blocking(move || Argon2::default().hash_password(password.as_bytes()).map(|h| h.to_string()));
    hash.await?.map_err(|error| anyhow::anyhow!("hashing failed: {error}").into())
}

pub async fn verify_password(password: String, stored: Option<String>) -> Result<bool> {
    // An unknown email takes as long as a wrong password, so the answer's timing tells nothing.
    static NOBODY: LazyLock<String> = LazyLock::new(|| Argon2::default().hash_password(b"nobody").unwrap().to_string());
    let _permit = HASHING.acquire().await?;
    Ok(tokio::task::spawn_blocking(move || {
        let known = stored.is_some();
        let stored = stored.unwrap_or_else(|| NOBODY.clone());
        let matches =
            PasswordHash::new(&stored).is_ok_and(|hash| Argon2::default().verify_password(password.as_bytes(), &hash).is_ok());
        matches && known
    })
    .await?)
}

/// Letters of any script, digits, and single separators between them. That leaves no room for invisible characters.
pub fn clean_name(name: &str) -> Result<String> {
    let name = name.trim();
    let separator = |c: char| matches!(c, ' ' | '-' | '_');
    let fits = (3..=20).contains(&name.chars().count())
        && name.chars().all(|c| c.is_alphanumeric() || separator(c))
        && name.starts_with(char::is_alphanumeric)
        && name.ends_with(char::is_alphanumeric)
        && !name
            .chars()
            .zip(name.chars().skip(1))
            .any(|(a, b)| separator(a) && separator(b));
    if fits {
        Ok(name.to_owned())
    } else {
        Err(Failure::invalid("a name has 3 to 20 letters, digits and single spaces"))
    }
}

fn check_email(email: &str) -> Result<()> {
    let plausible = email.len() <= 254
        && !email.contains(|c: char| c.is_whitespace() || c.is_control())
        && email
            .split_once('@')
            .is_some_and(|(user, host)| !user.is_empty() && host.contains('.') && !host.contains('@'));
    if plausible {
        Ok(())
    } else {
        Err(Failure::invalid("the email address is not valid"))
    }
}

fn check_password(password: &str, name: &str, email: &str) -> Result<()> {
    if !(8..=128).contains(&password.chars().count()) {
        return Err(Failure::new(ErrorCode::WeakPassword, "a password has 8 to 128 characters"));
    }
    if [name, email].iter().any(|taken| password.eq_ignore_ascii_case(taken)) {
        return Err(Failure::new(
            ErrorCode::WeakPassword,
            "the password must differ from the name and email",
        ));
    }
    Ok(())
}

/// Turns a violated unique constraint into the answer the player needs.
pub fn taken(error: sqlx::Error) -> Failure {
    match error.as_database_error().and_then(|e| e.constraint()) {
        Some("users_name_key") => Failure::new(ErrorCode::NameTaken, "this name is taken"),
        Some("users_email_key") => Failure::new(ErrorCode::EmailTaken, "this email already has an account"),
        _ => error.into(),
    }
}

pub async fn create_user(
    db: &PgPool,
    name: &str,
    email: Option<&str>,
    password_hash: Option<&str>,
    google: Option<&str>,
) -> std::result::Result<Uuid, sqlx::Error> {
    let id = Uuid::now_v7();
    let mut tx = db.begin().await?;
    let guest = password_hash.is_none() && google.is_none();
    sqlx::query("INSERT INTO users (id, name, email, password_hash, google_subject, guest) VALUES ($1, $2, $3, $4, $5, $6)")
        .bind(id)
        .bind(name)
        .bind(email)
        .bind(password_hash)
        .bind(google)
        .bind(guest)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO player_profiles (user_id) VALUES ($1)")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("INSERT INTO player_statistics (user_id) VALUES ($1)")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(id)
}

/// Creates a user with a made-up name such as `Guest 48213`.
pub async fn create_numbered(db: &PgPool, prefix: &str, google: Option<&str>) -> Result<Uuid> {
    for _ in 0..20 {
        let prefix: String = prefix.chars().take(12).collect();
        let name = format!("{} {}", prefix.trim_end(), rand::random_range(10_000..10_000_000));
        match create_user(db, &name, None, None, google).await.map_err(taken) {
            Err(failure) if failure.code == ErrorCode::NameTaken => {}
            result => return result,
        }
    }
    Err(anyhow::anyhow!("no free guest name").into())
}

pub async fn register(
    State(app): State<Arc<App>>,
    ClientIp(ip): ClientIp,
    MaybeUser(current): MaybeUser,
    Json(body): Json<Register>,
) -> Result<Response> {
    app.limiter.take(&REGISTER, network(ip)).await?;
    let name = clean_name(&body.name)?;
    let email = body.email.as_deref().map(str::trim);
    if let Some(email) = email {
        check_email(email)?;
    }
    check_password(&body.password, &name, email.unwrap_or(""))?;
    let password = hash_password(body.password).await?;
    let user = match current.filter(|user| user.guest) {
        // A guest who registers keeps matches, saves and friends.
        Some(guest) => {
            sqlx::query("UPDATE users SET name = $2, email = $3, password_hash = $4, guest = false WHERE id = $1 AND guest")
                .bind(guest.id)
                .bind(&name)
                .bind(email)
                .bind(&password)
                .execute(&app.db)
                .await
                .map_err(taken)?;
            guest.id
        }
        None => create_user(&app.db, &name, email, Some(&password), None)
            .await
            .map_err(taken)?,
    };
    open_session(&app, user).await
}

pub async fn guest(State(app): State<Arc<App>>, ClientIp(ip): ClientIp, Json(body): Json<Guest>) -> Result<Response> {
    app.limiter.take(&GUEST, network(ip)).await?;
    let name = body.name.map(|name| clean_name(&name)).transpose()?;
    let user = match &name {
        Some(name) => create_user(&app.db, name, None, None, None).await.map_err(taken),
        None => Err(Failure::new(ErrorCode::NameTaken, "")),
    };
    let user = match user {
        Err(failure) if failure.code == ErrorCode::NameTaken => {
            create_numbered(&app.db, name.as_deref().unwrap_or("Guest"), None).await?
        }
        user => user?,
    };
    open_session(&app, user).await
}

pub async fn sign_in(State(app): State<Arc<App>>, ClientIp(ip): ClientIp, Json(body): Json<SignIn>) -> Result<Response> {
    app.limiter.take(&SIGN_IN_IP, network(ip)).await?;
    let login = body.login.trim();
    app.limiter.take(&SIGN_IN_LOGIN, login.to_lowercase()).await?;
    let found: Option<(Uuid, Option<String>)> =
        sqlx::query_as("SELECT id, password_hash FROM users WHERE email = $1::citext OR name = $1::citext")
            .bind(login)
            .fetch_optional(&app.db)
            .await?;
    let (user, stored) = found.map_or((None, None), |(id, hash)| (Some(id), hash));
    let right = body.password.len() <= 1024 && verify_password(body.password, stored).await?;
    match user.filter(|_| right) {
        Some(user) => open_session(&app, user).await,
        None => Err(Failure::new(ErrorCode::InvalidCredentials, "wrong name or password")),
    }
}

/// Starts a session and answers with both tokens.
async fn open_session(app: &App, user: Uuid) -> Result<Response> {
    let (session, refresh) = (Uuid::now_v7(), random_token());
    insert_session(&app.db, session, user, &refresh).await?;
    answer(app, session, Some(&refresh)).await
}

pub async fn insert_session(db: &PgPool, session: Uuid, user: Uuid, refresh: &str) -> Result<()> {
    sqlx::query(
        "INSERT INTO sessions (id, user_id, refresh_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4))",
    )
    .bind(session)
    .bind(user)
    .bind(hash(refresh))
    .bind(REFRESH_DAYS)
    .execute(db)
    .await?;
    Ok(())
}

async fn answer(app: &App, session: Uuid, refresh: Option<&str>) -> Result<Response> {
    let token = random_token();
    let (user, expires): (Uuid, i64) = sqlx::query_as(
        "WITH made AS (INSERT INTO access_tokens (hash, session_id, expires_at)
            VALUES ($1, $2, now() + make_interval(secs => $3)) RETURNING session_id, expires_at),
         seen AS (UPDATE users SET last_seen_at = now() FROM sessions s WHERE s.id = $2 AND users.id = s.user_id)
         SELECT s.user_id, (extract(epoch FROM made.expires_at) * 1000)::bigint FROM made JOIN sessions s ON s.id = made.session_id",
    )
    .bind(hash(&token))
    .bind(session)
    .bind(f64::from(ACCESS_SECONDS))
    .fetch_one(&app.db)
    .await?;
    let profile = profile(&app.db, user, true).await?;
    let mut response = axum::Json(api::Session { token, expires, profile }).into_response();
    if let Some(refresh) = refresh {
        response
            .headers_mut()
            .insert(header::SET_COOKIE, cookie(app, refresh, REFRESH_DAYS * 86_400)?);
    }
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(response)
}

/// `SameSite=Strict`: the client must live on the same site as the API, for example play.example.com and api.example.com.
pub fn cookie(app: &App, value: &str, seconds: i32) -> Result<HeaderValue> {
    let secure = if app.config.secure_cookies { "; Secure" } else { "" };
    let cookie = format!("{COOKIE}={value}; Path={COOKIE_PATH}; Max-Age={seconds}; HttpOnly; SameSite=Strict{secure}");
    Ok(cookie.parse()?)
}

pub fn read_cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|value| value.to_str().ok())
        .flat_map(|value| value.split(';'))
        .find_map(|pair| pair.trim().strip_prefix(name)?.strip_prefix('='))
}

pub async fn refresh(State(app): State<Arc<App>>, headers: HeaderMap) -> Result<Response> {
    let expired = || Failure::new(ErrorCode::SessionExpired, "sign in again");
    let old = hash(read_cookie(&headers, COOKIE).ok_or_else(|| Failure::new(ErrorCode::NotSignedIn, "sign in first"))?);
    let new = random_token();
    let rotated: Option<Uuid> = sqlx::query_scalar(
        "UPDATE sessions SET previous_hash = refresh_hash, refresh_hash = $2, rotated_at = now(),
            expires_at = now() + make_interval(days => $3)
         WHERE refresh_hash = $1 AND expires_at > now() RETURNING id",
    )
    .bind(&old)
    .bind(hash(&new))
    .bind(REFRESH_DAYS)
    .fetch_optional(&app.db)
    .await?;
    if let Some(session) = rotated {
        return answer(&app, session, Some(&new)).await;
    }
    let reused: Option<(Uuid, bool)> =
        sqlx::query_as("SELECT id, rotated_at > now() - interval '1 minute' FROM sessions WHERE previous_hash = $1")
            .bind(&old)
            .fetch_optional(&app.db)
            .await?;
    match reused {
        // Two tabs refreshed at the same moment. The browser already holds the new cookie.
        Some((session, true)) => answer(&app, session, None).await,
        Some((session, false)) => {
            tracing::warn!("a replaced refresh token was used again, ending its session");
            sqlx::query("DELETE FROM sessions WHERE id = $1")
                .bind(session)
                .execute(&app.db)
                .await?;
            Err(expired())
        }
        None => Err(expired()),
    }
}

pub async fn sign_out(State(app): State<Arc<App>>, headers: HeaderMap) -> Result<Response> {
    if let Some(token) = read_cookie(&headers, COOKIE) {
        sqlx::query("DELETE FROM sessions WHERE refresh_hash = $1 OR previous_hash = $1")
            .bind(hash(token))
            .execute(&app.db)
            .await?;
    }
    let mut response = StatusCode::NO_CONTENT.into_response();
    response.headers_mut().insert(header::SET_COOKIE, cookie(&app, "", 0)?);
    Ok(response)
}

/// Resolves an access token.
pub async fn identify(db: &PgPool, token: &str) -> Result<User> {
    let row: Option<PgRow> = sqlx::query(
        "SELECT u.id, s.id AS session, u.name::text, u.guest, u.moderator, coalesce(u.banned_until > now(), false) AS banned
         FROM access_tokens a JOIN sessions s ON s.id = a.session_id JOIN users u ON u.id = s.user_id
         WHERE a.hash = $1 AND a.expires_at > now()",
    )
    .bind(hash(token))
    .fetch_optional(db)
    .await?;
    let row = row.ok_or_else(|| Failure::new(ErrorCode::SessionExpired, "the access token has expired"))?;
    if row.try_get("banned")? {
        return Err(Failure::new(ErrorCode::Banned, "this account is suspended"));
    }
    Ok(User {
        id: row.try_get("id")?,
        session: row.try_get("session")?,
        name: row.try_get("name")?,
        guest: row.try_get("guest")?,
        moderator: row.try_get("moderator")?,
    })
}

pub async fn profile(db: &PgPool, user: Uuid, own: bool) -> Result<Profile> {
    let row = sqlx::query(
        "SELECT u.id, u.name::text, u.guest, u.moderator, u.email::text, u.password_hash IS NOT NULL AS password, p.avatar, p.banner, p.title, p.experience,
            (extract(epoch FROM u.created_at) * 1000)::bigint AS created
         FROM users u JOIN player_profiles p ON p.user_id = u.id WHERE u.id = $1",
    )
    .bind(user)
    .fetch_optional(db)
    .await?
    .ok_or_else(|| Failure::not_found("player"))?;
    Ok(Profile {
        id: row.try_get("id")?,
        name: row.try_get("name")?,
        guest: row.try_get("guest")?,
        password: own && row.try_get("password")?,
        moderator: row.try_get("moderator")?,
        email: if own { row.try_get("email")? } else { None },
        avatar: row.try_get("avatar")?,
        look: Look {
            banner: row.try_get("banner")?,
            title: row.try_get("title")?,
        },
        experience: row.try_get("experience")?,
        created: row.try_get("created")?,
    })
}

pub async fn sessions(State(app): State<Arc<App>>, user: User) -> Result<axum::Json<Vec<SessionSummary>>> {
    let rows: Vec<(Uuid, i64, i64)> = sqlx::query_as(
        "SELECT id, (extract(epoch FROM created_at) * 1000)::bigint, (extract(epoch FROM rotated_at) * 1000)::bigint
         FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY rotated_at DESC",
    )
    .bind(user.id)
    .fetch_all(&app.db)
    .await?;
    let summary = |(id, created, last_used)| SessionSummary {
        id,
        created,
        last_used,
        current: id == user.session,
    };
    Ok(axum::Json(rows.into_iter().map(summary).collect()))
}

pub async fn end_session(State(app): State<Arc<App>>, user: User, Path(id): Path<Uuid>) -> Result<StatusCode> {
    sqlx::query("DELETE FROM sessions WHERE id = $1 AND user_id = $2")
        .bind(id)
        .bind(user.id)
        .execute(&app.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

/// Ends every other session, because a changed password usually means someone else may know the old one.
pub async fn change_password(
    State(app): State<Arc<App>>,
    user: User,
    Json(body): Json<api::ChangePassword>,
) -> Result<StatusCode> {
    app.limiter.take(&SIGN_IN_LOGIN, user.id).await?;
    let (stored, email): (Option<String>, Option<String>) =
        sqlx::query_as("SELECT password_hash, email::text FROM users WHERE id = $1")
            .bind(user.id)
            .fetch_one(&app.db)
            .await?;
    check_password(&body.new, &user.name, email.as_deref().unwrap_or(""))?;
    if !verify_password(body.current, stored).await? {
        return Err(Failure::new(ErrorCode::InvalidCredentials, "wrong password"));
    }
    let password = hash_password(body.new).await?;
    let mut tx = app.db.begin().await?;
    sqlx::query("UPDATE users SET password_hash = $2 WHERE id = $1")
        .bind(user.id)
        .bind(password)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE user_id = $1 AND id <> $2")
        .bind(user.id)
        .bind(user.session)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_allow_any_script_but_no_tricks() {
        for good in ["Saladin", "صلاح الدين", "Al-Adil 2", "لؤلؤة"] {
            assert!(clean_name(good).is_ok(), "{good}");
        }
        for bad in [
            "ab",
            "a  b",
            "-abc",
            "abc\u{202e}def",
            "abc\u{200b}",
            "<b>x</b>",
            &"x".repeat(21),
        ] {
            assert!(clean_name(bad).is_err(), "{bad:?}");
        }
    }

    #[test]
    fn credentials_are_checked() {
        assert!(check_email("a@b.co").is_ok());
        for bad in ["ab.co", "@b.co", "a@b", "a b@c.de", "a@b@c.de"] {
            assert!(check_email(bad).is_err(), "{bad}");
        }
        assert!(check_password("correct horse", "Saladin", "a@b.co").is_ok());
        assert!(check_password("short", "Saladin", "a@b.co").is_err());
        assert!(check_password("SALADIN the", "saladin the", "a@b.co").is_err());
    }

    #[test]
    fn cookies_are_found_by_exact_name() {
        let mut headers = HeaderMap::new();
        headers.insert(header::COOKIE, "xsod_refresh=no; sod_refresh=yes; other=1".parse().unwrap());
        assert_eq!(read_cookie(&headers, "sod_refresh"), Some("yes"));
        assert_eq!(read_cookie(&headers, "missing"), None);
    }

    #[tokio::test]
    async fn passwords_are_salted_and_verified() {
        let (a, b) = (
            hash_password("correct horse".into()).await.unwrap(),
            hash_password("correct horse".into()).await.unwrap(),
        );
        assert!(a.starts_with("$argon2id$") && a != b);
        assert!(verify_password("correct horse".into(), Some(a.clone())).await.unwrap());
        assert!(!verify_password("wrong horse".into(), Some(a)).await.unwrap());
        assert!(!verify_password("nobody".into(), None).await.unwrap());
    }
}
