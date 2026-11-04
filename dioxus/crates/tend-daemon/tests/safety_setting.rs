#![allow(clippy::unwrap_used, clippy::expect_used)]
//! The Safety checker always stands and Yolo is its setting, on the daemon's real composition with
//! the real Safety gate: a garden picks no checker, so none goes unjudged; a garden the person puts on
//! Yolo runs what the rules deny, and no other garden is touched; only the person's credential
//! sets it.

use std::path::PathBuf;
use std::sync::Arc;

use futures::StreamExt;
use futures::future::BoxFuture;
use serde_json::{Value, json};
use tend_client::{Client, McpPosted};
use tend_daemon::{Daemon, compose, tracer};
use tend_programs::{Capabilities, FakeProgram, LaunchPlan, LaunchRefusal, Program, ProgramEvent, ProgramName, Running, calls};
use tend_repo::FakeRepo;
use tend_wire::r#gen::permissions;
use tend_wire::r#gen::stations;
use tend_wire::r#gen::types::{NoInput, PermissionsJudgeInput, ProgramJudgment, ProgramJudgmentVerdict, StationsConfigureInput};
use tend_wire::next::{
    GardenEnding, GardenId, GardenSafety, GardenStart, GardensCreate, GardensEnd, GardensList, GardensSafety, GardensStart, NewGarden, SAFETY, SafetySetting,
    ScarfId, SessionsSpawnOn, SettingChoice, SettingId, SettingsWrite, SpawnOn, TemplateWriting, TemplatesWrite,
};
use tend_world::{Install, MachineId, Script, World};

/// A fake program whose port reads `Bash` as its command, as a real one does.
struct Reading(FakeProgram);

impl Program for Reading {
    fn name(&self) -> ProgramName {
        self.0.name()
    }

    fn can(&self) -> Capabilities {
        self.0.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        self.0.launch(plan)
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.0.translate(message)
    }

    fn own_call(&self, tool: &str, input: &Value) -> Option<calls::OwnCall> {
        Some(calls::read(&[("Bash", calls::Reading::Shell { field: "command" })], tool, input))
    }
}

struct Bed {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    program: Arc<Reading>,
    person: Client,
}

async fn bed() -> Bed {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    fake.env.set("HOME", "/home/person");
    fake.processes.script("/helper", Script::Runs);
    let can = Capabilities { blocking_hook: true, tools_list_changed: true, ..Capabilities::default() };
    let program = Arc::new(Reading(FakeProgram::new("claude-code".parse().unwrap(), can, fake.world.clone())));
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
    let parts =
        tracer::parts("test", MachineId::parse("home").unwrap(), vec![program.clone()], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), far).unwrap();
    let install = Install::under(dir.path());
    let daemon = compose(fake.world.clone(), install.clone(), tracer::home_tendies(tracer::safety(parts))).await.unwrap();
    let app = fake.world.files.read(&tend_daemon::app_credential(&install)).await.unwrap();
    let person = Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();
    Bed { _dir: dir, _daemon: daemon, program, person }
}

async fn settle() {
    for _ in 0..3_000 {
        tokio::task::yield_now().await;
    }
}

fn helper_of(plan: &LaunchPlan) -> Client {
    let socket = plan.mcp.args.iter().skip_while(|arg| *arg != "--socket").nth(1).unwrap();
    Client::for_session(socket, plan.mcp.env.get("TEND_SESSION_TOKEN").unwrap()).unwrap()
}

fn garden_id(name: &str) -> GardenId {
    name.parse().unwrap()
}

impl Bed {
    /// A garden that picks the Builder scarf alone, and no checker.
    async fn garden(&self, name: &str) -> GardenId {
        let new = NewGarden {
            name: name.to_owned(),
            goal: "Keep a test honest".to_owned(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("builder")],
            roles: Default::default(),
        };
        self.person.call::<GardensCreate>(&new).await.unwrap();
        garden_id(name)
    }

    /// A Builder agent in `garden`, and the client its helper holds.
    async fn agent(&self, garden: &GardenId, name: &str) -> Client {
        let before = self.program.0.launches().len();
        let spawn = json!({ "stationId": "builder", "displayName": name, "conversation": { "program": "claude-code", "cwd": "/work", "prompt": "hello", "keepAlive": true } });
        let spawn = SpawnOn { machine: "home".to_owned(), garden: garden.clone(), spawn: serde_json::from_value(spawn).unwrap() };
        self.person.call::<SessionsSpawnOn>(&spawn).await.unwrap();
        settle().await;
        helper_of(&self.program.0.launches()[before])
    }

