//! `cargo xtask boundaries`: who may depend on whom, as the crate layout in modules.md lists it. A
//! scarf depends on `tend-sdk` and tools, never on another scarf (KI-B); a tool on `tend-sdk` and
//! other tools; `tend-sdk` on `tend-wire` and `tend-world`; an adapter on its port crate and
//! `tend-world`; only `tend-daemon` (R2) on a scarf, a tool or an adapter; nothing on `tend-app` or
//! `tests/acceptance`; and every third-party crate comes from `[workspace.dependencies]`. The member
//! rules are about workspace members; third-party crates answer only to the last one.

use crate::workspace::{Kind, Member, On, Workspace, kind_of};

const SDK: &str = "crates/tend-sdk";
const SDK_DEPS: &[&str] = &["crates/tend-wire", "crates/tend-world"];
const WORLD: &str = "crates/tend-world";
const PORTS: &[&str] = &["crates/tend-programs", "crates/tend-terminal", "crates/tend-repo", "crates/tend-link"];
const DAEMON: &str = "crates/tend-daemon";
const APP: &str = "crates/tend-app";
const ACCEPTANCE: &str = "tests/acceptance";

fn why(from: &Member, to: &str) -> Option<&'static str> {
    match (from.kind, kind_of(to)) {
        _ if to == ACCEPTANCE => Some("nothing depends on tests/acceptance"),
        _ if to == APP => Some("nothing depends on tend-app, the app's root"),
        (Kind::Scarf, Kind::Scarf) => Some("a scarf never depends on another scarf (KI-B); ask the owning scarf through a tool"),
        (Kind::Scarf, kind) if kind != Kind::Tool && to != SDK => Some("a scarf depends only on tend-sdk and tools"),
        (Kind::Tool, Kind::Scarf) => Some("a tool never depends on a scarf"),
        (Kind::Tool, kind) if kind != Kind::Tool && to != SDK => Some("a tool depends only on tend-sdk and other tools"),
        (Kind::Scarf | Kind::Tool, _) => None,
        (Kind::Adapter, _) if to != WORLD && !PORTS.contains(&to) => Some("an adapter depends only on its port crate and tend-world"),
        (_, Kind::Scarf | Kind::Tool | Kind::Adapter) if from.dir != DAEMON => Some("only tend-daemon (R2) depends on a scarf, a tool or an adapter"),
        _ if from.dir == SDK && !SDK_DEPS.contains(&to) => Some("tend-sdk depends only on tend-wire and tend-world"),
        _ => None,
    }
}

pub fn check(ws: &Workspace) -> Vec<String> {
    let mut found = Vec::new();
    for member in &ws.members {
        for dep in &member.deps {
            match &dep.on {
                On::ThirdParty { declared: true } => {}
                On::ThirdParty { declared: false } => found.push(format!("{}: `{}` is not in [workspace.dependencies]", member.dir, dep.key)),
                On::Member(to) => found.extend(why(member, to).map(|why| format!("{} depends on {to}: {why}", member.dir))),
            }
        }
    }
    found
}
