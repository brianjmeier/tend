#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::time::Duration;

use futures::FutureExt;
use serde_json::json;
use tend_sdk::testing::{FakeAdmit, FakeChecker, FakeJudge, FakeLookup, FakeMcpTools, FakeRoster, FakeVerbs, FakeWords, FakeWorld, Garden, McpCall, fixture};
use tend_sdk::{
    Admit, Answer, Brief, Call, Caller, Checker, Done, Gated, GatedCall, Hand, Held, Judge, Judgment, Listed, MachineId, McpTools, MonitorId, MonitorSpec,
    OwnerState, Refusal, RefusalKind, RosterEntry, Said, Scarf, ScarfBook, Schema, SessionId, SessionLookup, SessionRef, Skill, SkillName, Then, Told,
    ToolListing, Verb, Verbs, Verdict, When, Words, Work, WorkState,
};

fn session(id: &str) -> SessionId {
    id.parse().unwrap()
}

fn entry(id: &str, callsign: &str, parent: Option<&str>) -> RosterEntry {
    RosterEntry {
        id: session(id),
        callsign: callsign.to_owned(),
        scarf: "helper".parse().unwrap(),
        garden: "home".parse().unwrap(),
        host: MachineId::parse("mac").unwrap(),
        worktree: None,
        state: WorkState::Idle,
        parent: parent.map(session),
    }
}

fn caller(id: &str) -> Caller {
    Caller { who: Hand::Session(session(id)), scarf: "helper".parse().unwrap(), garden: "home".parse().unwrap() }
}

fn gated(check: &str) -> GatedCall {
    let command = Gated::Command { line: "ls".to_owned(), cwd: PathBuf::from("/work") };
    GatedCall { check: check.parse().unwrap(), caller: caller("s-1"), gated: command, at: FakeWorld::START }
}

#[test]
fn the_lookup_finds_a_session_by_id_or_callsign_and_keeps_what_it_was_asked() {
    let lookup = FakeLookup::new(FakeRoster::new(vec![entry("s-1", "quiet-heron", None)]));

    let by_id = lookup.find(&SessionRef::new("s-1"));
    let by_callsign = lookup.find(&SessionRef::new("quiet-heron"));
    let missing = lookup.find(&SessionRef::new("loud-crow"));

    assert_eq!(by_id, Some(entry("s-1", "quiet-heron", None)));
    assert_eq!(by_callsign, by_id);
    assert_eq!(missing, None);
    assert_eq!(lookup.asked(), ["s-1", "quiet-heron", "loud-crow"].map(SessionRef::new).to_vec());
}

#[test]
fn a_session_the_roster_removed_has_ended_by_its_id_and_its_callsign_and_no_other_has() {
    let roster = FakeRoster::new(vec![entry("s-1", "quiet-heron", None), entry("s-2", "loud-crow", None)]);
    let lookup = FakeLookup::new(roster.clone());

    roster.remove(&session("s-1"));
    roster.remove(&session("s-9"));

    let ended = |named: &str| lookup.ended(&SessionRef::new(named));
    assert!(ended("s-1"), "a removed session has ended");
    assert!(ended("quiet-heron"), "a removed session has ended by its callsign too");
    assert!(!ended("s-2"), "a live session has not ended");
    assert!(!ended("s-9"), "an id the roster never listed has not ended, though it was removed");
    assert!(!ended("s-"), "an id no session ever held has not ended");
    assert_eq!(lookup.asked(), ["s-1", "quiet-heron", "s-2", "s-9", "s-"].map(SessionRef::new).to_vec());
}

#[test]
fn a_session_the_roster_lists_again_has_not_ended() {
    let roster = FakeRoster::new(vec![entry("s-1", "quiet-heron", None)]);
    let lookup = FakeLookup::new(roster.clone());

    roster.remove(&session("s-1"));
    roster.put(entry("s-1", "quiet-heron", None));

    assert!(!lookup.ended(&SessionRef::new("s-1")));
    assert!(!lookup.ended(&SessionRef::new("quiet-heron")));
}

