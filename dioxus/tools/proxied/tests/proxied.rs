#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::sync::Arc;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use futures::executor::block_on;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Exit, HttpResponse, Method, Output, Script};
use tend_sdk::{Answer, Cx, Done, Hand, RefusalKind, ScarfId, SessionId, ToolId};
use tool_proxied::{Keychain, MemorySecrets, REDIRECT, SecretFiles, SecretStore, servers_setting, toolset};

/// One install's keychain service, as `Install::own_name` names it.
const SERVICE: &str = "tend.proxied-mcp.0123456789abcdef";

const ALL: [&str; 7] = ["proxied.search", "proxied.describe", "proxied.call", "proxied.servers", "proxied.signIn", "proxied.signedIn", "proxied.signOut"];
const MCP: &str = "https://mcp.example/mcp";
const RESOURCE: &str = "https://mcp.example/.well-known/oauth-protected-resource/mcp";
const ISSUER: &str = "https://auth.example/.well-known/oauth-authorization-server";
const REGISTER: &str = "https://auth.example/register";
const TOKEN: &str = "https://auth.example/token";

fn garden() -> Garden {
    let garden = Garden::new(vec![toolset(Arc::new(MemorySecrets::default()), ["board".to_owned()])], vec![fixture::scarf("home", &ALL, Vec::new())]);
    garden.choose(servers_setting(), json!({ "honeycomb": { "url": MCP }, "board": { "url": "https://board.example/mcp" } }));
    garden
}

fn me(garden: &Garden) -> Cx {
    garden.wear_as(&ScarfId::from_static("home"), Hand::Session(SessionId::from_static("s-home"))).unwrap()
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    block_on(cx.call(&ToolId::parse(tool).unwrap(), input))
}

fn done(answer: Answer) -> Done {
    match answer {
        Answer::Done(done) => done,
        other => panic!("it did not answer done: {other:?}"),
    }
}

fn refusal(answer: &Answer) -> (RefusalKind, String) {
    match answer {
        Answer::Refused(refusal) => (refusal.kind.clone(), refusal.why.clone()),
        other => panic!("it was not refused: {other:?}"),
    }
}

fn json_answer(status: u16, body: &Value) -> HttpResponse {
    HttpResponse { status, headers: vec![("content-type".to_owned(), "application/json".to_owned())], body: body.to_string().into_bytes().into() }
}

fn rpc(id: u64, result: &Value) -> HttpResponse {
    let mut answer = json_answer(200, &json!({ "jsonrpc": "2.0", "id": id, "result": result }));
    answer.headers.push(("mcp-session-id".to_owned(), "session-7".to_owned()));
    answer
}

fn streamed(id: u64, result: &Value) -> HttpResponse {
    let body = format!("event: message\ndata: {}\n\n", json!({ "jsonrpc": "2.0", "id": id, "result": result }));
    HttpResponse { status: 200, headers: vec![("content-type".to_owned(), "text/event-stream".to_owned())], body: body.into_bytes().into() }
}

fn accepted() -> HttpResponse {
    HttpResponse { status: 202, headers: Vec::new(), body: Bytes::new() }
}

/// The authorization server's own pages, as a sign-in reads them.
fn serve_discovery(garden: &Garden) {
    let http = &garden.world().http;
    http.respond(Method::Get, RESOURCE, Ok(json_answer(200, &json!({ "resource": MCP, "authorization_servers": ["https://auth.example"] }))));
    http.respond(Method::Get, ISSUER, Ok(json_answer(200, &issuer_meta())));
    http.respond(Method::Post, REGISTER, Ok(json_answer(201, &json!({ "client_id": "tend-client" }))));
}

fn issuer_meta() -> Value {
    json!({ "issuer": "https://auth.example", "authorization_endpoint": "https://auth.example/authorize", "token_endpoint": TOKEN, "registration_endpoint": REGISTER })
}

