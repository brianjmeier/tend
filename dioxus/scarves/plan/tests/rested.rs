#![allow(clippy::unwrap_used, clippy::expect_used)]
//! A holder resting with work outside a PR, its checkout as the repository port reads it.

use std::path::PathBuf;

use futures::FutureExt;
use futures::executor::block_on;
use plan::CellRef;
use serde_json::{Value, json};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::world::{Branch, Clock};
use tend_sdk::{Answer, Checkout, Cx, Done, Event, Hand, MachineId, RosterEntry, ScarfId, SessionId, SettingId, WorkState};

const WORKTREE: &str = "/work/the-1";

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

/// A garden wearing the plan scarf, with `pr.find` answering `open` PRs for every head.
fn garden(open: usize) -> Garden {
    let find = fixture::tool("pr.find", move |_, _| {
        let prs: Vec<Value> = (0..open).map(|n| json!({ "number": n + 1 })).collect();
        async move { Answer::Done(Done::new("prs", json!(prs))) }.boxed()
    });
    let garden = Garden::new(
        vec![plan::toolset(), tickets::toolset(), pr::toolset(), tool_hours::toolset(), unblock::toolset(), fixture::toolset(vec![find])],
        vec![scarf_plan::scarf(), fixture::scarf("builder", &[], Vec::new())],
    );
    garden.choose(SettingId::parse("plan.steps").unwrap(), json!(["spec", "build"]));
    garden
}

/// The holder's checkout as the repository port reads it.
fn checkout(garden: &Garden, session: &SessionId, changed: bool, unpushed: usize, ahead: usize) {
    let (remote, branch) = ("git@github.com:acme/app.git".to_owned(), Branch::parse("brian/the-1").unwrap());
    garden.checkout(session, Checkout { remote, branch, changed, unpushed, ahead });
}

/// A session holding THE-1's build, on the roster with its worktree, and the plan scarf worn by its code Tendy.
fn holder(garden: &Garden) -> (SessionId, Cx) {
    let holder = garden.wear(&scarf("plan")).unwrap();
    let cell = CellRef { route: "plan".to_owned(), ticket: "THE-1".to_owned(), step: "build".to_owned() };
    block_on(plan::claim(&holder, &cell)).unwrap();
    let Hand::Session(session) = holder.caller().who.clone() else { panic!() };
    garden.roster().put(RosterEntry {
        id: session.clone(),
        callsign: "quick-fox".to_owned(),
        scarf: scarf("builder"),
        garden: "garden".parse().unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: Some(PathBuf::from(WORKTREE)),
        state: WorkState::Idle,
        parent: None,
    });
    (session, garden.wear_as(&scarf("plan"), Hand::Tendy("plan".parse().unwrap())).unwrap())
}

fn rests(garden: &Garden, tend: &Cx, session: &SessionId) {
    block_on(garden.emit(tend, Event::SessionChanged { session: session.clone(), state: WorkState::Idle }));
}

fn woken(garden: &Garden, session: &SessionId) -> Vec<String> {
    garden.record().mails.into_iter().filter(|mail| &mail.to == session).map(|mail| mail.body).collect()
}

// traces: S2 keep "A holder resting with work outside a PR is woken once to open it or say why not"
#[test]
fn a_holder_resting_with_an_unpushed_commit_is_woken_once_then_the_person_is_asked_once() {
    let garden = garden(0);
    let (session, tend) = holder(&garden);
    checkout(&garden, &session, false, 1, 0);

    rests(&garden, &tend, &session);
    assert!(garden.world().processes.ran().is_empty(), "the checkout was read by running a program in it");
    assert_eq!(
        woken(&garden, &session),
        ["You rested with 1 commit on no remote. Open the PR (or commit and push first), or reply with why this work should not become a PR."]
    );
    assert!(garden.record().asks.is_empty(), "the first rest only wakes it");

    rests(&garden, &tend, &session);
    rests(&garden, &tend, &session);
    assert_eq!(woken(&garden, &session).len(), 1, "it is woken once");
    let asks = garden.record().asks;
    assert_eq!(asks.len(), 1, "resting again asks the person once: {asks:?}");
    assert!(asks[0].questions[0].question.contains("quick-fox rested with work outside a PR: 1 commit on no remote"), "{asks:?}");
}

// traces: S2 keep "the ask is withdrawn once the checkout reads clean"
#[test]
fn a_checkout_that_reads_clean_withdraws_the_ask_on_the_next_tick() {
    let garden = garden(0);
    let (session, tend) = holder(&garden);
    checkout(&garden, &session, true, 0, 0);
    rests(&garden, &tend, &session);
    rests(&garden, &tend, &session);
    assert!(garden.record().asks[0].questions[0].question.contains("rested with work outside a PR: changes no commit holds"));

    checkout(&garden, &session, false, 0, 0);
    block_on(garden.emit(&tend, Event::Tick { at: garden.world().clock.wall() }));
    let withdrawn = garden.record().withdrawals;
    assert_eq!(withdrawn.len(), 1, "{withdrawn:?}");
    assert_eq!(withdrawn[0].0, garden.record().asks[0].id);

    rests(&garden, &tend, &session);
    assert_eq!(woken(&garden, &session).len(), 1, "a clean rest wakes no one");
}

#[test]
fn a_pushed_branch_ahead_of_its_base_with_no_open_pr_is_work_outside_a_pr_and_one_with_a_pr_is_not() {
    let garden = garden(0);
    let (session, tend) = holder(&garden);
    checkout(&garden, &session, false, 0, 3);
    rests(&garden, &tend, &session);
    assert!(woken(&garden, &session)[0].starts_with("You rested with brian/the-1 pushed 3 commits ahead of its base with no open PR."));

    let garden = self::garden(1);
    let (session, tend) = holder(&garden);
    checkout(&garden, &session, false, 0, 3);
    rests(&garden, &tend, &session);
    assert!(woken(&garden, &session).is_empty(), "its PR holds the work");
}

#[test]
fn a_resting_session_that_holds_no_cell_is_not_read() {
    let garden = garden(0);
    let (_, tend) = holder(&garden);
    let other: SessionId = "session-99".parse().unwrap();
    checkout(&garden, &other, false, 4, 0);
    rests(&garden, &tend, &other);
    assert!(garden.record().mails.is_empty(), "a session holding no cell was woken");
}