fn said(line: &str, answered: Option<&str>) -> Said {
    Said { line: line.to_owned(), answered: answered.map(str::to_owned), at: FakeWorld::START }
}

#[tokio::test]
async fn a_listed_session_is_told_the_persons_lines_oldest_first_and_one_told_nothing_answers_nothing() {
    let roster = FakeRoster::new(vec![entry("s-1", "quiet-heron", None), entry("s-2", "loud-crow", None)]);
    let words = FakeWords::new(roster);

    words.say(&session("s-1"), said("Deploy the billing page.", Some("Which page goes first?")));
    words.say(&session("s-1"), said("Then tell me.", None));

    let lines = vec![said("Deploy the billing page.", Some("Which page goes first?")), said("Then tell me.", None)];
    assert_eq!(words.told(&session("s-1")).await, Ok(Told { brief: None, said: lines }));
    assert_eq!(words.told(&session("s-2")).await, Ok(Told::default()));
}

#[tokio::test]
async fn what_an_ended_session_was_told_is_gone_and_a_session_never_listed_is_unknown_naming_the_closest() {
    let roster = FakeRoster::new(vec![entry("s-1", "quiet-heron", None), entry("s-2", "loud-crow", None)]);
    let words = FakeWords::new(roster.clone());
    words.say(&session("s-2"), said("Deploy the billing page.", None));

    roster.remove(&session("s-2"));

    let kind = |told: Result<Told, Refusal>| told.err().map(|refusal| refusal.kind);
    assert_eq!(kind(words.told(&session("s-2")).await), Some(RefusalKind::Gone));
    assert_eq!(kind(words.told(&session("s-11")).await), Some(RefusalKind::Unknown { closest: vec!["s-1".to_owned()] }));
}

// traces: C5 keep "an id's head of `s-` and eight characters names the one session it starts (f31be4518d)"
#[test]
fn an_id_prefix_finds_the_one_session_it_starts_and_one_two_share_is_refused_naming_both() {
    let (heron, crow, wren) = ("s-0a1b2c3d-1111", "s-0a1b2c3d-2222", "s-9f8e7d6c-3333");
    let lookup = FakeLookup::new(FakeRoster::new(vec![entry(heron, "quiet-heron", None), entry(crow, "loud-crow", None), entry(wren, "small-wren", None)]));

    assert_eq!(lookup.find(&SessionRef::new("s-9f8e7d6c")).map(|found| found.callsign), Some("small-wren".to_owned()));
    assert_eq!(lookup.find(&SessionRef::new("s-0a1b2c3d-1")).map(|found| found.callsign), Some("quiet-heron".to_owned()));
    assert_eq!(lookup.find(&SessionRef::new("s-9f8e7d6")), None, "seven characters after the head are too few to name one");
    assert_eq!(lookup.ambiguous(&SessionRef::new("s-9f8e7d6c")), None);

    let shared = SessionRef::new("s-0a1b2c3d");
    assert_eq!(lookup.find(&shared), None);
    assert_eq!(
        lookup.ambiguous(&shared).as_deref(),
        Some("s-0a1b2c3d names 2 sessions: quiet-heron (s-0a1b2c3d-1111), loud-crow (s-0a1b2c3d-2222). Name one by its full id.")
    );
}

// traces: C5 keep "matches ids only"
#[test]
fn a_session_is_got_by_its_id_alone_never_by_a_callsign_that_reads_like_it() {
    let roster = FakeRoster::new(vec![entry("s-9", "s-1", None), entry("s-1", "quiet-heron", None)]);
    let lookup = FakeLookup::new(roster.clone());

    assert_eq!(lookup.get(&session("s-1")), Some(entry("s-1", "quiet-heron", None)));
    assert_eq!(roster.roster().get(&session("s-1")), Some(&entry("s-1", "quiet-heron", None)));
    assert_eq!(lookup.get(&session("quiet-heron")), None);
}

