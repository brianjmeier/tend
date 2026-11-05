//! The MCP servers a machine proxies (R-470): the person lists them in the `proxied.servers`
//! setting, the daemon signs in to each and holds the sign-in in the machine's secret store, and a
//! session finds their tools with `proxied.search`, reads one with `proxied.describe` and calls it
//! with `proxied.call`. No token reaches a session, a transcript, the state document or the wire.
//! A proxied tool is only ever called through `proxied.call`, so its name never stands for one of
//! Tend's own; a server named as Tend's tools are is listed unavailable.

mod client;
mod secrets;

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_sdk::world::World;
use tend_sdk::{Answer, BoxFuture, Control, Cx, Done, Hand, Refusal, RefusalKind, Schema, SettingDecl, SettingId, Tool, ToolId, Toolset, ToolsetId};

pub use client::{LIST_PAGES_AT_MOST, REDIRECT};
pub use secrets::{Keychain, MemorySecrets, SERVICE, SecretFiles, SecretStore};

use client::{Fault, Held, Listed, Mcp};

/// The most tools one search answers.
pub const SEARCH_AT_MOST: usize = 50;

/// Where the person lists the servers: `{ "<name>": { "url": "https://…" } }`.
pub fn servers_setting() -> SettingId {
    SettingId::from_static("proxied.servers")
}

/// Names a server may never take, beside the namespaces of Tend's own tools.
const RESERVED: [&str; 2] = ["tend", "proxied"];

/// The toolset over `secrets`, refusing servers named as one of `namespaces`, the first word of
/// each of Tend's own tool ids.
pub fn toolset(secrets: Arc<dyn SecretStore>, namespaces: impl IntoIterator<Item = String>) -> Toolset {
    let reserved = namespaces.into_iter().chain(RESERVED.map(str::to_owned)).collect();
    let proxied = Arc::new(Proxied { secrets, reserved, state: Mutex::default() });
    let tools: Vec<Arc<dyn Tool>> = vec![
        Arc::new(Search(proxied.clone())),
        Arc::new(Describe(proxied.clone())),
        Arc::new(Call(proxied.clone())),
        Arc::new(Servers(proxied.clone())),
        Arc::new(SignIn(proxied.clone())),
        Arc::new(SignedIn(proxied.clone())),
        Arc::new(SignOut(proxied)),
    ];
    let servers = SettingDecl { id: servers_setting(), label: "Proxied MCP servers".to_owned(), default: json!({}), control: Control::Json };
    Toolset { id: ToolsetId::from_static("proxied"), tools, settings: vec![servers], secrets: Vec::new() }
}

