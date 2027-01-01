//! What handlers take from a request: typed JSON, the caller's address, and who is signed in.
use crate::{
    App, auth,
    error::{ErrorCode, Failure, Result},
};
use axum::{
    body::Bytes,
    extract::{ConnectInfo, FromRequest, FromRequestParts, Request},
    http::{HeaderMap, header, request::Parts},
};
use protocol::messages::Person;
use serde::de::DeserializeOwned;
use std::{
    net::{IpAddr, SocketAddr},
    sync::Arc,
};
use uuid::Uuid;

pub struct Json<T>(pub T);

impl<T: DeserializeOwned> FromRequest<Arc<App>> for Json<T> {
    type Rejection = Failure;

    async fn from_request(request: Request, app: &Arc<App>) -> Result<Self> {
        let bytes = body(request, app).await?;
        serde_json::from_slice(&bytes)
            .map(Self)
            .map_err(|error| Failure::invalid(error.to_string()))
    }
}

/// A JSON description followed by a file: the description's length as four little-endian bytes, the JSON, the file.
pub struct Upload<T> {
    pub details: T,
    pub file: Vec<u8>,
}

const MAX_DETAILS: usize = 64 * 1024;

impl<T: DeserializeOwned> FromRequest<Arc<App>> for Upload<T> {
    type Rejection = Failure;

    async fn from_request(request: Request, app: &Arc<App>) -> Result<Self> {
        let bytes = body(request, app).await?;
        let cut = || Failure::invalid("the upload is cut short");
        let (length, rest) = bytes.split_first_chunk::<4>().ok_or_else(cut)?;
        let length = u32::from_le_bytes(*length) as usize;
        if length > MAX_DETAILS {
            return Err(Failure::new(ErrorCode::TooLarge, "the description is too large"));
        }
        let (details, file) = rest.split_at_checked(length).ok_or_else(cut)?;
        Ok(Self {
            details: serde_json::from_slice(details).map_err(|error| Failure::invalid(error.to_string()))?,
            file: file.to_vec(),
        })
    }
}

async fn body(request: Request, app: &Arc<App>) -> Result<Bytes> {
    Bytes::from_request(request, app)
        .await
        .map_err(|_| Failure::new(ErrorCode::TooLarge, "the request body is too large or was cut short"))
}

pub struct ClientIp(pub IpAddr);

/// Each proxy appends the address it saw, so only the last `hops` entries can be trusted.
fn client_ip(headers: &HeaderMap, peer: IpAddr, hops: usize) -> IpAddr {
    let Some(index) = hops.checked_sub(1) else { return peer };
    let forwarded = headers
        .get_all("x-forwarded-for")
        .iter()
        .filter_map(|value| value.to_str().ok());
    let chain: Vec<&str> = forwarded.flat_map(|value| value.split(',')).map(str::trim).collect();
    chain.iter().rev().nth(index).and_then(|ip| ip.parse().ok()).unwrap_or(peer)
}

impl FromRequestParts<Arc<App>> for ClientIp {
    type Rejection = Failure;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self> {
        let peer = parts
            .extensions
            .get::<ConnectInfo<SocketAddr>>()
            .expect("served with connect info")
            .0;
        Ok(Self(client_ip(&parts.headers, peer.ip(), app.config.proxy_hops)))
    }
}

/// The signed-in user. A handler that takes this cannot be called without a valid access token.
#[derive(Clone, Debug)]
pub struct User {
    pub id: Uuid,
    pub session: Uuid,
    pub name: String,
    pub guest: bool,
    pub moderator: bool,
}

impl User {
    pub fn person(&self) -> Person {
        Person {
            id: self.id,
            name: self.name.clone(),
        }
    }
}

impl FromRequestParts<Arc<App>> for User {
    type Rejection = Failure;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self> {
        let token = parts
            .headers
            .get(header::AUTHORIZATION)
            .and_then(|value| value.to_str().ok()?.strip_prefix("Bearer "))
            .ok_or_else(|| Failure::new(ErrorCode::NotSignedIn, "sign in first"))?;
        auth::identify(&app.db, token).await
    }
}

/// Like `User`, for endpoints that work with and without an account. A bad token still fails.
pub struct MaybeUser(pub Option<User>);

impl FromRequestParts<Arc<App>> for MaybeUser {
    type Rejection = Failure;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self> {
        if !parts.headers.contains_key(header::AUTHORIZATION) {
            return Ok(Self(None));
        }
        User::from_request_parts(parts, app).await.map(|user| Self(Some(user)))
    }
}

pub struct Moderator(pub User);

impl FromRequestParts<Arc<App>> for Moderator {
    type Rejection = Failure;

    async fn from_request_parts(parts: &mut Parts, app: &Arc<App>) -> Result<Self> {
        let user = User::from_request_parts(parts, app).await?;
        if user.moderator {
            Ok(Self(user))
        } else {
            Err(Failure::new(ErrorCode::Forbidden, "only for moderators"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_client_cannot_forge_its_address() {
        let peer: IpAddr = "10.0.0.1".parse().unwrap();
        let mut headers = HeaderMap::new();
        headers.insert("x-forwarded-for", "6.6.6.6, 1.2.3.4".parse().unwrap());
        assert_eq!(client_ip(&headers, peer, 0), peer);
        assert_eq!(client_ip(&headers, peer, 1).to_string(), "1.2.3.4");
        headers.append("x-forwarded-for", "172.16.0.9".parse().unwrap());
        assert_eq!(client_ip(&headers, peer, 2).to_string(), "1.2.3.4");
        assert_eq!(client_ip(&HeaderMap::new(), peer, 1), peer);
    }
}
