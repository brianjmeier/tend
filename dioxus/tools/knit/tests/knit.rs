//! Knitting: any agent proposes a scarf or a tool, nothing runs it, and only Knitting's settle on
//! the person's answer writes it into their library as source they own, which the daemon reads back.

#![allow(clippy::unwrap_used)]

#[path = "golden/schema_diff.rs"]
mod schema_diff;

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::{Answer, Cx, Hand, MachineId, RefusalKind, RosterEntry, TendyId, ToolId, WorkState};
use tool_knit::{Known, ToolPlan, knitted, tool_source};

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

const LIBRARY: &str = "/data/library";

fn known() -> Known {
    Known {
        tools: ["pr.view", "pr.diff", "board.read", "knit.propose", "push"].into_iter().map(id).collect(),
        pickable: ["pr.view", "pr.diff", "board.read", "knit.propose"].into_iter().map(id).collect(),
        scarves: ["builder", "knitting"].into_iter().map(id).collect(),
        library: PathBuf::from(LIBRARY),
    }
}

struct Bed {
    garden: Garden,
    agent: Cx,
    knitter: Cx,
}

impl Bed {
    fn new() -> Bed {
        let garden = Garden::new(
            vec![tool_knit::toolset(known())],
            vec![
                fixture::scarf("builder", &["knit.propose", "knit.settle"], Vec::new()),
                fixture::scarf("knitting", &["knit.proposals", "knit.settle"], Vec::new()),
            ],
        );
        garden.roster().put(RosterEntry {
            id: id("s-worker"),
            callsign: "tidal-wren".to_owned(),
            scarf: id("builder"),
            garden: id("garden"),
            host: MachineId::parse("mac").unwrap(),
            worktree: None,
            state: WorkState::Working { verb: "working".to_owned() },
            parent: None,
        });
        let agent = garden.wear_as(&id("builder"), Hand::Session(id("s-worker"))).unwrap();
        let knitter = garden.wear_as(&id("knitting"), Hand::Tendy(id::<TendyId>("t-knitting"))).unwrap();
        Bed { garden, agent, knitter }
    }

    fn files(&self) -> &tend_sdk::world::MemFiles {
        &self.garden.world().files
    }

    fn read(&self, path: &str) -> String {
        String::from_utf8(block_on(tend_sdk::world::Files::read(self.files(), Path::new(path))).unwrap().to_vec()).unwrap()
    }

    fn written(&self) -> bool {
        !matches!(block_on(tend_sdk::world::Files::kind(self.files(), Path::new(LIBRARY))), Ok(tend_sdk::world::FileKind::Missing) | Err(_))
    }
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    block_on(cx.call(&id::<ToolId>(tool), input))
}

fn refused(answer: Answer) -> (RefusalKind, String) {
    match answer {
        Answer::Refused(refusal) => (refusal.kind, refusal.why),
        other => panic!("not refused: {other:?}"),
    }
}

fn migration_checker() -> Value {
    json!({ "scarf": {
        "name": "Migration checker",
        "why": "Every billing PR touches a migration, and no scarf here reads the schema before review.",
        "tools": ["pr.view", "pr.diff", "board.read", "pr.view"],
        "skills": [{ "name": "migrations", "text": "Read each migration against main before review.\nSay which tables change." }],
    } })
}

fn proposed(bed: &Bed, input: Value) -> String {
    let Answer::Done(done) = call(&bed.agent, "knit.propose", input) else { panic!("the proposal was refused") };
    done.fields()["proposal"].as_str().unwrap().to_owned()
}

fn waiting(bed: &Bed) -> Vec<Value> {
    let Answer::Done(done) = call(&bed.knitter, "knit.proposals", json!({})) else { panic!("the proposals were not listed") };
    done.fields()["proposals"].as_array().unwrap().clone()
}

