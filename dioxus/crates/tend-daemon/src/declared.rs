//! The MCP servers a machine declares (R-471, R-472): Home's `mcp.servers` setting, a remote
//! `{ url }` or a stdio `{ command, args }` by name, which every program launches with beside
//! Tend's own and signs in to itself. Tend holds no token for them; that is proxying
//! (`tool_proxied`), and one name is never both. `agents.configure` writes it, as Settings does.

use std::collections::BTreeMap;

use serde_json::{Value, json};
use tend_programs::Declared;
use tend_sdk::{Answer, Control, SettingDecl, SettingId, Toolset, ToolsetId};
use tend_settings::{Scope, Settings};
use tend_wire::r#gen::types::{AgentsConfigureAnswer, AgentsConfigureAnswerHostsItem, AgentsConfigureInput};
use tend_wire::next::{GardenId, Refusal, RefusalKind};

/// Where Home declares the servers: `{ "<name>": { "url": "https://…" } }` or
/// `{ "<name>": { "command": "…", "args": ["…"] } }`.
pub const MCP_SERVERS: SettingId = SettingId::from_static("mcp.servers");

/// The name Tend's own server takes in every launch.
const TEND: &str = "tend";

/// What declares the setting.
pub(crate) fn toolset() -> Toolset {
    let servers = SettingDecl { id: MCP_SERVERS, label: "MCP servers every agent launches with".to_owned(), default: json!({}), control: Control::Json };
    Toolset { id: ToolsetId::from_static("mcp"), tools: Vec::new(), settings: vec![servers], secrets: Vec::new() }
}

/// The servers `value` declares, by name; why not, naming the server it cannot read.
pub(crate) fn servers(value: &Value) -> Result<BTreeMap<String, Declared>, String> {
    let Some(named) = value.as_object() else { return Err("MCP servers are an object of servers by name".to_owned()) };
    let mut servers = BTreeMap::new();
    for (name, server) in named {
        if name.is_empty() || name.len() > 64 || !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
            return Err(format!("the MCP server name {name:?} is not 1 to 64 letters, digits, '-' or '_'"));
        }
        if name == TEND {
            return Err(format!("the MCP server name {TEND} is Tend's own server's"));
        }
        servers.insert(name.clone(), server_of(name, server)?);
    }
    Ok(servers)
}

fn server_of(name: &str, server: &Value) -> Result<Declared, String> {
    let fields = server.as_object().map(|fields| fields.keys().map(String::as_str).collect::<Vec<_>>()).unwrap_or_default();
    let text = |field: &str| server[field].as_str().filter(|text| !text.is_empty()).map(str::to_owned);
    match (text("url"), text("command")) {
        (Some(url), None) if fields == ["url"] && (url.starts_with("https://") || url.starts_with("http://")) => Ok(Declared::Remote { url }),
        (None, Some(command)) if fields.iter().all(|field| ["command", "args"].contains(field)) => {
            let args = match &server["args"] {
                Value::Null => Vec::new(),
                listed => serde_json::from_value(listed.clone()).map_err(|_| format!("the MCP server {name}'s args are not a list of words"))?,
            };
            Ok(Declared::Stdio { command, args })
        }
        _ => Err(format!("the MCP server {name} is neither a {{ url }} on http(s) nor a {{ command, args }}")),
    }
}

/// Home's declared servers as a launch takes them: none while the setting does not read.
pub(crate) fn declared(settings: &Settings, home: &GardenId) -> BTreeMap<String, Declared> {
    let read = settings.read::<Value>(home, &MCP_SERVERS).map_err(|refusal| refusal.why).and_then(|value| servers(&value));
    read.unwrap_or_else(|why| {
        tracing::warn!(why, "Home's declared MCP servers do not read; every launch goes without them");
        BTreeMap::new()
    })
}

/// A write of `value` to `id`: refused, naming the server, when it declares a server it cannot
/// read or one name is both declared and proxied, whichever of the two settings is written.
pub(crate) fn apart(settings: &Settings, home: &GardenId, id: &SettingId, value: &Value) -> Result<(), Refusal> {
    let proxied_id = tool_proxied::servers_setting();
    let read = |of: &SettingId| settings.read::<Value>(home, of).unwrap_or_else(|_| json!({}));
    let (declared, proxied) = match id {
        id if *id == MCP_SERVERS => (value.clone(), read(&proxied_id)),
        id if *id == proxied_id => (read(&MCP_SERVERS), value.clone()),
        _ => return Ok(()),
    };
    let invalid = |why: String| Refusal { kind: RefusalKind::Invalid, why };
    let declared = if *id == MCP_SERVERS { servers(&declared).map_err(invalid)? } else { servers(&declared).unwrap_or_default() };
    let both = declared.keys().find(|name| proxied.get(name.as_str()).is_some());
    match both {
        Some(name) => Err(invalid(format!("the MCP server {name} is both declared and proxied: a server is one or the other"))),
        None => Ok(()),
    }
}

