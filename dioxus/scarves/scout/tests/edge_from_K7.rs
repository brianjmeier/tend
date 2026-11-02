//! K7's edge into S10 `scout`: what D11 `sessions` needs to spawn a Scout. D11 launches a program
//! for it by the id Home's ladders name and keeps each judgment brief it is sent word for word.
//! A Scout's judgments are read-only: it picks no verb that writes to a PR or pushes, so it never
//! needs a worktree D11 holds, and every judgment brief T3 renders passes C5's check against what
//! it picks.

use futures::executor::block_on;
use github::{Author, Ci, Mergeable, PrFacts};
use pr::PrRef;
use pr::brief::Judgment;
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{Answer, GardenId, Hand, ScarfId, TendyId, ToolId, Work};

const SCOUT: ScarfId = ScarfId::from_static("scout");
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

#[test]
fn edge_scout_is_an_agent_scarf_d11_spawns_under_the_id_its_ladder_names() {
    let scarf = scarf_scout::scarf();

    assert_eq!(scarf.id, SCOUT, "D6's resolve_spawn finds the Scout's ladder by this id");
    assert!(!scarf.code_only, "D11 launches a program for a Scout");
}

#[test]
fn edge_scout_picks_no_verb_that_writes_to_a_pr_or_pushes() {
    let scarf = scarf_scout::scarf();
    let writes = ["push", "pr.merge", "pr.edit", "pr.reply", "pr.claim", "pr.progress", "pr.report_fix", "pr.report_review"].map(ToolId::from_static);

    let picked: Vec<&ToolId> = writes.iter().filter(|tool| scarf.tools.contains(tool)).collect();
    assert!(picked.is_empty(), "a judgment is read-only; the Scout picks {picked:?}");
    assert!(scarf.tools.contains(&ToolId::from_static("tickets.file")), "follow-ups are filed as tickets, the one write the card gives it");
}

#[test]
fn edge_scout_every_judgment_brief_reaches_the_scout_word_for_word() {
    let at = PrRef { repo: "o/r".to_owned(), number: 7 };
    let judgments =
        [("flaky", Judgment::Flaky { check: "build".to_owned() }), ("followups", Judgment::Followups), ("comment", Judgment::Comment { id: "C1".to_owned() })];
    for (shape, judgment) in judgments {
        let brief = pr::brief::judge(&at, &facts(), &judgment);
        let garden =
            Garden::new(vec![pr::toolset(), push::toolset(), tickets::toolset()], vec![scarf_scout::scarf(), fixture::scarf("lander", &[], Vec::new())]);
        garden.bind(GardenId::from_static("garden"), pr::brief::SCOUT, SCOUT);
        let lander = garden.wear_as(&LANDER, Hand::Tendy(TendyId::from_static("lander"))).unwrap_or_else(|refusal| panic!("{refusal:?}"));

        let work = Work { title: "o/r#7: Seven".to_owned(), brief: brief.clone(), report: None };
        let answer = block_on(lander.hand_off(GardenId::from_static("garden"), pr::brief::SCOUT, work));

        assert!(matches!(answer, Answer::Done(_)), "{shape}: the judgment brief names only tools the Scout picks: {answer:?}");
        let texts: Vec<String> = garden.record().briefs.into_iter().filter(|sent| sent.to == SCOUT).map(|sent| sent.text).collect();
        assert_eq!(texts, vec![brief.text], "{shape}: D11 keeps the brief as sent");
    }
}

#[test]
fn edge_scout_ends_a_judgment_by_filing_it_through_a_report_verb_every_judgment_brief_names() {
    let at = PrRef { repo: "o/r".to_owned(), number: 7 };
    let report = ToolId::from_static("pr.report_judgment");
    let judgments = [Judgment::Flaky { check: "build".to_owned() }, Judgment::Followups, Judgment::Comment { id: "C1".to_owned() }];
    let unnamed: Vec<String> =
        judgments.iter().map(|judgment| pr::brief::judge(&at, &facts(), judgment)).filter(|brief| !brief.names(&report)).map(|brief| brief.text).collect();
    assert_eq!(unnamed, Vec::<String>::new(), "a Scout a code Tendy handed work has no supervisor D11 tells, so the brief names how the answer goes back");
    let garden = Garden::new(vec![pr::toolset(), push::toolset(), tickets::toolset()], vec![scarf_scout::scarf()]);
    let repositories = tend_sdk::SettingId::parse("github.repositories").unwrap_or_else(|error| panic!("{error:?}"));
    garden.choose(repositories, tend_sdk::Value::Array(vec![tend_sdk::Value::String("o/r".to_owned())]));
    let scout = garden.wear(&SCOUT).unwrap_or_else(|refusal| panic!("{refusal:?}"));

    let filed = block_on(pr::report_judgment(&scout, &at, pr::JudgmentOutcome::Answered, "build is flaky: it passed on a rerun of the same head"));

    assert!(matches!(filed, Answer::Done(_)), "the Scout's session files its judgment and its turn may end: {filed:?}");
}