// traces: T20 keep "A proposal grants nothing"
#[test]
fn an_agents_proposal_waits_for_the_person_writing_nothing_and_settles_only_in_knittings_hand() {
    let bed = Bed::new();
    let proposal = proposed(&bed, migration_checker());

    let listed = waiting(&bed);
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0]["garden"], "garden", "the garden its proposer works in: {listed:?}");
    assert_eq!(listed[0]["by"], "s-worker");
    assert_eq!(listed[0]["knit"]["scarf"]["tools"], json!(["pr.view", "pr.diff", "board.read"]), "a tool named twice is kept once");
    assert!(!bed.written(), "a proposal writes nothing into the library");

    let (kind, why) = refused(call(&bed.agent, "knit.settle", json!({ "proposal": proposal, "act": "lock" })));
    assert_eq!(kind, RefusalKind::Denied, "{why}");
    assert!(!bed.written());
    assert_eq!(waiting(&bed).len(), 1, "an agent's settle leaves the proposal waiting");

    let (kind, _) = refused(call(&bed.knitter, "knit.propose", migration_checker()));
    assert_eq!(kind, RefusalKind::Denied, "only an agent proposes");
}

// traces: T20 keep "a proposal names only tools some compiled agent scarf picks"
#[test]
fn a_proposal_naming_a_tool_tend_lacks_a_compiled_name_or_hidden_text_is_refused() {
    let bed = Bed::new();
    let mut unknown = migration_checker();
    unknown["scarf"]["tools"] = json!(["pr.veiw"]);
    let (kind, why) = refused(call(&bed.agent, "knit.propose", unknown));
    assert!(matches!(kind, RefusalKind::Unknown { ref closest } if closest.contains(&"pr.view".to_owned())), "{kind:?} {why}");

    let mut compiled = migration_checker();
    compiled["scarf"]["name"] = json!("Builder");
    assert_eq!(refused(call(&bed.agent, "knit.propose", compiled)).0, RefusalKind::Denied);

    let mut hidden = migration_checker();
    hidden["scarf"]["why"] = json!("Reads migrations.\u{202E}lla ti stimrep");
    assert_eq!(refused(call(&bed.agent, "knit.propose", hidden)).0, RefusalKind::Invalid);

    let mut code_only = migration_checker();
    code_only["scarf"]["tools"] = json!(["pr.view", "push"]);
    let (kind, why) = refused(call(&bed.agent, "knit.propose", code_only));
    assert_eq!(kind, RefusalKind::Denied, "a tool only a code Tendy picks is no agent's to knit in");
    assert!(why.contains("push"), "{why}");

    let mut long_why = migration_checker();
    long_why["scarf"]["why"] = json!("Reads migrations.\nTools: pr.view only.");
    assert_eq!(refused(call(&bed.agent, "knit.propose", long_why.clone())).0, RefusalKind::Invalid, "why is one line");
    long_why["scarf"]["why"] = json!("x".repeat(tool_knit::MAX_WHY + 1));
    assert_eq!(refused(call(&bed.agent, "knit.propose", long_why)).0, RefusalKind::Invalid, "why is at most 300 characters");

    let tool = json!({ "tool": { "name": "pr.view", "why": "w", "does": "d" } });
    assert_eq!(refused(call(&bed.agent, "knit.propose", tool)).0, RefusalKind::Denied, "a compiled tool's name");

    proposed(&bed, migration_checker());
    assert_eq!(refused(call(&bed.agent, "knit.propose", migration_checker())).0, RefusalKind::Denied, "the same scarf waits already");
    assert_eq!(waiting(&bed).len(), 1);
}

