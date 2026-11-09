#![allow(clippy::unwrap_used, clippy::expect_used)]

use futures::executor::block_on;
use github::{Author, Ci, Mergeable, PrFacts};
use pr::PrRef;
use pr::brief::{self, Judgment, SCOUT};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, Brief, GardenId, Hand, RefusalKind, ScarfId, Work};

fn facts() -> PrFacts {
    PrFacts {
        id: "PR_7".to_owned(),
        number: 7,
        title: "PR 7".to_owned(),
        url: "https://github.com/o/r/pull/7".to_owned(),
        author: Author { login: "brian".to_owned(), bot: false },
        association: github::Association::Member,
        fork: false,
        labels: Vec::new(),
        head: "head0000000000000000000000000000000000007".to_owned(),
        head_ref: "brian/pr-7".to_owned(),
        base_ref: "main".to_owned(),
        base_head: "base000000000000000000000000000000000001".to_owned(),
        draft: false,
        mergeable: Mergeable::Mergeable,
        queue_position: None,
        auto_merge: false,
        ci: Some(Ci::Red),
        passed_checks: Vec::new(),
        requested_reviewers: Vec::new(),
        reviews: Vec::new(),
        dismissals: Vec::new(),
        tend: Some("tend-agent".to_owned()),
        whole: true,
        comments: Vec::new(),
        threads: Vec::new(),
    }
}

fn at() -> PrRef {
    PrRef { repo: "o/r".to_owned(), number: 7 }
}

const HERE: GardenId = GardenId::from_static("garden");

fn judgments() -> Vec<Brief> {
    [Judgment::Flaky { check: "ci/test".to_owned() }, Judgment::Followups, Judgment::Comment { id: "IC_1".to_owned() }]
        .iter()
        .map(|judgment| brief::judge(&at(), &facts(), judgment))
        .collect()
}

/// Hands `brief` to the Scout role, as the Lander would.
fn hand_to_scout(brief: Brief) -> Answer {
    let toolsets = vec![pr::toolset(), push::toolset(), tickets::toolset()];
    let garden = Garden::new(toolsets, vec![scarf_scout::scarf(), fixture::scarf("lander", &[], Vec::new())]);
    garden.bind(HERE, SCOUT, ScarfId::from_static("scout"));
    let lander = garden.wear_as(&ScarfId::from_static("lander"), Hand::Tend).unwrap();
    block_on(lander.hand_off(HERE, SCOUT, Work { title: "A question on o/r#7".to_owned(), brief, report: None }))
}

#[test]
fn every_judgment_brief_names_only_read_verbs_and_tickets_file_and_asks_for_a_hand_back() {
    for brief in judgments() {
        assert!(brief.text.contains("Hand your answer back with `pr.report_judgment`"), "{}", brief.text);
        assert!(brief.text.contains("Change nothing"), "{}", brief.text);
        assert!(matches!(hand_to_scout(brief), Answer::Done(_)));
    }
}

#[test]
fn a_judgment_brief_naming_a_write_is_refused_before_the_scout_starts() {
    let asks_a_write = Brief::new("Is ci/test flaky? If it is, rerun it and merge with `pr.merge`.");

    let Answer::Refused(refusal) = hand_to_scout(asks_a_write) else { panic!("a brief naming a write reached the Scout") };

    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("pr.merge"), "{}", refusal.why);
}

#[test]
fn the_scout_picks_read_verbs_its_judgment_report_tickets_file_an_agents_messages_and_board_and_reads_of_its_peers_and_starts_helpers_alone() {
    let picked: Vec<String> = scarf_scout::scarf().tools.iter().map(ToString::to_string).collect();

    assert_eq!(
        picked,
        vec![
            "pr.find",
            "pr.view",
            "pr.diff",
            "pr.logs",
            "pr.owes",
            "pr.gates",
            "pr.report_judgment",
            "tickets.file",
            "messages.mail",
            "messages.ask",
            "messages.withdraw",
            "board.page",
            "board.reply",
            "board.resolve",
            "peers.list",
            "helpers.start",
            "peers.transcript",
            "board.read",
            "board.image",
            "reports.file"
        ]
    );
}

// traces: S10 not "Cheap-model calls with no session"
#[test]
fn a_judgment_is_answered_only_by_a_scout_session_never_by_code_calling_a_model() {
    let scarf = scarf_scout::scarf();

    assert!(!scarf.code_only, "the Scout is an agent that runs as a session");
    assert!(scarf.rules.is_empty(), "no rule of the Scout answers a judgment in code");
    assert!(matches!(hand_to_scout(judgments().remove(0)), Answer::Done(_)), "a judgment reaches the Scout as work handed to its role");
}
