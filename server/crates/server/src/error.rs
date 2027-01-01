//! Failures as the client sees them. Details of internal errors go to the log, never to the response.
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
pub use protocol::messages::ErrorCode;

#[derive(Debug)]
pub struct Failure {
    pub code: ErrorCode,
    pub message: String,
}

pub type Result<T, E = Failure> = std::result::Result<T, E>;

impl Failure {
    pub fn new(code: ErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorCode::InvalidRequest, message)
    }

    pub fn not_found(what: &str) -> Self {
        Self::new(ErrorCode::NotFound, format!("{what} not found"))
    }

    fn status(&self) -> StatusCode {
        use ErrorCode::*;
        match self.code {
            InvalidRequest | Damaged | NotReady | WeakPassword => StatusCode::BAD_REQUEST,
            InvalidCredentials | NotSignedIn | SessionExpired | Replaced => StatusCode::UNAUTHORIZED,
            Banned | Muted | Forbidden => StatusCode::FORBIDDEN,
            NotFound => StatusCode::NOT_FOUND,
            NameTaken | EmailTaken | RoomFull | AlreadyPlaying | LimitReached => StatusCode::CONFLICT,
            VersionMismatch => StatusCode::UPGRADE_REQUIRED,
            TooLarge => StatusCode::PAYLOAD_TOO_LARGE,
            TooManyRequests => StatusCode::TOO_MANY_REQUESTS,
            ServerFull | Unavailable => StatusCode::SERVICE_UNAVAILABLE,
        }
    }
}

/// Anything unexpected: logged here, reported as unavailable.
impl<E: Into<anyhow::Error>> From<E> for Failure {
    fn from(error: E) -> Self {
        let error = error.into();
        tracing::error!(error = format!("{error:#}"), "request failed");
        Self::new(ErrorCode::Unavailable, "something went wrong on the server")
    }
}

impl IntoResponse for Failure {
    fn into_response(self) -> Response {
        let body = protocol::api::ApiError {
            code: self.code,
            message: self.message.clone(),
        };
        (self.status(), Json(body)).into_response()
    }
}
