//! The daemon's one client of a proxied MCP server: OAuth sign-in (discovery, registration, PKCE,
//! the code's exchange and refresh) and the MCP calls themselves over Streamable HTTP, all over
//! `World::http`. Calls connect afresh each time.
//! shortcut: one connection per call; keep a client per server once calls are frequent enough to
//! measure the setup.

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::net::{Ipv4Addr, Ipv6Addr};

use reqwest::Url;
use tend_sdk::world::{HttpRequest, HttpResponse, Method, World};

/// Where a proxied sign-in lands: nothing listens there, so the person pastes the address the
/// browser shows.
pub const REDIRECT: &str = "http://127.0.0.1:7253/tend/proxied-mcp/signed-in";
/// The most pages of tools one server's listing is read for.
pub const LIST_PAGES_AT_MOST: usize = 20;
const PROTOCOL: &str = "2025-06-18";

/// What a machine holds of one server's sign-in, bound to its url.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Held {
    pub url: String,
    #[serde(default)]
    pub client: Option<Registered>,
    #[serde(default)]
    pub tokens: Option<Tokens>,
    #[serde(default)]
    pub endpoints: Option<Endpoints>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Registered {
    pub client_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    pub access: String,
    #[serde(default)]
    pub refresh: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Endpoints {
    pub authorize: String,
    pub token: String,
    #[serde(default)]
    pub register: Option<String>,
}

/// One tool a proxied server lists, as it lists it.
#[derive(Debug, Clone, PartialEq)]
pub struct Listed {
    pub name: String,
    pub description: String,
    pub input: Value,
}

/// Why a call to a server did not answer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Fault {
    /// The server refused the access token: refresh, or the sign-in is gone.
    Unauthorized,
    /// It did not answer, or answered what does not read; the words say which.
    Silent(String),
    /// It answered the call with an error of its own.
    Refused(String),
}

fn encode(text: &str) -> String {
    text.bytes()
        .map(|byte| match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'.' | b'_' | b'~' => (byte as char).to_string(),
            other => format!("%{other:02X}"),
        })
        .collect()
}