/// `agents.configure` on this machine: it writes the declared servers, which a launch reads from
/// then on, and refuses every other part of TS's agent policy, which Settings holds here.
pub(crate) async fn configure(settings: &Settings, home: &GardenId, machine: &str, input: AgentsConfigureInput) -> Result<AgentsConfigureAnswer, Refusal> {
    let invalid = |why: String| Refusal { kind: RefusalKind::Invalid, why };
    if input.machine != machine {
        return Err(invalid(format!("agents.configure reaches only this machine, {machine}; configure {} from its own daemon", input.machine)));
    }
    let others = [
        ("default", input.default.is_some()),
        ("ladders", input.ladders.is_some()),
        ("handoff", input.handoff.is_some()),
        ("release", input.release.is_some()),
        ("permissions", input.permissions.is_some()),
        ("proxied", input.proxied.is_some()),
    ];
    if let Some((part, _)) = others.iter().find(|(_, given)| *given) {
        return Err(invalid(format!("agents.configure here writes only mcpServers; {part} is chosen in Settings")));
    }
    if let Some(servers) = input.mcp_servers {
        let value = serde_json::to_value(servers.unwrap_or_default()).map_err(|error| invalid(error.to_string()))?;
        apart(settings, home, &MCP_SERVERS, &value)?;
        if let Answer::Refused(refusal) = settings.write(Scope::Home, &MCP_SERVERS, &[], value).await {
            return Err(refusal);
        }
    }
    Ok(AgentsConfigureAnswer { hosts: vec![AgentsConfigureAnswerHostsItem { machine: machine.to_owned(), local: true }], unreachable: Vec::new() })
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use std::sync::Arc;

    use serde_json::json;
    use tend_sdk::Answer;
    use tend_settings::{Scope, Settings};
    use tend_state::Writer;
    use tend_wire::r#gen::types::{AgentsConfigureInput, McpServerInput};
    use tend_wire::next::GardenId;
    use tend_world::{Install, World};

    use super::{MCP_SERVERS, apart, configure, declared};

    async fn settings() -> (tempfile::TempDir, Settings) {
        let dir = tempfile::tempdir().unwrap();
        let w = World::fake().world;
        let (state, _) = Writer::open(&Install::under(dir.path()).state_dir(), &w).await.unwrap();
        let proxied = tool_proxied::toolset(Arc::new(tool_proxied::MemorySecrets::default()), Vec::new());
        let settings = Settings::new(Arc::new(state), &[super::toolset(), proxied], &[]).unwrap();
        (dir, settings)
    }

    fn home() -> GardenId {
        GardenId::from_static("home")
    }

    fn input(servers: Option<Option<std::collections::BTreeMap<String, McpServerInput>>>) -> AgentsConfigureInput {
        AgentsConfigureInput {
            default: None,
            ladders: None,
            handoff: None,
            release: None,
            permissions: None,
            proxied: None,
            mcp_servers: servers,
            machine: "mac".to_owned(),
        }
    }

    fn refused_why(at: &Result<(), tend_wire::next::Refusal>) -> String {
        at.as_ref().unwrap_err().why.clone()
    }

    #[tokio::test]
    async fn a_server_named_as_tends_own_or_both_declared_and_proxied_is_refused_naming_it_whichever_is_written_first() {
        let (_dir, settings) = settings().await;
        let proxied = tool_proxied::servers_setting();

        assert!(refused_why(&apart(&settings, &home(), &MCP_SERVERS, &json!({ "tend": { "url": "https://x.test" } }))).contains("tend"));

        let caras = json!({ "caras": { "url": "https://mcp.caras.app/mcp" } });
        let written = settings.write(Scope::Home, &proxied, &[], caras.clone()).await;
        assert!(matches!(written, Answer::Done(_)), "{written:?}");
        assert!(refused_why(&apart(&settings, &home(), &MCP_SERVERS, &caras)).contains("caras"), "declared after proxied");

        settings.write(Scope::Home, &proxied, &[], json!({})).await;
        settings.write(Scope::Home, &MCP_SERVERS, &[], caras.clone()).await;
        assert!(refused_why(&apart(&settings, &home(), &proxied, &caras)).contains("caras"), "proxied after declared");
        assert!(apart(&settings, &home(), &proxied, &json!({ "notes": { "url": "https://notes.test" } })).is_ok());
    }

    #[tokio::test]
    async fn a_name_or_server_a_launch_could_not_carry_is_refused() {
        let (_dir, settings) = settings().await;
        for bad in [
            json!({ "bad.name": { "url": "https://x.test" } }),
            json!({ "notes": { "url": "file:///etc/passwd" } }),
            json!({ "notes": { "url": "https://x.test", "command": "both" } }),
            json!({ "notes": { "args": ["no command"] } }),
            json!(["not", "by", "name"]),
        ] {
            assert!(apart(&settings, &home(), &MCP_SERVERS, &bad).is_err(), "{bad}");
        }
    }

    #[tokio::test]
    async fn agents_configure_writes_the_declared_servers_clears_them_and_refuses_what_settings_holds_here() {
        let (_dir, settings) = settings().await;
        let notes = McpServerInput { url: None, command: Some("notes-mcp".to_owned()), args: Some(vec!["--stdio".to_owned()]) };
        let answered = configure(&settings, &home(), "mac", input(Some(Some([("notes".to_owned(), notes)].into())))).await.unwrap();
        assert_eq!((answered.hosts[0].machine.as_str(), answered.hosts[0].local), ("mac", true));
        assert_eq!(declared(&settings, &home())["notes"], tend_programs::Declared::Stdio { command: "notes-mcp".to_owned(), args: vec!["--stdio".to_owned()] });

        configure(&settings, &home(), "mac", input(Some(None))).await.unwrap();
        assert!(declared(&settings, &home()).is_empty(), "a null clears them");

        let ladders = AgentsConfigureInput { handoff: Some(Some("builder".to_owned())), ..input(None) };
        assert!(configure(&settings, &home(), "mac", ladders).await.unwrap_err().why.contains("handoff"));
        let far = AgentsConfigureInput { machine: "devbox".to_owned(), ..input(None) };
        assert!(configure(&settings, &home(), "mac", far).await.unwrap_err().why.contains("devbox"));
    }
}