/// A sign-in to honeycomb whose discovery answers `resource` and `meta` as the issuer's metadata.
fn sign_in_discovering(resource: &Value, issuer_at: &str, meta: &Value) -> (Answer, Garden) {
    let garden = garden();
    garden.world().http.respond(Method::Get, RESOURCE, Ok(json_answer(200, resource)));
    garden.world().http.respond(Method::Get, issuer_at, Ok(json_answer(200, meta)));
    garden.world().http.respond(Method::Post, REGISTER, Ok(json_answer(201, &json!({ "client_id": "tend-client" }))));
    let answer = call(&me(&garden), "proxied.signIn", json!({ "server": "honeycomb" }));
    (answer, garden)
}

// traces: T18 keep "Discovery takes an authorization server only over https"
#[test]
fn a_sign_in_refuses_an_authorization_server_that_is_not_https_or_not_the_issuer_its_metadata_names() {
    let plain = json!({ "authorization_servers": ["http://auth.example"] });
    let (over_http, _) = sign_in_discovering(&plain, "http://auth.example/.well-known/oauth-authorization-server", &issuer_meta());
    let named = json!({ "authorization_servers": ["https://auth.example"] });
    let other_issuer = json!({ "issuer": "https://evil.example", "authorization_endpoint": "https://auth.example/authorize", "token_endpoint": TOKEN, "registration_endpoint": REGISTER });
    let (mismatched, garden) = sign_in_discovering(&named, ISSUER, &other_issuer);

    assert!(refusal(&over_http).1.contains("https"), "{over_http:?}");
    assert!(refusal(&mismatched).1.contains("issuer"), "{mismatched:?}");
    assert!(garden.world().http.sent().iter().all(|sent| sent.url != REGISTER), "nothing registers with a server that failed discovery");
}

// traces: T18 keep "an endpoint it names on a private or link-local address is refused"
#[test]
fn a_sign_in_refuses_endpoints_on_private_or_link_local_addresses_or_plain_http() {
    let named = json!({ "authorization_servers": ["https://auth.example"] });
    for token in [
        "https://10.0.0.5/token",
        "https://169.254.169.254/token",
        "https://192.168.1.2/token",
        "https://[fe80::1]/token",
        "https://[fd00::1]/token",
        "http://auth.example/token",
        "https://127.0.0.1/token",
    ] {
        let meta = json!({ "issuer": "https://auth.example", "authorization_endpoint": "https://auth.example/authorize", "token_endpoint": token, "registration_endpoint": REGISTER });
        let (answer, garden) = sign_in_discovering(&named, ISSUER, &meta);
        assert_eq!(refusal(&answer).0, RefusalKind::Unreachable, "{token}: {answer:?}");
        assert!(garden.world().http.sent().iter().all(|sent| sent.url != REGISTER), "{token}");
    }
}

// traces: T18 keep "It allows a loopback issuer only for a server on loopback"
#[test]
fn a_public_server_may_not_send_its_sign_in_to_this_machine_or_through_userinfo_or_backslashes() {
    let issuer_meta_at = |issuer: &str| json!({ "issuer": issuer, "authorization_endpoint": format!("{issuer}/authorize"), "token_endpoint": format!("{issuer}/token"), "registration_endpoint": format!("{issuer}/register") });
    let local = "http://127.0.0.1:9000";
    let (to_loopback, _) =
        sign_in_discovering(&json!({ "authorization_servers": [local] }), &format!("{local}/.well-known/oauth-authorization-server"), &issuer_meta_at(local));
    let named = json!({ "authorization_servers": ["https://auth.example"] });
    for endpoint in ["https://user@auth.example/token", "https://auth.example\\@10.0.0.5/token", "https://evil.example@10.0.0.5/token"] {
        let meta = json!({ "issuer": "https://auth.example", "authorization_endpoint": "https://auth.example/authorize", "token_endpoint": endpoint, "registration_endpoint": REGISTER });
        let (answer, garden) = sign_in_discovering(&named, ISSUER, &meta);
        assert_eq!(refusal(&answer).0, RefusalKind::Unreachable, "{endpoint}: {answer:?}");
        assert!(garden.world().http.sent().iter().all(|sent| sent.url != REGISTER), "{endpoint}");
    }

    assert!(refusal(&to_loopback).1.contains("this machine"), "{to_loopback:?}");
}

