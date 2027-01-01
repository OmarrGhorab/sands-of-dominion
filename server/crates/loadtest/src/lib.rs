//! A headless player: signs in, speaks the real protocol and decodes every view. Used by the load test and by the
//! server's integration tests.
use anyhow::{Context, Result, bail};
use futures_util::{SinkExt, StreamExt};
use protocol::{
    PROTOCOL_VERSION,
    api::Session,
    delta,
    generated::{ABI_VERSION, unit, view_header},
    messages::{ClientMessage, ServerMessage},
    view::Layout,
    wire::{ClientFrame, ServerFrame},
};
use serde::de::DeserializeOwned;
use std::{
    collections::{HashMap, VecDeque},
    time::{Duration, Instant},
};
use tokio::{net::TcpStream, time::timeout};
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async, tungstenite::Message};

pub const PATIENCE: Duration = Duration::from_secs(15);

/// A signed-in guest.
pub async fn guest(http: &reqwest::Client, server: &str) -> Result<Session> {
    let response = http
        .post(format!("{server}/api/auth/guest"))
        .json(&serde_json::json!({}))
        .send()
        .await?;
    if !response.status().is_success() {
        bail!("guest sign-in failed: {}", response.text().await?);
    }
    Ok(response.json().await?)
}

#[derive(Default)]
pub struct Traffic {
    pub view_bytes: Vec<u32>,
    pub first_view_bytes: u32,
    pub raw_words: u64,
    /// When each view arrived, to measure gaps.
    pub arrivals: Vec<Instant>,
}

pub struct Client {
    socket: WebSocketStream<MaybeTlsStream<TcpStream>>,
    /// The newest complete view.
    pub view: Vec<i32>,
    pub number: u32,
    /// Messages nobody has asked for yet.
    inbox: VecDeque<ServerMessage>,
    replies: HashMap<u32, u32>,
    inspected: HashMap<u32, Vec<i32>>,
    sequence: u32,
    /// Tests of slow connections turn this off.
    pub acknowledge: bool,
    pub traffic: Traffic,
}

impl Client {
    /// Opens a socket without a hello.
    pub async fn open(server: &str) -> Result<Self> {
        let (socket, _) = connect_async(format!("{}/ws", server.replacen("http", "ws", 1))).await?;
        Ok(Self {
            socket,
            view: Vec::new(),
            number: 0,
            inbox: VecDeque::new(),
            replies: HashMap::new(),
            inspected: HashMap::new(),
            sequence: 0,
            acknowledge: true,
            traffic: Traffic::default(),
        })
    }

    /// Connects and says hello. The caller reads the welcome.
    pub async fn connect(server: &str, token: &str) -> Result<Self> {
        let mut client = Self::open(server).await?;
        client.hello(PROTOCOL_VERSION, ABI_VERSION, token).await?;
        Ok(client)
    }

    pub async fn hello(&mut self, protocol: u32, abi: u32, token: &str) -> Result<()> {
        let token = token.to_owned();
        self.send(&ClientMessage::Hello { protocol, abi, token }).await
    }

    pub async fn send(&mut self, message: &ClientMessage) -> Result<()> {
        self.send_raw(Message::text(serde_json::to_string(message)?)).await
    }

    pub async fn send_raw(&mut self, message: Message) -> Result<()> {
        Ok(self.socket.send(message).await?)
    }

    pub async fn frame(&mut self, frame: &ClientFrame) -> Result<()> {
        self.send_raw(Message::binary(frame.encode())).await
    }

    /// Sends a command and returns its number.
    pub async fn command(&mut self, words: Vec<i32>) -> Result<u32> {
        self.sequence += 1;
        let (seq, commands) = (self.sequence, vec![words]);
        self.frame(&ClientFrame::Commands { seq, commands }).await?;
        Ok(seq)
    }

    /// Sends a command and waits for the verdict.
    pub async fn order(&mut self, words: Vec<i32>) -> Result<u32> {
        let seq = self.command(words).await?;
        self.reply(seq).await
    }

    pub async fn reply(&mut self, seq: u32) -> Result<u32> {
        self.wait(|client| client.replies.remove(&seq)).await
    }

