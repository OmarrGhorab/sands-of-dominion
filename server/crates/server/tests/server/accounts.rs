use crate::common::{ORIGIN, Server};
use axum::{
    Json, Router,
    routing::{get, post},
};
use protocol::api::{Achievement, ApiError, Profile, ServerInfo, Session};
use protocol::messages::ErrorCode;
use reqwest::{RequestBuilder, Response, StatusCode, header};
use serde_json::{Value, json};
use server::config::GoogleConfig;

async fn refused(request: RequestBuilder) -> ErrorCode {
    let response = request.send().await.unwrap();
    assert!(!response.status().is_success());
    response.json::<ApiError>().await.unwrap().code
}

fn cookie(response: &Response) -> String {
    let cookie = response.headers()[header::SET_COOKIE].to_str().unwrap();
    assert!(cookie.contains("HttpOnly") && cookie.contains("SameSite=Strict"));
    cookie.split(';').next().unwrap().to_owned()
}

#[tokio::test]
async fn a_guest_can_become_an_account_and_sign_in_elsewhere() {
    let server = Server::start().await;
    let guest = server.guest().await;
    assert!(guest.profile.guest && guest.profile.name.starts_with("Guest "));
    let register = |body: Value| server.http.post(server.at("/api/auth/register")).json(&body);
    let details = json!({ "name": "Saladin", "email": "s@example.test", "password": "correct horse" });
    let account: Session = register(details.clone())
        .bearer_auth(&guest.token)
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!((account.profile.id, account.profile.guest), (guest.profile.id, false));
    assert!(account.profile.password && !guest.profile.password);

    assert_eq!(refused(register(details)).await, ErrorCode::NameTaken);
    let other = json!({ "name": "SALADIN", "email": "x@example.test", "password": "correct horse" });
    assert_eq!(
        refused(register(other)).await,
        ErrorCode::NameTaken,
        "names differ by more than case"
    );
    let other = json!({ "name": "Nur", "email": "S@example.test", "password": "correct horse" });
    assert_eq!(refused(register(other)).await, ErrorCode::EmailTaken);

    let sign_in = |password: &str| {
        server
            .http
            .post(server.at("/api/auth/sign-in"))
            .json(&json!({ "login": "S@Example.test", "password": password }))
    };
    assert_eq!(refused(sign_in("wrong horse")).await, ErrorCode::InvalidCredentials);
    let session: Session = sign_in("correct horse").send().await.unwrap().json().await.unwrap();
    assert_eq!(session.profile.id, guest.profile.id);

    let change = json!({ "current": "correct horse", "new": "better battery" });
    let response = server
        .http
        .put(server.at("/api/auth/password"))
        .bearer_auth(&session.token)
        .json(&change)
        .send()
        .await;
    assert_eq!(response.unwrap().status(), StatusCode::NO_CONTENT);
    let old = server.http.get(server.at("/api/me")).bearer_auth(&account.token);
    assert_eq!(
        refused(old).await,
        ErrorCode::SessionExpired,
        "a new password ends other sessions"
    );
    assert!(sign_in("better battery").send().await.unwrap().status().is_success());
}

