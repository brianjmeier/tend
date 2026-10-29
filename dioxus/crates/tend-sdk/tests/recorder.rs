#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::Path;

use tend_sdk::testing::{FakeWorld, Fixture, FixtureFault, Recorder};
use tend_sdk::world::{Bytes, Clock, Files, Http, HttpRequest, HttpResponse, Method};

const URL: &str = "https://api.example.test/graphql";
const SAVED: &str = "/fixtures/viewer.json";

fn query() -> HttpRequest {
    HttpRequest {
        method: Method::Post,
        url: URL.to_owned(),
        headers: vec![("authorization".to_owned(), "bearer secret-token".to_owned())],
        body: Bytes::from_static(br#"{"query":"{ viewer { login } }"}"#),
    }
}

fn answer() -> HttpResponse {
    HttpResponse {
        status: 200,
        headers: vec![("x-ratelimit-remaining".to_owned(), "4999".to_owned()), ("set-cookie".to_owned(), "session=abc".to_owned())],
        body: Bytes::from_static(br#"{"data":{"viewer":{"login":"brian"}}}"#),
    }
}

/// A run against a service, through a recorder, saved as a fixture; the saved bytes.
async fn recorded(service: &FakeWorld) -> Bytes {
    service.http.respond(Method::Post, URL, Ok(answer()));
    let recorder = Recorder::new(service.http.clone(), "graphql", "2026-03-10");
    recorder.send(query()).await.unwrap();
    recorder.write(service.files.as_ref(), Path::new(SAVED), service.clock.wall()).await.unwrap();
    service.files.read(Path::new(SAVED)).await.unwrap()
}

#[tokio::test]
async fn a_saved_fixture_carries_the_apis_version_and_the_date_it_was_recorded() {
    let service = FakeWorld::new();

    let fixture = Fixture::parse(&recorded(&service).await).unwrap();

    assert_eq!((fixture.api.as_str(), fixture.version.as_str(), fixture.recorded), ("graphql", "2026-03-10", FakeWorld::START));
}

#[tokio::test]
async fn a_replayed_fixture_answers_what_the_service_answered() {
    let fixture = Fixture::parse(&recorded(&FakeWorld::new()).await).unwrap();
    let replay = FakeWorld::new();

    fixture.replay(&replay.http);
    let replayed = replay.http.send(query()).await.unwrap();

    assert_eq!(replayed.status, 200);
    assert_eq!(replayed.body, answer().body);
    assert_eq!(replayed.headers, vec![("x-ratelimit-remaining".to_owned(), "4999".to_owned())]);
}

#[tokio::test]
async fn a_fixture_edited_by_hand_fails_to_load() {
    let saved = recorded(&FakeWorld::new()).await;
    let edited = String::from_utf8(saved.to_vec()).unwrap().replace("brian", "someone");

    assert!(matches!(Fixture::parse(edited.as_bytes()), Err(FixtureFault::Edited { .. })));
}

#[tokio::test]
async fn a_fixture_never_keeps_the_credentials_or_cookies_a_run_carried() {
    let saved = String::from_utf8(recorded(&FakeWorld::new()).await.to_vec()).unwrap();

    assert!(!saved.contains("secret-token"));
    assert!(!saved.contains("session=abc"));
}

#[test]
fn bytes_that_are_not_a_fixture_are_refused_as_malformed() {
    assert!(matches!(Fixture::parse(b"{\"api\": 1}"), Err(FixtureFault::Malformed(_))));
}
