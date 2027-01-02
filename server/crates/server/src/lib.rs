//! The Sands of Dominion game server: accounts, rooms, matchmaking and authoritative matches in one process.
pub mod account;
pub mod auth;
pub mod castles;
pub mod config;
pub mod error;
pub mod extract;
pub mod game;
pub mod generated;
pub mod google;
pub mod history;
pub mod hub;
pub mod library;
pub mod limits;
pub mod outbox;
pub mod progression;
pub mod rating;
pub mod social;
pub mod socket;
pub mod storage;
pub mod telemetry;

use anyhow::{Context, Result};
use axum::{
    Router,
    extract::{DefaultBodyLimit, MatchedPath, Request, State},
    http::{HeaderName, HeaderValue, Method, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{delete, get, post, put},
    serve::ListenerExt,
};
use config::Config;
use error::{ErrorCode, Failure};
use hub::{Hub, RoomChange};
use limits::{Limit, Limiter, network};
use protocol::{
    PROTOCOL_VERSION,
    api::ServerInfo,
    generated::ABI_VERSION,
    messages::{MatchPlayer, Room},
};
use redis::{AsyncCommands, aio::ConnectionManager};
use simulation_host::Engine;
use sqlx::{PgPool, postgres::PgPoolOptions};
use std::{net::SocketAddr, sync::Arc, time::Duration, time::Instant};
use storage::Storage;
use tokio::{net::TcpListener, sync::mpsc::UnboundedReceiver};
use tokio_util::{sync::CancellationToken, task::TaskTracker};
use tower_http::{catch_panic::CatchPanicLayer, cors::CorsLayer, set_header::SetResponseHeaderLayer, timeout::TimeoutLayer};

pub struct App {
    pub config: Config,
    pub db: PgPool,
    pub redis: ConnectionManager,
    pub limiter: Limiter,
    pub storage: Storage,
    pub engine: Arc<dyn Engine>,
    pub hub: Hub,
    pub http: reqwest::Client,
    /// Work that must finish before the process ends, such as writing match records.
    pub tasks: TaskTracker,
}

const EVERYTHING: Limit = Limit {
    name: "http",
    count: 600,
    seconds: 60,
};
const ROOM_SECONDS: u64 = 6 * 3600;

pub async fn connect_database(url: &str) -> Result<PgPool> {
    let pool = PgPoolOptions::new()
        .max_connections(20)
        .acquire_timeout(Duration::from_secs(5))
        .connect(url)
        .await;
    let pool = pool.context("cannot reach PostgreSQL")?;
    sqlx::migrate!().run(&pool).await?;
    Ok(pool)
}

/// Runs the server until `stop` is cancelled, then saves running matches and returns.
pub async fn run(config: Config, engine: Arc<dyn Engine>, listener: TcpListener, stop: CancellationToken) -> Result<()> {
    let db = connect_database(&config.database_url).await?;
    let redis = redis::Client::open(config.redis_url.as_str())?;
    let redis = ConnectionManager::new(redis).await.context("cannot reach Redis")?;
    let (changes, changed_rooms) = tokio::sync::mpsc::unbounded_channel();
    let app = Arc::new(App {
        limiter: Limiter::new(redis.clone(), config.limit_scale),
        storage: Storage::open(&config.storage_url)?,
        hub: Hub::new(changes, config.matches.grace),
        http: reqwest::Client::builder().timeout(Duration::from_secs(10)).build()?,
        tasks: TaskTracker::new(),
        config,
        db,
        redis,
        engine,
    });
    castles::store_lords(&app.db).await?;
    let recovered = game::recover(&app).await?;
    restore_rooms(&app).await?;
    tokio::spawn(store_rooms(app.clone(), changed_rooms));
    tokio::spawn(matchmaking(app.clone(), stop.clone()));
    tokio::spawn(housekeeping(app.clone()));
    tracing::info!(address = %listener.local_addr()?, recovered, engine = app.engine.version(), "server is ready");

    // Small frames must leave at once.
    let listener = listener.tap_io(|stream| {
        let _ = stream.set_nodelay(true);
    });
    let service = router(app.clone()).into_make_service_with_connect_info::<SocketAddr>();
    let (stopping, hub) = (stop.clone(), app.clone());
    let server = axum::serve(listener, service).with_graceful_shutdown(async move {
        stopping.cancelled().await;
        tracing::info!("shutting down");
        hub.hub.shut_down();
    });
    // A request that hangs must not keep matches from being saved.
    tokio::select! {
        result = server => result?,
        () = async { stop.cancelled().await; tokio::time::sleep(Duration::from_secs(5)).await } => {}
    }
    app.tasks.close();
    if tokio::time::timeout(Duration::from_secs(20), app.tasks.wait()).await.is_err() {
        tracing::error!("some match records were not written in time");
    }
    app.db.close().await;
    Ok(())
}

pub fn router(app: Arc<App>) -> Router {
    let small = DefaultBodyLimit::max(64 * 1024);
    let upload = |bytes: usize| DefaultBodyLimit::max(bytes + 70 * 1024);
    let within = |seconds: u64| TimeoutLayer::with_status_code(StatusCode::SERVICE_UNAVAILABLE, Duration::from_secs(seconds));
    let api = Router::new()
        .route("/info", get(info))
        .route("/auth/register", post(auth::register))
        .route("/auth/guest", post(auth::guest))
        .route("/auth/sign-in", post(auth::sign_in))
        .route("/auth/refresh", post(auth::refresh))
        .route("/auth/sign-out", post(auth::sign_out))
        .route("/auth/password", put(auth::change_password))
        .route("/auth/sessions", get(auth::sessions))
        .route("/auth/sessions/{id}", delete(auth::end_session))
        .route("/auth/google/start", get(google::start))
        .route("/auth/google/callback", get(google::callback))
        .route("/me", get(account::me).patch(account::update_me).delete(account::delete_me))
        .route("/me/settings", get(account::settings).put(account::put_settings))
        .route("/me/campaign", get(account::campaign).put(account::put_campaign))
        .route("/me/missions", get(progression::week))
        .route("/me/achievements", get(account::achievements))
        .route("/me/achievements/{id}", put(account::claim_achievement))
        .route("/me/friends", get(social::friends).post(social::add_friend))
        .route("/me/friends/{id}", delete(social::remove_friend))
        .route("/me/blocks/{id}", put(social::block).delete(social::unblock))
        .route("/me/saves", get(library::saves))
        .route(
            "/me/saves/{slot}",
            get(library::get_save)
                .put(library::put_save)
                .delete(library::delete_save)
                .layer(upload(library::MAX_SAVE)),
        )
        .route("/players/{id}", get(account::player))
        .route("/players/{id}/matches", get(history::history))
        .route("/matches/{id}/replay", get(history::replay))
        .route("/leaderboard", get(history::leaderboard))
        .route("/rooms", get(rooms))
        .route("/matches", get(matches))
        .route(
            "/maps",
            get(library::maps).post(library::create_map).layer(upload(library::MAX_MAP)),
        )
        .route(
            "/maps/{id}",
            get(library::get_map).patch(library::update_map).delete(library::delete_map),
        )
        .route("/castles", get(castles::board))
        .route("/castles/{code}", get(castles::show).delete(castles::withdraw))
        .route("/me/castles", get(castles::mine))
        .route("/reports", post(social::report))
        .route("/moderation/reports", get(social::reports))
        .route("/moderation/reports/{id}", delete(social::dismiss_report))
        .route("/moderation/sanctions", post(social::sanction))
        .fallback(async || Failure::not_found("endpoint"))
        .layer(small)
        .layer(within(30))
        // A new castle waits for its turn, and is then attacked twelve times.
        .merge(
            Router::new()
                .route("/castles", post(castles::publish))
                .layer(small)
                .layer(within(180)),
        );
    let origins = app
        .config
        .origins
        .iter()
        .filter_map(|origin| origin.parse::<HeaderValue>().ok());
    let cors = CorsLayer::new()
        .allow_origin(origins.collect::<Vec<_>>())
        .allow_methods([Method::GET, Method::POST, Method::PUT, Method::PATCH, Method::DELETE])
        .allow_headers([header::AUTHORIZATION, header::CONTENT_TYPE])
        .allow_credentials(true)
        .max_age(Duration::from_secs(3600));
    let fixed =
        |name: HeaderName, value: &'static str| SetResponseHeaderLayer::if_not_present(name, HeaderValue::from_static(value));
    Router::new()
        .nest("/api", api)
        .route("/ws", get(socket::upgrade))
        .layer(middleware::from_fn_with_state(app.clone(), guard))
        .layer(cors)
        // Monitoring asks often and from inside, so health checks skip the limits above.
        .route("/health/live", get(async || "ok"))
        .route("/health/ready", get(ready))
        .layer(fixed(header::X_CONTENT_TYPE_OPTIONS, "nosniff"))
        .layer(fixed(header::REFERRER_POLICY, "no-referrer"))
        .layer(fixed(header::X_FRAME_OPTIONS, "DENY"))
        .layer(fixed(
            header::CONTENT_SECURITY_POLICY,
            "default-src 'none'; frame-ancestors 'none'",
        ))
        .layer(fixed(header::CACHE_CONTROL, "no-store"))
        .layer(CatchPanicLayer::new())
        .with_state(app)
}

/// Counts requests, and refuses those that another website's page sends with the visitor's cookies. Programs that are
/// not browsers send no `Origin` and carry nobody's cookies.
async fn guard(State(app): State<Arc<App>>, ip: extract::ClientIp, request: Request, next: Next) -> Result<Response, Failure> {
    let reading = request.method() == Method::GET && request.uri().path() != "/ws";
    let origin = request
        .headers()
        .get(header::ORIGIN)
        .map(|origin| origin.to_str().unwrap_or("").to_owned());
    if let Some(origin) = origin
        && !reading
        && !app.config.origins.contains(&origin)
    {
        return Err(Failure::new(ErrorCode::Forbidden, "this origin is not allowed"));
    }
    app.limiter.take(&EVERYTHING, network(ip.0)).await?;
    let route = request
        .extensions()
        .get::<MatchedPath>()
        .map_or("none".to_owned(), |path| path.as_str().to_owned());
    let started = Instant::now();
    let response = next.run(request).await;
    let status = response.status().as_str().to_owned();
    metrics::histogram!("sod_http_seconds", "route" => route, "status" => status).record(started.elapsed().as_secs_f64());
    Ok(response)
}

async fn info(State(app): State<Arc<App>>) -> axum::Json<ServerInfo> {
    let (online, matches) = app.hub.counts();
    axum::Json(ServerInfo {
        protocol: PROTOCOL_VERSION,
        abi: ABI_VERSION,
        google: app.config.google.is_some(),
        online: online as u32,
        matches: matches as u32,
    })
}

async fn rooms(State(app): State<Arc<App>>) -> impl IntoResponse {
    axum::Json(app.hub.public_rooms())
}

async fn matches(State(app): State<Arc<App>>) -> impl IntoResponse {
    axum::Json(app.hub.live_matches())
}

async fn ready(State(app): State<Arc<App>>) -> Result<&'static str, Failure> {
    sqlx::query("SELECT 1").execute(&app.db).await?;
    let () = redis::cmd("PING").query_async(&mut app.redis.clone()).await?;
    Ok("ok")
}