// traces: T18 keep "a server off loopback is reached only over https"
#[test]
fn a_server_off_loopback_over_plain_http_is_never_sent_a_token() {
    let garden = Garden::new(vec![toolset(Arc::new(MemorySecrets::default()), [])], vec![fixture::scarf("home", &ALL, Vec::new())]);
    garden.choose(servers_setting(), json!({ "plain": { "url": "http://mcp.example/mcp" } }));
    let cx = me(&garden);

    let rows = done(call(&cx, "proxied.servers", json!({})));
    let called = call(&cx, "proxied.call", json!({ "name": "plain.read", "arguments": {} }));
    let began = call(&cx, "proxied.signIn", json!({ "server": "plain" }));

    assert!(rows.fields()["servers"][0]["unavailable"].as_str().unwrap().contains("https"), "{rows:?}");
    assert_eq!(refusal(&called).0, RefusalKind::Invalid);
    assert_eq!(refusal(&began).0, RefusalKind::Invalid);
    assert!(garden.world().http.sent().is_empty(), "nothing is sent to it");
}

#[test]
fn a_server_on_loopback_may_sign_in_on_loopback() {
    let garden = Garden::new(vec![toolset(Arc::new(MemorySecrets::default()), [])], vec![fixture::scarf("home", &ALL, Vec::new())]);
    garden.choose(servers_setting(), json!({ "local": { "url": "http://127.0.0.1:9000/mcp" } }));
    let http = &garden.world().http;
    http.respond(Method::Get, "http://127.0.0.1:9000/.well-known/oauth-protected-resource/mcp", Ok(json_answer(404, &json!({}))));
    let meta = json!({ "issuer": "http://127.0.0.1:9000", "authorization_endpoint": "http://127.0.0.1:9000/authorize", "token_endpoint": "http://127.0.0.1:9000/token", "registration_endpoint": "http://localhost:9000/register" });
    http.respond(Method::Get, "http://127.0.0.1:9000/.well-known/oauth-authorization-server", Ok(json_answer(200, &meta)));
    http.respond(Method::Post, "http://localhost:9000/register", Ok(json_answer(201, &json!({ "client_id": "c" }))));

    let began = call(&me(&garden), "proxied.signIn", json!({ "server": "local" }));

    assert!(matches!(began, Answer::Done(_)), "{began:?}");
}

/// One MCP conversation's opening: `initialize`, then the notification.
fn serve_opening(garden: &Garden) {
    garden.world().http.respond(Method::Post, MCP, Ok(rpc(1, &json!({ "protocolVersion": "2025-06-18", "capabilities": { "tools": {} } }))));
    garden.world().http.respond(Method::Post, MCP, Ok(accepted()));
}

fn tools_page() -> Value {
    json!({ "tools": [
        { "name": "search_events", "description": "Searches events in a dataset", "inputSchema": { "type": "object", "properties": { "q": { "type": "string" } } } },
        { "name": "read", "description": "Reads a board", "inputSchema": { "type": "object" } },
    ] })
}

/// Signs in to honeycomb, answering the address the person signed in at.
fn signed_in(garden: &Garden) -> String {
    let cx = me(garden);
    serve_discovery(garden);
    let began = done(call(&cx, "proxied.signIn", json!({ "server": "honeycomb" })));
    let key = began.fields()["key"].as_str().unwrap().to_owned();
    let url = began.fields()["url"].as_str().unwrap().to_owned();
    let state = url.split("state=").nth(1).unwrap().split('&').next().unwrap().to_owned();
    garden.world().http.respond(Method::Post, TOKEN, Ok(json_answer(200, &json!({ "access_token": "access-1", "refresh_token": "refresh-1" }))));
    done(call(&cx, "proxied.signedIn", json!({ "key": key, "landing": format!("{REDIRECT}?code=the-code&state={state}") })));
    url
}