fn decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut at = 0;
    while at < bytes.len() {
        let pair = bytes.get(at + 1..at + 3).and_then(|pair| std::str::from_utf8(pair).ok()).and_then(|pair| u8::from_str_radix(pair, 16).ok());
        match (bytes[at], pair) {
            (b'%', Some(byte)) => {
                out.push(byte);
                at += 3;
            }
            (b'+', _) => {
                out.push(b' ');
                at += 1;
            }
            (byte, _) => {
                out.push(byte);
                at += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn form(pairs: &[(&str, &str)]) -> String {
    pairs.iter().map(|(name, value)| format!("{}={}", encode(name), encode(value))).collect::<Vec<_>>().join("&")
}

/// The value of `name` in a url's query.
pub fn query(url: &str, name: &str) -> Option<String> {
    let query = url.split_once('?')?.1.split('#').next()?;
    query.split('&').filter_map(|pair| pair.split_once('=')).find(|(key, _)| decode(key) == name).map(|(_, value)| decode(value))
}

/// A url's `scheme://host` and the path after it, for an http(s) url.
pub fn origin(url: &str) -> Option<(String, String)> {
    let (scheme, rest) = url.split_once("://")?;
    if scheme != "http" && scheme != "https" {
        return None;
    }
    let rest = rest.split(['?', '#']).next()?;
    let (host, path) = rest.split_once('/').map_or((rest, ""), |(host, path)| (host, path));
    (!host.is_empty()).then(|| (format!("{scheme}://{host}"), path.trim_end_matches('/').to_owned()))
}

/// A fresh random token, url-safe.
pub fn random_key(world: &World) -> String {
    let mut bytes = [0u8; 32];
    world.random.fill(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

/// The PKCE challenge of `verifier` (S256).
pub fn challenge(verifier: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()))
}

async fn send(world: &World, method: Method, url: &str, headers: Vec<(String, String)>, body: String) -> Result<HttpResponse, String> {
    world.http.send(HttpRequest { method, url: url.to_owned(), headers, body: body.into_bytes().into() }).await.map_err(|fault| format!("{fault:?}"))
}

fn ok_json(response: &HttpResponse, what: &str) -> Result<Value, String> {
    if !(200..300).contains(&response.status) {
        return Err(format!("{what} answered {}", response.status));
    }
    serde_json::from_slice(&response.body).map_err(|error| format!("{what} answered what does not read: {error}"))
}

fn text(value: &Value, key: &str) -> Option<String> {
    value.get(key).and_then(Value::as_str).map(str::to_owned)
}

/// Where the server's sign-in happens: its protected resource names its authorization server,
/// else the server's own origin is one.
pub async fn discover(world: &World, url: &str) -> Result<Endpoints, String> {
    let (origin, path) = origin(url).ok_or_else(|| format!("{url} is not an http(s) address"))?;
    let suffix = if path.is_empty() { String::new() } else { format!("/{path}") };
    let resource = send(world, Method::Get, &format!("{origin}/.well-known/oauth-protected-resource{suffix}"), Vec::new(), String::new()).await;
    let issuer = resource
        .ok()
        .and_then(|answer| ok_json(&answer, "the protected resource").ok())
        .and_then(|meta| meta.get("authorization_servers")?.as_array()?.first()?.as_str().map(str::to_owned))
        .unwrap_or_else(|| origin.clone());
    let issuer = issuer.trim_end_matches('/');
    let server_on_loopback = placed(url, "the server")?.0 == Reach::Loopback;
    let on_loopback = trusted(issuer, "the authorization server", server_on_loopback)?;
    let at = format!("{issuer}/.well-known/oauth-authorization-server");
    let meta = ok_json(&send(world, Method::Get, &at, Vec::new(), String::new()).await?, "the authorization server")?;
    let named = text(&meta, "issuer").unwrap_or_default();
    if named.trim_end_matches('/') != issuer {
        return Err(format!("the authorization server at {issuer} names another issuer, {named:?}"));
    }
    let (Some(authorize), Some(token)) = (text(&meta, "authorization_endpoint"), text(&meta, "token_endpoint")) else {
        return Err("the authorization server names no authorization or token endpoint".to_owned());
    };
    let register = text(&meta, "registration_endpoint");
    for endpoint in [Some(&authorize), Some(&token), register.as_ref()].into_iter().flatten() {
        trusted(endpoint, "an endpoint the authorization server names", on_loopback)?;
    }
    Ok(Endpoints { authorize, token, register })
}

/// Where a host is: this machine, a private or link-local network, or anywhere else.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Reach {
    Loopback,
    Private,
    Public,
}

fn reach_of(host: &str) -> Reach {
    let bare = host.strip_prefix('[').and_then(|host| host.strip_suffix(']')).unwrap_or(host);
    match (bare.parse::<Ipv4Addr>(), bare.parse::<Ipv6Addr>()) {
        (Ok(v4), _) => reach_of_v4(v4),
        (_, Ok(v6)) => match v6.to_ipv4_mapped() {
            Some(v4) => reach_of_v4(v4),
            None if v6.is_loopback() => Reach::Loopback,
            None if v6.is_unspecified() || (v6.segments()[0] & 0xfe00) == 0xfc00 || (v6.segments()[0] & 0xffc0) == 0xfe80 => Reach::Private,
            None => Reach::Public,
        },
        _ if bare.eq_ignore_ascii_case("localhost") => Reach::Loopback,
        _ => Reach::Public,
    }
}

fn reach_of_v4(v4: Ipv4Addr) -> Reach {
    match v4 {
        _ if v4.is_loopback() => Reach::Loopback,
        _ if v4.is_private() || v4.is_link_local() || v4.is_unspecified() || v4.is_broadcast() => Reach::Private,
        _ => Reach::Public,
    }
}

/// Whether `url` may take part in a sign-in: https on a public host, or anything on loopback when
/// `loopback` allows it (an issuer only for a server on loopback, an endpoint only when its issuer
/// is). Answers whether it is on loopback.
fn trusted(url: &str, what: &str, loopback: bool) -> Result<bool, String> {
    match placed(url, what)? {
        (Reach::Private, _) => Err(format!("{what} is on a private or link-local address: {url}")),
        (Reach::Loopback, _) if !loopback => Err(format!("{what} is on this machine though the server is not: {url}")),
        (Reach::Loopback, _) => Ok(true),
        (Reach::Public, true) => Ok(false),
        (Reach::Public, false) => Err(format!("{what} must be https: {url}")),
    }
}

/// Whether a configured server may be sent a token: over https, or anywhere on loopback.
pub fn reachable(url: &str) -> Result<(), String> {
    match placed(url, "its url")? {
        (Reach::Loopback, _) | (_, true) => Ok(()),
        _ => Err(format!("its url must be https off this machine: {url}")),
    }
}

/// Where `url`'s host is and whether it is https, read by the parser the HTTP client uses. A url
/// with a user name or a backslash in it is none.
fn placed(url: &str, what: &str) -> Result<(Reach, bool), String> {
    if url.contains('\\') {
        return Err(format!("{what} holds a backslash: {url}"));
    }
    let parsed = Url::parse(url).map_err(|error| format!("{what} is not an address ({error}): {url}"))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(format!("{what} carries a user name: {url}"));
    }
    let host = parsed.host_str().ok_or_else(|| format!("{what} names no host: {url}"))?;
    Ok((reach_of(host), parsed.scheme() == "https"))
}

/// Registers Tend as a public client of the server's authorization server.
pub async fn register(world: &World, endpoints: &Endpoints) -> Result<Registered, String> {
    let at = endpoints.register.as_deref().ok_or("the server takes no registration, so Tend cannot sign in to it")?;
    let metadata = json!({
        "client_name": "Tend",
        "redirect_uris": [REDIRECT],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    });
    let headers = vec![("content-type".to_owned(), "application/json".to_owned())];
    let answer = ok_json(&send(world, Method::Post, at, headers, metadata.to_string()).await?, "the registration")?;
    text(&answer, "client_id").map(|client_id| Registered { client_id }).ok_or_else(|| "the registration named no client".to_owned())
}

/// The address the person signs in at.
pub fn authorization(endpoints: &Endpoints, client: &Registered, url: &str, verifier: &str, state: &str) -> String {
    let pairs = form(&[
        ("response_type", "code"),
        ("client_id", &client.client_id),
        ("redirect_uri", REDIRECT),
        ("code_challenge", &challenge(verifier)),
        ("code_challenge_method", "S256"),
        ("state", state),
        ("resource", url),
    ]);
    let joiner = if endpoints.authorize.contains('?') { '&' } else { '?' };
    format!("{}{joiner}{pairs}", endpoints.authorize)
}

async fn token(world: &World, endpoints: &Endpoints, pairs: &[(&str, &str)]) -> Result<Option<Tokens>, String> {
    let headers = vec![("content-type".to_owned(), "application/x-www-form-urlencoded".to_owned())];
    let answer = send(world, Method::Post, &endpoints.token, headers, form(pairs)).await?;
    if (400..500).contains(&answer.status) {
        return Ok(None);
    }
    let body = ok_json(&answer, "the token endpoint")?;
    let access = text(&body, "access_token").ok_or("the token endpoint named no access token")?;
    Ok(Some(Tokens { access, refresh: text(&body, "refresh_token") }))
}

/// The tokens a landing's code is worth, or why not.
pub async fn exchange(world: &World, held: &Held, code: &str, verifier: &str) -> Result<Tokens, String> {
    let (Some(endpoints), Some(client)) = (&held.endpoints, &held.client) else { return Err("no sign-in was begun".to_owned()) };
    let pairs = [
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", REDIRECT),
        ("client_id", client.client_id.as_str()),
        ("code_verifier", verifier),
        ("resource", held.url.as_str()),
    ];
    token(world, endpoints, &pairs).await?.ok_or_else(|| "the server refused the code".to_owned())
}

/// Fresh tokens for held ones; `None` when the server refuses the refresh, so the sign-in is gone.
pub async fn refresh(world: &World, held: &Held) -> Result<Option<Tokens>, String> {
    let (Some(endpoints), Some(client), Some(refresh)) = (&held.endpoints, &held.client, held.tokens.as_ref().and_then(|tokens| tokens.refresh.as_deref()))
    else {
        return Ok(None);
    };
    let pairs = [("grant_type", "refresh_token"), ("refresh_token", refresh), ("client_id", client.client_id.as_str()), ("resource", held.url.as_str())];
    let fresh = token(world, endpoints, &pairs).await?;
    Ok(fresh.map(|fresh| Tokens { refresh: fresh.refresh.or_else(|| Some(refresh.to_owned())), ..fresh }))
}

/// One tool of a listing's page; a tool with no name is none.
fn listed_tool(tool: &Value) -> Option<Listed> {
    let name = tool.get("name").and_then(Value::as_str)?.to_owned();
    let description = tool.get("description").and_then(Value::as_str).unwrap_or_default().to_owned();
    Some(Listed { name, description, input: tool.get("inputSchema").cloned().unwrap_or_else(|| json!({})) })
}

/// One MCP conversation with a server, under one access token.
pub struct Mcp<'a> {
    world: &'a World,
    url: &'a str,
    access: &'a str,
    session: Option<String>,
    next: u64,
}