fn room_key(app: &App, code: &str) -> String {
    format!("room:{}:{code}", app.config.server_name)
}

/// Rooms live in memory. A copy in Redis lets them survive a restart.
async fn store_rooms(app: Arc<App>, mut changes: UnboundedReceiver<RoomChange>) {
    let mut redis = app.redis.clone();
    while let Some(change) = changes.recv().await {
        let result: redis::RedisResult<()> = match change {
            Ok(room) => {
                let text = serde_json::to_string(&room).expect("a room is plain data");
                redis.set_ex(room_key(&app, &room.code), text, ROOM_SECONDS).await
            }
            Err(code) => redis.del(room_key(&app, &code)).await,
        };
        if let Err(error) = result {
            tracing::warn!(%error, "could not copy a room to Redis");
        }
    }
}

async fn restore_rooms(app: &Arc<App>) -> Result<()> {
    let mut redis = app.redis.clone();
    let keys: Vec<String> = {
        let mut found = redis.scan_match(room_key(app, "*")).await?;
        let mut keys = Vec::new();
        while let Some(key) = found.next_item().await {
            keys.push(key?);
        }
        keys
    };
    let mut rooms: Vec<Room> = Vec::new();
    for key in keys {
        let text: Option<String> = redis.get(&key).await?;
        // A room written by an older version may not fit any more.
        rooms.extend(text.and_then(|text| serde_json::from_str(&text).ok()));
    }
    let absent = app.hub.restore_rooms(rooms);
    let app = app.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_secs(90)).await;
        absent.into_iter().for_each(|user| app.hub.forget_absent(user));
    });
    Ok(())
}