    async fn yolo(&self, garden: &GardenId) {
        self.set_alone(garden, SafetySetting::Yolo).await.unwrap();
    }

    /// The person's switch of `garden` alone, through `settings.write`.
    async fn set_alone(&self, garden: &GardenId, to: SafetySetting) -> Result<(), String> {
        let choice = SettingChoice { garden: garden.clone(), id: SAFETY, path: Vec::new(), value: json!(to) };
        self.person.call::<SettingsWrite>(&choice).await.map(drop).map_err(|error| format!("{error:?}"))
    }

    /// The person's switch of `garden`, having been shown that it `carries` those gardens.
    async fn switch(&self, garden: &GardenId, safety: SafetySetting, carries: &[&GardenId]) -> Result<(), String> {
        let switch = GardenSafety { garden: garden.clone(), safety, carries: carries.iter().map(|each| (*each).clone()).collect() };
        self.person.call::<GardensSafety>(&switch).await.map(drop).map_err(|error| format!("{error:?}"))
    }

    /// A Home Tendy's helper, which suggests gardens.
    async fn home_tendy(&self) -> Client {
        let before = self.program.0.launches().len();
        let spawn = json!({ "stationId": "home", "displayName": "tendy", "conversation": { "program": "claude-code", "prompt": "hello", "keepAlive": true } });
        let spawn = SpawnOn { machine: "home".to_owned(), garden: tend_gardens::HOME, spawn: serde_json::from_value(spawn).unwrap() };
        self.person.call::<SessionsSpawnOn>(&spawn).await.unwrap();
        settle().await;
        helper_of(&self.program.0.launches()[before])
    }

    async fn safety_of(&self, garden: &GardenId) -> SafetySetting {
        let gardens = self.person.call::<GardensList>(&NoInput {}).await.unwrap();
        gardens.into_iter().find(|shown| shown.id == *garden).unwrap().safety
    }
}

fn command(line: &str) -> PermissionsJudgeInput {
    PermissionsJudgeInput { door: "claude-code".to_owned(), tool: "Bash".to_owned(), input: json!({ "command": line }), cwd: Some("/work".to_owned()) }
}

async fn run(agent: &Client, line: &str) -> ProgramJudgment {
    agent.call::<permissions::Judge>(&command(line)).await.unwrap()
}

async fn mcp_call(agent: &Client, tool: &str, arguments: Value) -> Value {
    let message = json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/call", "params": { "name": tool.replace('.', "_"), "arguments": arguments } });
    match agent.mcp(&message.to_string()).await {
        Ok(McpPosted::Answer(answer)) => serde_json::from_str::<Value>(&answer).unwrap()["result"]["structuredContent"].clone(),
        posted => panic!("{message} was not answered: {posted:?}"),
    }
}

/// A line the starter's rules leave to the checker.
const LEFT_TO_JUDGMENT: &str = "make deploy";
/// A line the starter's rules deny outright.
const DENIED: &str = "rm -r /tmp/sacrificial";

#[tokio::test]
async fn a_garden_that_picks_no_reviewer_still_has_its_calls_judged_by_one() {
    let bed = bed().await;
    let plain = bed.garden("plain").await;
    let agent = bed.agent(&plain, "writer").await;
    settle().await;
    let asking = tokio::spawn(async move { run(&agent, LEFT_TO_JUDGMENT).await });
    settle().await;

    let told: Vec<String> = bed.program.0.deliveries().into_iter().map(|delivery| delivery.text).collect();
    assert!(!told.iter().any(|words| words.contains("Safety cannot")), "{told:?}");
    let check = told.iter().flat_map(|words| words.lines()).find_map(|line| line.strip_prefix("Check ").map(str::to_owned));
    let check = check.unwrap_or_else(|| {
        panic!("no reviewer was handed the check: {:?}", told.iter().map(|words| words.chars().take(120).collect::<String>()).collect::<Vec<_>>())
    });
    let reviewer = bed.program.0.launches().last().cloned().unwrap();
    assert!(mcp_call(&helper_of(&reviewer), "safety.verdict", json!({ "check": check, "allow": false, "reason": "not today" })).await.get("done").is_some());

    let judged = asking.await.unwrap();
    assert_eq!(judged.verdict, ProgramJudgmentVerdict::Refused, "{judged:?}");
    assert!(judged.reason.contains("not today"), "the reviewer judged it: {judged:?}");
}