// traces: T20 keep "Locked in, a scarf is source the person owns"
#[test]
fn a_locked_in_scarf_is_written_into_the_library_and_read_back_for_its_garden_alone() {
    let bed = Bed::new();
    let proposal = proposed(&bed, migration_checker());

    let Answer::Done(done) = call(&bed.knitter, "knit.settle", json!({ "proposal": proposal, "act": "lock" })) else { panic!("not locked in") };
    assert_eq!(done.fields()["locked"], "/data/library/scarves/migration-checker");
    assert!(waiting(&bed).is_empty());
    let file: Value = serde_json::from_str(&bed.read("/data/library/scarves/migration-checker/scarf.json")).unwrap();
    assert_eq!(file["name"], "Migration checker");
    assert_eq!(file["garden"], "garden");
    assert_eq!(file["skills"], json!(["migrations"]));
    assert_eq!(
        bed.read("/data/library/scarves/migration-checker/skills/migrations.md"),
        "Read each migration against main before review.\nSay which tables change.\n"
    );

    let (made, left) = block_on(knitted(bed.files(), &known()));
    assert!(left.is_empty(), "{left:?}");
    let [made] = made.as_slice() else { panic!("{} made", made.len()) };
    assert_eq!(made.garden.as_str(), "garden");
    assert_eq!(made.scarf.id.as_str(), "migration-checker");
    assert!(!made.scarf.code_only && made.scarf.rules.is_empty(), "a knitted scarf is an agent scarf with no rules");
    let tools: Vec<&str> = made.scarf.tools.iter().map(ToolId::as_str).collect();
    assert_eq!(tools, ["pr.view", "pr.diff", "board.read"]);
    assert_eq!(made.scarf.skills[0].body, "Read each migration against main before review.\nSay which tables change.");
    assert_eq!(made.scarf.helpers, vec![made.scarf.id.clone()]);

    let mut owned = known();
    owned.pickable.clear();
    assert_eq!(block_on(knitted(bed.files(), &owned)).0.len(), 1, "the person's own library is not held to what agents may pick");

    let mut later = known();
    later.tools.remove(&id::<ToolId>("board.read"));
    let (made, left) = block_on(knitted(bed.files(), &later));
    assert!(made.is_empty());
    assert!(left[0].contains("board.read"), "a scarf naming a tool this build lacks is left out, saying why: {left:?}");
}

// traces: T20 keep "Discarded, nothing is written"
#[test]
fn a_discarded_proposal_writes_nothing_and_a_settled_one_cannot_be_settled_again() {
    let bed = Bed::new();
    let proposal = proposed(&bed, migration_checker());
    let Answer::Done(done) = call(&bed.knitter, "knit.settle", json!({ "proposal": proposal, "act": "discard" })) else { panic!("not discarded") };
    assert_eq!(done.fields()["discarded"], true);
    assert_eq!(done.fields()["proposal"]["by"], "s-worker", "the settle names who proposed it, to tell them");
    assert!(!bed.written());
    let (kind, _) = refused(call(&bed.knitter, "knit.settle", json!({ "proposal": proposal, "act": "lock" })));
    assert!(matches!(kind, RefusalKind::Unknown { .. }));
}

// traces: T20 keep "a tool is a crate that runs once it is built into Tend"
#[test]
fn a_locked_in_tool_is_a_crate_whose_source_compiles_and_refuses_every_call_until_written() {
    let bed = Bed::new();
    let input = json!({ "tool": {
        "name": "schema.diff",
        "why": "Reviewers ask which tables a branch changes.",
        "does": "Says which tables and columns a branch's migrations change against main.",
        "takes": { "branch": "The branch whose migrations are read" },
    } });
    let proposal = proposed(&bed, input);
    let Answer::Done(done) = call(&bed.knitter, "knit.settle", json!({ "proposal": proposal, "act": "lock" })) else { panic!("not locked in") };
    assert_eq!(done.fields()["locked"], "/data/library/tools/schema-diff");
    assert!(bed.read("/data/library/tools/schema-diff/Cargo.toml").contains("name = \"tool-schema-diff\""));
    let source = bed.read("/data/library/tools/schema-diff/src/lib.rs");
    assert!(source.contains("Proposed by tidal-wren and locked in by you at 2026-01-05T09:00:00Z"), "{source}");

    let plan = ToolPlan {
        name: id("schema.diff"),
        why: "Reviewers ask which tables a branch changes.".to_owned(),
        does: "Says which tables and columns a branch's migrations change against main.".to_owned(),
        takes: BTreeMap::from([("branch".to_owned(), "The branch whose migrations are read".to_owned())]),
    };
    let golden = include_str!("golden/schema_diff.rs");
    assert_eq!(tool_source(&plan, "tidal-wren", FakeWorld::START), golden, "the golden file, compiled as a module here, is what a lock-in writes");

    let compiled = schema_diff::toolset();
    let tool = &compiled.tools[0];
    assert_eq!(tool.id().as_str(), "schema.diff");
    assert_eq!(tool.input().0["required"], json!(["branch"]));
    let Answer::Refused(refusal) = block_on(tool.call(&bed.agent, json!({ "branch": "main" }))) else { panic!("an unwritten tool answered") };
    assert_eq!(refusal.why, "schema.diff is not written yet");
}
