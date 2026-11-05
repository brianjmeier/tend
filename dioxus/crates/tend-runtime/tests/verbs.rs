//! The verbs other modules own: a push goes to the repository from the pusher's worktree, and
//! hand-offs, starts, ends, asks, withdrawals, mail, draws and monitors go to `Verbs`, each with its
//! caller as owner state has it.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::path::PathBuf;
use std::time::Duration;

use common::*;
use futures::FutureExt;
use serde_json::json;
use tend_repo::{Branch, Checkout, RefName, Remote, Repo};
use tend_sdk::testing::{FakeJudge, fixture};
use tend_sdk::wire::{Heading, Wait};
use tend_sdk::world::Push;
use tend_sdk::{
    Answer, Ask, Asker, Brief, Caller, Cx, GardenId, Hand, MachineId, MonitorSpec, RefusalKind, RosterEntry, Then, Verb, View, When, Work, WorkState,
};

fn worker(at: Option<&str>) -> RosterEntry {
    RosterEntry {
        id: id("s-1"),
        callsign: "quiet-heron".to_owned(),
        scarf: id("worker"),
        garden: GardenId::parse("garden").unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: at.map(PathBuf::from),
        state: WorkState::Idle,
        parent: None,
    }
}

fn to_feature() -> Push {
    Push { to: Branch::parse("feature").unwrap().refname(), lease: None }
}

/// A tool that pushes the caller's worktree to `feature`.
fn lands() -> std::sync::Arc<dyn tend_sdk::Tool> {
    fixture::tool("land", |cx, _| async move { cx.push(to_feature()).await }.boxed())
}

/// A remote served by the bed's repository, with a worktree on `feature` at `/work/s-1` holding
/// one commit the remote does not have yet.
fn served(bed: &Bed) -> (Remote, tend_repo::CommitId) {
    let remote = Remote::parse("git@example.com:tend").unwrap();
    bed.repo.serve(&remote);
    let dir = run(bed.repo.ensure(&remote)).unwrap();
    run(bed.repo.add_worktree(&dir, &Branch::parse("feature").unwrap(), &PathBuf::from("/work/s-1"))).unwrap();
    let commit = bed.repo.commit(&PathBuf::from("/work/s-1")).unwrap();
    (remote, commit)
}

#[test]
fn a_push_goes_to_the_repository_from_the_worktree_the_roster_names_for_the_pusher() {
    let bed = bed(vec![lands()], vec![scarf("worker", &["land"], vec![])], FakeJudge::answering(allow()));
    let (remote, commit) = served(&bed);
    bed.roster.put(worker(Some("/work/s-1")));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("land"), json!({})));

    assert_eq!(answer, done("pushed", json!("refs/heads/feature")));
    assert_eq!(bed.repo.tip(&remote, &to_feature().to), Some(commit));
}

// traces: C5 keep "a tool resolving its caller or any session it was handed as an id uses it"
#[test]
fn a_push_goes_from_the_pushers_own_worktree_when_another_sessions_callsign_reads_as_its_id() {
    let bed = bed(vec![lands()], vec![scarf("worker", &["land"], vec![])], FakeJudge::answering(allow()));
    let (remote, commit) = served(&bed);
    bed.roster.put(RosterEntry { id: id("s-9"), callsign: "s-1".to_owned(), ..worker(Some("/work/s-9")) });
    bed.roster.put(worker(Some("/work/s-1")));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("land"), json!({})));

    assert_eq!(answer, done("pushed", json!("refs/heads/feature")));
    assert_eq!(bed.repo.tip(&remote, &to_feature().to), Some(commit));
}

#[test]
fn a_session_that_holds_no_worktree_is_refused_and_pushes_nothing() {
    let bed = bed(vec![lands()], vec![scarf("worker", &["land"], vec![])], FakeJudge::answering(allow()));
    let (remote, _) = served(&bed);
    bed.roster.put(worker(None));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("land"), json!({})));

    assert_eq!(kind(&answer), &RefusalKind::Invalid);
    assert!(refusal(&answer).why.contains("s-1 holds no worktree"), "{answer:?}");
    assert_eq!(bed.repo.tip(&remote, &to_feature().to), None);
}

#[test]
fn a_push_the_repository_cannot_send_answers_why() {
    let bed = bed(vec![lands()], vec![scarf("worker", &["land"], vec![])], FakeJudge::answering(allow()));
    let (remote, _) = served(&bed);
    bed.roster.put(worker(Some("/work/s-1")));
    bed.repo.cut(&remote);

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("land"), json!({})));

    assert_eq!(kind(&answer), &RefusalKind::Unreachable);
}

/// A tool that pushes the caller's worktree to the ref its input names.
fn pushes_to() -> std::sync::Arc<dyn tend_sdk::Tool> {
    fixture::tool("send", |cx, input| {
        async move {
            let to = RefName::parse(input["to"].as_str().unwrap()).unwrap();
            cx.push(Push { to, lease: None }).await
        }
        .boxed()
    })
}

