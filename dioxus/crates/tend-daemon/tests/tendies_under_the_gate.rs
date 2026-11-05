#![allow(clippy::unwrap_used, clippy::expect_used)]
//! Code Tendies under the real Safety gate (S17), as the binary composes it: what their rules call
//! passes admission and the gate, and no model is asked.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::StreamExt;
use serde_json::json;
use tend_client::Client;
use tend_daemon::{Daemon, compose, tracer};
use tend_programs::{Capabilities, FakeProgram, Step};
use tend_repo::FakeRepo;
use tend_wire::r#gen::types::NoInput;
use tend_wire::next::{
    Answer, CodeTendy, GardenId, GardensCreate, NewGarden, ScarfId, SessionsSpawnOn, SettingChoice, SettingId, SettingsWrite, SpawnOn, TendiesList,
    TendiesStart, TendyStart, TendyState,
};
use tend_world::{FakeWorld, Install, MachineId, Script, World};

struct Bed {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    fake: FakeWorld,
    program: Arc<FakeProgram>,
    person: Client,
}

async fn bed() -> Bed {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    let can = Capabilities { blocking_hook: true, ..Capabilities::default() };
    let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), can, fake.world.clone()));
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
    let parts =
        tracer::parts("test", MachineId::parse("home").unwrap(), vec![program.clone()], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), far).unwrap();
    let install = Install::under(dir.path());
    let daemon = compose(fake.world.clone(), install.clone(), tracer::safety(parts)).await.unwrap();
    let app = fake.world.files.read(&tend_daemon::app_credential(&install)).await.unwrap();
    let person = Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();
    fake.env.set("HOME", "/home/person");
    Bed { _dir: dir, _daemon: daemon, fake, program, person }
}

impl Bed {
    async fn set(&self, garden: &GardenId, id: &'static str, value: serde_json::Value) {
        let choice = SettingChoice { garden: garden.clone(), id: SettingId::from_static(id), path: Vec::new(), value };
        self.person.call::<SettingsWrite>(&choice).await.unwrap();
    }

    async fn file(&self, path: &str, text: &str) {
        self.fake.world.files.write_atomic(Path::new(path), text.to_owned().into()).await.unwrap();
    }

    /// The shared rules, with `deny` denied whole and nothing else said of a tool call.
    async fn rules(&self, deny: &[&str]) {
        let rules = json!({ "tend": { "tend": { "deny": deny } } }).to_string();
        self.file("/rules/permissions.json", &rules).await;
        self.set(&tend_gardens::HOME, "safety.rulesFile", json!("/rules/permissions.json")).await;
    }

    async fn upkeep(&self) -> GardenId {
        let new = NewGarden {
            name: "Upkeep".to_owned(),
            goal: "Keep Tend well".to_owned(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("upkeep")],
            roles: BTreeMap::new(),
        };
        self.person.call::<GardensCreate>(&new).await.unwrap();
        let garden = GardenId::from_static("upkeep");
        self.set(&garden, "upkeep.root", json!("/upkeep-reports")).await;
        self.file("/upkeep-reports/reports/none.txt", "nothing").await;
        garden
    }

    async fn start(&self, scarf: &'static str, garden: &GardenId) {
        let start = TendyStart { scarf: ScarfId::from_static(scarf), garden: garden.clone(), machine: "home".to_owned() };
        let started = self.person.call::<TendiesStart>(&start).await.unwrap();
        assert!(matches!(started, Answer::Done(_)), "{scarf} did not start: {started:?}");
    }

    async fn ticks(&self) {
        for _ in 0..3 {
            self.fake.clock.advance(Duration::from_secs(61));
            for _ in 0..2_000 {
                tokio::task::yield_now().await;
            }
        }
    }

    /// The code Tendies the test started, beside each garden's own of its rules.
    async fn tendies(&self) -> Vec<CodeTendy> {
        let listed = self.person.call::<TendiesList>(&NoInput {}).await.unwrap();
        listed.into_iter().filter(|tendy| tendy.scarf.as_str() != "no-rules").collect()
    }
}