/// A JSON-RPC answer, from a JSON body or the event stream that carries it.
fn answer_of(response: &HttpResponse, id: u64) -> Result<Value, Fault> {
    let streamed = response.headers.iter().any(|(name, value)| name.eq_ignore_ascii_case("content-type") && value.starts_with("text/event-stream"));
    let body = String::from_utf8_lossy(&response.body);
    let messages: Vec<Value> = match streamed {
        true => body.lines().filter_map(|line| line.strip_prefix("data:")).filter_map(|data| serde_json::from_str(data.trim()).ok()).collect(),
        false => serde_json::from_str(&body).into_iter().collect(),
    };
    let message = messages
        .into_iter()
        .find(|message| message.get("id").and_then(Value::as_u64) == Some(id))
        .ok_or_else(|| Fault::Silent("no answer to the request".to_owned()))?;
    match (message.get("result"), message.get("error")) {
        (Some(result), _) => Ok(result.clone()),
        (None, Some(error)) => Err(Fault::Refused(error.get("message").and_then(Value::as_str).unwrap_or("no reason given").to_owned())),
        (None, None) => Err(Fault::Silent("an answer with neither a result nor an error".to_owned())),
    }
}

impl<'a> Mcp<'a> {
    /// Opens the conversation: `initialize`, then `notifications/initialized`.
    pub async fn open(world: &'a World, url: &'a str, access: &'a str) -> Result<Mcp<'a>, Fault> {
        let mut mcp = Mcp { world, url, access, session: None, next: 0 };
        let params = json!({ "protocolVersion": PROTOCOL, "capabilities": {}, "clientInfo": { "name": "tend", "version": "1" } });
        mcp.request("initialize", params).await?;
        mcp.post(json!({ "jsonrpc": "2.0", "method": "notifications/initialized" })).await?;
        Ok(mcp)
    }

    async fn post(&mut self, message: Value) -> Result<HttpResponse, Fault> {
        let mut headers = vec![
            ("content-type".to_owned(), "application/json".to_owned()),
            ("accept".to_owned(), "application/json, text/event-stream".to_owned()),
            ("authorization".to_owned(), format!("Bearer {}", self.access)),
            ("mcp-protocol-version".to_owned(), PROTOCOL.to_owned()),
        ];
        if let Some(session) = &self.session {
            headers.push(("mcp-session-id".to_owned(), session.clone()));
        }
        let response = send(self.world, Method::Post, self.url, headers, message.to_string()).await.map_err(Fault::Silent)?;
        match response.status {
            401 => Err(Fault::Unauthorized),
            200..300 => {
                if let Some((_, session)) = response.headers.iter().find(|(name, _)| name.eq_ignore_ascii_case("mcp-session-id")) {
                    self.session = Some(session.clone());
                }
                Ok(response)
            }
            status => Err(Fault::Silent(format!("it answered {status}"))),
        }
    }

    async fn request(&mut self, method: &str, params: Value) -> Result<Value, Fault> {
        self.next += 1;
        let id = self.next;
        let response = self.post(json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params })).await?;
        answer_of(&response, id)
    }

    /// Every tool the server lists, read for at most `LIST_PAGES_AT_MOST` pages.
    pub async fn tools(&mut self) -> Result<Vec<Listed>, Fault> {
        let mut listed = Vec::new();
        let mut cursor: Option<String> = None;
        for _ in 0..LIST_PAGES_AT_MOST {
            let params = cursor.as_ref().map_or_else(|| json!({}), |cursor| json!({ "cursor": cursor }));
            let page = self.request("tools/list", params).await?;
            listed.extend(page.get("tools").and_then(Value::as_array).into_iter().flatten().filter_map(listed_tool));
            cursor = page.get("nextCursor").and_then(Value::as_str).map(str::to_owned);
            if cursor.is_none() {
                return Ok(listed);
            }
        }
        Err(Fault::Silent(format!("its tool list did not end within {LIST_PAGES_AT_MOST} pages")))
    }

    /// The server's answer to one call, unchanged.
    pub async fn call(&mut self, tool: &str, arguments: Value) -> Result<Value, Fault> {
        self.request("tools/call", json!({ "name": tool, "arguments": arguments })).await
    }
}
