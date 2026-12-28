#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use tauri::{
    Manager, Url, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};
use tend_window::phone::{KIND, LINK_BOUND, Opened, phone};

const PAIRING: &str = "tend://pair?relay=ws%3A%2F%2F127.0.0.1%3A8787&route=abc&code=ABCD2345&seal=xyz";
const ANOTHER: &str = "tend://pair?relay=wss%3A%2F%2Frelay.example&route=def&code=EFGH6723&seal=uvw";

fn url(text: &str) -> Url {
    text.parse().expect("a well-formed link")
}

#[test]
fn a_tend_link_is_kept_and_taken_once() {
    let opened = Opened::default();
    assert_eq!(opened.take(), None);
    opened.keep(vec![url(PAIRING)]);
    assert_eq!(opened.take().as_deref(), Some(PAIRING));
    assert_eq!(opened.take(), None);
}

#[test]
fn a_link_that_arrives_while_one_waits_replaces_it() {
    let opened = Opened::default();
    opened.keep(vec![url(PAIRING)]);
    opened.keep(vec![url(ANOTHER)]);
    assert_eq!(opened.take().as_deref(), Some(ANOTHER));
    assert_eq!(opened.take(), None);
    opened.keep(vec![url(PAIRING), url(ANOTHER)]);
    assert_eq!(opened.take().as_deref(), Some(ANOTHER));
}

#[test]
fn a_link_of_another_scheme_is_not_kept_and_leaves_the_waiting_one() {
    let opened = Opened::default();
    for other in ["tendy://pair?code=ABCD2345", "https://example.com/pair", "file:///etc/hosts", "TENDX://pair"] {
        opened.keep(vec![url(other)]);
        assert_eq!(opened.take(), None, "{other}");
    }
    opened.keep(vec![url(PAIRING)]);
    opened.keep(vec![url("https://example.com/"), url("tendy://other")]);
    assert_eq!(opened.take().as_deref(), Some(PAIRING));
    opened.keep(vec![url("Tend://pair?code=UPPER234")]);
    assert_eq!(opened.take().as_deref(), Some("tend://pair?code=UPPER234"));
}

#[test]
fn a_link_longer_than_4096_bytes_is_not_kept_and_leaves_the_waiting_one() {
    let opened = Opened::default();
    let at_most = format!("tend://pair?code={}", "A".repeat(4096 - "tend://pair?code=".len()));
    assert_eq!(at_most.len(), LINK_BOUND);
    opened.keep(vec![url(&at_most)]);
    assert_eq!(opened.take().as_deref(), Some(at_most.as_str()));
    opened.keep(vec![url(PAIRING)]);
    opened.keep(vec![url(&format!("{at_most}A"))]);
    assert_eq!(opened.take().as_deref(), Some(PAIRING));
}

fn asked(app:&tauri::App<MockRuntime>, cmd: &str) -> serde_json::Value {
    let page = app.get_webview_window("main").expect("the page's window");
    let request = InvokeRequest {
        cmd: cmd.into(),
        callback: CallbackFn(0),
        error: CallbackFn(1),
        url: url("tauri://localhost"),
        body: InvokeBody::default(),
        headers: Default::default(),
        invoke_key: INVOKE_KEY.to_owned(),
    };
    get_ipc_response(&page, request).expect("the shell answers").deserialize().expect("the answer is JSON")
}

fn phone_app() -> tauri::App<MockRuntime> {
    let app = phone(mock_builder()).build(mock_context(noop_assets())).expect("the phone app builds");
    WebviewWindowBuilder::new(&app, "main", Default::default()).build().expect("the page's window opens");
    app
}

#[test]
fn the_phone_app_says_it_is_the_phone() {
    assert_eq!(KIND, "phone");
    assert_eq!(asked(&phone_app(), "shell_kind"), serde_json::json!("phone"));
}

#[test]
fn the_page_is_handed_the_link_the_app_was_opened_with_once() {
    let app = phone_app();
    assert_eq!(asked(&app, "opened_link"), serde_json::Value::Null);
    app.state::<Opened>().keep(vec![url(PAIRING)]);
    assert_eq!(asked(&app, "opened_link"), serde_json::json!(PAIRING));
    assert_eq!(asked(&app, "opened_link"), serde_json::Value::Null);
}

