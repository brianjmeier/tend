//! Tunnels on the Mac: `tunnel` and `closeTunnel` forward a remote machine's port to
//! `localhost` through the person's tunnel script, and `tunnels.list` names what is up. The tools
//! run where the scarf that picks them runs; a call from another machine reaches them over the
//! link, never through a file left for a later drain.

use std::sync::Arc;

use serde::Deserialize;
use serde_json::{Value, json};
use tend_sdk::wire::{Control, Done};
use tend_sdk::world::Command;
use tend_sdk::{Answer, BoxFuture, Cx, Hand, Refusal, RefusalKind, Schema, SettingDecl, SettingId, StoreFault, Tool, ToolId, Toolset, ToolsetId};

const SCRIPT: SettingId = SettingId::from_static("tunnels.script");
const HOST: SettingId = SettingId::from_static("tunnels.host");
const USER: SettingId = SettingId::from_static("tunnels.user");
const PORTS: std::ops::RangeInclusive<u16> = 1024..=65535;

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

/// The remote host and user, when both are set.
fn remote(cx: &Cx) -> Result<Option<(String, String)>, Refusal> {
    let named = |key: &SettingId| cx.setting::<Option<String>>(key).map(|value| value.filter(|value| !value.is_empty()));
    Ok(named(&HOST)?.zip(named(&USER)?))
}

/// The script and its environment, or the setting that is missing.
fn command(cx: &Cx, args: &[String]) -> Result<Command, Refusal> {
    let script: String = cx.setting(&SCRIPT)?;
    let Some((host, user)) = remote(cx)? else {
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

/// Every tunnel that is up, by port: none while no remote host is set, as none can be.
///
/// # Errors
///
/// `Unreachable` when the script cannot list them.
pub async fn list(cx: &Cx) -> Result<Vec<Tunnel>, Refusal> {
    if remote(cx)?.is_none() {
        return Ok(Vec::new());
    }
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

fn opener_key(port: u16) -> String {
    format!("opener:{port}")
}

fn kept(fault: StoreFault) -> Refusal {
    refusal(RefusalKind::Unreachable, format!("the tunnels could not keep who opened what: {fault:?}"))
}

/// Keeps the session that opened the tunnel on `port`, so it closes when that session ends; one the
/// person or Tend opens belongs to nobody.
fn opened_by(cx: &Cx, port: u16) -> Result<(), Refusal> {
    match &cx.caller().who {
        Hand::Session(session) => cx.store().put(&opener_key(port), json!(session.as_str())).map_err(kept),
        _ => cx.store().remove(&opener_key(port)).map_err(kept),
    }
}

#[derive(Clone, Copy)]
enum Which {
    Open,
    Close,
    List,
}

struct TunnelTool(Which);

impl Tool for TunnelTool {
    fn only_reads(&self) -> bool {
        matches!(self.0, Which::List)
    }

    fn id(&self) -> ToolId {
        ToolId::from_static(match self.0 {
            Which::Open => "tunnel",
            Which::Close => "closeTunnel",
            Which::List => "tunnels.list",
        })
    }

    fn input(&self) -> Schema {
        let (description, takes_port) = match self.0 {
            Which::Open => ("Forwards the remote machine's port to http://localhost:<port> on the person's Mac.", true),
            Which::Close => ("Stops the tunnel on a port.", true),
            Which::List => ("Every tunnel that is up, by port, with the session that opened it (by), if one did.", false),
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
                    Ok(port) => match open(cx, port).await {
                        Ok(url) => opened_by(cx, port).map(|()| Done::new("url", url)),
                        Err(refused) => Err(refused),
                    },
                    Err(refused) => Err(refused),
                },
                Which::Close => match port_of(input) {
                    Ok(port) => match close(cx, port).await {
                        Ok(()) => cx.store().remove(&opener_key(port)).map_err(kept).map(|()| Done::new("closed", port)),
                        Err(refused) => Err(refused),
                    },
                    Err(refused) => Err(refused),
                },
                Which::List => list(cx).await.map(|up| {
                    let listed = up.iter().map(|t| {
                        let by = cx.store().get(&opener_key(t.port)).unwrap_or(Value::Null);
                        json!({ "port": t.port, "pid": t.pid, "url": format!("http://localhost:{}", t.port), "by": by })
                    });
                    Done::new("tunnels", listed.collect::<Vec<_>>())
                }),
            };
            done.map_or_else(Answer::Refused, Answer::Done)
        })
    }
}

pub fn toolset() -> Toolset {
    let setting = |id: SettingId, label: &str, default: Value| SettingDecl { id, label: label.to_owned(), default, control: Control::Text };
    Toolset {
        id: ToolsetId::from_static("tunnels"),
        tools: vec![Arc::new(TunnelTool(Which::Open)), Arc::new(TunnelTool(Which::Close)), Arc::new(TunnelTool(Which::List))],
        settings: vec![
            setting(SCRIPT, "The tunnel script on this Mac", json!("tunnel")),
            setting(HOST, "The remote machine the tunnels reach", Value::Null),
            setting(USER, "Your user on the remote machine", Value::Null),
        ],
        secrets: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches, no_input};

    use super::{PortInput, toolset};

    #[test]
    fn every_tunnel_tool_declares_the_input_it_decodes() {
        let inputs = [("tunnel", input::<PortInput>()), ("closeTunnel", input::<PortInput>()), ("tunnels.list", no_input())];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
