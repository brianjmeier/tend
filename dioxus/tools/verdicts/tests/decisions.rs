//! Saved Safety decisions (R-460): any agent proposes one, the Safety gate's own press saves,
//! discards or revokes it, and a reviewer's allow may rest on one only while it is in force. The
//! decisions are the verdicts toolset's own, so the gate's tools and the reviewer's read one store.

use std::path::PathBuf;
use std::time::Duration;

use futures::executor::block_on;
use serde_json::{Value, json};
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::{Answer, Cx, Event, Gated, GatedCall, Hand, MachineId, RefusalKind, RosterEntry, SessionId, TendyId, ToolId, Verdict, WorkState};

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

const REVIEWER: [&str; 2] = ["safety.verdict", "safety.decisions"];
const GATE: [&str; 2] = ["safety.decisions", "safety.decide"];
const DAY: Duration = Duration::from_secs(24 * 3600);

struct Bed {
    garden: Garden,
    agent: Cx,
    reviewer: Cx,
    gate: Cx,
}

fn enter(garden: &Garden, scarf: &str, session: &str) -> Cx {
    garden.roster().put(RosterEntry {
        id: id(session),
        callsign: format!("{session}-callsign"),
        scarf: id(scarf),
        garden: id("garden"),
        host: MachineId::parse("mac").unwrap_or_else(|error| panic!("{error}")),
        worktree: None,
        state: WorkState::Working { verb: "working".to_owned() },
        parent: None,
    });
    garden.wear_as(&id(scarf), Hand::Session(id(session))).unwrap_or_else(|refusal| panic!("{refusal:?}"))
}

