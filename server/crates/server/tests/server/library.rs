use crate::common::Server;
use protocol::api::{ApiError, CloudSave, Session, SharedMap};
use protocol::messages::ErrorCode;
use reqwest::{Method, Response, StatusCode};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

fn upload(mut details: Value, file: &[u8]) -> Vec<u8> {
    if details["sha256"].is_null() {
        details["sha256"] = server::limits::hex(&Sha256::digest(file)).into();
    }
    let details = details.to_string();
    [&(details.len() as u32).to_le_bytes(), details.as_bytes(), file].concat()
}

async fn call(server: &Server, session: &Session, method: Method, path: &str, body: Vec<u8>) -> Response {
    server
        .http
        .request(method, server.at(path))
        .bearer_auth(&session.token)
        .body(body)
        .send()
        .await
        .unwrap()
}

async fn code(response: Response) -> ErrorCode {
    response.json::<ApiError>().await.unwrap().code
}

#[tokio::test]
async fn saves_come_back_intact_and_only_to_their_owner() {
    let server = Server::start().await;
    let (owner, other) = (server.guest().await, server.guest().await);
    let put = async |slot: &str, body| call(&server, &owner, Method::PUT, &format!("/api/me/saves/{slot}"), body).await;
    let details = json!({ "details": { "name": "Before the siege", "day": 12 } });
    assert_eq!(
        put("slot-1", upload(details.clone(), b"first")).await.status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(
        put("slot-1", upload(details.clone(), b"second")).await.status(),
        StatusCode::NO_CONTENT
    );
    let saves: Vec<CloudSave> = loadtest::get(&server.http, &server.at("/api/me/saves"), &owner.token)
        .await
        .unwrap();
    assert_eq!((saves.len(), saves[0].bytes, &saves[0].details["day"]), (1, 6, &json!(12)));
    let get = async |who| call(&server, who, Method::GET, "/api/me/saves/slot-1", vec![]).await;
    assert_eq!(get(&owner).await.bytes().await.unwrap().as_ref(), b"second");
    assert_eq!(get(&other).await.status(), StatusCode::NOT_FOUND);

    let damaged = upload(json!({ "sha256": "00", "details": {} }), b"x");
    assert_eq!(code(put("slot-2", damaged).await).await, ErrorCode::Damaged);
    assert_eq!(
        code(put("../x", upload(details.clone(), b"x")).await).await,
        ErrorCode::NotFound
    );
    assert_eq!(
        code(put("Slot_1", upload(details.clone(), b"x")).await).await,
        ErrorCode::InvalidRequest
    );
    assert_eq!(
        code(put("slot-2", vec![255, 255, 255, 255, 0]).await).await,
        ErrorCode::TooLarge
    );
    assert_eq!(code(put("slot-2", vec![9]).await).await, ErrorCode::InvalidRequest);
    let huge = upload(details.clone(), &vec![7; server::library::MAX_SAVE + 1]);
    assert_eq!(code(put("slot-2", huge).await).await, ErrorCode::TooLarge);
    for i in 2..=20 {
        assert_eq!(
            put(&format!("slot-{i}"), upload(details.clone(), b"x")).await.status(),
            StatusCode::NO_CONTENT
        );
    }
    assert_eq!(
        code(put("slot-21", upload(details, b"x")).await).await,
        ErrorCode::LimitReached
    );

    assert_eq!(
        call(&server, &owner, Method::DELETE, "/api/me/saves/slot-1", vec![])
            .await
            .status(),
        StatusCode::NO_CONTENT
    );
    assert_eq!(get(&owner).await.status(), StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn maps_are_shared_by_accounts() {
    let server = Server::start().await;
    let (author, guest) = (server.account("Author").await, server.guest().await);
    let details = |public| json!({ "name": "Wadi 100%", "description": "Two wells.", "size": 128, "public": public });
    let create = async |who, public| call(&server, who, Method::POST, "/api/maps", upload(details(public), b"map")).await;
    assert_eq!(code(create(&guest, true).await).await, ErrorCode::Forbidden);
    let id: uuid::Uuid = create(&author, false).await.json().await.unwrap();
    let path = format!("/api/maps/{id}");
    let search = async |query: &str| -> Vec<SharedMap> {
        loadtest::get(&server.http, &server.at(&format!("/api/maps?{query}")), &guest.token)
            .await
            .unwrap()
    };
    assert!(search("").await.is_empty());
    assert_eq!(
        call(&server, &guest, Method::GET, &path, vec![]).await.status(),
        StatusCode::NOT_FOUND
    );
    let publish = async |who: &Session| {
        call(&server, who, Method::PATCH, &path, br#"{"public":true}"#.to_vec())
            .await
            .status()
    };
    assert_eq!(publish(&author).await, StatusCode::NO_CONTENT);
    assert_eq!(
        call(&server, &guest, Method::GET, &path, vec![])
            .await
            .bytes()
            .await
            .unwrap()
            .as_ref(),
        b"map"
    );
    let found = search("search=wadi%20100%25").await;
    assert_eq!((found[0].downloads, found[0].author.as_str()), (1, "Author"));
    assert!(search("search=_").await.is_empty(), "search text is not a pattern");
    assert_eq!(
        call(&server, &guest, Method::DELETE, &path, vec![]).await.status(),
        StatusCode::NOT_FOUND
    );
    assert_eq!(
        call(&server, &author, Method::DELETE, &path, vec![]).await.status(),
        StatusCode::NO_CONTENT
    );
}
