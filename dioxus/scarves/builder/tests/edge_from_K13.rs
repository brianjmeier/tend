//! K13's edges T8 -> S8 and T10 -> S8: what the Builder takes from Pantry's database tools and the
//! Mac's tunnel tools. The Builder is an agent scarf that picks the agents' tools (`database`,
//! `releaseDatabase`, `tunnel`, `closeTunnel`) and reaches the real tools through them, as its own
//! session. Pantry's pool (`pool.status`, `pool.reclaim`) is Pantry's Tendy's, and the tunnel list
//! is the person's (T10: "`tunnel` and `closeTunnel` for agents, Brian's open, close and list").
//! Workers' pantry and tunnels switches are not migrated: the tools are always picked.

use std::path::PathBuf;
use std::str::FromStr;

use futures::executor::block_on;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::Bytes;
use tend_sdk::{Answer, Brief, Cx, GardenId, Hand, MachineId, RefusalKind, RoleName, RosterEntry, SessionId, ToolId, Value, Work, WorkState};

const AGENTS_TOOLS: [&str; 4] = ["database", "releaseDatabase", "tunnel", "closeTunnel"];
const NOT_THE_AGENTS: [&str; 3] = ["pool.status", "pool.reclaim", "tunnels.list"];

fn tool(id: &str) -> ToolId {
    ToolId::parse(id).unwrap_or_else(|error| panic!("{error}"))
}

fn input(text: &str) -> Value {
    Value::from_str(text).unwrap_or_else(|error| panic!("{error}"))
}

fn garden() -> Garden {
    let sender = fixture::scarf("sender", &[], Vec::new());
    Garden::new(vec![tool_databases::toolset(), tool_tunnels::toolset()], vec![scarf_builder::scarf(), sender])
}

fn builder(garden: &Garden) -> Cx {
    garden.wear(&scarf_builder::scarf().id).unwrap_or_else(|refusal| panic!("{refusal:?}"))
}

fn refusal_kind(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(refusal) => Some(&refusal.kind),
        _ => None,
    }
}

#[test]
fn the_builder_picks_the_agents_database_and_tunnel_tools() {
    let picks = scarf_builder::scarf().tools;
    let missing: Vec<&str> = AGENTS_TOOLS.into_iter().filter(|id| !picks.contains(&tool(id))).collect();
    assert!(missing.is_empty(), "the Builder does not pick {missing:?}");
}

#[test]
fn the_builder_picks_neither_pantrys_pool_tools_nor_the_persons_tunnel_list() {
    let picks = scarf_builder::scarf().tools;
    let extra: Vec<&str> = NOT_THE_AGENTS.into_iter().filter(|id| picks.contains(&tool(id))).collect();
    assert!(extra.is_empty(), "the Builder picks {extra:?}, which are not the agents' tools");
}

#[test]
fn the_builder_declares_no_switch_for_databases_or_tunnels() {
    let scarf = scarf_builder::scarf();
    let switches: Vec<String> = scarf
        .settings
        .iter()
        .map(|setting| setting.id.to_string())
        .filter(|id| ["pantry", "database", "tunnel"].iter().any(|word| id.to_lowercase().contains(word)))
        .collect();
    assert!(switches.is_empty(), "Workers' pantry/tunnels switches are not migrated, yet the Builder declares {switches:?}");
}