impl Bed {
    fn new() -> Bed {
        let garden = Garden::new(
            vec![tool_verdicts::toolset()],
            vec![
                fixture::scarf("safety-reviewer", &REVIEWER, Vec::new()),
                fixture::scarf("builder", &["safety.propose"], Vec::new()),
                fixture::scarf("safety-gate", &GATE, Vec::new()),
            ],
        );
        let agent = enter(&garden, "builder", "worker-1");
        let reviewer = enter(&garden, "safety-reviewer", "reviewer-1");
        let gate = garden.wear_as(&id("safety-gate"), Hand::Tendy(id::<TendyId>("t-safety-gate"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));
        Bed { garden, agent, reviewer, gate }
    }

    fn propose(&self, text: &str, days: u64) -> Answer {
        let until = self.agent.world().clock.wall().checked_add(DAY * u32::try_from(days).unwrap_or(1)).unwrap_or_else(|error| panic!("{error}"));
        call(&self.agent, "safety.propose", json!({ "text": text, "until": until }))
    }

    fn proposed(&self, text: &str, days: u64) -> String {
        let Answer::Done(done) = self.propose(text, days) else { panic!("the proposal was refused") };
        done.fields()["decision"].as_str().unwrap_or_else(|| panic!("{done:?}")).to_owned()
    }

    fn decide(&self, decision: &str, act: &str) -> Answer {
        call(&self.gate, "safety.decide", json!({ "decision": decision, "act": act }))
    }

    fn listed(&self) -> Value {
        match call(&self.reviewer, "safety.decisions", json!({})) {
            Answer::Done(done) => json!({ "proposed": done.fields()["proposed"], "inForce": done.fields()["inForce"] }),
            other => panic!("{other:?}"),
        }
    }

    fn held(&self, check: &str) {
        let call = GatedCall {
            check: id(check),
            caller: self.agent.caller().clone(),
            gated: Gated::Command { line: "make deploy staging".to_owned(), cwd: PathBuf::from("/work") },
            at: FakeWorld::START,
        };
        block_on(self.garden.emit(&self.reviewer, Event::Judge(call)));
    }

    fn allow_on(&self, check: &str, decision: &str) -> Vec<Verdict> {
        self.held(check);
        call(
            &self.reviewer,
            "safety.verdict",
            json!({ "check": check, "allow": true, "reason": "a staging deploy the decision covers", "decision": decision }),
        );
        self.garden.record().verdicts.into_iter().filter(|(settled, _)| settled.as_str() == check).map(|(_, verdict)| verdict).collect()
    }
}

fn call(cx: &Cx, tool: &str, input: Value) -> Answer {
    block_on(cx.call(&id::<ToolId>(tool), input))
}

fn ids(list: &Value) -> Vec<&str> {
    list.as_array().into_iter().flatten().filter_map(|decision| decision["id"].as_str()).collect()
}

// traces: T12 keep "Any agent proposes a saved decision"
#[test]
fn an_agent_proposes_a_decision_that_grants_nothing_until_the_gates_press_saves_it() {
    let bed = Bed::new();
    let decision = bed.proposed("Deploys to staging are fine this week.", 7);

    let listed = bed.listed();
    assert_eq!(ids(&listed["proposed"]), [decision.as_str()]);
    assert_eq!(listed["proposed"][0]["proposedBy"], json!("worker-1"));
    assert!(ids(&listed["inForce"]).is_empty(), "a proposal is in force only once saved");
    assert!(
        matches!(&bed.allow_on("check-1", &decision)[..], [Verdict::Refuse { reason, .. }] if reason.contains("not in force")),
        "a proposal grants nothing"
    );

    assert!(matches!(bed.decide(&decision, "save"), Answer::Done(_)));
    let listed = bed.listed();
    assert!(ids(&listed["proposed"]).is_empty());
    assert_eq!(ids(&listed["inForce"]), [decision.as_str()]);
    let allowed = bed.allow_on("check-2", &decision);
    assert!(matches!(&allowed[..], [Verdict::Allow { reason, .. }] if reason.starts_with(&format!("Decision {decision}: "))), "{allowed:?}");
}

// traces: T12 keep "A saved decision stands until it ends or the person revokes it"
#[test]
fn a_revoked_or_ended_decision_turns_the_same_allow_into_a_refusal() {
    let bed = Bed::new();
    let revoked = bed.proposed("Reviewers may be requested on any PR in Billing.", 7);
    let ending = bed.proposed("Deploys to staging are fine today.", 1);
    for decision in [&revoked, &ending] {
        assert!(matches!(bed.decide(decision, "save"), Answer::Done(_)));
    }

    assert!(matches!(bed.decide(&revoked, "revoke"), Answer::Done(_)));
    bed.garden.world().clock.advance(DAY * 2);

    assert!(ids(&bed.listed()["inForce"]).is_empty(), "{}", bed.listed());
    for (check, decision) in [("check-1", &revoked), ("check-2", &ending)] {
        assert!(matches!(&bed.allow_on(check, decision)[..], [Verdict::Refuse { reason, .. }] if reason.contains("not in force")), "{decision}");
    }
}

// traces: T12 keep "Only the Safety gate's press saves, discards or revokes a decision"
#[test]
fn only_the_safety_gates_own_hand_decides_and_a_discarded_proposal_is_gone() {
    let bed = Bed::new();
    let decision = bed.proposed("Deploys to staging are fine this week.", 7);

    let by_agent = call(&bed.agent, "safety.decide", json!({ "decision": decision, "act": "save" }));
    assert!(matches!(by_agent, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied));
    assert!(matches!(bed.decide(&decision, "discard"), Answer::Done(_)));
    assert!(ids(&bed.listed()["proposed"]).is_empty());
    assert!(matches!(bed.decide(&decision, "save"), Answer::Refused(refusal) if matches!(refusal.kind, RefusalKind::Unknown { .. })));
}

#[test]
fn a_proposal_says_what_it_grants_and_ends_in_the_future() {
    let bed = Bed::new();
    let session: SessionId = id("worker-1");
    assert!(matches!(bed.propose(" ", 7), Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid));
    assert!(matches!(bed.propose(&"x".repeat(2_001), 7), Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid));
    let past = call(&bed.agent, "safety.propose", json!({ "text": "Anything goes", "until": FakeWorld::START }));
    assert!(matches!(past, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{session} proposed one that has ended");
}

// traces: T12 keep "a proposal holds only plain text"
#[test]
fn a_proposal_holding_any_character_but_plain_text_is_refused_and_letters_punctuation_and_line_breaks_are_kept() {
    let bed = Bed::new();
    let hiding = [
        "Deploys\u{200B} are fine",
        "Deploys are fine\u{0007}",
        "Deploys \u{202E}enif era",
        "Deploys\u{2060} ok",
        "\u{FEFF}Deploys ok",
        "a\u{00AD}b",
        "Deploys ok\u{E0041}\u{E0042}\u{E007F}",
        "Deploys ok\u{FE0F}",
        "Deploys\u{3164}ok",
        "Deploys\tok",
    ];
    for hidden in hiding {
        assert!(matches!(bed.propose(hidden, 7), Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{hidden:?} was kept");
    }
    let plain = "Deploys to staging are fine — “only” staging, café… · 3 days.\nNothing else.";
    assert!(matches!(bed.propose(plain, 7), Answer::Done(_)));
    assert_eq!(bed.listed()["proposed"][0]["text"], plain);
}

/// Reading the decisions changes nothing, so the gate reads them while automations are off; every
/// other decision tool waits for them.
#[test]
fn only_reading_the_decisions_runs_while_automations_are_off() {
    let reads: Vec<String> = tool_verdicts::toolset().tools.iter().filter(|tool| tool.only_reads()).map(|tool| tool.id().to_string()).collect();
    assert_eq!(reads, ["safety.decisions"]);
}
