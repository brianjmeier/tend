//! Tunnels on the Mac: `tunnel` and `closeTunnel` forward a remote machine's port to
//! `localhost` through the person's tunnel script, and `tunnels.list` names what is up. The tools
//! run where the scarf that picks them runs; a call from another machine reaches them over the
//! link, never through a file left for a later drain.

use std::sync::Arc;

use serde::Deserialize;
use serde_json::{Value, json};
use tend_sdk::wire::{Control, Done, IdError};
use tend_sdk::world::Command;
use tend_sdk::{Answer, BoxFuture, Cx, Refusal, RefusalKind, Schema, SettingDecl, SettingId, Tool, ToolId, Toolset};

const SCRIPT: &str = "tunnels.script";
const HOST: &str = "tunnels.host";
const USER: &str = "tunnels.user";
const PORTS: std::ops::RangeInclusive<u16> = 1024..=65535;

/// An id from a literal this crate spells; its tests parse every one.
fn id<T: std::str::FromStr<Err = IdError>>(text: &str) -> T {
    text.parse().unwrap_or_else(|error| panic!("{error}"))
}

fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

/// A tunnel that is up: `http://localhost:<port>` reaches the remote machine's `<port>`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Tunnel {
    pub port: u16,
    pub pid: u32,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct PortInput {
    port: i64,
}

fn port_of(input: Value) -> Result<u16, Refusal> {
    let asked: PortInput = serde_json::from_value(input).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))?;
    u16::try_from(asked.port)
        .ok()
        .filter(|port| PORTS.contains(port))
        .ok_or_else(|| refusal(RefusalKind::Invalid, format!("{} is no port a tunnel takes: ask for a whole number from 1024 to 65535", asked.port)))
}

/// The script and its environment, or the setting that is missing.
fn command(cx: &Cx, args: &[String]) -> Result<Command, Refusal> {
    let script: String = cx.setting(&id(SCRIPT));
    let named = |key: &str| cx.setting::<Option<String>>(&id(key)).filter(|value| !value.is_empty());
    let (Some(host), Some(user)) = (named(HOST), named(USER)) else {
        return Err(refusal(RefusalKind::Invalid, format!("the tunnel script needs the remote host and user: set {HOST} and {USER} in Home's settings")));
    };
    Ok(Command::new(script, "/").args(args.iter().cloned()).env("WORK_HOST", host).env("WORK_USER", user))
}

/// What the script said, out and err together, for a refusal's cause.
fn said(out: &tend_sdk::world::Output) -> String {
    format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr)).trim().to_owned()
}

/// Opens a tunnel on `port`.
///
/// # Errors
///
/// `Invalid` when the host or user is not set; `Unreachable` when the tunnel did not come up,
/// with what the script said.
pub async fn open(cx: &Cx, port: u16) -> Result<String, Refusal> {
    let out = cx.world().processes.run(command(cx, &[port.to_string()])?).await;
    let stdout = String::from_utf8_lossy(&out.stdout);
    let up = stdout.split("up (PID ").nth(1).is_some_and(|rest| rest.split(')').next().is_some_and(|pid| pid.parse::<u32>().is_ok()));
    match out.succeeded() && up {
        true => Ok(format!("http://localhost:{port}")),
        false => Err(refusal(RefusalKind::Unreachable, format!("The tunnel on :{port} did not come up: {}", said(&out)))),
    }
}

/// Stops the tunnel on `port`; one that is not up is already closed.
///
/// # Errors
///
/// As `open`, when the script could not stop it.
pub async fn close(cx: &Cx, port: u16) -> Result<(), Refusal> {
    let out = cx.world().processes.run(command(cx, &["stop".to_owned(), port.to_string()])?).await;
    match out.succeeded() || said(&out).starts_with("No tunnel on ") {
        true => Ok(()),
        false => Err(refusal(RefusalKind::Unreachable, format!("The tunnel on :{port} could not be stopped: {}", said(&out)))),
    }
}

/// Every tunnel that is up, by port.
///
/// # Errors
///
/// As `open`, when the script cannot list them.
pub async fn list(cx: &Cx) -> Result<Vec<Tunnel>, Refusal> {
    let out = cx.world().processes.run(command(cx, &["ls".to_owned()])?).await;
    if !out.succeeded() {
        return Err(refusal(RefusalKind::Unreachable, format!("tunnel ls failed: {}", said(&out))));
    }
    let mut up: Vec<Tunnel> = String::from_utf8_lossy(&out.stdout)
        .lines()
        .filter_map(|line| match line.split_whitespace().collect::<Vec<_>>().as_slice() {
            [port, "PID", pid] => Some(Tunnel { port: port.strip_prefix(':')?.parse().ok()?, pid: pid.parse().ok()? }),
            _ => None,
        })
        .collect();
    up.sort_by_key(|tunnel| tunnel.port);
    Ok(up)
}

#[derive(Clone, Copy)]
enum Which {
    Open,
    Close,
    List,
}

struct TunnelTool(Which);

impl Tool for TunnelTool {
    fn id(&self) -> ToolId {
        id(match self.0 {
            Which::Open => "tunnel",
            Which::Close => "closeTunnel",
            Which::List => "tunnels.list",
        })
    }

    fn input(&self) -> Schema {
        let (description, takes_port) = match self.0 {
            Which::Open => ("Forwards the remote machine's port to http://localhost:<port> on the person's Mac.", true),
            Which::Close => ("Stops the tunnel on a port.", true),
            Which::List => ("Every tunnel that is up, by port.", false),
        };
        let mut schema = json!({ "type": "object", "additionalProperties": false, "description": description });
        if takes_port {
            schema["required"] = json!(["port"]);
            schema["properties"] = json!({ "port": { "type": "integer", "minimum": 1024, "maximum": 65535 } });
        }
        Schema(schema)
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            let done = match self.0 {
                Which::Open => match port_of(input) {
                    Ok(port) => open(cx, port).await.map(|url| Done::new("url", url)),
                    Err(refused) => Err(refused),
                },
                Which::Close => match port_of(input) {
                    Ok(port) => close(cx, port).await.map(|()| Done::new("closed", port)),
                    Err(refused) => Err(refused),
                },
                Which::List => list(cx).await.map(|up| {
                    Done::new(
                        "tunnels",
                        up.iter().map(|t| json!({ "port": t.port, "pid": t.pid, "url": format!("http://localhost:{}", t.port) })).collect::<Vec<_>>(),
                    )
                }),
            };
            done.map_or_else(Answer::Refused, Answer::Done)
        })
    }
}

pub fn toolset() -> Toolset {
    let setting = |key: &str, label: &str, default: Value| SettingDecl { id: id::<SettingId>(key), label: label.to_owned(), default, control: Control::Text };
    Toolset {
        tools: vec![Arc::new(TunnelTool(Which::Open)), Arc::new(TunnelTool(Which::Close)), Arc::new(TunnelTool(Which::List))],
        settings: vec![
            setting(SCRIPT, "The tunnel script on this Mac", json!("tunnel")),
            setting(HOST, "The remote machine the tunnels reach", Value::Null),
            setting(USER, "Your user on the remote machine", Value::Null),
        ],
        secrets: Vec::new(),
    }
}
