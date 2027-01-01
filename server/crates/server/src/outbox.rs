//! The queue of messages waiting to go out on one WebSocket.
use axum::{
    body::Bytes,
    extract::ws::{CloseFrame, Message},
};
use protocol::messages::{ErrorCode, ServerMessage};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

/// Views are paced by acknowledgements, so only a dead or hopeless connection fills this.
const CAPACITY: usize = 512;

#[derive(Clone)]
pub struct Outbox {
    queue: mpsc::Sender<Message>,
    /// Ends the connection.
    pub closed: CancellationToken,
}

impl Outbox {
    pub fn new() -> (Self, mpsc::Receiver<Message>) {
        let (queue, messages) = mpsc::channel(CAPACITY);
        let closed = CancellationToken::new();
        (Self { queue, closed }, messages)
    }

    /// Never waits. Replies must not be dropped, so a full queue ends the connection and the client starts again.
    fn push(&self, message: Message) {
        if let Err(mpsc::error::TrySendError::Full(_)) = self.queue.try_send(message) {
            metrics::counter!("sod_connections_overflowed_total").increment(1);
            self.closed.cancel();
        }
    }

    pub fn binary(&self, frame: impl Into<Bytes>) {
        self.push(Message::Binary(frame.into()));
    }

    pub fn json(&self, message: &ServerMessage) {
        self.push(Message::Text(
            serde_json::to_string(message).expect("messages are plain data").into(),
        ));
    }

    pub fn error(&self, request: Option<u32>, code: ErrorCode, message: impl Into<String>) {
        self.json(&ServerMessage::Error {
            request,
            code,
            message: message.into(),
        });
    }

    /// Closes after everything already queued. Codes from 4000 tell the client not to connect again by itself.
    pub fn close(&self, code: u16) {
        self.push(Message::Close(Some(CloseFrame { code, reason: "".into() })));
    }
}

pub const CLOSE_REFUSED: u16 = 4000;
pub const CLOSE_RESTART: u16 = 1012;