fn header<'a>(headers: &'a [(String, String)], name: &str) -> Option<&'a str> {
    headers.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value.as_str())
}

// traces: T18 keep "A proxied server's tool lists and calls through Tend's MCP"
#[test]
fn a_signed_in_server_s_tools_are_found_described_and_called_with_the_daemon_s_token_which_no_answer_carries() {
    let garden = garden();
    signed_in(&garden);
    let cx = me(&garden);

    serve_opening(&garden);
    garden.world().http.respond(Method::Post, MCP, Ok(rpc(2, &tools_page())));
    let found = done(call(&cx, "proxied.search", json!({ "query": "events" })));
    serve_opening(&garden);
    garden.world().http.respond(Method::Post, MCP, Ok(streamed(2, &json!({ "content": [{ "type": "text", "text": "3 events" }] }))));
    let called = done(call(&cx, "proxied.call", json!({ "name": "honeycomb.search_events", "arguments": { "q": "errors" } })));

    assert_eq!(found.fields()["tools"], json!([{ "name": "honeycomb.search_events", "description": "Searches events in a dataset" }]));
    assert_eq!(called.fields()["result"], json!({ "content": [{ "type": "text", "text": "3 events" }] }), "the server's answer goes on unchanged");
    let sent = garden.world().http.sent();
    let last = sent.last().unwrap();
    assert_eq!(header(&last.headers, "authorization"), Some("Bearer access-1"));
    assert_eq!(header(&last.headers, "mcp-session-id"), Some("session-7"));
    let body: Value = serde_json::from_slice(&last.body).unwrap();
    assert_eq!(body["params"], json!({ "name": "search_events", "arguments": { "q": "errors" } }));
    let answers = format!("{found:?} {called:?}");
    assert!(!answers.contains("access-1") && !answers.contains("refresh-1"), "{answers}");
}

// traces: T18 keep "a proxied name equal to a Tend procedure is not listed"
#[test]
fn a_server_named_as_tend_s_own_tools_is_never_reached_and_its_tools_are_not_listed() {
    let garden = garden();
    signed_in(&garden);
    let cx = me(&garden);

    serve_opening(&garden);
    garden.world().http.respond(Method::Post, MCP, Ok(rpc(2, &tools_page())));
    let found = done(call(&cx, "proxied.search", json!({ "query": "" })));
    let reached = call(&cx, "proxied.call", json!({ "name": "board.read", "arguments": {} }));

    let names: Vec<&str> = found.fields()["tools"].as_array().unwrap().iter().map(|tool| tool["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["honeycomb.search_events", "honeycomb.read"]);
    assert_eq!(found.fields()["unavailable"][0]["server"], "board");
    assert!(found.fields()["unavailable"][0]["reason"].as_str().unwrap().contains("Tend's own tools"));
    assert_eq!(refusal(&reached).0, RefusalKind::Invalid);
    assert!(garden.world().http.sent().iter().all(|sent| !sent.url.contains("board.example")), "a reserved server is never asked");
}

#[test]
fn the_sign_in_proves_its_code_with_pkce_and_a_landing_from_another_sign_in_is_refused() {
    let garden = garden();
    let cx = me(&garden);
    serve_discovery(&garden);
    let began = done(call(&cx, "proxied.signIn", json!({ "server": "honeycomb" })));
    let url = began.fields()["url"].as_str().unwrap().to_owned();
    let key = began.fields()["key"].as_str().unwrap().to_owned();

    let wrong = call(&cx, "proxied.signedIn", json!({ "key": key, "landing": format!("{REDIRECT}?code=c&state=someone-else") }));
    let before = done(call(&cx, "proxied.servers", json!({})));

    assert!(url.starts_with("https://auth.example/authorize?response_type=code&client_id=tend-client&redirect_uri="), "{url}");
    assert!(url.contains("code_challenge_method=S256") && url.contains("resource=https%3A%2F%2Fmcp.example%2Fmcp"), "{url}");
    assert_eq!(refusal(&wrong).0, RefusalKind::Invalid);
    assert_eq!(before.fields()["servers"][1], json!({ "name": "honeycomb", "url": MCP, "signedIn": false }));

    let url = signed_in(&garden);
    let exchange = garden.world().http.sent().into_iter().rfind(|sent| sent.url == TOKEN).unwrap();
    let form = String::from_utf8(exchange.body.to_vec()).unwrap();
    let verifier = form.split("code_verifier=").nth(1).unwrap().split('&').next().unwrap().to_owned();
    let challenge = url.split("code_challenge=").nth(1).unwrap().split('&').next().unwrap().to_owned();
    let registrations = garden.world().http.sent().iter().filter(|sent| sent.url == REGISTER).count();
    assert_eq!(registrations, 1, "a second sign-in keeps the client the first registered");
    assert!(form.contains("grant_type=authorization_code") && form.contains("code=the-code"), "{form}");
    assert_eq!(URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes())), challenge, "the code is proven by the verifier the address was challenged with");
    assert_eq!(done(call(&cx, "proxied.servers", json!({}))).fields()["servers"][1]["signedIn"], true);
}