#[tokio::test]
async fn a_name_and_a_password_are_enough() {
    let server = Server::start().await;
    let post = |path: &str, body: Value| server.http.post(server.at(path)).json(&body);
    let register = |password: &str| post("/api/auth/register", json!({ "name": "شجرة الدر", "password": password }));
    assert_eq!(refused(register("short")).await, ErrorCode::WeakPassword);
    assert!(register("correct horse").send().await.unwrap().status().is_success());
    let sign_in = post(
        "/api/auth/sign-in",
        json!({ "login": "شجرة الدر", "password": "correct horse" }),
    );
    assert!(sign_in.send().await.unwrap().status().is_success());
    let guest: Session = post("/api/auth/guest", json!({ "name": "شجرة الدر" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(
        guest.profile.guest && guest.profile.name.starts_with("شجرة الدر "),
        "{}",
        guest.profile.name
    );
}

#[tokio::test]
async fn refresh_tokens_rotate_and_a_stolen_one_ends_the_session() {
    let server = Server::start().await;
    let refresh = |cookie: &str| {
        server
            .http
            .post(server.at("/api/auth/refresh"))
            .header(header::COOKIE, cookie)
    };
    let first = cookie(
        &server
            .http
            .post(server.at("/api/auth/guest"))
            .json(&json!({}))
            .send()
            .await
            .unwrap(),
    );
    let response = refresh(&first).send().await.unwrap();
    let second = cookie(&response);
    assert_ne!(first, second);
    let session: Session = response.json().await.unwrap();

    // Two tabs at once: allowed, but the old token is not renewed.
    let again = refresh(&first).send().await.unwrap();
    assert!(again.status().is_success() && !again.headers().contains_key(header::SET_COOKIE));

    sqlx::query("UPDATE sessions SET rotated_at = now() - interval '1 hour'")
        .execute(&server.db)
        .await
        .unwrap();
    assert_eq!(refused(refresh(&first)).await, ErrorCode::SessionExpired);
    assert_eq!(refused(refresh(&second)).await, ErrorCode::SessionExpired);
    let me = server.http.get(server.at("/api/me")).bearer_auth(session.token);
    assert_eq!(refused(me).await, ErrorCode::SessionExpired);
    assert_eq!(
        refused(server.http.post(server.at("/api/auth/refresh"))).await,
        ErrorCode::NotSignedIn
    );
}

#[tokio::test]
async fn secrets_are_stored_hashed() {
    let server = Server::start().await;
    let session = server.account("Zahra").await;
    let dump: String = sqlx::query_scalar(
        "SELECT (SELECT string_agg(u::text, '') FROM users u) || (SELECT string_agg(s::text, '') FROM sessions s)
            || (SELECT string_agg(a::text, '') FROM access_tokens a)",
    )
    .fetch_one(&server.db)
    .await
    .unwrap();
    assert!(dump.contains("argon2id") && !dump.contains("correct horse"));
    let hex: String = session.token.bytes().map(|b| format!("{b:02x}")).collect();
    assert!(!dump.contains(&session.token) && !dump.contains(&hex));
}

#[tokio::test]
async fn deleting_an_account_removes_the_person() {
    let server = Server::start().await;
    let session = server.account("Yusuf").await;
    let delete = |confirm: &str| {
        server
            .http
            .delete(server.at("/api/me"))
            .bearer_auth(&session.token)
            .json(&json!({ "confirm": confirm }))
    };
    assert_eq!(refused(delete("wrong")).await, ErrorCode::InvalidCredentials);
    assert_eq!(delete("correct horse").send().await.unwrap().status(), StatusCode::NO_CONTENT);
    let left: i64 = sqlx::query_scalar("SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM sessions)")
        .fetch_one(&server.db)
        .await
        .unwrap();
    assert_eq!(left, 0);
}

#[tokio::test]
async fn guessing_passwords_is_limited_per_address_and_account() {
    let server = Server::with(|config| config.limit_scale = 1).await;
    let attempt = |address: String, email: String| {
        let request = server
            .http
            .post(server.at("/api/auth/sign-in"))
            .header("x-forwarded-for", address);
        refused(request.json(&json!({ "login": email, "password": "guess guess" })))
    };
    // Redis is shared with other tests, so the addresses and the email are random.
    let (network, email) = (rand::random::<u16>(), format!("{}@example.test", rand::random::<u64>()));
    let address = |host: u32| format!("10.{}.{}.{host}", network >> 8, network & 255);
    for i in 0..8 {
        assert_eq!(attempt(address(i), email.clone()).await, ErrorCode::InvalidCredentials);
    }
    assert_eq!(
        attempt(address(99), email).await,
        ErrorCode::TooManyRequests,
        "many addresses, one account"
    );
    for i in 0..30 {
        assert_eq!(
            attempt(address(200), format!("{i}{network}@example.test")).await,
            ErrorCode::InvalidCredentials
        );
    }
    assert_eq!(
        attempt(address(200), "z@example.test".into()).await,
        ErrorCode::TooManyRequests,
        "one address, many accounts"
    );
}

#[tokio::test]
async fn other_websites_are_kept_out() {
    let server = Server::start().await;
    let guest = |origin: &str| {
        server
            .http
            .post(server.at("/api/auth/guest"))
            .json(&json!({}))
            .header(header::ORIGIN, origin)
    };
    assert_eq!(refused(guest("https://evil.test")).await, ErrorCode::Forbidden);
    let response = guest(ORIGIN).send().await.unwrap();
    assert!(response.status().is_success());
    let headers = response.headers();
    assert_eq!(headers[header::ACCESS_CONTROL_ALLOW_ORIGIN], ORIGIN);
    assert_eq!(headers[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    assert!(headers.contains_key(header::CONTENT_SECURITY_POLICY));
    let info = server
        .http
        .get(server.at("/api/info"))
        .header(header::ORIGIN, "https://evil.test")
        .send()
        .await
        .unwrap();
    assert!(!info.headers().contains_key(header::ACCESS_CONTROL_ALLOW_ORIGIN));

    let socket = server.http.get(server.at("/ws")).header(header::ORIGIN, "https://evil.test");
    assert_eq!(refused(socket).await, ErrorCode::Forbidden);
}

#[tokio::test]
async fn profiles_hide_the_email_and_settings_follow_the_player() {
    let server = Server::start().await;
    let (a, b) = (server.account("Amina").await, server.guest().await);
    let me = server
        .http
        .patch(server.at("/api/me"))
        .bearer_auth(&a.token)
        .json(&json!({ "avatar": 3 }));
    let me: Profile = me.send().await.unwrap().json().await.unwrap();
    assert_eq!((me.avatar, me.email.as_deref()), (3, Some("amina@example.test")));
    let page: Value = loadtest::get(&server.http, &server.at(&format!("/api/players/{}", a.profile.id)), &b.token)
        .await
        .unwrap();
    assert_eq!(page["profile"]["email"], Value::Null);
    assert_eq!(page["statistics"]["matches"], 0);

    let settings = json!({ "language": "ar", "volume": { "music": 30 } });
    server
        .http
        .put(server.at("/api/me/settings"))
        .bearer_auth(&a.token)
        .json(&settings)
        .send()
        .await
        .unwrap();
    let stored: Value = loadtest::get(&server.http, &server.at("/api/me/settings"), &a.token)
        .await
        .unwrap();
    assert_eq!(stored, settings);
    let huge = json!({ "x": "y".repeat(40_000) });
    let huge = server
        .http
        .put(server.at("/api/me/settings"))
        .bearer_auth(&a.token)
        .json(&huge);
    assert_eq!(refused(huge).await, ErrorCode::TooLarge);
}

#[tokio::test]
async fn campaign_progress_keeps_the_best_time() {
    let server = Server::start().await;
    let session = server.guest().await;
    for ticks in [None, Some(9000), Some(5000), Some(12_000), None] {
        let body = json!({ "mission": "dry-well", "best_ticks": ticks });
        let request = server
            .http
            .put(server.at("/api/me/campaign"))
            .bearer_auth(&session.token)
            .json(&body);
        assert!(request.send().await.unwrap().status().is_success());
    }
    let progress: Value = loadtest::get(&server.http, &server.at("/api/me/campaign"), &session.token)
        .await
        .unwrap();
    assert_eq!(progress, json!([{ "mission": "dry-well", "best_ticks": 5000 }]));
    let claim = server
        .http
        .put(server.at("/api/me/achievements/online_first_victory"))
        .bearer_auth(&session.token);
    assert_eq!(refused(claim).await, ErrorCode::Forbidden);
    let claim = server.http.put(server.at("/api/me/achievements/single_mission"));
    assert!(claim.bearer_auth(&session.token).send().await.unwrap().status().is_success());
    let all: Vec<Achievement> = loadtest::get(&server.http, &server.at("/api/me/achievements"), &session.token)
        .await
        .unwrap();
    let earned: Vec<&str> = all
        .iter()
        .filter(|one| one.earned.is_some())
        .map(|one| one.id.as_str())
        .collect();
    assert_eq!(earned, ["single_mission"]);
}

#[tokio::test]
async fn google_sign_in_is_hidden_without_keys_and_works_with_them() {
    let plain = Server::start().await;
    let info: ServerInfo = plain
        .http
        .get(plain.at("/api/info"))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert!(!info.google);
    assert_eq!(
        refused(plain.http.get(plain.at("/api/auth/google/start"))).await,
        ErrorCode::NotFound
    );

    // A stand-in for Google's two endpoints.
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let google = format!("http://{}", listener.local_addr().unwrap());
    let token = async |body: String| {
        assert!(body.contains("code=good") && body.contains("code_verifier="));
        Json(json!({ "access_token": "abc" }))
    };
    let routes = Router::new()
        .route("/token", post(token))
        .route("/me", get(async || Json(json!({ "sub": "1234" }))));
    tokio::spawn(async move { axum::serve(listener, routes).await.unwrap() });

    let server = Server::with(|config| {
        config.google = Some(GoogleConfig {
            client_id: "id".into(),
            client_secret: "secret".into(),
            public_url: "https://api.test".into(),
            authorize_url: format!("{google}/authorize"),
            token_url: format!("{google}/token"),
            userinfo_url: format!("{google}/me"),
        });
    })
    .await;
    let http = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .unwrap();
    let mut players = Vec::new();
    for _ in 0..2 {
        let start = async || {
            let response = http.get(server.at("/api/auth/google/start")).send().await.unwrap();
            assert!(
                response.headers()[header::LOCATION]
                    .to_str()
                    .unwrap()
                    .contains("code_challenge_method=S256")
            );
            response.headers()[header::SET_COOKIE]
                .to_str()
                .unwrap()
                .split(';')
                .next()
                .unwrap()
                .to_owned()
        };
        let callback = |cookie: &str| {
            let state = cookie.split_once('=').unwrap().1;
            http.get(server.at(&format!("/api/auth/google/callback?code=good&state={state}")))
        };
        assert_eq!(
            refused(callback(&start().await)).await,
            ErrorCode::InvalidCredentials,
            "another browser"
        );
        let state = start().await;
        let done = callback(&state).header(header::COOKIE, &state).send().await.unwrap();
        assert_eq!(done.headers()[header::LOCATION], format!("{ORIGIN}/?sign_in=done"));
        let refresh = http
            .post(server.at("/api/auth/refresh"))
            .header(header::COOKIE, cookie(&done));
        players.push(refresh.send().await.unwrap().json::<Session>().await.unwrap().profile);
    }
    assert_eq!(players[0].id, players[1].id);
    assert!(!players[0].guest && !players[0].password);
}