/// The first word of each tool id, as `toolset` refuses for a server's name.
pub fn namespaces<'a>(toolsets: impl IntoIterator<Item = &'a Toolset>) -> BTreeSet<String> {
    let ids = toolsets.into_iter().flat_map(|toolset| toolset.tools.iter().map(|tool| tool.id()));
    ids.filter_map(|id| id.as_str().split(['.', ':']).next().map(str::to_owned)).collect()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
struct Server {
    url: String,
}

/// A sign-in the person began, until they paste where it landed.
struct Flow {
    server: String,
    url: String,
    state: String,
    verifier: String,
}

#[derive(Default)]
struct State {
    /// Moves on each sign-out, so a refresh still in flight drops its write.
    generations: BTreeMap<String, u64>,
    flows: BTreeMap<String, Flow>,
}

struct Proxied {
    secrets: Arc<dyn SecretStore>,
    reserved: BTreeSet<String>,
    state: Mutex<State>,
}

fn refused(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

fn invalid(why: impl Into<String>) -> Refusal {
    refused(RefusalKind::Invalid, why)
}

fn decode<T: DeserializeOwned>(input: Value) -> Result<T, Refusal> {
    serde_json::from_value(input).map_err(|error| invalid(error.to_string()))
}

const PRESS: &str = "the proxied.servers setting";

fn signed_out(server: &str) -> Refusal {
    refused(RefusalKind::Unreachable, format!("the proxied MCP server \"{server}\" is signed out here: ask the person to sign in with proxied.signIn"))
}

/// What a proxied tool's `<server>.<tool>` name names.
fn split(name: &str) -> Option<(&str, &str)> {
    name.split_once('.').filter(|(server, tool)| !server.is_empty() && !tool.is_empty())
}

/// What was pasted where a sign-in landed.
#[derive(Debug, PartialEq, Eq)]
enum Landed {
    /// The address, with the code and the state it carries.
    Address { code: String, state: Option<String> },
    /// The code alone, which proves nothing about which sign-in it ends.
    Bare(String),
}

fn landing_code(landing: &str) -> Result<Landed, Refusal> {
    let landing = landing.trim();
    if landing.is_empty() {
        return Err(invalid("paste the address the sign-in landed on, or its code"));
    }
    if client::origin(landing).is_none() {
        return Ok(Landed::Bare(landing.to_owned()));
    }
    match (client::query(landing, "code"), client::query(landing, "error")) {
        (Some(code), _) => Ok(Landed::Address { code, state: client::query(landing, "state") }),
        (None, Some(error)) => Err(invalid(format!("the sign-in landed with no code: {error}"))),
        (None, None) => Err(invalid("the address the sign-in landed on carries no code")),
    }
}

enum Op {
    List,
    Call(String, Value),
}

enum Out {
    Listed(Vec<Listed>),
    Called(Value),
}

async fn once(world: &World, url: &str, access: &str, op: &Op) -> Result<Out, Fault> {
    client::reachable(url).map_err(Fault::Silent)?;
    let mut mcp = Mcp::open(world, url, access).await?;
    match op {
        Op::List => mcp.tools().await.map(Out::Listed),
        Op::Call(tool, arguments) => mcp.call(tool, arguments.clone()).await.map(Out::Called),
    }
}

impl Proxied {
    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn generation(&self, server: &str) -> u64 {
        self.state().generations.get(server).copied().unwrap_or_default()
    }

    /// Every server the setting lists, each with its url or why it cannot be reached.
    fn servers(&self, cx: &Cx) -> Result<BTreeMap<String, Result<String, String>>, Refusal> {
        let listed: BTreeMap<String, Value> = cx.setting(&servers_setting())?;
        Ok(listed
            .into_iter()
            .map(|(name, server)| {
                let url = self.checked(&name, server);
                (name, url)
            })
            .collect())
    }

    fn checked(&self, name: &str, server: Value) -> Result<String, String> {
        let plain = !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
        if !plain {
            return Err(format!("\"{name}\" is not a server name: use letters, digits, - and _"));
        }
        if self.reserved.contains(name) {
            return Err(format!("\"{name}\" is a name Tend's own tools use: rename the server in {PRESS}"));
        }
        let Server { url } = serde_json::from_value(server).map_err(|error| format!("\"{name}\" does not read as {{ \"url\" }}: {error}"))?;
        client::reachable(&url).map(|()| url.clone()).map_err(|why| format!("\"{name}\": {why}"))
    }

    fn url_of(&self, cx: &Cx, server: &str) -> Result<String, Refusal> {
        match self.servers(cx)?.remove(server) {
            Some(Ok(url)) => Ok(url),
            Some(Err(why)) => Err(invalid(why)),
            None => Err(refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no proxied MCP server is named \"{server}\" in {PRESS}"))),
        }
    }

    /// What this machine holds for `server`, as long as it was held for `url`.
    async fn held(&self, world: &World, server: &str, url: &str) -> Result<Held, Refusal> {
        let kept = self.secrets.read(world, server).await.map_err(|why| refused(RefusalKind::Unreachable, why))?;
        let held = kept.and_then(|text| serde_json::from_str::<Held>(&text).ok()).filter(|held| held.url == url);
        Ok(held.unwrap_or_else(|| Held { url: url.to_owned(), ..Held::default() }))
    }

    /// Keeps `held`, unless a sign-out came since `generation`.
    async fn keep(&self, world: &World, server: &str, held: &Held, generation: u64) -> Result<bool, Refusal> {
        if self.generation(server) != generation {
            return Ok(false);
        }
        let text = serde_json::to_string(held).map_err(|error| invalid(error.to_string()))?;
        self.secrets.write(world, server, &text).await.map_err(|why| refused(RefusalKind::Unreachable, why))?;
        Ok(true)
    }

    /// `op` on `server` under its held sign-in: refreshed once when the server refuses the token,
    /// and signed out when the refresh is refused.
    async fn run(&self, world: &World, server: &str, url: &str, op: &Op) -> Result<Out, Refusal> {
        let generation = self.generation(server);
        let mut held = self.held(world, server, url).await?;
        let mut refreshed = false;
        loop {
            let Some(tokens) = held.tokens.clone() else { return Err(signed_out(server)) };
            match once(world, url, &tokens.access, op).await {
                Ok(out) => return Ok(out),
                Err(Fault::Unauthorized) if !refreshed => {
                    refreshed = true;
                    held.tokens = client::refresh(world, &held).await.map_err(|why| silent(server, url, &why))?;
                    if !self.keep(world, server, &held, generation).await? {
                        return Err(signed_out(server));
                    }
                }
                Err(Fault::Unauthorized) => return Err(signed_out(server)),
                Err(Fault::Silent(why)) => return Err(silent(server, url, &why)),
                Err(Fault::Refused(why)) => return Err(invalid(format!("the proxied MCP server \"{server}\" refused the call: {why}"))),
            }
        }
    }

    async fn listed(&self, world: &World, server: &str, url: &str) -> Result<Vec<Listed>, Refusal> {
        match self.run(world, server, url, &Op::List).await? {
            Out::Listed(listed) => Ok(listed),
            Out::Called(_) => Err(invalid("a listing answered as a call")),
        }
    }

    async fn search(&self, cx: &Cx, query: &str) -> Result<Done, Refusal> {
        let terms: Vec<String> = query.split_whitespace().map(str::to_lowercase).collect();
        let (mut found, mut unavailable) = (Vec::new(), Vec::new());
        for (server, url) in self.servers(cx)? {
            let listed = match url {
                Ok(url) => self.listed(cx.world(), &server, &url).await.map_err(|refusal| refusal.why),
                Err(why) => Err(why),
            };
            match listed {
                Ok(listed) => {
                    found.extend(listed.into_iter().map(|tool| (format!("{server}.{}", tool.name), tool.description)).filter(|(name, description)| {
                        let text = format!("{name} {description}").to_lowercase();
                        terms.iter().all(|term| text.contains(term))
                    }))
                }
                Err(reason) => unavailable.push(json!({ "server": server, "reason": reason })),
            }
        }
        let tools: Vec<Value> = found.into_iter().take(SEARCH_AT_MOST).map(|(name, description)| json!({ "name": name, "description": description })).collect();
        Ok(Done::new("tools", tools).with("unavailable", unavailable))
    }

    async fn describe(&self, cx: &Cx, name: &str) -> Result<Done, Refusal> {
        let (server, tool) = split(name).ok_or_else(|| invalid(format!("\"{name}\" names no proxied tool: name it <server>.<tool>")))?;
        let url = self.url_of(cx, server)?;
        let listed = self.listed(cx.world(), server, &url).await?;
        let found = listed.into_iter().find(|listed| listed.name == tool);
        let found = found.ok_or_else(|| {
            refused(RefusalKind::Unknown { closest: Vec::new() }, format!("\"{server}\" has no tool \"{tool}\": find one with proxied.search"))
        })?;
        Ok(Done::new("name", name).with("description", found.description).with("input", found.input))
    }

    async fn call(&self, cx: &Cx, name: &str, arguments: Value) -> Result<Done, Refusal> {
        let (server, tool) = split(name).ok_or_else(|| invalid(format!("\"{name}\" names no proxied tool: name it <server>.<tool>")))?;
        let url = self.url_of(cx, server)?;
        match self.run(cx.world(), server, &url, &Op::Call(tool.to_owned(), arguments)).await? {
            Out::Called(result) => Ok(Done::new("result", result)),
            Out::Listed(_) => Err(invalid("a call answered as a listing")),
        }
    }

    async fn rows(&self, cx: &Cx) -> Result<Done, Refusal> {
        let mut rows = Vec::new();
        for (server, url) in self.servers(cx)? {
            let row = match url {
                Ok(url) => {
                    let signed_in = self.held(cx.world(), &server, &url).await?.tokens.is_some();
                    json!({ "name": server, "url": url, "signedIn": signed_in })
                }
                Err(why) => json!({ "name": server, "signedIn": false, "unavailable": why }),
            };
            rows.push(row);
        }
        Ok(Done::new("servers", rows))
    }

    async fn sign_in(&self, cx: &Cx, server: &str) -> Result<Done, Refusal> {
        let world = cx.world();
        let url = self.url_of(cx, server)?;
        let generation = self.generation(server);
        let mut held = self.held(world, server, &url).await?;
        let silent_at = |why: String| silent(server, &url, &why);
        let endpoints = client::discover(world, &url).await.map_err(silent_at)?;
        if held.endpoints.as_ref() != Some(&endpoints) || held.client.is_none() {
            held.client = Some(client::register(world, &endpoints).await.map_err(|why| silent(server, &url, &why))?);
            held.endpoints = Some(endpoints);
            held.tokens = None;
        }
        let (Some(endpoints), Some(registered)) = (&held.endpoints, &held.client) else { return Err(invalid("the sign-in was not set up")) };
        let (key, state, verifier) = (client::random_key(world), client::random_key(world), client::random_key(world));
        let address = client::authorization(endpoints, registered, &url, &verifier, &state);
        self.keep(world, server, &held, generation).await?;
        let mut held_state = self.state();
        held_state.flows.retain(|_, flow| flow.server != server);
        held_state.flows.insert(key.clone(), Flow { server: server.to_owned(), url, state, verifier });
        Ok(Done::new("key", key).with("url", address).with(
            "then",
            format!("Open the url, sign in, then paste the address the browser lands on (it starts {REDIRECT}) into proxied.signedIn with this key."),
        ))
    }

    async fn signed_in(&self, cx: &Cx, key: &str, landing: &str) -> Result<Done, Refusal> {
        let world = cx.world();
        let flow = self.state().flows.remove(key).ok_or_else(|| invalid("no proxied sign-in waits under that key: begin it again with proxied.signIn"))?;
        let code = match landing_code(landing)? {
            Landed::Address { code, state } if state.as_deref() == Some(flow.state.as_str()) => code,
            Landed::Address { .. } => return Err(invalid("that address is not this sign-in's: begin it again with proxied.signIn")),
            Landed::Bare(code) if cx.caller().who == Hand::Person => code,
            Landed::Bare(_) => {
                return Err(invalid(
                    "only the person may paste a bare code: paste the whole address the browser landed on, or begin it again with proxied.signIn",
                ));
            }
        };
        if self.url_of(cx, &flow.server)? != flow.url {
            return Err(invalid(format!("\"{}\" changed while it was signing in: begin it again with proxied.signIn", flow.server)));
        }
        let generation = self.generation(&flow.server);
        let mut held = self.held(world, &flow.server, &flow.url).await?;
        let tokens = client::exchange(world, &held, &code, &flow.verifier).await;
        held.tokens = Some(tokens.map_err(|why| invalid(format!("\"{}\" refused the sign-in ({why}): begin it again with proxied.signIn", flow.server)))?);
        self.keep(world, &flow.server, &held, generation).await?;
        Ok(Done::new("server", flow.server).with("signedIn", true))
    }

    /// No sign-in to `server` begun or in flight before now may land.
    fn cut_off(&self, server: &str) {
        let mut state = self.state();
        *state.generations.entry(server.to_owned()).or_default() += 1;
        state.flows.retain(|_, flow| flow.server != server);
    }

    async fn sign_out(&self, cx: &Cx, server: &str) -> Result<Done, Refusal> {
        self.cut_off(server);
        self.secrets.remove(cx.world(), server).await.map_err(|why| refused(RefusalKind::Unreachable, why))?;
        Ok(Done::new("server", server).with("signedIn", false))
    }
}