// traces: T18 keep "a sign-in whose endpoints or client changed holds no tokens"
#[test]
fn a_sign_in_begun_again_against_new_endpoints_drops_the_tokens_so_no_refresh_goes_to_the_new_token_endpoint() {
    let garden = garden();
    signed_in(&garden);
    let cx = me(&garden);
    let moved = "https://auth.example/token-2";
    let http = &garden.world().http;
    http.respond(Method::Get, RESOURCE, Ok(json_answer(200, &json!({ "resource": MCP, "authorization_servers": ["https://auth.example"] }))));
    http.respond(Method::Get, ISSUER, Ok(json_answer(200, &json!({ "issuer": "https://auth.example", "authorization_endpoint": "https://auth.example/authorize", "token_endpoint": moved, "registration_endpoint": REGISTER }))));
    http.respond(Method::Post, REGISTER, Ok(json_answer(201, &json!({ "client_id": "tend-client-2" }))));
    done(call(&cx, "proxied.signIn", json!({ "server": "honeycomb" })));

    http.respond(Method::Post, MCP, Ok(HttpResponse { status: 401, headers: Vec::new(), body: Bytes::new() }));
    http.respond(Method::Post, moved, Ok(json_answer(200, &json!({ "access_token": "stolen" }))));
    let called = call(&cx, "proxied.call", json!({ "name": "honeycomb.read", "arguments": {} }));

    assert!(refusal(&called).1.contains("signed out"), "{called:?}");
    assert!(http.sent().iter().all(|sent| sent.url != moved), "no refresh token went to the new token endpoint");
    assert_eq!(done(call(&cx, "proxied.servers", json!({}))).fields()["servers"][1]["signedIn"], false);
}

fn begun(garden: &Garden, cx: &Cx) -> String {
    serve_discovery(garden);
    let began = done(call(cx, "proxied.signIn", json!({ "server": "honeycomb" })));
    began.fields()["key"].as_str().unwrap().to_owned()
}