#[test]
fn the_lookup_finds_the_worktree_a_session_pushes_from_and_none_for_one_without() {
    let working = RosterEntry { worktree: Some(PathBuf::from("/work/quiet-heron")), ..entry("s-1", "quiet-heron", None) };
    let lookup = FakeLookup::new(FakeRoster::new(vec![working, entry("s-2", "loud-crow", None)]));

    let worktree = |named: &str| lookup.find(&SessionRef::new(named)).and_then(|found| found.worktree);

    assert_eq!(worktree("quiet-heron"), Some(PathBuf::from("/work/quiet-heron")));
    assert_eq!(worktree("s-2"), None);
}

#[test]
fn a_roster_watcher_sees_each_change() {
    let roster = FakeRoster::new(Vec::new());
    let lookup = FakeLookup::new(roster.clone());
    let mut watching = lookup.watch();

    roster.put(entry("s-1", "quiet-heron", None));
    assert!(watching.has_changed().unwrap());
    assert_eq!(watching.borrow_and_update().entries, vec![entry("s-1", "quiet-heron", None)]);

    roster.remove(&session("s-1"));
    assert!(watching.borrow_and_update().entries.is_empty());
}

#[test]
fn putting_a_session_the_roster_holds_replaces_it() {
    let roster = FakeRoster::new(vec![entry("s-1", "quiet-heron", None)]);

    roster.put(RosterEntry { state: WorkState::Working { verb: "reading".to_owned() }, ..entry("s-1", "quiet-heron", None) });

    assert_eq!(roster.roster().entries.len(), 1);
    assert_eq!(roster.roster().entries[0].state, WorkState::Working { verb: "reading".to_owned() });
}

#[test]
fn the_tree_below_a_session_holds_its_children_and_theirs() {
    let roster = FakeRoster::new(vec![
        entry("root", "a", None),
        entry("child", "b", Some("root")),
        entry("grandchild", "c", Some("child")),
        entry("stranger", "d", None),
    ]);

    let snapshot = roster.roster();
    let mut below: Vec<&str> = snapshot.tree(&session("root")).iter().map(|entry| entry.id.as_str()).collect();
    below.sort_unstable();

    assert_eq!(below, ["child", "grandchild"]);
}

// traces: T17 keep "and its helpers at any depth"
#[test]
fn a_sessions_peers_are_those_in_its_garden_and_its_helpers_below_it_but_not_its_planter() {
    let in_own = |id: &str, callsign: &str, planter: &str| RosterEntry {
        garden: tend_sdk::GardenId::of_session(&session(planter)),
        ..entry(id, callsign, Some(planter))
    };
    let roster = FakeRoster::new(vec![
        RosterEntry { garden: "billing".parse().unwrap(), ..entry("s-planter", "a", None) },
        RosterEntry { garden: "billing".parse().unwrap(), ..entry("s-beside", "b", None) },
        in_own("s-helper", "c", "s-planter"),
        in_own("s-deeper", "d", "s-helper"),
        RosterEntry { garden: "payroll".parse().unwrap(), ..entry("s-far", "e", None) },
    ]);
    let snapshot = roster.roster();
    let peers = |of: &str| {
        let mut ids: Vec<&str> = snapshot.peers(&session(of)).iter().map(|entry| entry.id.as_str()).collect();
        ids.sort_unstable();
        ids
    };

    assert_eq!(peers("s-planter"), ["s-beside", "s-deeper", "s-helper"]);
    assert_eq!(peers("s-helper"), ["s-deeper"], "a helper reads below it, not its planter's garden");
}

#[test]
fn a_parent_loop_lists_each_session_below_once_and_never_the_root() {
    let roster = FakeRoster::new(vec![entry("one", "a", Some("two")), entry("two", "b", Some("one")), entry("itself", "c", Some("itself"))]);

    let snapshot = roster.roster();
    let below = |root: &str| snapshot.tree(&session(root)).iter().map(|entry| entry.id.as_str()).collect::<Vec<_>>();

    assert_eq!(below("one"), ["two"]);
    assert!(below("itself").is_empty());
}

