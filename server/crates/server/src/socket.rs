//! One WebSocket: JSON for everything around matches, binary frames inside them.
use crate::{
    App, auth, castles,
    error::{ErrorCode, Failure, Result},
    extract::{ClientIp, User},
    game,
    limits::{Bucket, Limit, network},
    outbox::{CLOSE_REFUSED, Outbox},
    social::Circle,
};
use axum::{
    extract::{
        State,
        ws::{Message, WebSocket, WebSocketUpgrade},
    },
    response::Response,
};
use futures_util::{SinkExt, StreamExt, stream::SplitStream};
use protocol::{
    PROTOCOL_VERSION,
    generated::{ABI_VERSION, command, reject},
    messages::{ClientMessage, MAX_CHAT_CHARS, Mode, Person, ServerMessage},
    wire::{ClientFrame, MAX_CLIENT_FRAME, ServerFrame, THROTTLED},
};
use std::{
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{sync::mpsc, time::timeout};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

const CONNECT: Limit = Limit {
    name: "connect",
    count: 60,
    seconds: 60,
};
const CHAT: Limit = Limit {
    name: "chat",
    count: 6,
    seconds: 10,
};
const CREATE: Limit = Limit {
    name: "create",
    count: 30,
    seconds: 600,
};

const HELLO_WITHIN: Duration = Duration::from_secs(10);
const PING_EVERY: Duration = Duration::from_secs(15);
/// Browsers answer pings by themselves, so this much silence means the connection is gone.
const SILENCE: Duration = Duration::from_secs(40);
/// A receiver this slow is as good as gone.
const SEND_WITHIN: Duration = Duration::from_secs(10);
/// How long a room keeps the seat of someone who lost the connection.
const ROOM_GRACE: Duration = Duration::from_secs(60);
const MAX_MISTAKES: u32 = 20;

pub async fn upgrade(State(app): State<Arc<App>>, ClientIp(ip): ClientIp, socket: WebSocketUpgrade) -> Result<Response> {
    app.limiter.take(&CONNECT, network(ip)).await?;
    let socket = socket.max_message_size(MAX_CLIENT_FRAME).max_frame_size(MAX_CLIENT_FRAME);
    Ok(socket.on_upgrade(move |socket| serve(app, socket)))
}

async fn serve(app: Arc<App>, socket: WebSocket) {
    let (sink, mut incoming) = socket.split();
    let (out, outgoing) = Outbox::new();
    let started = Instant::now();
    app.tasks.spawn(write(sink, outgoing, started, out.closed.clone()));
    let welcomed = match timeout(HELLO_WITHIN, hello(&app, &mut incoming, &out)).await {
        Ok(result) => result,
        Err(_) => Err(Failure::new(ErrorCode::InvalidRequest, "no hello in time")),
    };
    match welcomed {
        Ok((user, conn)) => {
            metrics::gauge!("sod_connections").increment(1);
            read(&app, &user, conn, started, &mut incoming, &out).await;
            metrics::gauge!("sod_connections").decrement(1);
            leave(&app, user.id, conn);
        }
        Err(failure) => {
            out.error(None, failure.code, failure.message);
            out.close(CLOSE_REFUSED);
        }
    }
}

fn leave(app: &Arc<App>, user: Uuid, conn: u64) {
    if app.hub.disconnected(user, conn) {
        let app = app.clone();
        tokio::spawn(async move {
            tokio::time::sleep(ROOM_GRACE).await;
            app.hub.forget_absent(user);
        });
    }
}

async fn hello(app: &App, incoming: &mut SplitStream<WebSocket>, out: &Outbox) -> Result<(User, u64)> {
    let first = loop {
        match incoming.next().await {
            Some(Ok(Message::Text(text))) => break serde_json::from_str(&text).ok(),
            // Our own first ping may be answered before the page has sent anything.
            Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
            _ => break None,
        }
    };
    let Some(ClientMessage::Hello { protocol, abi, token }) = first else {
        return Err(Failure::invalid("the first message must be a hello"));
    };
    if (protocol, abi) != (PROTOCOL_VERSION, ABI_VERSION) {
        let message =
            format!("client has protocol {protocol} and ABI {abi}, server has protocol {PROTOCOL_VERSION} and ABI {ABI_VERSION}");
        return Err(Failure::new(ErrorCode::VersionMismatch, message));
    }
    let user = auth::identify(&app.db, &token).await?;
    let circle = Circle::load(&app.db, user.id).await?;
    let rating = game::settlement::current_rating(&app.db, user.id, Mode::OneVsOne)
        .await?
        .rating
        .round() as i32;
    let profile = auth::profile(&app.db, user.id, false).await?;
    let person = Person {
        id: user.id,
        name: user.name.clone(),
        look: profile.look,
    };
    let conn = app.hub.connect(person, rating, circle, out.clone())?;
    Ok((user, conn))
}

type Sink = futures_util::stream::SplitSink<WebSocket, Message>;

/// Runs until every holder of the outbox is gone and the queue is empty, or `closed` is cancelled.
async fn write(mut sink: Sink, mut outgoing: mpsc::Receiver<Message>, started: Instant, closed: CancellationToken) {
    let mut ping = tokio::time::interval(PING_EVERY);
    loop {
        let message = tokio::select! {
            message = outgoing.recv() => message,
            _ = ping.tick() => Some(Message::Ping(started.elapsed().as_millis().to_le_bytes().to_vec().into())),
            () = closed.cancelled() => None,
        };
        let Some(message) = message else { break };
        let closing = matches!(message, Message::Close(_));
        let (kind, bytes) = match &message {
            Message::Binary(bytes) => ("binary", bytes.len()),
            Message::Text(text) => ("json", text.len()),
            _ => ("control", 0),
        };
        metrics::counter!("sod_sent_bytes_total", "kind" => kind).increment(bytes as u64);
        if !matches!(timeout(SEND_WITHIN, sink.send(message)).await, Ok(Ok(()))) || closing {
            break;
        }
    }
    closed.cancel();
}

/// What one connection may send each second. Generous for people, tight for scripts.
struct Allowance {
    messages: Bucket,
    commands: Bucket,
    questions: Bucket,
    signals: Bucket,
}

async fn read(app: &Arc<App>, user: &User, conn: u64, started: Instant, incoming: &mut SplitStream<WebSocket>, out: &Outbox) {
    let mut allowed = Allowance {
        messages: Bucket::new(10, 30),
        commands: Bucket::new(30, 90),
        questions: Bucket::new(40, 80),
        signals: Bucket::new(50, 100),
    };
    let mut mistakes = 0;
    loop {
        let mut request = None;
        let message = tokio::select! {
            message = timeout(SILENCE, incoming.next()) => message,
            () = out.closed.cancelled() => return,
        };
        let Ok(Some(Ok(message))) = message else { return };
        let result = match message {
            Message::Binary(bytes) => match ClientFrame::decode(&bytes) {
                Ok(frame) => {
                    accept(app, user.id, conn, frame, &mut allowed, out);
                    Ok(())
                }
                Err(error) => Err(Failure::invalid(error.to_string())),
            },
            Message::Text(text) if allowed.messages.take(Instant::now()) => match parse(&text) {
                Ok((number, message)) => {
                    request = number;
                    answer(app, user, message).await.map(|()| {
                        if let Some(request) = number {
                            out.json(&ServerMessage::Done { request });
                        }
                    })
                }
                Err(error) => Err(Failure::invalid(error.to_string())),
            },
            Message::Text(_) => Err(Failure::new(ErrorCode::TooManyRequests, "too many messages")),
            Message::Close(_) => return,
            Message::Pong(sent) => {
                // The browser returns the time we put into the ping.
                if let Ok(sent) = sent.as_ref().try_into().map(u128::from_le_bytes) {
                    let latency = started.elapsed().as_millis().saturating_sub(sent).min(9999);
                    app.hub.set_latency(user.id, conn, latency as u16);
                }
                Ok(())
            }
            Message::Ping(_) => Ok(()),
        };
        if let Err(failure) = result {
            // Our own client never sends nonsense, so a stream of it is an attack or a broken program.
            mistakes += u32::from(matches!(failure.code, ErrorCode::InvalidRequest | ErrorCode::TooManyRequests));
            out.error(request, failure.code, failure.message);
            if mistakes > MAX_MISTAKES {
                metrics::counter!("sod_connections_expelled_total").increment(1);
                return out.close(CLOSE_REFUSED);
            }
        }
    }
}

/// Separates a message from the `request` number beside its fields.
fn parse(text: &str) -> serde_json::Result<(Option<u32>, ClientMessage)> {
    let mut message: serde_json::Map<String, serde_json::Value> = serde_json::from_str(text)?;
    let request = message.remove("request").map(serde_json::from_value).transpose()?;
    Ok((request, serde_json::from_value(message.into())?))
}

fn accept(app: &App, user: Uuid, conn: u64, frame: ClientFrame, allowed: &mut Allowance, out: &Outbox) {
    let now = Instant::now();
    let throttle = |seq| {
        metrics::counter!("sod_rate_limited_total", "limit" => "frames").increment(1);
        out.binary(ServerFrame::Reply { seq, code: THROTTLED }.encode());
    };
    match frame {
        ClientFrame::Commands { seq, mut commands } => {
            let count = commands.len() as u32;
            let granted = commands.iter().take_while(|_| allowed.commands.take(now)).count();
            commands.truncate(granted);
            let reply = |index: usize, code| {
                let seq = seq.wrapping_add(index as u32);
                out.binary(ServerFrame::Reply { seq, code }.encode());
            };
            // Giving up also frees the player for other matches, so it takes the same way as the resign message.
            if let Some(at) = commands.iter().position(|words| words[0] == command::SURRENDER) {
                let resigned = app.hub.handle(user, ClientMessage::Resign).is_ok();
                let code = if resigned { reject::OK } else { reject::NOT_AVAILABLE } as u32;
                reply(at, code);
                (at + 1..granted).for_each(|later| reply(later, reject::DEFEATED as u32));
                commands.truncate(at);
            }
            if !commands.is_empty() {
                app.hub.frame(user, conn, ClientFrame::Commands { seq, commands });
            }
            (granted as u32..count).for_each(|i| throttle(seq.wrapping_add(i)));
        }
        ClientFrame::Inspect { seq, .. } | ClientFrame::CheckBuild { seq, .. } => {
            if allowed.questions.take(now) {
                app.hub.frame(user, conn, frame);
            } else {
                throttle(seq);
            }
        }
        ClientFrame::Ack { .. } | ClientFrame::Ping { .. } if !allowed.signals.take(now) => {}
        ClientFrame::Ping { sent } => out.binary(ServerFrame::Pong { sent }.encode()),
        ClientFrame::Ack { .. } => app.hub.frame(user, conn, frame),
    }
}

async fn answer(app: &Arc<App>, user: &User, message: ClientMessage) -> Result<()> {
    match message {
        ClientMessage::Chat { channel, text } => {
            let text: String = text.chars().filter(|c| !c.is_control()).collect();
            let text = text.trim();
            if text.is_empty() || text.chars().count() > MAX_CHAT_CHARS {
                return Err(Failure::invalid(format!("a message has 1 to {MAX_CHAT_CHARS} characters")));
            }
            app.limiter.take(&CHAT, user.id).await?;
            let muted: bool = sqlx::query_scalar("SELECT coalesce(muted_until > now(), false) FROM users WHERE id = $1")
                .bind(user.id)
                .fetch_one(&app.db)
                .await?;
            if muted {
                return Err(Failure::new(ErrorCode::Muted, "you are muted"));
            }
            app.hub.chat(user.id, channel, text.to_owned())
        }
        ClientMessage::JoinQueue { mode, ranked } => {
            if mode == Mode::Custom {
                return Err(Failure::invalid("there is no queue for custom matches"));
            }
            if ranked && user.guest {
                return Err(Failure::new(ErrorCode::Forbidden, "ranked matches need an account"));
            }
            let rating = game::settlement::current_rating(&app.db, user.id, mode).await?;
            app.hub.join_queue(user.id, mode, ranked, rating.rating)
        }
        ClientMessage::Besiege { castle, side, troops } => {
            app.limiter.take(&CREATE, user.id).await?;
            let person = app.hub.free_person(user.id)?;
            launch(app, castles::besiege(app, person, &castle, side, troops).await?).await
        }
        message => {
            let limit = match message {
                ClientMessage::CreateRoom { .. } | ClientMessage::Start => Some(&CREATE),
                ClientMessage::Call { .. } => Some(&CHAT),
                _ => None,
            };
            if let Some(limit) = limit {
                app.limiter.take(limit, user.id).await?;
            }
            match app.hub.handle(user.id, message)? {
                Some(setup) => launch(app, setup).await,
                None => Ok(()),
            }
        }
    }
}

async fn launch(app: &Arc<App>, setup: game::Setup) -> Result<()> {
    if !app.hub.has_capacity(app.config.matches.max_matches) {
        return Err(Failure::new(ErrorCode::ServerFull, "no room for another match right now"));
    }
    game::launch(app, setup)
        .await
        .map_err(|error| match error.downcast::<game::Refused>() {
            Ok(refused) => Failure::invalid(refused.to_string()),
            Err(error) => error.into(),
        })
}