#[test]
fn the_phone_accepts_only_the_surface_operations_it_offers() {
    use tend_window::phone::SurfaceRequest;
    for request in [r#"{"kind":"read"}"#, r#"{"kind":"piece","id":"share","index":0,"offset":0,"length":42}"#, r#"{"kind":"pin","id":"t-moss","name":"Moss"}"#, r#"{"kind":"ack","id":"share"}"#, r#"{"kind":"push","on":true}"#, r#"{"kind":"bubble","on":false}"#, r#"{"kind":"nearby"}"#, r#"{"kind":"stopNearby"}"#, r#"{"kind":"clear"}"#, r#"{"kind":"talked","id":"talk"}"#, r#"{"kind":"assistant"}"#, r#"{"kind":"errand","errand":{"kind":"link","url":"https://example.com/"}}"#, r#"{"kind":"errand","errand":{"kind":"app","name":"Maps"}}"#, r#"{"kind":"errand","errand":{"kind":"message","to":null,"text":"On my way"}}"#, r#"{"kind":"errand","errand":{"kind":"alarm","hour":7,"minute":30,"label":"Up"}}"#, r#"{"kind":"errand","errand":{"kind":"timer","seconds":600,"label":""}}"#] {
        let read = serde_json::from_str::<SurfaceRequest>(request).expect("an offered action");
        assert_eq!(serde_json::to_value(read).expect("a request"), serde_json::from_str::<serde_json::Value>(request).expect("fixture"));
    }
    for request in [r#"{"kind":"piece","id":"share","index":0,"offset":-1,"length":42}"#, r#"{"kind":"piece","path":"/tmp"}"#, r#"{"kind":"share","text":"go"}"#, r#"{"kind":"pin","name":"Moss"}"#, r#"{"kind":"push","on":true,"token":"someone"}"#, r#"{"kind":"stop_nearby"}"#, r#"{"kind":"Nearby"}"#, r#"{"kind":"errand","errand":{"kind":"shell","run":"id"}}"#, r#"{"kind":"errand","errand":{"kind":"link","url":"https://example.com/","package":"other"}}"#, r#"{"kind":"errand","errand":{"kind":"alarm","hour":-1,"minute":0,"label":""}}"#] {
        assert!(serde_json::from_str::<SurfaceRequest>(request).is_err());
    }
}

#[test]
fn the_phone_opens_only_the_links_the_window_opens_and_says_why_it_refuses_another() {
    use tend_window::{outside::link_refusal, phone::SurfaceRequest};
    let read = |href: &str| serde_json::from_value::<SurfaceRequest>(serde_json::json!({ "kind": "open", "href": href }));
    for href in ["https://example.com/a?b=c#d", "http://localhost:5299/", "mailto:rose@example.com"] {
        assert!(read(href).is_ok(), "{href}");
    }
    for href in ["tend://pair?code=ABCD2345", "intent://scan/#Intent;scheme=zxing;end", "tel:123", "file:///etc/hosts", "https://", "https://a b"] {
        assert_eq!(read(href).err().map(|why| why.to_string()), Some(link_refusal(href)), "{href}");
    }
}

#[test]
fn the_native_launch_targets_never_replace_a_pairing_offer() {
    let opened = Opened::default();
    opened.keep(vec![url(PAIRING), url("tend://pinned"), url("tend://ask?ticket=opaque")]);
    assert_eq!(opened.take().as_deref(), Some(PAIRING));
}

// apps/app/src/phone/surface.test.ts holds the page to the same list.
#[test]
fn the_shell_reads_everything_the_page_asks_of_the_phone() {
    use tend_window::phone::SurfaceRequest;
    let requests: Vec<serde_json::Value> = serde_json::from_str(include_str!("../../../apps/app/src/phone/surface-requests.json")).expect("the list of requests");
    for request in requests {
        let read = serde_json::from_value::<SurfaceRequest>(request.clone()).unwrap_or_else(|why| panic!("{request}: {why}"));
        assert_eq!(serde_json::to_value(read).expect("a request written again"), request);
    }
}