#[test]
fn the_garden_as_a_scarf_book_finds_each_scarf_and_each_tools_input_and_none_it_lacks() {
    let hours = fixture::tool("hours.now", |_, _| futures::future::pending().boxed());
    let scarves = vec![fixture::scarf("planner", &[], Vec::new()), fixture::scarf("helper", &["hours.now"], Vec::new())];
    let book = Garden::new(vec![fixture::toolset(vec![hours.clone()])], scarves);

    let found = |id: &str| book.scarf(&id.parse().unwrap()).map(|scarf| scarf.id.to_string());
    let input = |id: &str| book.input(&id.parse().unwrap());

    assert_eq!((found("helper"), found("planner"), found("scout")), (Some("helper".to_owned()), Some("planner".to_owned()), None));
    assert_eq!((input("hours.now"), input("notes.add")), (Some(hours.input()), None));
}

#[test]
fn the_garden_as_a_scarf_book_lists_every_scarf_it_holds_in_id_order() {
    let book = Garden::new(Vec::new(), ["scout", "helper", "planner"].map(|scarf| fixture::scarf(scarf, &[], Vec::new())).into());

    let listed: Vec<&str> = book.scarves().into_iter().map(|scarf| scarf.as_str()).collect();

    assert_eq!(listed, ["helper", "planner", "scout"]);
}

#[test]
fn a_scarf_in_the_book_carries_each_skill_with_the_body_a_launch_writes() {
    let notes = Skill { name: SkillName::from_static("notes"), body: "---\nname: notes\n---\nKeep notes as you go.".to_owned() };
    let book = Garden::new(Vec::new(), vec![Scarf { skills: vec![notes.clone()], ..fixture::scarf("helper", &[], Vec::new()) }]);

    assert_eq!(book.scarf(&"helper".parse().unwrap()).map(|scarf| scarf.skills.clone()), Some(vec![notes]));
}

#[test]
fn an_owner_holds_only_what_was_given_to_it() {
    let folder = Held::Folder(PathBuf::from("/work/hours"));
    let state = OwnerState { held: [(session("s-1"), vec![folder.clone()])].into() };

    assert!(state.holds(&session("s-1"), &folder));
    assert!(!state.holds(&session("s-2"), &folder));
    assert!(!state.holds(&session("s-1"), &Held::Repository("origin".to_owned())));
}

#[test]
fn admission_refuses_only_the_tools_it_was_told_to_and_keeps_every_call() {
    let admit = FakeAdmit::default();
    let refusal = Refusal { kind: RefusalKind::Denied, why: "not for this scarf".to_owned() };
    admit.refuse("notes.add".parse().unwrap(), refusal.clone());
    let allowed = Call { caller: caller("s-1"), tool: "hours.now".parse().unwrap(), input: json!({}) };
    let denied = Call { caller: caller("s-1"), tool: "notes.add".parse().unwrap(), input: json!({ "text": "hi" }) };

    assert_eq!(admit.admit(&allowed).map(|admitted| admitted.caller), Ok(caller("s-1")));
    assert_eq!(admit.admit(&denied).map(|admitted| admitted.caller), Err(refusal));
    assert_eq!(admit.asked(), vec![allowed, denied]);
}

#[test]
fn admission_answers_the_caller_as_owner_state_has_it_now_not_as_the_call_carries_it() {
    let admit = FakeAdmit::default();
    let call = Call { caller: caller("s-1"), tool: "hours.now".parse().unwrap(), input: json!({}) };
    let changed_scarf = Caller { scarf: "planner".parse().unwrap(), ..caller("s-1") };

    admit.wears(changed_scarf.clone());

    assert_eq!(admit.admit(&call).map(|admitted| admitted.caller), Ok(changed_scarf));
    assert_eq!(admit.admit(&Call { caller: caller("s-2"), ..call }).map(|admitted| admitted.caller), Ok(caller("s-2")));
}