#[test]
fn a_builders_database_call_reaches_pantrys_tool_and_its_pool_calls_are_denied() {
    let garden = garden();
    let cx = builder(&garden);

    let database = block_on(cx.call(&tool("database"), input(r#"{ "needs": "db" }"#)));
    let Answer::Refused(refusal) = &database else { panic!("a session off the roster, with no databases.root set, is refused by Pantry: {database:?}") };
    assert_ne!(refusal.kind, RefusalKind::Denied, "the Builder's pick reaches T8: {refusal:?}");

    let reclaim = block_on(cx.call(&tool("pool.reclaim"), input("{}")));
    assert_eq!(refusal_kind(&reclaim), Some(&RefusalKind::Denied), "{reclaim:?}");
    assert!(garden.world().processes.ran().is_empty(), "nothing ran for a Builder's database calls");
}

#[test]
fn a_builders_tunnel_call_reaches_the_tunnel_tool_and_the_list_is_denied() {
    let garden = garden();
    let cx = builder(&garden);

    let low_port = block_on(cx.call(&tool("tunnel"), input(r#"{ "port": 80 }"#)));
    let Answer::Refused(refusal) = &low_port else { panic!("port 80 is refused by T10: {low_port:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid, "{refusal:?}");
    assert!(refusal.why.contains("1024"), "the refusal is T10's own, naming the ports it takes: {}", refusal.why);

    let close = block_on(cx.call(&tool("closeTunnel"), input(r#"{ "port": 80 }"#)));
    assert_eq!(refusal_kind(&close), Some(&RefusalKind::Invalid), "closeTunnel reaches T10 too: {close:?}");

    let list = block_on(cx.call(&tool("tunnels.list"), input("{}")));
    assert_eq!(refusal_kind(&list), Some(&RefusalKind::Denied), "the tunnel list is the person's: {list:?}");
    assert!(garden.world().processes.ran().is_empty(), "nothing ran for a refused port or a denied list");
}

#[test]
fn work_handed_to_the_builder_may_name_the_agents_database_and_tunnel_tools() {
    let garden = garden();
    let builders: GardenId = "garden".parse().unwrap_or_else(|error| panic!("{error:?}"));
    let role: RoleName = "builder".parse().unwrap_or_else(|error| panic!("{error:?}"));
    garden.bind(builders.clone(), role.clone(), scarf_builder::scarf().id);
    let sender = garden.wear(&"sender".parse().unwrap_or_else(|error| panic!("{error:?}"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let work = |text: &str| Work { title: "PR o/r#7".to_owned(), brief: Brief::new(text), report: None };

    let named = "Lease one with `database`, give it back with `releaseDatabase`, open `tunnel` on 3000 and `closeTunnel` when done.";
    let answer = block_on(sender.hand_off(builders.clone(), role.clone(), work(named)));
    assert!(matches!(answer, Answer::Done(_)), "a brief naming the agents' tools reaches the Builder: {answer:?}");

    let answer = block_on(sender.hand_off(builders, role, work("Run `pool.reclaim` first.")));
    assert_eq!(refusal_kind(&answer), Some(&RefusalKind::Invalid), "a brief naming Pantry's pool tool is refused: {answer:?}");
}

#[test]
fn the_builders_skills_name_no_database_or_tunnel_tool_it_does_not_pick() {
    let scarf = scarf_builder::scarf();
    let foreign: Vec<(String, &str)> = scarf
        .skills
        .iter()
        .flat_map(|skill| {
            let brief = Brief::new(skill.body.clone());
            AGENTS_TOOLS
                .into_iter()
                .chain(NOT_THE_AGENTS)
                .filter(move |id| brief.names(&tool(id)))
                .map(move |id| (skill.name.to_string(), id))
                .collect::<Vec<_>>()
        })
        .filter(|(_, id)| !scarf.tools.contains(&tool(id)))
        .collect();
    assert!(foreign.is_empty(), "a skill tells the Builder to use tools it cannot call: {foreign:?}");
}

/// A Builder session on the roster, in its own worktree whose checkout holds one migration.
fn builder_on_the_roster(garden: &Garden, callsign: &str) -> (Cx, SessionId) {
    let cx = builder(garden);
    let Hand::Session(session) = cx.caller().who.clone() else { panic!("a worn Builder is a session") };
    let worktree = PathBuf::from(format!("/w/{callsign}"));
    let write = |path: PathBuf, text: &str| {
        block_on(garden.world().world.files.write_atomic(&path, Bytes::from(text.to_owned()))).unwrap_or_else(|error| panic!("{error}"));
    };
    write(worktree.join("supabase/config.toml"), "project_id = \"app\"\n[db]\nport = 54322\nmajor_version = 15\n");
    write(worktree.join("supabase/migrations/20260101000000_init.sql"), "-- init");
    garden.roster().put(RosterEntry {
        id: session.clone(),
        callsign: callsign.to_owned(),
        scarf: scarf_builder::scarf().id,
        garden: "garden".parse().unwrap_or_else(|error| panic!("{error:?}")),
        host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
        worktree: Some(worktree),
        state: WorkState::Working { verb: "fixing".to_owned() },
        parent: None,
    });
    (cx, session)
}

#[test]
fn a_builders_lease_is_its_own_another_builder_cannot_give_it_back_and_its_holder_can() {
    let pantry = fixture::scarf("pantry", &["pool.status"], Vec::new());
    let garden = Garden::new(vec![tool_databases::toolset(), tool_tunnels::toolset()], vec![scarf_builder::scarf(), pantry]);
    garden.choose("databases.root".parse().unwrap_or_else(|error| panic!("{error:?}")), input(r#""/pool""#));
    let (alpha, alpha_id) = builder_on_the_roster(&garden, "alpha");
    let (beta, _) = builder_on_the_roster(&garden, "beta");

    let asked = block_on(alpha.call(&tool("database"), input(r#"{ "needs": "db" }"#)));
    assert!(matches!(asked, Answer::Queued(_)), "a fresh lease answers at once, seeding in the background: {asked:?}");
    let pantry = garden.wear(&"pantry".parse().unwrap_or_else(|error| panic!("{error:?}"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
    let status = block_on(pantry.call(&tool("pool.status"), input("{}")));
    let Answer::Done(done) = &status else { panic!("{status:?}") };
    let lease = &done.fields()["pool"]["leases"][0];
    assert_eq!(lease["holder"].as_str(), Some(alpha_id.as_str()), "the lease is held by the Builder session that asked: {lease}");
    let id = lease["id"].as_str().unwrap_or_else(|| panic!("a lease has an id: {lease}")).to_owned();
    let give_back = format!(r#"{{ "lease": "{id}" }}"#);

    let by_beta = block_on(beta.call(&tool("releaseDatabase"), input(&give_back)));
    let Answer::Refused(refusal) = &by_beta else { panic!("another Builder may not give alpha's lease back: {by_beta:?}") };
    assert_eq!(refusal.kind, RefusalKind::Denied, "{refusal:?}");
    assert!(refusal.why.contains("alpha") || refusal.why.contains(alpha_id.as_str()), "the refusal names who may: {}", refusal.why);

    let by_alpha = block_on(alpha.call(&tool("releaseDatabase"), input(&give_back)));
    assert!(matches!(by_alpha, Answer::Done(_)), "the holder gives its own lease back: {by_alpha:?}");
}
