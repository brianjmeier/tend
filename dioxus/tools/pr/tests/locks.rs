#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{GRAPHQL, agent, answer, body, done, facts, garden, graphql_ok, person, person_author, pr_ref, refused, review, shows, writes};
use futures::executor::block_on;
use github::{PrFacts, ReviewState};
use pr::{Edit, MergeHow};
use tend_sdk::testing::FakeWorld;
use tend_sdk::wire::WorkState;
use tend_sdk::world::Method;
use tend_sdk::{Hand, MachineId, RefusalKind, RosterEntry, SessionId};

fn approved() -> PrFacts {
    let mut f = facts();
    f.reviews.push(review("R1", person_author("ana"), ReviewState::Approved));
    f
}

fn mutations(world: &FakeWorld) -> Vec<String> {
    let name = |query: &str| query.split('{').nth(1).unwrap().split('(').next().unwrap().trim().to_owned();
    writes(world).iter().filter(|sent| sent.url == GRAPHQL).map(|sent| name(body(sent)["query"].as_str().unwrap())).collect()
}

// traces: T3 keep "A named gate holds the PR until its check passes at the head"
// traces: T3 test "A gated PR that left draft with auto-merge on is put back and refused a merge or a ready press naming the gate; once its check passes the gate lifts and its setter is told"
#[test]
fn a_gated_pr_stays_a_draft_and_does_not_merge_until_its_check_passes() {
    let garden = garden();
    let world = garden.world();
    let setter: SessionId = "session-setter".parse().unwrap();
    garden.roster().put(RosterEntry {
        id: setter.clone(),
        callsign: "setter".to_owned(),
        scarf: "builder".parse().unwrap(),
        garden: "garden".parse().unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    });
    let agent = garden.wear_as(&"builder".parse().unwrap(), Hand::Session(setter)).unwrap();
    done(block_on(pr::set_gate(&agent, &pr_ref(), "attack", "attack-round")));
    let tend = garden.wear_as(&"builder".parse().unwrap(), Hand::Tend).unwrap();
    let drifted = PrFacts { auto_merge: true, ..approved() };
    answer(world, Method::Post, GRAPHQL, graphql_ok());
    answer(world, Method::Post, GRAPHQL, graphql_ok());

    let kept = block_on(pr::keep_rules(&tend, &pr_ref(), Some((&drifted, &[])))).unwrap();
    shows(world, &approved());
    let merge = refused(block_on(pr::merge(&agent, &pr_ref(), MergeHow::Squash)));
    shows(world, &PrFacts { draft: true, ..approved() });
    let ready = refused(block_on(pr::edit(&person(&garden), &pr_ref(), &Edit { ready: Some(true), ..Edit::default() })));

    assert_eq!(mutations(world), ["convertPullRequestToDraft", "disablePullRequestAutoMerge"]);
    assert_eq!(kept.gated, ["attack (until its attack-round check passes)"]);
    assert!(merge.why.starts_with("#7 is gated by attack (until its attack-round check passes)"), "{}", merge.why);
    assert_eq!(ready.why, merge.why, "no hand readies a gated PR, the person's included");

    let passed = PrFacts { draft: true, passed_checks: vec!["attack-round".to_owned()], ..approved() };
    shows(world, &passed);
    let lifted = block_on(pr::keep_rules(&agent, &pr_ref(), None)).unwrap();

    assert!(lifted.gated.is_empty(), "{lifted:?}");
    let mails = garden.record().mails;
    assert_eq!(mails.len(), 1, "{:?}", lifted.troubles);
    assert!(mails[0].body.starts_with("The attack gate on #7 lifted: its attack-round check passed."), "{}", mails[0].body);
}

fn setter_with_desk(garden: &tend_sdk::testing::Garden, worktree: Option<&str>) -> tend_sdk::Cx {
    let setter: SessionId = "session-setter".parse().unwrap();
    garden.roster().put(RosterEntry {
        id: setter.clone(),
        callsign: "setter".to_owned(),
        scarf: "builder".parse().unwrap(),
        garden: "garden".parse().unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: worktree.map(Into::into),
        state: WorkState::Idle,
        parent: None,
    });
    garden.wear_as(&"builder".parse().unwrap(), Hand::Session(setter)).unwrap()
}

// traces: T3 keep "The Auto merge press is the person's"
#[test]
fn the_persons_press_turns_auto_merge_on_and_off_and_an_agents_is_refused_with_nothing_sent() {
    let garden = garden();
    let world = garden.world();
    let (me, them) = (person(&garden), agent(&garden));

    let refusal = refused(block_on(pr::auto_merge(&them, &pr_ref(), true)));
    assert_eq!(refusal.kind, RefusalKind::Denied, "{refusal:?}");
    assert!(world.http.sent().is_empty(), "an agent's press reached GitHub");

    shows(world, &approved());
    answer(world, Method::Post, GRAPHQL, graphql_ok());
    done(block_on(pr::auto_merge(&me, &pr_ref(), true)));
    shows(world, &PrFacts { auto_merge: true, ..approved() });
    answer(world, Method::Post, GRAPHQL, graphql_ok());
    done(block_on(pr::auto_merge(&me, &pr_ref(), false)));

    assert_eq!(mutations(world), ["enablePullRequestAutoMerge", "disablePullRequestAutoMerge"]);
}