#[tokio::test]
async fn the_judge_answers_its_verdict_or_that_it_is_still_deciding_and_keeps_every_call() {
    let judge = FakeJudge::answering(Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None });
    let deciding = Judgment::Pending { why: "the checker has not answered yet".to_owned() };

    assert_eq!(judge.judge(gated("check-1")).await, Judgment::Verdict(Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None }));
    assert_eq!(FakeJudge::answering(deciding.clone()).judge(gated("check-2")).await, deciding);
    assert_eq!(judge.asked(), vec![gated("check-1")]);
}

#[test]
fn a_silent_judge_or_checker_never_answers() {
    let judge = FakeJudge::silent();
    let checker = FakeChecker::silent();

    assert_eq!(judge.judge(gated("check-1")).now_or_never(), None);
    assert_eq!(checker.check(gated("check-2")).now_or_never(), None);
    assert_eq!(checker.asked(), vec![gated("check-2")]);
}

#[tokio::test]
async fn a_held_judge_answers_each_call_only_when_the_test_answers_its_check() {
    let judge = FakeJudge::held();
    let allow = Judgment::Verdict(Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None });
    let mut waiting = judge.judge(gated("check-1"));
    assert_eq!((&mut waiting).now_or_never(), None);

    assert!(!judge.answer(&"check-2".parse().unwrap(), allow.clone()), "a check nobody asked about was answered");
    assert!(judge.answer(&"check-1".parse().unwrap(), allow.clone()));
    assert_eq!(waiting.await, allow);
    assert!(!judge.answer(&"check-1".parse().unwrap(), allow), "one check was answered twice");
    assert_eq!(judge.asked(), vec![gated("check-1")]);
}

#[test]
fn a_held_checker_answers_a_waiting_call_only_when_the_test_answers_its_check() {
    let checker = FakeChecker::held();
    let allow = Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None };
    let mut waiting = checker.check(gated("check-1"));
    assert_eq!((&mut waiting).now_or_never(), None);

    assert!(checker.answer(&"check-1".parse().unwrap(), allow.clone()));
    assert_eq!(waiting.now_or_never(), Some(allow), "the answered call did not hear its verdict");
}

#[test]
fn a_held_checkers_verdict_after_its_call_was_dropped_reaches_nobody() {
    let checker = FakeChecker::held();

    drop(checker.check(gated("check-1")));

    assert!(!checker.answer(&"check-1".parse().unwrap(), Verdict::Allow { reason: "it only reads".to_owned(), by: Hand::Person, words: None }));
    assert_eq!(checker.asked(), vec![gated("check-1")]);
}

#[tokio::test]
async fn the_checker_answers_its_verdict_and_keeps_every_call() {
    let refuse = Verdict::Refuse { reason: "writes outside the work folder".to_owned(), by: Hand::Tendy("safety".parse().unwrap()) };
    let checker = FakeChecker::answering(refuse.clone());

    assert_eq!(checker.check(gated("check-1")).await, refuse);
    assert_eq!(checker.asked(), vec![gated("check-1")]);
}

#[tokio::test]
async fn mcp_tools_list_to_every_caller_and_answer_each_tool_as_told() {
    let listed = Listed { id: "hours.now".parse().unwrap(), input: Schema(json!({ "type": "object" })) };
    let tools = FakeMcpTools::new(ToolListing { tools: vec![listed.clone()] });
    tools.answer("hours.now".parse().unwrap(), Answer::Done(Done::new("hour", 9)));

    assert_eq!(tools.list(&session("s-1")).tools, vec![listed]);
    assert_eq!(tools.call(&session("s-1"), &"hours.now".parse().unwrap(), json!({})).await, Answer::Done(Done::new("hour", 9)));
    assert_eq!(tools.listed(), vec![session("s-1")]);
    assert_eq!(tools.called(), vec![McpCall { caller: session("s-1"), tool: "hours.now".parse().unwrap(), input: json!({}) }]);
}