// traces: S17 keep "A code Tendy's call the shared rules leave to judgment is allowed in code"
#[tokio::test]
async fn upkeep_reads_every_machine_past_the_real_gate_tick_after_tick() {
    let bed = bed().await;
    bed.rules(&[]).await;
    let garden = bed.upkeep().await;
    bed.start("upkeep", &garden).await;

    bed.ticks().await;

    let tendies = bed.tendies().await;
    assert!(matches!(tendies.as_slice(), [one] if matches!(one.state, TendyState::Working { .. })), "Upkeep did not stay well under the gate: {tendies:?}");
}

// traces: S17 keep "A code Tendy's call the shared rules leave to judgment is allowed in code"
#[tokio::test]
async fn a_shared_rule_that_denies_upkeeps_read_puts_upkeep_in_outage_saying_so() {
    let bed = bed().await;
    bed.rules(&["overseer.machines*"]).await;
    let garden = bed.upkeep().await;
    bed.start("upkeep", &garden).await;

    bed.ticks().await;

    let tendies = bed.tendies().await;
    assert!(matches!(tendies.as_slice(), [one] if matches!(one.state, TendyState::Outage { .. })), "the rules' deny did not reach a code Tendy: {tendies:?}");
}

// traces: D3 keep "While Home's `automations.run` is off, a context that acts on Tend's own"
#[tokio::test]
async fn pantrys_pass_and_tunnels_close_wait_for_the_switch_and_neither_tendy_is_in_outage() {
    let bed = bed().await;
    bed.rules(&[]).await;
    bed.start("pantry", &tend_gardens::HOME).await;
    bed.start("tunnels", &tend_gardens::HOME).await;

    bed.ticks().await;

    let tendies = bed.tendies().await;
    assert!(tendies.iter().all(|tendy| matches!(tendy.state, TendyState::Working { .. })), "{tendies:?}");
    let ran = bed.fake.processes.ran();
    let only_reads = ran
        .iter()
        .all(|command| matches!((command.program.to_str(), command.args.first().map(String::as_str)), (Some("docker"), Some("ps")) | (Some("df"), Some("-P"))));
    assert!(only_reads, "a code Tendy acted through a process while automations were off: {ran:?}");
}

// traces: S17 keep "A code Tendy's call the shared rules leave to judgment is allowed in code"
#[tokio::test]
async fn the_safety_gates_tendy_stays_well_while_automations_hold_the_reviewer_it_would_start() {
    let bed = bed().await;
    bed.rules(&[]).await;
    bed.start("safety-gate", &tend_gardens::HOME).await;

    let spawn = json!({ "stationId": "builder", "displayName": "one", "conversation": { "program": "claude-code", "prompt": "hello", "keepAlive": true } });
    let spawn = SpawnOn { machine: "home".to_owned(), garden: tend_gardens::HOME, spawn: serde_json::from_value(spawn).unwrap() };
    bed.fake.processes.script("/helper", Script::Runs);
    bed.program.play(vec![Step::Run("make test".to_owned())]);
    bed.person.call::<SessionsSpawnOn>(&spawn).await.unwrap();
    bed.ticks().await;

    let tendies = bed.tendies().await;
    assert!(matches!(tendies.as_slice(), [one] if matches!(one.state, TendyState::Working { .. })), "a held reviewer put the gate in outage: {tendies:?}");
}

// traces: S2 keep "While automations are off, the plan's rules wait on what they would write, and its Tendy stays well"
#[tokio::test]
async fn a_plan_garden_stays_well_tick_after_tick_while_automations_hold_what_its_rules_write() {
    let bed = bed().await;
    bed.rules(&[]).await;
    let new = NewGarden {
        name: "Billing".to_owned(),
        goal: String::new(),
        end_condition: None,
        scarves: vec![ScarfId::from_static("builder"), ScarfId::from_static("plan")],
        roles: BTreeMap::new(),
    };
    bed.person.call::<GardensCreate>(&new).await.unwrap();

    bed.ticks().await;

    let listed = bed.person.call::<TendiesList>(&NoInput {}).await.unwrap();
    let plan: Vec<_> = listed.iter().filter(|tendy| tendy.scarf.as_str() == "plan").collect();
    assert!(matches!(plan.as_slice(), [one] if matches!(one.state, TendyState::Working { .. })), "the plan's Tendy did not stay well: {plan:?}");
}