#[test]
fn a_press_that_changes_nothing_writes_nothing_and_a_draft_or_a_gated_pr_stays_off() {
    let garden = garden();
    let world = garden.world();
    let me = person(&garden);

    shows(world, &PrFacts { auto_merge: true, ..approved() });
    done(block_on(pr::auto_merge(&me, &pr_ref(), true)));
    shows(world, &PrFacts { draft: true, ..approved() });
    let draft = refused(block_on(pr::auto_merge(&me, &pr_ref(), true)));
    done(block_on(pr::set_gate(&me, &pr_ref(), "launch", "release")));
    let gated = refused(block_on(pr::auto_merge(&me, &pr_ref(), true)));

    assert!(draft.why.contains("draft"), "{}", draft.why);
    assert!(gated.why.contains("launch"), "{}", gated.why);
    assert!(mutations(world).is_empty(), "{:?}", mutations(world));
}

// traces: T3 keep "A file gate holds the PR until a file its pattern names is filed on its setter's desk"
#[test]
fn a_file_gate_holds_the_pr_until_its_setter_files_what_it_names_and_then_lifts_telling_them() {
    let garden = garden();
    let world = garden.world();
    let agent = setter_with_desk(&garden, Some("/desk"));
    done(block_on(pr::set_file_gate(&agent, &pr_ref(), "report", "reports/*.md")));
    let tend = garden.wear_as(&"builder".parse().unwrap(), Hand::Tend).unwrap();
    let draft = PrFacts { draft: true, ..approved() };

    block_on(world.world.files.write_atomic(std::path::Path::new("/desk/reports/notes.txt"), "not it".to_owned().into())).unwrap();
    block_on(world.world.files.write_atomic(std::path::Path::new("/desk/other/round.md"), "not here".to_owned().into())).unwrap();
    let waiting = block_on(pr::keep_rules(&tend, &pr_ref(), Some((&draft, &[])))).unwrap();
    assert_eq!(waiting.gated, ["report (until reports/*.md is filed)"]);

    block_on(world.world.files.write_atomic(std::path::Path::new("/desk/reports/round.md"), "the round".to_owned().into())).unwrap();
    let lifted = block_on(pr::keep_rules(&tend, &pr_ref(), Some((&draft, &[])))).unwrap();

    assert!(lifted.gated.is_empty(), "{lifted:?}");
    let mails = garden.record().mails;
    assert_eq!(mails.len(), 1, "{:?}", lifted.troubles);
    assert!(mails[0].body.starts_with("The report gate on #7 lifted: reports/*.md was filed."), "{}", mails[0].body);
}

#[test]
fn a_file_gate_names_a_place_on_a_desk_its_setter_holds() {
    let garden = garden();
    let agent = setter_with_desk(&garden, Some("/desk"));

    for pattern in ["../secret", "/etc/passwd", "a/../b", "a*/b.md", "a*b*.md", "", "a//b"] {
        let refusal = refused(block_on(pr::set_file_gate(&agent, &pr_ref(), "report", pattern)));
        assert_eq!(refusal.kind, RefusalKind::Invalid, "{pattern}: {refusal:?}");
    }
    let no_desk = setter_with_desk(&garden, None);
    let refusal = refused(block_on(pr::set_file_gate(&no_desk, &pr_ref(), "report", "a.md")));
    assert_eq!(refusal.kind, RefusalKind::Invalid, "{refusal:?}");
    let refusal = refused(block_on(pr::set_file_gate(&person(&garden), &pr_ref(), "report", "a.md")));
    assert_eq!(refusal.kind, RefusalKind::Invalid, "the person has no desk: {refusal:?}");
}

// traces: T3 test "A session replaces only a gate it set, and only the person lifts one"
#[test]
fn a_session_replaces_only_its_own_gate_and_only_the_person_lifts_one() {
    let garden = garden();
    let (agent, person) = (agent(&garden), person(&garden));
    done(block_on(pr::set_gate(&person, &pr_ref(), "launch", "release")));

    let replaced = refused(block_on(pr::set_gate(&agent, &pr_ref(), "launch", "lint")));
    let lifted = refused(block_on(pr::lift_gate(&agent, &pr_ref(), "launch")));

    assert!(replaced.why.contains("#7's launch gate was set by the person: only they or the person replace it"), "{}", replaced.why);
    assert_eq!(lifted.kind, RefusalKind::Denied);
    done(block_on(pr::lift_gate(&person, &pr_ref(), "launch")));
    assert!(block_on(pr::keep_rules(&agent, &pr_ref(), None)).unwrap().gated.is_empty());
    assert!(garden.world().http.sent().is_empty(), "a PR with no gate and no rule reads nothing");
}