async fn matchmaking(app: Arc<App>, stop: CancellationToken) {
    let mut second = tokio::time::interval(Duration::from_secs(1));
    while !stop.is_cancelled() {
        second.tick().await;
        let (online, matches) = app.hub.counts();
        metrics::gauge!("sod_online").set(online as f64);
        metrics::gauge!("sod_matches").set(matches as f64);
        metrics::gauge!("sod_match_load").set(f64::from(app.hub.load()) / 1000.0);
        metrics::gauge!("sod_database_connections").set(f64::from(app.db.size()));
        if !app.hub.has_capacity(app.config.matches.max_matches) {
            continue;
        }
        for setup in app.hub.matchmake() {
            let players: Vec<_> = setup.info.players.iter().flat_map(MatchPlayer::people).collect();
            if let Err(error) = game::launch(&app, setup).await {
                tracing::error!(error = format!("{error:#}"), "could not start a matchmade game");
                let message = protocol::messages::ServerMessage::QueueLeft;
                players.iter().for_each(|user| app.hub.tell(*user, &message));
            }
        }
    }
}

/// Begins the next season when it is time, and removes what has expired, once an hour.
async fn housekeeping(app: Arc<App>) {
    let mut hour = tokio::time::interval(Duration::from_secs(3600));
    loop {
        hour.tick().await;
        if let Err(failure) = clean(&app).await {
            tracing::warn!(reason = failure.message, "clean-up failed");
        }
    }
}

async fn clean(app: &App) -> Result<(), Failure> {
    // Ratings follow when they are next needed, see `Rating::next_season`.
    sqlx::query(
        "INSERT INTO seasons (name) SELECT 'Season ' || max(id) + 1 FROM seasons
         HAVING max(starts_at) < now() - make_interval(days => $1)",
    )
    .bind(generated::RANKED_SEASON_DAYS)
    .execute(&app.db)
    .await?;
    sqlx::query("DELETE FROM access_tokens WHERE expires_at < now()")
        .execute(&app.db)
        .await?;
    sqlx::query("DELETE FROM sessions WHERE expires_at < now()")
        .execute(&app.db)
        .await?;
    // A guest whose last session ended can never come back.
    let gone: Vec<uuid::Uuid> = sqlx::query_scalar(
        "SELECT id FROM users u WHERE guest AND last_seen_at < now() - interval '61 days'
         AND NOT EXISTS (SELECT FROM sessions s WHERE s.user_id = u.id) LIMIT 1000",
    )
    .fetch_all(&app.db)
    .await?;
    for user in gone {
        account::delete_user(app, user).await?;
    }
    Ok(())
}
