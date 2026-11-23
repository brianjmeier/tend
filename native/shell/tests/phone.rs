#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use tauri::{
    Manager, Url, WebviewWindowBuilder,
    ipc::{CallbackFn, InvokeBody},
    test::{INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets},
    webview::InvokeRequest,
};
use tend_gardens::phone::{KIND, LINK_BOUND, Opened, phone};

const PAIRING: &str = "tend-gardens://pair?relay=ws%3A%2F%2F127.0.0.1%3A8787&route=abc&code=ABCD2345&seal=xyz";
const ANOTHER: &str = "tend-gardens://pair?relay=wss%3A%2F%2Frelay.example&route=def&code=EFGH6723&seal=uvw";

fn url(text: &str) -> Url {
    text.parse().expect("a well-formed link")
}

#[test]
fn a_tend_gardens_link_is_kept_and_taken_once() {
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
    for other in ["tend://pair?code=ABCD2345", "https://example.com/pair", "file:///etc/hosts", "TEND-GARDENS-X://pair"] {
        opened.keep(vec![url(other)]);
        assert_eq!(opened.take(), None, "{other}");
    }
    opened.keep(vec![url(PAIRING)]);
    opened.keep(vec![url("https://example.com/"), url("tend://other")]);
    assert_eq!(opened.take().as_deref(), Some(PAIRING));
    opened.keep(vec![url("Tend-Gardens://pair?code=UPPER234")]);
    assert_eq!(opened.take().as_deref(), Some("tend-gardens://pair?code=UPPER234"));
}

#[test]
fn a_link_longer_than_4096_bytes_is_not_kept_and_leaves_the_waiting_one() {
    let opened = Opened::default();
    let at_most = format!("tend-gardens://pair?code={}", "A".repeat(4096 - "tend-gardens://pair?code=".len()));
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