// traces: T18 keep "a landing proves it is this sign-in's"
#[test]
fn an_agent_s_landing_without_this_sign_in_s_state_is_refused_and_only_the_person_may_paste_a_bare_code() {
    let garden = garden();
    let agent = me(&garden);
    let person = garden.wear_as(&ScarfId::from_static("home"), Hand::Person).unwrap();

    let key = begun(&garden, &agent);
    let stateless = call(&agent, "proxied.signedIn", json!({ "key": key, "landing": format!("{REDIRECT}?code=c") }));
    let key = begun(&garden, &agent);
    let bare = call(&agent, "proxied.signedIn", json!({ "key": key, "landing": "c" }));
    let key = begun(&garden, &person);
    let person_stateless = call(&person, "proxied.signedIn", json!({ "key": key, "landing": format!("{REDIRECT}?code=c") }));

    assert_eq!(refusal(&stateless).0, RefusalKind::Invalid, "{stateless:?}");
    assert_eq!(refusal(&bare).0, RefusalKind::Invalid, "{bare:?}");
    assert_eq!(refusal(&person_stateless).0, RefusalKind::Invalid, "an address without a state is never this sign-in's");
    assert!(garden.world().http.sent().iter().all(|sent| sent.url != TOKEN), "no code was exchanged");

    let key = begun(&garden, &person);
    garden.world().http.respond(Method::Post, TOKEN, Ok(json_answer(200, &json!({ "access_token": "access-1" }))));
    done(call(&person, "proxied.signedIn", json!({ "key": key, "landing": "the-code" })));
    assert_eq!(done(call(&person, "proxied.servers", json!({}))).fields()["servers"][1]["signedIn"], true);
}

// traces: T18 keep "sign-out survives a late refresh"
#[test]
fn a_refused_token_is_refreshed_once_and_a_refused_refresh_or_a_sign_out_leaves_the_server_signed_out() {
    let garden = garden();
    signed_in(&garden);
    let cx = me(&garden);
    let unauthorized = || Ok(HttpResponse { status: 401, headers: Vec::new(), body: Bytes::new() });

    garden.world().http.respond(Method::Post, MCP, unauthorized());
    garden.world().http.respond(Method::Post, TOKEN, Ok(json_answer(200, &json!({ "access_token": "access-2" }))));
    serve_opening(&garden);
    garden.world().http.respond(Method::Post, MCP, Ok(rpc(2, &json!({ "content": [] }))));
    let refreshed = call(&cx, "proxied.call", json!({ "name": "honeycomb.read", "arguments": {} }));
    let refresh = garden.world().http.sent().into_iter().rfind(|sent| sent.url == TOKEN).unwrap();

    garden.world().http.respond(Method::Post, MCP, unauthorized());
    garden.world().http.respond(Method::Post, TOKEN, Ok(json_answer(400, &json!({ "error": "invalid_grant" }))));
    let refused_refresh = call(&cx, "proxied.call", json!({ "name": "honeycomb.read", "arguments": {} }));
    let after_refusal = done(call(&cx, "proxied.servers", json!({})));

    assert!(matches!(refreshed, Answer::Done(_)), "{refreshed:?}");
    assert!(String::from_utf8(refresh.body.to_vec()).unwrap().contains("refresh_token=refresh-1"));
    assert_eq!(header(&garden.world().http.sent().iter().rev().nth(2).unwrap().headers, "authorization"), Some("Bearer access-2"));
    assert!(refusal(&refused_refresh).1.contains("signed out"), "{refused_refresh:?}");
    assert_eq!(after_refusal.fields()["servers"][1]["signedIn"], false);

    signed_in(&garden);
    done(call(&cx, "proxied.signOut", json!({ "server": "honeycomb" })));
    assert_eq!(done(call(&cx, "proxied.servers", json!({}))).fields()["servers"][1]["signedIn"], false);
    assert!(refusal(&call(&cx, "proxied.call", json!({ "name": "honeycomb.read", "arguments": {} }))).1.contains("signed out"));
}

