//! Knitting puts each proposal to the person once, and only the person's own answer settles it:
//! "Lock it in" writes it into their library, anything else discards it, and the proposer hears
//! which; an answer a Tendy gave for them settles nothing.

#![allow(clippy::unwrap_used)]

use std::path::{Path, PathBuf};

use futures::executor::block_on;
use serde_json::json;
use tend_sdk::testing::{FakeWorld, Garden, fixture};
use tend_sdk::wire::{AnsweredBy, Tone, View};
use tend_sdk::{Answer, Answered, Cx, Event, Hand, MachineId, RosterEntry, TendyId, ToolId, WorkState};
use tool_knit::Known;

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap_or_else(|error| panic!("{error:?}"))
}

struct Bed {
    garden: Garden,
    agent: Cx,
    knitter: Cx,
}

fn bed() -> Bed {
    let known = Known {
        tools: ["pr.view", "pr.diff"].into_iter().map(id).collect(),
        pickable: ["pr.view", "pr.diff"].into_iter().map(id).collect(),
        scarves: ["builder"].into_iter().map(id).collect(),
        library: PathBuf::from("/lib"),
    };
    let garden = Garden::new(vec![tool_knit::toolset(known)], vec![fixture::scarf("builder", &["knit.propose"], Vec::new()), scarf_knitting::scarf()]);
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

fn propose(bed: &Bed) {
    let skills = json!([{ "name": "migrations", "text": "Read each migration against main.\nSay which tables change." }]);
    let input = json!({ "scarf": { "name": "Migration checker", "why": "No scarf here reads the schema before review.", "tools": ["pr.view", "pr.diff"], "skills": skills } });
    let answer = block_on(bed.agent.call(&id::<ToolId>("knit.propose"), input));
    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
}

fn tick(bed: &Bed) {
    block_on(bed.garden.emit(&bed.knitter, Event::Tick { at: FakeWorld::START }));
}

fn answer(bed: &Bed, by: AnsweredBy, value: &str) {
    let ask = bed.garden.record().asks.last().unwrap().id.clone();
    let answered = Answered { ask, by, at: FakeWorld::START, values: vec![value.to_owned()], undo_until: FakeWorld::START };
    block_on(bed.garden.emit(&bed.knitter, Event::Answered(answered)));
}

fn locked(bed: &Bed) -> bool {
    !matches!(
        block_on(tend_sdk::world::Files::kind(bed.garden.world().files.as_ref(), Path::new("/lib/scarves/migration-checker/scarf.json"))),
        Ok(tend_sdk::world::FileKind::Missing) | Err(_)
    )
}

fn last_word(bed: &Bed) -> (String, Tone) {
    match bed.garden.record().draws.last().map(|drawn| drawn.view.clone()) {
        Some(View::Word(word)) => (word.words, word.tone),
        other => panic!("{other:?}"),
    }
}

fn waiting(bed: &Bed) -> usize {
    let Answer::Done(done) = block_on(bed.knitter.call(&id::<ToolId>("knit.proposals"), json!({}))) else { panic!("not listed") };
    done.fields()["proposals"].as_array().map_or(0, Vec::len)
}

// traces: S22 keep "Each proposal is put to the person once"
#[test]
fn each_proposal_is_put_to_the_person_once_naming_who_proposes_what_and_what_it_combines() {
    let bed = bed();
    tick(&bed);
    assert!(bed.garden.record().asks.is_empty());
    assert_eq!(last_word(&bed), ("nothing proposed".to_owned(), Tone::Calm));

    propose(&bed);
    tick(&bed);
    tick(&bed);
    let asks = bed.garden.record().asks;
    assert_eq!(asks.len(), 1, "one ask per proposal, however many ticks");
    let question = &asks[0].questions[0];
    assert_eq!(question.question, "tidal-wren proposes a scarf for garden: Migration checker. Lock it in?");
    assert_eq!(
        asks[0].context,
        "Tools: pr.view, pr.diff.\nSkill migrations:\nRead each migration against main.\nSay which tables change.\nWhy: No scarf here reads the schema before review.",
        "the lists come first, each skill whole as it will be written, and the agent's why last"
    );
    let labels: Vec<&str> = question.options.iter().map(|option| option.label.as_str()).collect();
    assert_eq!(labels, [scarf_knitting::LOCK, scarf_knitting::DISCARD]);
    assert_eq!(last_word(&bed), ("1 proposal waits for you".to_owned(), Tone::Amber));
    assert!(!locked(&bed), "nothing is written before the person answers");
}

// traces: S22 keep "Only the person's answer locks a proposal in"
#[test]
fn only_the_persons_lock_it_in_writes_the_scarf_and_tells_the_proposer() {
    let bed = bed();
    propose(&bed);
    tick(&bed);

    answer(&bed, AnsweredBy::Tendy, scarf_knitting::LOCK);
    assert!(!locked(&bed), "a Tendy's answer for the person locks nothing in");
    assert_eq!(waiting(&bed), 1);
    assert!(bed.garden.record().mails.is_empty());
    tick(&bed);
    assert_eq!(bed.garden.record().asks.len(), 2, "the proposal is asked again");

    answer(&bed, AnsweredBy::Person, scarf_knitting::LOCK);
    assert!(locked(&bed));
    assert_eq!(waiting(&bed), 0);
    let mails = bed.garden.record().mails;
    let [mail] = mails.as_slice() else { panic!("{mails:?}") };
    assert_eq!(mail.to.as_str(), "s-worker");
    assert!(mail.body.starts_with("The person locked in the scarf Migration checker for garden."), "{}", mail.body);
    assert_eq!(last_word(&bed), ("nothing proposed".to_owned(), Tone::Calm));
}

#[test]
fn the_persons_discard_writes_nothing_and_tells_the_proposer() {
    let bed = bed();
    propose(&bed);
    tick(&bed);
    answer(&bed, AnsweredBy::Person, scarf_knitting::DISCARD);
    assert!(!locked(&bed));
    assert_eq!(waiting(&bed), 0);
    let bodies: Vec<String> = bed.garden.record().mails.into_iter().map(|mail| mail.body).collect();
    assert_eq!(bodies, ["The person discarded the scarf Migration checker for garden."]);
}

#[test]
fn a_tool_proposal_shows_each_input_with_what_it_is_then_what_the_tool_does_and_the_why_last() {
    let bed = bed();
    let input = json!({ "tool": {
        "name": "schema.diff",
        "why": "Reviewers ask which tables a branch changes.",
        "does": "Says which tables a branch's migrations change.",
        "takes": { "branch": "The branch whose migrations are read" },
    } });
    assert!(matches!(block_on(bed.agent.call(&id::<ToolId>("knit.propose"), input)), Answer::Done(_)));
    tick(&bed);
    let asks = bed.garden.record().asks;
    assert_eq!(asks[0].questions[0].question, "tidal-wren proposes a tool: schema.diff. Lock it in?");
    assert_eq!(
        asks[0].context,
        "Takes: branch (The branch whose migrations are read).\nDoes: Says which tables a branch's migrations change.\nWhy: Reviewers ask which tables a branch changes."
    );
}