// traces: D3 keep "No call path skips the gate: every gated call goes admit, then gate, then tool"
#[tokio::test]
async fn under_yolo_what_the_rules_deny_runs_and_nothing_is_judged_while_another_garden_is_untouched() {
    let bed = bed().await;
    let (free, kept) = (bed.garden("free").await, bed.garden("kept").await);
    let (loose, watched) = (bed.agent(&free, "loose").await, bed.agent(&kept, "watched").await);
    let denied = run(&loose, DENIED).await;
    assert_eq!(denied.verdict, ProgramJudgmentVerdict::Refused, "judged is how a garden starts: {denied:?}");

    bed.yolo(&free).await;
    assert_eq!(bed.safety_of(&free).await, SafetySetting::Yolo);
    assert_eq!(bed.safety_of(&kept).await, SafetySetting::Reviewing);

    let reviewers = bed.program.0.launches().len();
    let ran = run(&loose, DENIED).await;
    assert_eq!(ran.verdict, ProgramJudgmentVerdict::Allowed, "{ran:?}");
    let left = run(&loose, LEFT_TO_JUDGMENT).await;
    assert_eq!(left.verdict, ProgramJudgmentVerdict::Allowed, "nothing is judged: {left:?}");
    assert_eq!(bed.program.0.launches().len(), reviewers, "Yolo starts no reviewer");

    let still = run(&watched, DENIED).await;
    assert_eq!(still.verdict, ProgramJudgmentVerdict::Refused, "another garden is not affected: {still:?}");
}

// traces: D13 keep "`Declarations::garden_alone` marks a choice no other garden reads, not even Home's"
#[tokio::test]
async fn a_garden_set_back_to_reviewing_under_a_yolo_home_is_judged_for_no_garden_reads_homes_setting() {
    let bed = bed().await;
    let kept = bed.garden("kept").await;
    let watched = bed.agent(&kept, "watched").await;
    bed.switch(&tend_gardens::HOME, SafetySetting::Yolo, &[&kept]).await.unwrap();
    bed.set_alone(&kept, SafetySetting::Reviewing).await.unwrap();
    assert_eq!(bed.safety_of(&tend_gardens::HOME).await, SafetySetting::Yolo);
    assert_eq!(bed.safety_of(&kept).await, SafetySetting::Reviewing, "a garden's own setting stands, whatever Home's says");
    assert_eq!(run(&watched, DENIED).await.verdict, ProgramJudgmentVerdict::Refused);
}

// traces: D20 keep "Switching a garden's Safety setting carries every garden made inside it"
#[tokio::test]
async fn switching_a_garden_carries_every_garden_inside_it_only_once_the_person_was_shown_each() {
    let bed = bed().await;
    let (billing, other) = (bed.garden("billing").await, bed.garden("other").await);
    let home = tend_gardens::HOME;
    let watched = bed.agent(&billing, "watched").await;

    let unnamed = bed.set_alone(&home, SafetySetting::Yolo).await;
    assert!(unnamed.as_ref().is_err_and(|why| why.contains("billing") && why.contains("other")), "a switch carried what it never named: {unnamed:?}");
    let stale = bed.switch(&home, SafetySetting::Yolo, &[&billing]).await;
    assert!(stale.as_ref().is_err_and(|why| why.contains("other")), "{stale:?}");
    assert_eq!(bed.safety_of(&home).await, SafetySetting::Reviewing, "a refused switch changes nothing");
    assert_eq!(bed.safety_of(&billing).await, SafetySetting::Reviewing);

    bed.switch(&home, SafetySetting::Yolo, &[&other, &billing]).await.unwrap();
    for garden in [&home, &billing, &other] {
        assert_eq!(bed.safety_of(garden).await, SafetySetting::Yolo, "{garden}");
    }
    assert_eq!(run(&watched, DENIED).await.verdict, ProgramJudgmentVerdict::Allowed, "the carried garden runs on Yolo");

    bed.set_alone(&other, SafetySetting::Reviewing).await.unwrap();
    bed.switch(&home, SafetySetting::Reviewing, &[&billing]).await.unwrap();
    for garden in [&home, &billing, &other] {
        assert_eq!(bed.safety_of(garden).await, SafetySetting::Reviewing, "{garden}");
    }
    assert_eq!(run(&watched, DENIED).await.verdict, ProgramJudgmentVerdict::Refused);
}