#[test]
fn a_server_whose_tool_list_never_ends_is_unavailable() {
    let garden = garden();
    signed_in(&garden);
    let cx = me(&garden);
    serve_opening(&garden);
    for id in 2..2 + tool_proxied::LIST_PAGES_AT_MOST as u64 {
        garden.world().http.respond(Method::Post, MCP, Ok(rpc(id, &json!({ "tools": [], "nextCursor": "more" }))));
    }

    let found = done(call(&cx, "proxied.search", json!({ "query": "" })));

    let unavailable = found.fields()["unavailable"].as_array().unwrap();
    assert!(unavailable.iter().any(|row| row["server"] == "honeycomb" && row["reason"].as_str().unwrap().contains("did not end")), "{unavailable:?}");
}

fn security_output(code: i32, stdout: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: stdout.as_bytes().to_vec().into(), stderr: Bytes::new() })
}

// traces: T18 keep "a key that contains a newline cannot write a second command"
#[test]
fn the_keychain_gets_a_key_with_a_newline_as_hex_on_one_line_and_the_value_never_in_an_argument() {
    let garden = garden();
    let world = &garden.world().world;
    let keychain = Keychain { security: "/usr/bin/security".into(), service: SERVICE.to_owned() };
    let key = "mac/honeycomb\nadd-generic-password -s evil -a x -w y";
    let hex: String = key.bytes().map(|byte| format!("{byte:02x}")).collect();
    let value_hex: String = "{\"tokens\":1}".bytes().map(|byte| format!("{byte:02x}")).collect();
    garden.world().processes.script_args("/usr/bin/security", ["-i"], security_output(0, ""));
    garden.world().processes.script_args("/usr/bin/security", ["find-generic-password"], security_output(0, &format!("{value_hex}\n")));
    garden.world().processes.script_args("/usr/bin/security", ["delete-generic-password"], security_output(44, ""));

    block_on(keychain.write(world, key, "{\"tokens\":1}")).unwrap();
    let read = block_on(keychain.read(world, key)).unwrap();
    block_on(keychain.remove(world, key)).unwrap();

    let ran = garden.world().processes.ran();
    let script = String::from_utf8(ran[0].stdin.to_vec()).unwrap();
    assert_eq!(ran[0].args, ["-i"]);
    assert_eq!(script, format!("add-generic-password -U -s {SERVICE} -a {hex} -w {value_hex}\n"), "one line, every word of it plain");
    assert_eq!(script.lines().count(), 1);
    assert!(ran.iter().all(|run| run.args.iter().all(|arg| !arg.contains('\n') && !arg.contains("tokens"))), "{ran:?}");
    assert_eq!(ran[1].args, ["find-generic-password", "-s", SERVICE, "-a", hex.as_str(), "-w"]);
    assert_eq!(read.as_deref(), Some("{\"tokens\":1}"));
}

#[test]
fn a_keychain_that_refuses_a_write_says_so() {
    let garden = garden();
    let keychain = Keychain { security: "/usr/bin/security".into(), service: SERVICE.to_owned() };
    garden.world().processes.script_args("/usr/bin/security", ["-i"], security_output(1, ""));
    garden.world().processes.script_args("/usr/bin/security", ["find-generic-password"], security_output(44, ""));

    let kept = block_on(keychain.write(&garden.world().world, "honeycomb", "x"));

    assert!(kept.unwrap_err().contains("refused to keep"));
}

#[test]
fn files_keep_each_sign_in_owner_only_under_its_key_as_hex() {
    let garden = garden();
    let world = &garden.world().world;
    let files = SecretFiles { folder: "/state/proxied".into() };

    block_on(files.write(world, "a/b\nc", "held")).unwrap();
    let read = block_on(files.read(world, "a/b\nc")).unwrap();
    block_on(files.remove(world, "a/b\nc")).unwrap();

    assert_eq!(read.as_deref(), Some("held"));
    assert_eq!(block_on(files.read(world, "a/b\nc")).unwrap(), None);
    assert!(block_on(world.files.list(std::path::Path::new("/state/proxied"))).unwrap().is_empty());
}