    pub async fn inspect(&mut self, building: u32) -> Result<Vec<i32>> {
        self.sequence += 1;
        let seq = self.sequence;
        self.frame(&ClientFrame::Inspect { seq, building }).await?;
        self.wait(|client| client.inspected.remove(&seq)).await
    }

    /// Handles one incoming message. Returns false when the connection has closed.
    pub async fn receive(&mut self) -> Result<bool> {
        let Some(message) = self.socket.next().await else {
            return Ok(false);
        };
        match message {
            Ok(Message::Text(text)) => self.inbox.push_back(serde_json::from_str(&text)?),
            Ok(Message::Binary(bytes)) => self.binary(&bytes).await?,
            Ok(Message::Close(_)) | Err(_) => return Ok(false),
            Ok(_) => {}
        }
        Ok(true)
    }

    async fn binary(&mut self, bytes: &[u8]) -> Result<()> {
        match ServerFrame::decode(bytes)? {
            ServerFrame::View { number, base, payload } => {
                if base != 0 && base != self.number {
                    bail!("view {number} is relative to {base}, but the last one was {}", self.number);
                }
                let from = if base == 0 { &[][..] } else { &self.view };
                self.view = delta::apply(from, &payload)?;
                self.number = number;
                if base == 0 {
                    self.traffic.first_view_bytes = bytes.len() as u32;
                } else {
                    self.traffic.view_bytes.push(bytes.len() as u32);
                }
                self.traffic.raw_words += self.view.len() as u64;
                self.traffic.arrivals.push(Instant::now());
                if self.acknowledge {
                    // The server may be closing the connection right now.
                    let _ = self.frame(&ClientFrame::Ack { view: number }).await;
                }
            }
            ServerFrame::Reply { seq, code } => drop(self.replies.insert(seq, code)),
            ServerFrame::Inspected { seq, words } => drop(self.inspected.insert(seq, words)),
            ServerFrame::Pong { .. } => {}
        }
        Ok(())
    }

    /// Receives until `done` gives a value.
    pub async fn wait<T>(&mut self, mut done: impl FnMut(&mut Self) -> Option<T>) -> Result<T> {
        let waiting = async {
            loop {
                if let Some(value) = done(self) {
                    return Ok(value);
                }
                if !self.receive().await? {
                    bail!("the connection closed while waiting, last messages: {:?}", self.inbox);
                }
            }
        };
        timeout(PATIENCE, waiting).await.context("waited too long")?
    }

    /// Takes the first message that `pick` accepts, and keeps the others.
    pub async fn expect<T>(&mut self, pick: impl Fn(&ServerMessage) -> Option<T>) -> Result<T> {
        self.wait(|client| {
            let (at, value) = client
                .inbox
                .iter()
                .enumerate()
                .find_map(|(i, message)| Some((i, pick(message)?)))?;
            client.inbox.remove(at);
            Some(value)
        })
        .await
    }

    /// Receives for a while and returns whatever came in.
    pub async fn listen(&mut self, time: Duration) -> Result<Vec<ServerMessage>> {
        let listening = async {
            while self.receive().await? {}
            Ok::<_, anyhow::Error>(())
        };
        if let Ok(result) = timeout(time, listening).await {
            result?;
        }
        Ok(self.inbox.drain(..).collect())
    }

    pub fn tick(&self) -> i32 {
        self.view.get(view_header::TICK).copied().unwrap_or(-1)
    }

    /// `(id, owner)` of every visible unit.
    pub fn units(&self) -> Vec<(i32, u8)> {
        let Ok(layout) = Layout::of(&self.view) else {
            return Vec::new();
        };
        let units = self.view[layout.units].as_chunks::<{ unit::WORDS }>().0;
        units
            .iter()
            .map(|record| (record[unit::ID], (record[unit::OWNER] >> 8) as u8))
            .collect()
    }
}

pub async fn get<T: DeserializeOwned>(http: &reqwest::Client, url: &str, token: &str) -> Result<T> {
    Ok(http
        .get(url)
        .bearer_auth(token)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?)
}