// traces: D20 keep "any garden can go Yolo alone under a reviewing one"
#[tokio::test]
async fn a_garden_goes_yolo_alone_under_a_reviewing_parent_and_an_agent_cannot_switch_one() {
    let bed = bed().await;
    let alone = bed.garden("alone").await;
    let agent = bed.agent(&alone, "loose").await;

    bed.set_alone(&alone, SafetySetting::Yolo).await.unwrap();
    assert_eq!(bed.safety_of(&tend_gardens::HOME).await, SafetySetting::Reviewing);
    assert_eq!(bed.safety_of(&alone).await, SafetySetting::Yolo);

    let switch = GardenSafety { garden: tend_gardens::HOME, safety: SafetySetting::Yolo, carries: Vec::new() };
    assert!(agent.call::<GardensSafety>(&switch).await.is_err(), "an agent's credential switched a garden");
    assert_eq!(bed.safety_of(&tend_gardens::HOME).await, SafetySetting::Reviewing);
}

#[tokio::test]
async fn a_garden_of_the_same_name_starts_reviewing_after_the_last_was_deleted_on_yolo() {
    let bed = bed().await;
    let free = bed.garden("free").await;
    bed.yolo(&free).await;
    bed.person.call::<GardensEnd>(&GardenEnding { garden: free.clone(), why: "done with it".to_owned() }).await.unwrap();
    let again = bed.garden("free").await;
    assert_eq!(bed.safety_of(&again).await, SafetySetting::Reviewing);
}

#[tokio::test]
async fn only_the_persons_credential_sets_yolo() {
    let bed = bed().await;
    let free = bed.garden("free").await;
    let agent = bed.agent(&free, "loose").await;

    let choice = SettingChoice { garden: free.clone(), id: SAFETY, path: Vec::new(), value: json!("yolo") };
    assert!(agent.call::<SettingsWrite>(&choice).await.is_err(), "an agent's credential wrote the setting");
    let at_home = StationsConfigureInput { name: "gate".to_owned(), values: [("safety".to_owned(), json!("yolo"))].into_iter().collect() };
    assert!(agent.call::<stations::Configure>(&at_home).await.is_err(), "an agent's credential wrote Home's setting");

    let listed = json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/list" });
    let Ok(McpPosted::Answer(answer)) = agent.mcp(&listed.to_string()).await else { panic!("no tools listed") };
    assert!(!answer.contains("gate.safety") && !answer.contains("settings"), "a tool reaches the setting: {answer}");

    assert_eq!(bed.safety_of(&free).await, SafetySetting::Reviewing);
    assert_eq!(run(&agent, DENIED).await.verdict, ProgramJudgmentVerdict::Refused);
}

// traces: D14 keep "A garden opens on the template the person's `gardens.start` names, and one that does not exist makes no garden"
#[tokio::test]
async fn the_persons_new_garden_opens_on_a_written_template_and_one_that_does_not_exist_makes_no_garden() {
    let bed = bed().await;
    let start = |name: &str, safety, template: &str| GardenStart {
        new: NewGarden {
            name: name.to_owned(),
            goal: "Open on what was picked".to_owned(),
            end_condition: None,
            scarves: vec![ScarfId::from_static("builder")],
            roles: Default::default(),
        },
        safety,
        template: template.parse().unwrap(),
    };
    assert!(bed.person.call::<GardensStart>(&start("plain", SafetySetting::Yolo, "nowhere")).await.is_err(), "a template nobody has was named");
    let listed = bed.person.call::<GardensList>(&NoInput {}).await.unwrap();
    assert!(!listed.iter().any(|garden| garden.id.as_str() == "plain"), "it made a garden");

    let templates = bed.person.call::<tend_wire::next::TemplatesList>(&NoInput {}).await.unwrap();
    let mut mine = templates.into_iter().find(|template| template.id.as_str() == "garden").unwrap();
    mine.id = "mine".parse().unwrap();
    bed.person.call::<TemplatesWrite>(&TemplateWriting { template: mine }).await.unwrap();
    bed.person.call::<GardensStart>(&start("plain", SafetySetting::Yolo, "mine")).await.unwrap();

    let listed = bed.person.call::<GardensList>(&NoInput {}).await.unwrap();
    let plain = listed.into_iter().find(|garden| garden.id.as_str() == "plain").unwrap();
    assert_eq!(plain.template.unwrap().as_str(), "mine");
    assert_eq!(plain.safety, SafetySetting::Yolo);

    let agent = bed.garden("watched").await;
    let started = bed.agent(&agent, "writer").await;
    assert!(started.call::<GardensStart>(&start("sneaky", SafetySetting::Yolo, "garden")).await.is_err(), "an agent's credential started a garden");
}

impl Bed {
    /// A template the person wrote, called `id`, laid out as the shipped Garden template.
    async fn written(&self, id: &str) {
        let templates = self.person.call::<tend_wire::next::TemplatesList>(&NoInput {}).await.unwrap();
        let mut mine = templates.into_iter().find(|template| template.id.as_str() == "garden").unwrap();
        mine.id = id.parse().unwrap();
        self.person.call::<TemplatesWrite>(&TemplateWriting { template: mine }).await.unwrap();
    }

