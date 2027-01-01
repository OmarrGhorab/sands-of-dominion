//! Sign-in with Google: authorization code flow with PKCE. Without keys these routes don't exist.
use crate::{
    App, auth,
    config::GoogleConfig,
    error::{ErrorCode, Failure, Result},
    extract::ClientIp,
    limits::{Limit, network},
};
use axum::{
    extract::{Query, State},
    http::{HeaderMap, header},
    response::{IntoResponse, Redirect, Response},
};
use base64::{Engine as _, prelude::BASE64_URL_SAFE_NO_PAD};
use redis::AsyncCommands;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::sync::Arc;
use uuid::Uuid;

const STATE_COOKIE: &str = "sod_google";
const START: Limit = Limit {
    name: "google",
    count: 20,
    seconds: 900,
};

fn config(app: &App) -> Result<&GoogleConfig> {
    app.config.google.as_ref().ok_or_else(|| Failure::not_found("Google sign-in"))
}

fn callback_url(google: &GoogleConfig) -> String {
    format!("{}/api/auth/google/callback", google.public_url)
}

pub async fn start(State(app): State<Arc<App>>, ClientIp(ip): ClientIp) -> Result<Response> {
    let google = config(&app)?;
    app.limiter.take(&START, network(ip)).await?;
    let (state, verifier) = (auth::random_token(), auth::random_token());
    let () = app.redis.clone().set_ex(format!("google:{state}"), &verifier, 600).await?;
    let url = reqwest::Url::parse_with_params(
        &google.authorize_url,
        [
            ("client_id", google.client_id.as_str()),
            ("redirect_uri", &callback_url(google)),
            ("response_type", "code"),
            ("scope", "openid email"),
            ("state", &state),
            ("code_challenge", &BASE64_URL_SAFE_NO_PAD.encode(Sha256::digest(&verifier))),
            ("code_challenge_method", "S256"),
        ],
    )?;
    // Ties the answer to this browser. Lax, because Google's redirect is a cross-site navigation.
    let secure = if app.config.secure_cookies { "; Secure" } else { "" };
    let cookie = format!("{STATE_COOKIE}={state}; Path=/api/auth/google; Max-Age=600; HttpOnly; SameSite=Lax{secure}");
    Ok(([(header::SET_COOKIE, cookie)], Redirect::to(url.as_str())).into_response())
}

#[derive(Deserialize)]
pub struct Callback {
    state: String,
    code: Option<String>,
}

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
}

#[derive(Deserialize)]
struct GoogleUser {
    sub: String,
}

/// Ends with a refresh cookie and a redirect to the client, which then asks for an access token as after any reload.
pub async fn callback(State(app): State<Arc<App>>, headers: HeaderMap, Query(query): Query<Callback>) -> Result<Response> {
    let google = config(&app)?;
    let client = app.config.origins.first().cloned().unwrap_or_default();
    let Some(code) = query.code else {
        return Ok(Redirect::to(&format!("{client}/?sign_in=cancelled")).into_response());
    };
    let verifier: Option<String> = app.redis.clone().get_del(format!("google:{}", query.state)).await?;
    let same_browser = auth::read_cookie(&headers, STATE_COOKIE) == Some(query.state.as_str());
    let verifier = verifier.filter(|_| same_browser).ok_or_else(|| {
        Failure::new(
            ErrorCode::InvalidCredentials,
            "this sign-in was not started here or took too long",
        )
    })?;
    let form = [
        ("code", code.as_str()),
        ("client_id", &google.client_id),
        ("client_secret", &google.client_secret),
        ("redirect_uri", &callback_url(google)),
        ("grant_type", "authorization_code"),
        ("code_verifier", &verifier),
    ];
    let tokens: Tokens = app
        .http
        .post(&google.token_url)
        .form(&form)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    let request = app.http.get(&google.userinfo_url).bearer_auth(tokens.access_token);
    let person: GoogleUser = request.send().await?.error_for_status()?.json().await?;
    let known: Option<Uuid> = sqlx::query_scalar("SELECT id FROM users WHERE google_subject = $1")
        .bind(&person.sub)
        .fetch_optional(&app.db)
        .await?;
    let user = match known {
        Some(user) => user,
        // The email is not copied: an account with the same email may belong to someone who never proved owning it.
        None => auth::create_numbered(&app.db, "Player", Some(&person.sub)).await?,
    };
    let refresh = auth::random_token();
    auth::insert_session(&app.db, Uuid::now_v7(), user, &refresh).await?;
    let cookie = auth::cookie(&app, &refresh, 60 * 86_400)?;
    Ok((
        [(header::SET_COOKIE, cookie)],
        Redirect::to(&format!("{client}/?sign_in=done")),
    )
        .into_response())
}