// traces: D3 keep "any other ref (`refs/tend/*`, another session's branch, a tag) is refused `Denied`, naming the branch it may push, and never reaches the port"
#[test]
fn a_push_to_any_ref_but_the_pushers_own_branch_is_refused_denied_naming_that_branch_and_sends_nothing() {
    let bed = bed(vec![pushes_to()], vec![scarf("worker", &["send"], vec![])], FakeJudge::answering(allow()));
    let (remote, _) = served(&bed);
    let dir = run(bed.repo.ensure(&remote)).unwrap();
    run(bed.repo.add_worktree(&dir, &Branch::parse("theirs").unwrap(), &PathBuf::from("/work/s-2"))).unwrap();
    bed.roster.put(worker(Some("/work/s-1")));
    bed.roster.put(RosterEntry { id: id("s-2"), callsign: "brave-otter".to_owned(), ..worker(Some("/work/s-2")) });

    for to in ["refs/tend/archive/feature", "refs/heads/theirs", "refs/tags/v1"] {
        let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("send"), json!({ "to": to })));

        assert_eq!(kind(&answer), &RefusalKind::Denied, "{to}: {answer:?}");
        assert!(refusal(&answer).why.contains("refs/heads/feature"), "{to}: {answer:?}");
        assert_eq!(bed.repo.tip(&remote, &RefName::parse(to).unwrap()), None, "{to} reached the repository");
    }
}

// traces: D3 keep "A push names only the branch its caller's worktree holds, as the repository port lists it"
#[test]
fn a_push_from_a_worktree_the_repository_does_not_list_is_refused_and_sends_nothing() {
    let bed = bed(vec![pushes_to()], vec![scarf("worker", &["send"], vec![])], FakeJudge::answering(allow()));
    let (remote, _) = served(&bed);
    bed.roster.put(worker(Some("/work/unlisted")));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("send"), json!({ "to": "refs/heads/feature" })));

    assert_eq!(kind(&answer), &RefusalKind::Gone, "{answer:?}");
    assert!(refusal(&answer).why.contains("/work/unlisted"), "{answer:?}");
    assert_eq!(bed.repo.tip(&remote, &to_feature().to), None);
}

#[test]
fn a_squash_rewrites_the_squashers_own_worktree_as_one_commit_and_answers_it() {
    let squashes = fixture::tool("fold", |cx, _| async move { cx.squash(Branch::parse("main").unwrap(), "Hours, in one commit".to_owned()).await }.boxed());
    let bed = bed(vec![squashes], vec![scarf("worker", &["fold"], vec![])], FakeJudge::answering(allow()));
    served(&bed);
    bed.repo.commit(&PathBuf::from("/work/s-1")).unwrap();
    bed.roster.put(worker(Some("/work/s-1")));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("fold"), json!({})));

    let one = run(bed.repo.unpushed(&PathBuf::from("/work/s-1"))).unwrap();
    assert_eq!(one.len(), 1, "the worktree's branch is not one commit: {one:?}");
    assert_eq!(answer, done("squashed", json!(one[0].as_str())));
}

// traces: D3 keep "A checkout is read only through the repository port"
#[test]
fn a_checkout_is_read_through_the_repository_port_for_the_session_the_roster_names() {
    let bed = bed(vec![], vec![scarf("worker", &[], vec![])], FakeJudge::answering(allow()));
    let (remote, _) = served(&bed);
    bed.repo.touch(&PathBuf::from("/work/s-1")).unwrap();
    bed.roster.put(worker(Some("/work/s-1")));
    bed.roster.put(RosterEntry { id: id("s-2"), callsign: "brave-otter".to_owned(), ..worker(None) });
    let tend = bed.runtime.cx(Caller { who: Hand::Tend, ..caller("s-9", "worker") });

    let read = run(tend.checkout(&id("s-1"))).unwrap();
    let none = run(tend.checkout(&id("s-2"))).unwrap_err();

    let feature = Branch::parse("feature").unwrap();
    assert_eq!(read, Checkout { remote: remote.as_str().to_owned(), branch: feature, changed: true, unpushed: 1, ahead: 1 });
    assert_eq!(none.kind, RefusalKind::Invalid, "{none:?}");
}

#[test]
fn only_a_session_pushes() {
    let bed = bed(vec![], vec![scarf("worker", &[], vec![])], FakeJudge::answering(allow()));
    let tend = Caller { who: Hand::Tend, ..caller("s-1", "worker") };

    let answer = run(bed.runtime.cx(tend).push(to_feature()));

    assert_eq!(kind(&answer), &RefusalKind::Invalid);
}

fn monitor() -> MonitorSpec {
    MonitorSpec { when: When::Every(Duration::from_secs(60)), then: Then::Wake { to: id("quiet-heron"), body: "Look again.".to_owned() } }
}