    /// Chooses `value` for the person's new-garden default `id`.
    async fn default(&self, id: SettingId, value: Value) {
        self.person.call::<SettingsWrite>(&SettingChoice { garden: tend_gardens::HOME, id, path: Vec::new(), value }).await.unwrap();
    }

    /// Home's Tendy suggests `name`, saying `extra` too, and the person creates it: the garden as listed.
    /// Home is on Yolo only while it suggests, so no reviewer stands in the way of a fake program.
    async fn suggested(&self, name: &str, extra: Value) -> tend_wire::next::Garden {
        let tendy = self.home_tendy().await;
        let mut suggested =
            json!({ "name": name, "goal": "A garden a Tendy thought of", "endCondition": null, "scarves": ["builder"], "roles": {}, "why": "It came up" });
        if let (Value::Object(said), Value::Object(more)) = (&mut suggested, extra) {
            said.extend(more);
        }
        let home = self.safety_of(&tend_gardens::HOME).await;
        self.set_alone(&tend_gardens::HOME, SafetySetting::Yolo).await.unwrap();
        let answer = mcp_call(&tendy, "overseer.suggest_garden", suggested).await;
        self.set_alone(&tend_gardens::HOME, home).await.unwrap();
        assert!(answer.get("done").is_some(), "{answer}");
        let garden = garden_id(name);
        self.person.call::<tend_wire::next::GardensAccept>(&tend_wire::next::GardenOf { garden: garden.clone() }).await.unwrap();
        let listed = self.person.call::<GardensList>(&NoInput {}).await.unwrap();
        listed.into_iter().find(|listed| listed.id == garden).unwrap()
    }
}

// traces: D20 keep "A garden made inside a Yolo garden starts on Yolo"
#[tokio::test]
async fn a_suggested_garden_made_inside_a_yolo_garden_starts_on_yolo_on_its_own_template_not_the_default() {
    let bed = bed().await;
    bed.written("mine").await;
    bed.written("theirs").await;
    bed.default(tend_wire::next::NEW_TEMPLATE, json!("theirs")).await;
    bed.yolo(&tend_gardens::HOME).await;

    let offered = bed.suggested("offered", json!({ "template": "mine" })).await;

    assert_eq!(offered.safety, SafetySetting::Yolo, "it was made inside Home, which is on Yolo");
    assert_eq!(offered.template.unwrap().as_str(), "mine", "it opens on the suggestion's template, not the person's default");
    assert_eq!(offered.scarves, vec![ScarfId::from_static("builder")]);
}

// traces: D20 keep "A garden made from a suggestion opens on the template the suggestion names"
#[tokio::test]
async fn a_suggested_garden_inside_a_reviewing_garden_takes_its_safety_from_the_persons_new_garden_defaults() {
    let bed = bed().await;
    bed.default(tend_wire::next::NEW_SAFETY, json!("yolo")).await;

    let offered = bed.suggested("offered", json!({ "template": "garden" })).await;

    assert_eq!(bed.safety_of(&tend_gardens::HOME).await, SafetySetting::Reviewing);
    assert_eq!(offered.safety, SafetySetting::Yolo, "the person's new-garden default says Yolo");
}

#[tokio::test]
async fn a_suggestion_naming_a_template_nobody_has_is_refused_and_one_naming_none_never_reaches_the_daemon() {
    let bed = bed().await;
    bed.yolo(&tend_gardens::HOME).await;
    let tendy = bed.home_tendy().await;
    let offer = |template: Value| {
        let mut offer =
            json!({ "name": "offered", "goal": "A garden a Tendy thought of", "endCondition": null, "scarves": ["builder"], "roles": {}, "why": "It came up" });
        if !template.is_null() {
            offer["template"] = template;
        }
        offer
    };

    let unknown = mcp_call(&tendy, "overseer.suggest_garden", offer(json!("nowhere"))).await;
    let unnamed = mcp_call(&tendy, "overseer.suggest_garden", offer(Value::Null)).await;

    assert!(unknown.get("done").is_none() && unknown.to_string().contains("nowhere"), "{unknown}");
    assert!(unnamed.get("done").is_none(), "{unnamed}");
    let waiting = bed.person.call::<tend_wire::next::GardensSuggestions>(&NoInput {}).await.unwrap();
    assert!(waiting.is_empty(), "{waiting:?}");
}
