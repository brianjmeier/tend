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