fn heading() -> View {
    View::Heading(Heading { text: "Today".to_owned(), level: 1 })
}

fn ask(cx: &Cx) -> Ask {
    let now = cx.world().clock.wall();
    Ask {
        id: id("ask-1"),
        from: Asker::Session(id("s-1")),
        context: "The hour is late.".to_owned(),
        questions: vec![],
        wait: Wait::Blocks,
        raised_at: now,
        answer_by: now,
        field: Default::default(),
    }
}

fn work() -> Work {
    Work { title: "Notes".to_owned(), brief: Brief::new("Read the notes."), report: None }
}

#[test]
fn hand_offs_starts_ends_asks_withdrawals_mail_draws_and_monitors_added_and_removed_go_to_the_verbs_as_the_caller_owner_state_names() {
    let acts = fixture::tool("acts", |cx, _| {
        async move {
            let answers = [
                cx.hand_off(id("shop"), id("reviewer"), work()).await,
                cx.start(&id("scribe"), Brief::new("Write it down.")).await,
                cx.start_once("run-1/notes", &id("scribe"), Brief::new("Write it down.")).await,
                cx.end(&id("s-3"), "It wrote it down.".to_owned()).await,
                cx.ask(ask(cx)).await,
                cx.withdraw(&id("ask-1"), "The hour passed.".to_owned()).await,
                cx.close(&id("ask-2"), "The person said nightly in chat.".to_owned(), Some("Nightly".to_owned())).await,
                cx.mail(id("s-2"), "The notes are in.".to_owned()).await,
                cx.draw(id("summary"), heading()).await,
                cx.monitor(monitor()).await,
                cx.unmonitor(&id("monitor-1")).await,
            ];
            done("answers", json!(answers.iter().filter(|answer| matches!(answer, Answer::Done(_))).count()))
        }
        .boxed()
    });
    let bed = bed(vec![acts], vec![scarf("worker", &["acts"], vec![]), scarf("builder", &["acts"], vec![])], FakeJudge::answering(allow()));
    bed.admit.wears(caller("s-1", "builder"));

    let answer = run(bed.runtime.call(caller("s-1", "worker"), &id("acts"), json!({})));

    assert_eq!(answer, done("answers", json!(11)), "a verb's answer did not come back as the verbs gave it");
    let verbs = [
        Verb::HandOff { garden: id("shop"), to: id("reviewer"), work: work() },
        Verb::Start { garden: id("s-1"), scarf: id("scribe"), brief: Brief::new("Write it down."), once: None },
        Verb::Start { garden: id("s-1"), scarf: id("scribe"), brief: Brief::new("Write it down."), once: Some("run-1/notes".to_owned()) },
        Verb::End { session: id("s-3"), why: "It wrote it down.".to_owned() },
        Verb::Ask(ask(&bed.runtime.cx(caller("s-1", "builder")))),
        Verb::Withdraw { ask: id("ask-1"), why: "The hour passed.".to_owned() },
        Verb::Close { ask: id("ask-2"), why: "The person said nightly in chat.".to_owned(), answered_elsewhere: Some("Nightly".to_owned()) },
        Verb::Mail { to: id("s-2"), body: "The notes are in.".to_owned() },
        Verb::Draw { region: id("summary"), view: heading() },
        Verb::Monitor(monitor()),
        Verb::Unmonitor { monitor: id("monitor-1") },
    ];
    assert_eq!(bed.verbs.asked(), verbs.map(|verb| (caller("s-1", "builder"), verb)).to_vec());
}

#[test]
fn the_monitors_a_context_lists_are_the_ones_the_verbs_keep_for_its_hand() {
    let bed = bed(vec![], vec![scarf("worker", &[], vec![])], FakeJudge::answering(allow()));
    bed.verbs.lists(Hand::Session(id("s-1")), vec![(id("monitor-1"), monitor())]);

    assert_eq!(bed.runtime.cx(caller("s-1", "worker")).monitors(), vec![(id("monitor-1"), monitor())]);
    assert!(bed.runtime.cx(caller("s-2", "worker")).monitors().is_empty());
}

#[test]
fn a_start_whose_brief_names_a_tool_its_scarf_does_not_pick_is_refused_before_the_verbs_hear_it() {
    let (note, _) = counted("notes.add");
    let bed = bed(vec![note], vec![scarf("planner", &[], vec![]), scarf("helper", &[], vec![])], FakeJudge::answering(allow()));

    let answer = run(bed.runtime.cx(caller("s-1", "planner")).start(&id("helper"), Brief::new("Write each hour down with `notes.add`.")));

    assert_eq!(kind(&answer), &RefusalKind::Invalid);
    assert!(refusal(&answer).why.contains("`notes.add`, which helper does not pick"), "{answer:?}");
    assert!(bed.verbs.asked().is_empty());
}