fn silent(server: &str, url: &str, why: &str) -> Refusal {
    refused(RefusalKind::Unreachable, format!("the proxied MCP server \"{server}\" at {url} did not answer ({why}); check it in {PRESS}"))
}

fn answered(done: Result<Done, Refusal>) -> Answer {
    done.map_or_else(Answer::Refused, Answer::Done)
}

/// One tool over the shared `Proxied`, written as its id, whether it only reads, its schema and
/// its call.
macro_rules! tool {
    ($name:ident, $id:literal, $only_reads:literal, $schema:expr, $input:ty, |$proxied:ident, $cx:ident, $decoded:ident| $call:expr) => {
        struct $name(Arc<Proxied>);

        impl Tool for $name {
            fn id(&self) -> ToolId {
                ToolId::from_static($id)
            }

            fn only_reads(&self) -> bool {
                $only_reads
            }

            fn input(&self) -> Schema {
                Schema($schema)
            }

            fn call<'a>(&'a self, $cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
                Box::pin(async move {
                    let $proxied = &self.0;
                    match decode::<$input>(input) {
                        Ok($decoded) => answered($call),
                        Err(refusal) => Answer::Refused(refusal),
                    }
                })
            }
        }
    };
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SearchInput {
    query: String,
}

tool!(
    Search,
    "proxied.search",
    true,
    json!({
        "type": "object",
        "properties": { "query": { "type": "string", "maxLength": 200, "description": "Words in a tool's name or description; \"\" lists every tool." } },
        "required": ["query"],
        "additionalProperties": false,
        "description": "Searches the MCP servers Tend proxies on this machine for tools. Each answer is named <server>.<tool>: read its input with proxied.describe, then call it with proxied.call. A server that cannot answer is listed under unavailable with what to do.",
    }),
    SearchInput,
    |proxied, cx, input| proxied.search(cx, &input.query).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NameInput {
    name: String,
}

tool!(
    Describe,
    "proxied.describe",
    true,
    json!({
        "type": "object",
        "properties": { "name": { "type": "string", "description": "A <server>.<tool> name from proxied.search." } },
        "required": ["name"],
        "additionalProperties": false,
        "description": "One proxied tool's description and the input schema to call it with.",
    }),
    NameInput,
    |proxied, cx, input| proxied.describe(cx, &input.name).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CallInput {
    name: String,
    arguments: Value,
}

tool!(
    Call,
    "proxied.call",
    false,
    json!({
        "type": "object",
        "properties": {
            "name": { "type": "string", "description": "A <server>.<tool> name from proxied.search." },
            "arguments": { "type": "object", "description": "The input proxied.describe says the tool takes." },
        },
        "required": ["name", "arguments"],
        "additionalProperties": false,
        "description": "Calls one proxied tool with Tend's sign-in, and answers what its server answered, unchanged.",
    }),
    CallInput,
    |proxied, cx, input| proxied.call(cx, &input.name, input.arguments).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoInput {}

tool!(
    Servers,
    "proxied.servers",
    true,
    json!({ "type": "object", "properties": {}, "additionalProperties": false, "description": "Each proxied server, its url and whether this machine is signed in to it." }),
    NoInput,
    |proxied, cx, _input| proxied.rows(cx).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ServerInput {
    server: String,
}

tool!(
    SignIn,
    "proxied.signIn",
    false,
    json!({
        "type": "object",
        "properties": { "server": { "type": "string" } },
        "required": ["server"],
        "additionalProperties": false,
        "description": "Begins the person's sign-in to a proxied server: answers the address they sign in at and a key. They paste the address the browser lands on into proxied.signedIn.",
    }),
    ServerInput,
    |proxied, cx, input| proxied.sign_in(cx, &input.server).await
);

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct LandingInput {
    key: String,
    landing: String,
}

tool!(
    SignedIn,
    "proxied.signedIn",
    false,
    json!({
        "type": "object",
        "properties": {
            "key": { "type": "string", "description": "The key proxied.signIn answered." },
            "landing": { "type": "string", "description": "The whole address the browser landed on. Only the person may paste its code alone." },
        },
        "required": ["key", "landing"],
        "additionalProperties": false,
        "description": "Completes a sign-in proxied.signIn began.",
    }),
    LandingInput,
    |proxied, cx, input| proxied.signed_in(cx, &input.key, &input.landing).await
);

tool!(
    SignOut,
    "proxied.signOut",
    false,
    json!({
        "type": "object",
        "properties": { "server": { "type": "string" } },
        "required": ["server"],
        "additionalProperties": false,
        "description": "Forgets this machine's sign-in to a proxied server; a refresh still in flight cannot bring it back.",
    }),
    ServerInput,
    |proxied, cx, input| proxied.sign_out(cx, &input.server).await
);

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::*;

    #[test]
    fn every_proxied_tool_declares_the_input_it_decodes() {
        let inputs = [
            ("proxied.search", input::<SearchInput>()),
            ("proxied.describe", input::<NameInput>()),
            ("proxied.call", input::<CallInput>()),
            ("proxied.servers", input::<NoInput>()),
            ("proxied.signIn", input::<ServerInput>()),
            ("proxied.signedIn", input::<LandingInput>()),
            ("proxied.signOut", input::<ServerInput>()),
        ];
        let toolset = toolset(Arc::new(MemorySecrets::default()), []);
        assert_eq!(input_mismatches(&toolset, &inputs), Vec::<String>::new());
    }

    // traces: T18 keep "sign-out survives a late refresh"
    #[test]
    fn a_refresh_that_lands_after_a_sign_out_keeps_nothing() {
        let world = tend_sdk::World::fake().world;
        let secrets = Arc::new(MemorySecrets::default());
        let proxied = Proxied { secrets: secrets.clone(), reserved: BTreeSet::new(), state: Mutex::default() };
        let refreshing = proxied.generation("honeycomb");
        let fresh =
            Held { url: "https://mcp.example/mcp".to_owned(), tokens: Some(client::Tokens { access: "late".to_owned(), refresh: None }), ..Held::default() };

        proxied.cut_off("honeycomb");
        let kept = futures::executor::block_on(proxied.keep(&world, "honeycomb", &fresh, refreshing)).unwrap();

        assert!(!kept);
        assert_eq!(futures::executor::block_on(secrets.read(&world, "honeycomb")).unwrap(), None);
    }

    #[test]
    fn a_landing_gives_its_code_and_state_and_a_bare_code_is_taken_as_is() {
        let landing = format!("{REDIRECT}?code=abc%2Fdef&state=s1");
        assert_eq!(landing_code(&landing).unwrap(), Landed::Address { code: "abc/def".to_owned(), state: Some("s1".to_owned()) });
        assert_eq!(landing_code(" xyz ").unwrap(), Landed::Bare("xyz".to_owned()));
        assert_eq!(landing_code(&format!("{REDIRECT}?error=access_denied")).unwrap_err().kind, RefusalKind::Invalid);
    }
}