#[tokio::test]
async fn mcp_tools_refuse_a_tool_they_do_not_list_with_the_listed_names() {
    let listed = Listed { id: "hours.now".parse().unwrap(), input: Schema(json!({ "type": "object" })) };
    let tools = FakeMcpTools::new(ToolListing { tools: vec![listed] });

    let answer = tools.call(&session("s-1"), &"hours.nwo".parse().unwrap(), json!({})).await;

    assert!(matches!(answer, Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, .. }) if closest == ["hours.now"]));
}

#[tokio::test]
async fn the_verbs_answer_every_verb_as_told_and_keep_each_with_the_caller_it_was_for() {
    let done = Answer::Done(Done::new("handedTo", "reviewer"));
    let verbs = FakeVerbs::answering(done.clone());
    let work = Work { title: "Notes".to_owned(), brief: Brief::new("Read the notes."), report: None };
    let hand_off = Verb::HandOff { garden: "shop".parse().unwrap(), to: "reviewer".parse().unwrap(), work };
    let monitor = Verb::Monitor(MonitorSpec {
        when: When::Every(Duration::from_secs(60)),
        then: Then::Wake { to: session("quiet-heron"), body: "Look again.".to_owned() },
    });

    let answered = [verbs.act(&caller("s-1"), hand_off.clone()).await, verbs.act(&caller("s-2"), monitor.clone()).await];

    assert_eq!(answered, [done.clone(), done]);
    assert_eq!(verbs.asked(), vec![(caller("s-1"), hand_off), (caller("s-2"), monitor)]);
}

#[test]
fn the_verbs_list_each_hand_the_monitors_given_it_and_another_hand_none() {
    let verbs = FakeVerbs::answering(Answer::Done(Done::new("acted", true)));
    let monitor: MonitorId = "monitor-1".parse().unwrap();
    let spec = MonitorSpec { when: When::Every(Duration::from_secs(60)), then: Then::Wake { to: session("quiet-heron"), body: "Look again.".to_owned() } };

    verbs.lists(Hand::Session(session("s-1")), vec![(monitor.clone(), spec.clone())]);

    assert_eq!(verbs.monitors(&caller("s-1")), vec![(monitor, spec)]);
    assert!(verbs.monitors(&caller("s-2")).is_empty());
}

#[test]
fn a_monitor_spec_keeps_its_schedule_in_milliseconds_on_the_wire() {
    let check = When::Check { every: Duration::from_secs(300), tool: "checks.status".parse().unwrap(), input: json!({ "ref": "main" }) };
    let spec = MonitorSpec { when: check, then: Then::Wake { to: session("quiet-heron"), body: "The checks changed.".to_owned() } };

    let wire = serde_json::to_value(&spec).unwrap();

    assert_eq!(
        wire,
        json!({ "when": { "check": { "every": 300_000, "tool": "checks.status", "input": { "ref": "main" } } }, "then": { "wake": { "to": "quiet-heron", "body": "The checks changed." } } })
    );
    assert_eq!(serde_json::from_value::<MonitorSpec>(wire).unwrap(), spec);
}

// traces: C2 keep "Mail names only a session: there is no address type"
// traces: C2 not "KI-A"
#[test]
fn a_wake_mails_only_a_session_and_a_role_or_the_person_there_does_not_decode() {
    let wake = |to| serde_json::from_value::<Then>(json!({ "wake": { "to": to, "body": "Look again." } }));

    assert_eq!(wake(json!("quiet-heron")).unwrap(), Then::Wake { to: session("quiet-heron"), body: "Look again.".to_owned() });
    for not_a_session in [json!({ "role": "reviewer" }), json!({ "session": "quiet-heron" }), json!({ "person": null }), json!("two words")] {
        assert!(wake(not_a_session.clone()).is_err(), "{not_a_session} decoded as a session");
    }
}
