//! K7's edge into S9 `reviewer`: what D11 `sessions` needs to spawn a Reviewer. D11 launches a
//! program for it by the id Home's ladders name and keeps each brief it is sent word for word: the
//! self-review at open and a re-review both pass C5's check against what the Reviewer picks. The
//! Reviewer lands or holds through its own report verb and changes no code: it picks no push, no
//! merge and no edit, so nothing it does needs a worktree D11 holds for it.

use futures::executor::block_on;
use github::{Author, Ci, Mergeable, PrFacts};
use pr::PrRef;
use pr::brief::Round;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, GardenId, Hand, ScarfId, TendyId, ToolId, Work};

const REVIEWER: ScarfId = ScarfId::from_static("reviewer");
const LANDER: ScarfId = ScarfId::from_static("lander");

fn facts() -> PrFacts {
    PrFacts {
        id: "PR_7".to_owned(),
        number: 7,
        title: "Seven".to_owned(),
        url: "https://github.com/o/r/pull/7".to_owned(),
        author: Author { login: "brian".to_owned(), bot: false },
        association: github::Association::Member,
        fork: false,
        labels: Vec::new(),
        head: "head0000000000000000000000000000000000007".to_owned(),
        head_ref: "brian/seven".to_owned(),
        base_ref: "main".to_owned(),
        base_head: "base0000000000000000000000000000000000001".to_owned(),
        draft: false,
        mergeable: Mergeable::Mergeable,
        queue_position: None,
        auto_merge: false,
        ci: Some(Ci::Green),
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

#[test]
fn edge_reviewer_is_an_agent_scarf_d11_spawns_under_the_id_its_ladder_names() {
    let scarf = scarf_reviewer::scarf();

    assert_eq!(scarf.id, REVIEWER, "D6's resolve_spawn finds the Reviewer's ladder by this id");
    assert!(!scarf.code_only, "D11 launches a program for a Reviewer");
}

#[test]
fn edge_reviewer_lands_or_holds_through_its_report_and_picks_nothing_that_writes_code_or_merges() {
    let scarf = scarf_reviewer::scarf();
    let writes = ["push", "pr.merge", "pr.edit", "pr.report_fix"].map(ToolId::from_static);

    assert!(scarf.tools.contains(&ToolId::from_static("pr.report_review")), "land or hold with a reason goes through the Reviewer's own report");
    let picked: Vec<&ToolId> = writes.iter().filter(|tool| scarf.tools.contains(tool)).collect();
    assert!(picked.is_empty(), "the Lander merges and the Builder pushes; the Reviewer picks {picked:?}");
}

#[test]
fn edge_reviewer_the_self_review_and_a_re_review_reach_the_reviewer_word_for_word() {
    let at = PrRef { repo: "o/r".to_owned(), number: 7 };
    let rounds = [("open", Round::Open), ("since", Round::Since("head0000000000000000000000000000000000006".to_owned()))];
    for (round, which) in rounds {
        let brief = pr::brief::review(&at, &facts(), &which);
        let garden = Garden::new(vec![pr::toolset(), push::toolset()], vec![scarf_reviewer::scarf(), fixture::scarf("lander", &[], Vec::new())]);
        garden.bind(GardenId::from_static("garden"), pr::brief::REVIEWER, REVIEWER);
        let lander = garden.wear_as(&LANDER, Hand::Tendy(TendyId::from_static("lander"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));

        let work = Work { title: "o/r#7: Seven".to_owned(), brief: brief.clone(), report: None };
        let answer = block_on(lander.hand_off(GardenId::from_static("garden"), pr::brief::REVIEWER, work));

        assert!(matches!(answer, Answer::Done(_)), "{round}: the review brief names only tools the Reviewer picks: {answer:?}");
        let texts: Vec<String> = garden.record().briefs.into_iter().filter(|sent| sent.to == REVIEWER).map(|sent| sent.text).collect();
        assert_eq!(texts, vec![brief.text], "{round}: D11 keeps the brief as sent");
    }
}
