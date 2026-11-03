//! The Tunnels code Tendy in a fake garden running the real tunnel tools (T10) over a scripted
//! tunnel script.

use futures::executor::block_on;
use serde_json::json;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Bytes, Exit, Output, Script};
use tend_sdk::{Answer, Cx, Event, Hand, MachineId, Outcome, RefusalKind, RosterEntry, SessionId, WorkState};

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

fn ends(code: i32, stdout: &str, stderr: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(code), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::from(stderr.to_owned()) })
}

struct Mac {
    garden: Garden,
    tendy: Cx,
}

impl Mac {
    fn new() -> Mac {
        let agent = fixture::scarf("builder", &["tunnel"], Vec::new());
        let garden = Garden::new(vec![tool_tunnels::toolset()], vec![scarf_tunnels::scarf(), agent]);
        garden.choose(id("tunnels.host"), json!("devbox"));
        garden.choose(id("tunnels.user"), json!("brian"));
        let processes = &garden.world().processes;
        processes.script_args("tunnel", ["stop"], ends(0, "", ""));
        processes.script_args("tunnel", ["ls"], ends(0, ":3000 PID 30\n:4000 PID 40\n:5000 PID 50\n", ""));
        let tendy = garden.wear(&id("tunnels")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        Mac { garden, tendy }
    }

    /// An agent on the roster that opened a tunnel on `port`.
    fn agent_with_tunnel(&self, port: u16) -> SessionId {
        let cx = self.garden.wear(&id("builder")).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        let Hand::Session(session) = cx.caller().who.clone() else { panic!("a worn scarf is a session") };
        self.garden.roster().put(RosterEntry {
            id: session.clone(),
            callsign: format!("agent-{port}"),
            scarf: id("builder"),
            garden: id("workers"),
            host: MachineId::parse("devbox").unwrap_or_else(|error| panic!("{error}")),
            worktree: None,
            state: WorkState::Working { verb: "serving".to_owned() },
            parent: None,
        });
        self.garden.world().processes.script_args("tunnel", [port.to_string()], ends(0, &format!("Tunnel :{port} up (PID 1)\n"), ""));
        assert!(matches!(block_on(cx.call(&id("tunnel"), json!({ "port": port }))), Answer::Done(_)));
        session
    }

    fn emit(&self, event: Event) -> Vec<Outcome> {
        block_on(self.garden.emit(&self.tendy, event)).into_iter().map(|(_, outcome)| outcome).collect()
    }

    fn ended(&self, session: &SessionId) -> Vec<Outcome> {
        self.garden.roster().remove(session);
        self.emit(Event::SessionChanged { session: session.clone(), state: WorkState::Done { handed_to: None } })
    }

    /// The ports the tunnel script was told to stop.
    fn stopped(&self) -> Vec<String> {
        let ran = self.garden.world().processes.ran();
        ran.into_iter().filter(|cmd| cmd.args.first().map(String::as_str) == Some("stop")).filter_map(|cmd| cmd.args.get(1).cloned()).collect()
    }
}

#[test]
fn an_agents_tunnel_closes_when_the_agent_ends_and_every_other_tunnel_stays() {
    let mac = Mac::new();
    let ending = mac.agent_with_tunnel(3000);
    mac.agent_with_tunnel(4000);
    assert_eq!(mac.ended(&ending), [Outcome::Settled]);
    assert_eq!(mac.stopped(), ["3000"], "the other agent's tunnel and the person's :5000 stay up");
}

#[test]
fn a_tunnel_whose_agent_left_without_a_word_closes_on_the_next_tick() {
    let mac = Mac::new();
    let gone = mac.agent_with_tunnel(3000);
    mac.garden.roster().remove(&gone);
    assert_eq!(mac.emit(Event::Tick { at: mac.tendy.world().clock.wall() }), [Outcome::Settled]);
    assert_eq!(mac.stopped(), ["3000"]);
}

#[test]
fn an_agent_whose_state_changes_while_it_stays_keeps_its_tunnel_and_nothing_runs() {
    let mac = Mac::new();
    let agent = mac.agent_with_tunnel(3000);
    let ran = mac.garden.world().processes.ran().len();
    assert_eq!(mac.emit(Event::SessionChanged { session: agent, state: WorkState::Idle }), [Outcome::Settled]);
    assert_eq!(mac.garden.world().processes.ran().len(), ran);
}

#[test]
fn a_tunnel_that_will_not_close_fails_the_run_naming_it_and_the_rest_still_close() {
    let mac = Mac::new();
    let first = mac.agent_with_tunnel(3000);
    let second = mac.agent_with_tunnel(4000);
    mac.garden.world().processes.script_args("tunnel", ["stop", "3000"], ends(1, "", "kill: permission denied"));
    mac.garden.roster().remove(&first);
    let outcomes = mac.ended(&second);
    let [Outcome::Failed(refusal)] = outcomes.as_slice() else { panic!("{outcomes:?}") };
    assert_eq!(refusal.kind, RefusalKind::Unreachable);
    assert!(refusal.why.contains(":3000") && refusal.why.contains("permission denied"), "{}", refusal.why);
    assert_eq!(mac.stopped(), ["3000", "4000"]);
}

#[test]
fn with_no_remote_host_set_a_tick_settles_and_runs_nothing() {
    let garden = Garden::new(vec![tool_tunnels::toolset()], vec![scarf_tunnels::scarf()]);
    let cx = garden.wear(&id("tunnels")).unwrap_or_else(|refusal| panic!("{refusal:?}"));

    let ran = block_on(garden.emit(&cx, Event::Tick { at: tend_sdk::At::constant(1_767_603_600, 0) }));

    assert!(ran.iter().all(|(_, outcome)| matches!(outcome, Outcome::Settled)), "{ran:?}");
    assert!(garden.world().processes.ran().is_empty());
}
