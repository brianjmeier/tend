#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use serde_json::{Value, json};
use tend_sdk::testing::{Drawn, FakeWorld, Garden, HandedOff, Mailed, Rendered, Squashed, fixture};
use tend_sdk::wire::{AnsweredBy, AskOption, Asker, Heading, Question, Setting, Wait};
use tend_sdk::world::{Branch, Clock, CommitId};
use tend_sdk::{
    Allowed, Answer, Answered, Ask, BoxFuture, Brief, CheckId, Condition, Control, Cx, Done, Event, EventKind, GardenId, Gated, GatedCall, Hand, MachineId,
    MonitorId, MonitorSpec, Outcome, Push, Quoted, Refusal, RefusalKind, Report, RoleName, RosterEntry, Said, Scarf, ScarfId, SecretDecl, SettingDecl,
    SettingId, Settle, Then, Told, Tool, ToolId, Toolset, Verdict, View, When, Work, WorkState,
};

fn answering(id: &str, done: Done) -> Arc<dyn Tool> {
    fixture::tool(id, move |_, _| futures::future::ready(Answer::Done(done.clone())).boxed())
}

fn scarf(id: &str) -> ScarfId {
    id.parse().unwrap()
}

fn tool(id: &str) -> ToolId {
    id.parse().unwrap()
}

fn kind(answer: &Answer) -> Option<&RefusalKind> {
    match answer {
        Answer::Refused(Refusal { kind, .. }) => Some(kind),
        _ => None,
    }
}

/// Two tools, `hours.now` and `notes.add`, a planner that picks `notes.add` and a helper that
/// picks `hours.now`.
fn two_scarves() -> Garden {
    let tools = fixture::toolset(vec![answering("hours.now", Done::new("hour", 9)), answering("notes.add", Done::new("added", 1))]);
    Garden::new(vec![tools], vec![fixture::scarf("planner", &["notes.add"], Vec::new()), fixture::scarf("helper", &["hours.now"], Vec::new())])
}

#[test]
fn a_fixture_toolset_is_named_as_its_first_tool_begins_and_one_with_no_tools_is_named_fixture() {
    let named = |tools: Vec<Arc<dyn Tool>>| fixture::toolset(tools).id.to_string();

    assert_eq!(named(vec![answering("hours.now", Done::new("hour", 9)), answering("notes.add", Done::new("added", 1))]), "hours");
    assert_eq!(named(vec![answering("echo", Done::new("echoed", 1))]), "echo");
    assert_eq!(named(Vec::new()), "fixture");
}

#[tokio::test]
async fn a_picked_tool_no_toolset_offers_is_unknown_and_the_closest_names_are_offered() {
    let garden =
        Garden::new(vec![fixture::toolset(vec![answering("hours.now", Done::new("hour", 9))])], vec![fixture::scarf("clock", &["hours.nwo"], Vec::new())]);
    let clock = garden.wear(&scarf("clock")).unwrap();

    let answer = clock.call(&tool("hours.nwo"), json!({})).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Unknown { closest: vec!["hours.now".to_owned()] }));
}

#[tokio::test]
async fn a_rule_run_lists_what_its_scarfs_sessions_keep_and_what_it_removes_is_gone_for_them() {
    let tidy = fixture::rule("tidy", &[EventKind::Started], |cx, _| {
        async move {
            cx.store().remove("plan").unwrap();
            cx.store().put("left", json!(cx.store().keys())).unwrap();
            Outcome::Settled
        }
        .boxed()
    });
    let garden = Garden::new(Vec::new(), vec![fixture::scarf("holder", &[], vec![tidy])]);
    let holder = garden.wear(&scarf("holder")).unwrap();
    holder.store().put("plan", json!({ "step": 2 })).unwrap();
    holder.store().put("notes", json!(["refunds"])).unwrap();

    garden.emit(&holder, Event::Started).await;

    assert_eq!(holder.store().get("plan"), None);
    assert_eq!(holder.store().get("left"), Some(json!(["notes"])));
}

#[test]
fn wearing_a_scarf_the_garden_lacks_is_refused_with_the_closest_names() {
    let garden = two_scarves();

    let refusal = garden.wear(&scarf("helpr")).err().unwrap();

    assert_eq!(refusal.kind, RefusalKind::Unknown { closest: vec!["helper".to_owned(), "planner".to_owned()] });
}

#[tokio::test]
async fn a_scarf_worn_as_a_named_hand_acts_as_that_hand() {
    let garden = two_scarves();
    let mine = Hand::Session("s-mine".parse().unwrap());
    let (session, person) = (garden.wear_as(&scarf("planner"), mine.clone()).unwrap(), garden.wear_as(&scarf("planner"), Hand::Person).unwrap());
    let view = View::Heading(Heading { text: "Today".to_owned(), level: 1 });

    session.draw("summary".parse().unwrap(), view.clone()).await;
    person.draw("summary".parse().unwrap(), view).await;

    let by: Vec<Hand> = garden.record().draws.into_iter().map(|drawn| drawn.by).collect();
    assert_eq!(by, vec![mine, Hand::Person]);
    assert_eq!(
        garden.wear_as(&scarf("helpr"), Hand::Person).err().map(|refusal| refusal.kind),
        Some(RefusalKind::Unknown { closest: vec!["helper".to_owned(), "planner".to_owned()] })
    );
}

// traces: C5 test "renders every brief a scarf sends"
#[tokio::test]
async fn every_brief_a_scarf_sends_is_rendered_as_its_receiver_reads_it() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    garden.bind(planner.caller().garden.clone(), "helper".parse().unwrap(), scarf("helper"));

    planner.start(&scarf("helper"), Brief::new("Read the hour with hours.now, then say it.")).await;
    planner.start(&scarf("helper"), Brief::new("Write it down with `notes.add`.")).await;
    let work = Work { title: "The hour".to_owned(), brief: Brief::new("Say the hour."), report: None };
    planner.hand_off(planner.caller().garden.clone(), "helper".parse().unwrap(), work).await;

    let rendered = garden.record().briefs;
    let expected = ["Read the hour with hours.now, then say it.", "Write it down with `notes.add`.", "Say the hour."];
    assert_eq!(rendered, expected.map(|text| Rendered { to: scarf("helper"), text: text.to_owned() }).to_vec());
}

// traces: C5 test "fails when a brief names a tool the receiving session's scarf does not pick"
#[tokio::test]
async fn a_start_or_hand_off_whose_brief_names_a_tool_the_receiver_does_not_pick_is_refused() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    garden.bind(planner.caller().garden.clone(), "helper".parse().unwrap(), scarf("helper"));

    let started = planner.start(&scarf("helper"), Brief::new("Then add a note with notes.add.")).await;
    let work = Work { title: "Notes".to_owned(), brief: Brief::new("Use `notes.add` for each hour."), report: None };
    let handed = planner.hand_off(planner.caller().garden.clone(), "helper".parse().unwrap(), work).await;

    assert_eq!(kind(&started), Some(&RefusalKind::Invalid));
    assert_eq!(kind(&handed), Some(&RefusalKind::Invalid));
    assert!(garden.record().starts.is_empty());
    assert!(garden.record().hand_offs.is_empty());
}

#[tokio::test]
async fn a_tool_whose_id_is_a_plain_word_is_named_only_in_code_style() {
    let tools = fixture::toolset(vec![answering("push", Done::new("pushed", "main"))]);
    let garden = Garden::new(vec![tools], vec![fixture::scarf("writer", &[], Vec::new()), fixture::scarf("sender", &["push"], Vec::new())]);
    let sender = garden.wear(&scarf("sender")).unwrap();

    let plain = sender.start(&scarf("writer"), Brief::new("Push on until the draft reads well.")).await;
    let named = sender.start(&scarf("writer"), Brief::new("Then `push` it.")).await;

    assert!(matches!(plain, Answer::Done(_)));
    assert_eq!(kind(&named), Some(&RefusalKind::Invalid));
}

#[tokio::test]
async fn starting_a_scarf_the_garden_lacks_is_refused_with_the_closest_names() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();

    let answer = planner.start(&scarf("helpr"), Brief::new("Say the hour.")).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Unknown { closest: vec!["helper".to_owned(), "planner".to_owned()] }));
}

#[tokio::test]
async fn a_start_is_recorded_with_who_started_it_and_the_new_session() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();

    let answer = planner.start(&scarf("helper"), Brief::new("Say the hour.")).await;

    let started = garden.record().starts;
    assert_eq!(started.len(), 1);
    assert_eq!(started[0].by, planner.caller().who);
    assert_eq!(answer, Answer::Done(Done::new("started", started[0].session.as_str())));
}

#[tokio::test]
async fn a_started_session_joins_the_roster_in_its_starters_own_garden_under_the_session_that_started_it_and_takes_mail_at_once() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let tend = garden.wear_as(&scarf("planner"), Hand::Tend).unwrap();

    planner.start(&scarf("helper"), Brief::new("Say the hour.")).await;
    tend.start(&scarf("helper"), Brief::new("Say the hour.")).await;

    let [by_planner, by_tend] = [0, 1].map(|n| garden.record().starts[n].session.clone());
    let roster = garden.roster().roster();
    let child = roster.get(&by_planner).unwrap();
    let Hand::Session(starter) = planner.caller().who.clone() else { panic!("a worn scarf is a session") };
    assert_eq!((&child.scarf, &child.garden, &child.parent), (&scarf("helper"), &GardenId::of_session(&starter), &Some(starter.clone())));
    assert_eq!(roster.get(&by_tend).unwrap().garden, tend.caller().garden, "what Tend starts stands where Tend does");
    assert_eq!(roster.get(&by_tend).unwrap().parent, None, "Tend is no session, so what it starts has no parent");
    let mailed = planner.mail(by_planner.clone(), "The hour is nine.".to_owned()).await;
    assert_eq!(mailed, Answer::Done(Done::new("mailed", by_planner.as_str())));
}

#[tokio::test]
async fn a_session_was_told_the_brief_it_was_started_with_and_the_lines_the_person_typed_there() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    planner.start(&scarf("helper"), Brief::new("Say the hour.")).await;
    let helper = garden.record().starts[0].session.clone();
    let said = Said { line: "Say it in my zone.".to_owned(), answered: Some("Which zone do you mean?".to_owned()), at: FakeWorld::START };

    garden.words().say(&helper, said.clone());

    assert_eq!(planner.told(&helper).await, Ok(Told { brief: Some(Brief::new("Say the hour.")), said: vec![said] }));
}

#[tokio::test]
async fn a_starter_ends_a_session_it_started_saying_why_and_no_other_hand_ends_it() {
    let garden = two_scarves();
    let (planner, other) = (garden.wear(&scarf("planner")).unwrap(), garden.wear(&scarf("planner")).unwrap());
    planner.start(&scarf("helper"), Brief::new("Say the hour.")).await;
    let helper = garden.record().starts[0].session.clone();

    let by_other = other.end(&helper, "Nobody asked for the hour.".to_owned()).await;
    let by_starter = planner.end(&helper, "The hour was said.".to_owned()).await;
    let again = planner.end(&helper, "The hour was said.".to_owned()).await;

    assert_eq!(kind(&by_other), Some(&RefusalKind::Denied));
    assert_eq!(by_starter, Answer::Done(Done::new("ended", helper.as_str())));
    assert_eq!(kind(&again), Some(&RefusalKind::Gone));
    assert!(garden.roster().roster().get(&helper).is_none(), "an ended session leaves the roster");
    assert_eq!(garden.record().ends, vec![(helper, "The hour was said.".to_owned())]);
}

#[tokio::test]
async fn a_start_made_again_under_its_key_answers_the_session_it_started_and_starts_none_even_once_that_session_ended() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let helper = scarf("helper");
    let start = || planner.start_once("run-1/hour", &helper, Brief::new("Say the hour."));

    let first = start().await;
    let again = start().await;
    let session = garden.record().starts[0].session.clone();
    planner.end(&session, "The hour was said.".to_owned()).await;
    let once_ended = start().await;

    assert_eq!(first, Answer::Done(Done::new("started", session.as_str())));
    assert_eq!([again, once_ended], [first.clone(), first], "a start made again under its key answered otherwise than its first");
    assert_eq!(garden.record().starts.len(), 1, "a start made again under its key started another session");
    assert_eq!(garden.record().briefs.len(), 1, "a start made again under its key sent its brief again");
}

#[tokio::test]
async fn a_key_is_its_starters_own_so_another_hand_starting_under_it_starts_a_session_of_its_own() {
    let garden = two_scarves();
    let (planner, other) = (garden.wear(&scarf("planner")).unwrap(), garden.wear(&scarf("planner")).unwrap());
    let helper = scarf("helper");

    let mine = planner.start_once("run-1/hour", &helper, Brief::new("Say the hour.")).await;
    let theirs = other.start_once("run-1/hour", &helper, Brief::new("Say the hour.")).await;

    let started = garden.record().starts;
    assert_eq!((&started[0].by, &started[1].by), (&planner.caller().who, &other.caller().who));
    assert_eq!([mine, theirs], [0, 1].map(|n| Answer::Done(Done::new("started", started[n].session.as_str()))));
}

#[tokio::test]
async fn a_start_under_a_key_its_starter_used_for_another_scarf_or_brief_is_refused_and_starts_none() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    planner.start_once("run-1/hour", &scarf("helper"), Brief::new("Say the hour.")).await;

    let other_brief = planner.start_once("run-1/hour", &scarf("helper"), Brief::new("Say the minute.")).await;
    let other_scarf = planner.start_once("run-1/hour", &scarf("planner"), Brief::new("Say the hour.")).await;

    assert_eq!([kind(&other_brief), kind(&other_scarf)], [Some(&RefusalKind::Invalid); 2], "{other_brief:?} {other_scarf:?}");
    assert_eq!(garden.record().starts.len(), 1);
}

#[tokio::test]
async fn a_start_under_a_key_that_started_nothing_leaves_the_key_to_the_next_start() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();

    let refused = planner.start_once("run-1/hour", &scarf("helpr"), Brief::new("Say the hour.")).await;
    let started = planner.start_once("run-1/hour", &scarf("helper"), Brief::new("Say the hour.")).await;

    assert!(matches!(kind(&refused), Some(RefusalKind::Unknown { .. })), "{refused:?}");
    assert_eq!(started, Answer::Done(Done::new("started", garden.record().starts[0].session.as_str())));
}

#[tokio::test]
async fn a_hand_off_to_a_role_nobody_holds_waits_for_someone_to_hold_it() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();

    let work = Work { title: "The hour".to_owned(), brief: Brief::new("Say the hour."), report: None };
    let answer = planner.hand_off(planner.caller().garden.clone(), "helper".parse().unwrap(), work).await;

    assert!(matches!(answer, Answer::Queued(Condition { .. })));
    assert!(garden.record().hand_offs.is_empty());
}

#[tokio::test]
async fn a_hand_off_to_a_held_role_answers_the_session_it_reached_and_is_recorded_with_who_handed_it() {
    let garden = two_scarves();
    let role: RoleName = "helper".parse().unwrap();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let here = planner.caller().garden.clone();
    let holder = garden.bind(here.clone(), role.clone(), scarf("helper"));

    let work = Work { title: "The hour".to_owned(), brief: Brief::new("Say the hour."), report: None };
    let answer = planner.hand_off(here.clone(), role.clone(), work.clone()).await;

    assert_eq!(answer, Answer::Done(Done::new("handedTo", role.as_str()).with("reached", holder.as_str())));
    assert_eq!(garden.record().hand_offs, vec![HandedOff { by: planner.caller().who.clone(), garden: here, to: role, work }]);
}

#[test]
#[should_panic(expected = "lander is code-only, and a role is held only by a session")]
fn binding_a_code_only_scarf_to_a_role_is_a_bug_named_in_the_panic() {
    let garden = Garden::new(Vec::new(), vec![Scarf { code_only: true, ..fixture::scarf("lander", &[], Vec::new()) }]);

    garden.bind("garden".parse().unwrap(), "lander".parse().unwrap(), scarf("lander"));
}

#[tokio::test]
async fn a_hand_off_reaches_the_role_as_the_garden_it_names_binds_it_not_the_callers() {
    let garden = two_scarves();
    let role: RoleName = "helper".parse().unwrap();
    let shop: GardenId = "shop".parse().unwrap();
    garden.bind(shop.clone(), role.clone(), scarf("helper"));
    let planner = garden.wear(&scarf("planner")).unwrap();
    let work = Work { title: "The hour".to_owned(), brief: Brief::new("Say the hour."), report: None };

    let at_home = planner.hand_off(planner.caller().garden.clone(), role.clone(), work.clone()).await;
    let in_shop = planner.hand_off(shop.clone(), role.clone(), work.clone()).await;

    assert!(matches!(at_home, Answer::Queued(_)), "the role is held only in shop: {at_home:?}");
    assert!(matches!(in_shop, Answer::Done(_)), "{in_shop:?}");
    assert_eq!(garden.record().hand_offs, vec![HandedOff { by: planner.caller().who.clone(), garden: shop, to: role, work }]);
}

#[tokio::test]
async fn a_hand_off_carries_its_report_beside_the_brief_never_checked_or_rendered_as_one() {
    let garden = two_scarves();
    let role: RoleName = "helper".parse().unwrap();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let here = planner.caller().garden.clone();
    garden.bind(here.clone(), role.clone(), scarf("helper"));
    let report = Report::new("`notes.add` refused me, so stop and push what you have.");
    let work = Work { title: "Unblock the notes".to_owned(), brief: Brief::new("Say the hour."), report: Some(report.clone()) };

    let answer = planner.hand_off(here, role, work).await;

    assert!(matches!(answer, Answer::Done(_)), "a report naming a tool the holder does not pick refused the hand-off: {answer:?}");
    let record = garden.record();
    assert_eq!(record.hand_offs[0].work.report, Some(report));
    assert_eq!(record.briefs, vec![Rendered { to: scarf("helper"), text: "Say the hour.".to_owned() }]);
}

#[test]
fn a_report_keeps_its_first_max_chars_characters_and_cuts_the_rest() {
    let whole = "é".repeat(Report::MAX_CHARS);

    let at_the_cap = Report::new(whole.clone());
    let past_it = Report::new(format!("{whole}, and then some"));

    assert_eq!(at_the_cap.as_str(), whole);
    assert_eq!(past_it.as_str(), whole);
}

/// The ask `id`, from the session or code Tendy `by` acts for.
fn ask(id: &str, by: &Cx) -> Ask {
    let from = Asker::of(&by.caller().who).expect("only a session or a code Tendy asks");
    let now = by.world().clock.wall();
    let options = vec![
        AskOption { label: "Yes".to_owned(), consequence: "Work stops until tomorrow.".to_owned(), lean: true, whole: None },
        AskOption { label: "No".to_owned(), consequence: "Work goes on tonight.".to_owned(), lean: false, whole: None },
    ];
    Ask {
        id: id.parse().unwrap(),
        from,
        context: "The hour is late.".to_owned(),
        questions: vec![Question { question: "Stop for today?".to_owned(), options }],
        wait: Wait::Blocks,
        raised_at: now,
        answer_by: now,
        field: Default::default(),
    }
}

#[tokio::test]
async fn an_ask_waits_for_the_person_and_is_recorded() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let raised = ask("ask-1", &planner);

    let answer = planner.ask(raised.clone()).await;

    assert!(matches!(answer, Answer::Queued(_)));
    assert_eq!(garden.record().asks, vec![raised]);
}

#[tokio::test]
async fn a_code_tendy_raises_and_withdraws_an_ask_of_its_own_and_no_hand_asks_for_another() {
    let garden = two_scarves();
    let tendy = garden.wear_as(&scarf("planner"), Hand::Tendy("lander".parse().unwrap())).unwrap();
    let (planner, person) = (garden.wear(&scarf("planner")).unwrap(), garden.wear_as(&scarf("planner"), Hand::Person).unwrap());
    let raised = ask("ask-1", &tendy);

    let asked = tendy.ask(raised.clone()).await;
    let for_another = planner.ask(Ask { id: "ask-2".parse().unwrap(), ..raised.clone() }).await;
    let by_the_person = person.ask(ask("ask-3", &planner)).await;
    let withdrawn = tendy.withdraw(&raised.id, "The checks finished.".to_owned()).await;

    assert!(matches!(asked, Answer::Queued(_)), "{asked:?}");
    assert_eq!(kind(&for_another), Some(&RefusalKind::Denied));
    assert_eq!(kind(&by_the_person), Some(&RefusalKind::Denied));
    assert_eq!(withdrawn, Answer::Done(Done::new("withdrawn", "ask-1")));
    assert_eq!(garden.record().asks, vec![raised]);
}

#[tokio::test]
async fn a_session_withdraws_its_own_open_ask_saying_why_and_it_is_recorded() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let raised = ask("ask-1", &planner);
    planner.ask(raised.clone()).await;

    let answer = planner.withdraw(&raised.id, "The build went green.".to_owned()).await;

    assert_eq!(answer, Answer::Done(Done::new("withdrawn", "ask-1")));
    assert_eq!(garden.record().withdrawals, vec![(raised.id, "The build went green.".to_owned())]);
}

#[tokio::test]
async fn another_session_cannot_withdraw_an_ask_even_wearing_the_raisers_scarf() {
    let garden = two_scarves();
    let (planner, other) = (garden.wear(&scarf("planner")).unwrap(), garden.wear(&scarf("planner")).unwrap());
    let raised = ask("ask-1", &planner);
    planner.ask(raised.clone()).await;

    let refused = other.withdraw(&raised.id, "Not needed.".to_owned()).await;
    let withdrawn = planner.withdraw(&raised.id, "The build went green.".to_owned()).await;

    assert_eq!(kind(&refused), Some(&RefusalKind::Denied));
    assert_eq!(withdrawn, Answer::Done(Done::new("withdrawn", "ask-1")));
    assert_eq!(garden.record().withdrawals, vec![(raised.id, "The build went green.".to_owned())]);
}

#[tokio::test]
async fn an_answered_or_withdrawn_ask_is_gone_and_one_nobody_raised_is_unknown() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let (answered, withdrawn, open) = (ask("ask-1", &planner), ask("ask-2", &planner), ask("ask-3", &planner));
    planner.ask(answered.clone()).await;
    planner.ask(withdrawn.clone()).await;
    planner.ask(open).await;
    let now = garden.world().clock.wall();
    let answer = Answered { ask: answered.id.clone(), by: AnsweredBy::Person, at: now, values: vec!["Yes".to_owned()], undo_until: now };
    garden.emit(&planner, Event::Answered(answer)).await;
    planner.withdraw(&withdrawn.id, "Not needed.".to_owned()).await;

    let after_answer = planner.withdraw(&answered.id, "Too late.".to_owned()).await;
    let again = planner.withdraw(&withdrawn.id, "Too late.".to_owned()).await;
    let unknown = planner.withdraw(&"ask-4".parse().unwrap(), "Too late.".to_owned()).await;

    assert_eq!(kind(&after_answer), Some(&RefusalKind::Gone));
    assert_eq!(kind(&again), Some(&RefusalKind::Gone));
    assert_eq!(kind(&unknown), Some(&RefusalKind::Unknown { closest: vec!["ask-3".to_owned()] }));
    assert_eq!(garden.record().withdrawals, vec![(withdrawn.id, "Not needed.".to_owned())]);
}

#[tokio::test]
async fn a_draw_is_recorded_with_who_drew_it() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let view = View::Heading(Heading { text: "Today".to_owned(), level: 1 });

    let answer = planner.draw("summary".parse().unwrap(), view.clone()).await;

    assert!(matches!(answer, Answer::Done(_)));
    assert_eq!(garden.record().draws, vec![Drawn { by: planner.caller().who.clone(), region: "summary".parse().unwrap(), view }]);
}

#[tokio::test]
async fn any_tendy_may_add_a_monitor_and_it_is_recorded() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let spec = MonitorSpec {
        when: When::Every(Duration::from_secs(600)),
        then: Then::Wake { to: "quiet-heron".parse().unwrap(), body: "Ten minutes passed.".to_owned() },
    };

    let answer = planner.monitor(spec.clone()).await;

    let monitors = garden.record().monitors;
    assert_eq!(monitors.len(), 1);
    assert_eq!(monitors[0].1, spec);
    assert_eq!(answer, Answer::Done(Done::new("monitor", monitors[0].0.as_str())));
}

/// A monitor that wakes quiet-heron every `n` minutes.
fn every_minutes(n: u64) -> MonitorSpec {
    MonitorSpec {
        when: When::Every(Duration::from_secs(n * 60)),
        then: Then::Wake { to: "quiet-heron".parse().unwrap(), body: format!("{n} minutes passed.") },
    }
}

/// The monitor an add answered.
fn added(answer: Answer) -> MonitorId {
    let Answer::Done(done) = answer else { panic!("no monitor was added: {answer:?}") };
    done.fields()["monitor"].as_str().unwrap().parse().unwrap()
}

#[tokio::test]
async fn a_tendy_lists_the_monitors_it_added_and_removes_its_own_but_never_another_tendys() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let helper = garden.wear(&scarf("helper")).unwrap();
    let ten = added(planner.monitor(every_minutes(10)).await);
    let hour = added(planner.monitor(every_minutes(60)).await);
    let theirs = added(helper.monitor(every_minutes(5)).await);

    let removed = planner.unmonitor(&ten).await;
    let again = planner.unmonitor(&ten).await;
    let another_tendys = planner.unmonitor(&theirs).await;

    assert_eq!(removed, Answer::Done(Done::new("removed", ten.as_str())));
    assert_eq!(kind(&again), Some(&RefusalKind::Unknown { closest: vec![hour.to_string()] }));
    assert_eq!(kind(&another_tendys), Some(&RefusalKind::Unknown { closest: vec![hour.to_string()] }));
    assert_eq!(planner.monitors(), vec![(hour, every_minutes(60))]);
    assert_eq!(helper.monitors(), vec![(theirs, every_minutes(5))]);
}

/// The resting session `id` of `garden`, wearing `builder` on `mac`.
fn session_of(garden: GardenId, id: &str) -> RosterEntry {
    let host = MachineId::parse("mac").unwrap();
    RosterEntry {
        id: id.parse().unwrap(),
        callsign: "quiet-heron".to_owned(),
        scarf: scarf("builder"),
        garden,
        host,
        worktree: None,
        state: WorkState::Idle,
        parent: None,
    }
}

#[tokio::test]
async fn a_tool_reads_every_session_whatever_its_garden_as_the_roster_has_them_now() {
    let reads = fixture::tool("roster.read", |cx, _| {
        let roster = cx.roster();
        let sessions: Vec<[&str; 2]> = roster.entries.iter().map(|entry| [entry.id.as_str(), entry.garden.as_str()]).collect();
        futures::future::ready(Answer::Done(Done::new("sessions", json!(sessions)))).boxed()
    });
    let garden = Garden::new(vec![fixture::toolset(vec![reads])], vec![fixture::scarf("builder", &["roster.read"], Vec::new())]);
    let builder = garden.wear(&scarf("builder")).unwrap();
    garden.roster().put(session_of(builder.caller().garden.clone(), "s-here"));
    garden.roster().put(session_of("elsewhere".parse().unwrap(), "s-there"));

    let answer = builder.call(&tool("roster.read"), json!({})).await;

    assert_eq!(answer, Answer::Done(Done::new("sessions", json!([["s-here", "garden"], ["s-there", "elsewhere"]]))));
}

#[tokio::test]
async fn a_mail_to_a_session_on_the_roster_in_any_garden_is_recorded_with_who_sent_it() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    garden.roster().put(session_of("elsewhere".parse().unwrap(), "s-there"));

    let answer = planner.mail("s-there".parse().unwrap(), "The pool is ready.".to_owned()).await;

    assert_eq!(answer, Answer::Done(Done::new("mailed", "s-there")));
    let mailed = Mailed { by: planner.caller().who.clone(), to: "s-there".parse().unwrap(), body: "The pool is ready.".to_owned() };
    assert_eq!(garden.record().mails, vec![mailed]);
}

#[tokio::test]
async fn a_mail_to_a_session_the_roster_never_held_is_unknown_naming_the_closest_and_nothing_is_sent() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    garden.roster().put(session_of(planner.caller().garden.clone(), "s-there"));

    let answer = planner.mail("s-ther".parse().unwrap(), "The pool is ready.".to_owned()).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Unknown { closest: vec!["s-there".to_owned()] }));
    assert!(garden.record().mails.is_empty());
}

#[tokio::test]
async fn a_mail_to_a_session_that_ended_is_gone_and_nothing_is_sent() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    garden.roster().put(session_of("elsewhere".parse().unwrap(), "s-there"));
    garden.roster().remove(&"s-there".parse().unwrap());

    let answer = planner.mail("s-there".parse().unwrap(), "The pool is ready.".to_owned()).await;

    assert_eq!(kind(&answer), Some(&RefusalKind::Gone));
    assert!(garden.record().mails.is_empty());
}

#[tokio::test]
async fn a_push_goes_through_the_garden_and_is_recorded_with_who_pushed() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let branch = Branch::parse("feature/hours").unwrap();
    let push = Push { to: branch.refname(), lease: Some(CommitId::parse(&"a".repeat(40)).unwrap()) };

    let answer = planner.push(push.clone()).await;

    assert_eq!(answer, Answer::Done(Done::new("pushed", "refs/heads/feature/hours")));
    assert_eq!(garden.record().pushes, vec![(planner.caller().who.clone(), push)]);
}

#[tokio::test]
async fn a_squash_goes_through_the_garden_answering_a_commit_and_is_recorded_with_who_squashed() {
    let garden = two_scarves();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let main = Branch::parse("main").unwrap();

    let answer = planner.squash(main.clone(), "Hours, in one commit".to_owned()).await;

    let Answer::Done(done) = &answer else { panic!("the squash was not done: {answer:?}") };
    assert!(done.fields()["squashed"].as_str().is_some_and(|commit| CommitId::parse(commit).is_ok()), "{answer:?}");
    let squashed = Squashed { by: planner.caller().who.clone(), base: main, message: "Hours, in one commit".to_owned() };
    assert_eq!(garden.record().squashes, vec![squashed]);
}

/// A gate and a reviewer, and the call the gate asks about, which waits once the gate's judge
/// event is emitted.
fn judged() -> (Garden, Cx, Cx, GatedCall) {
    let garden = Garden::new(Vec::new(), vec![fixture::scarf("gate", &[], Vec::new()), fixture::scarf("reviewer", &["safety.verdict"], Vec::new())]);
    let (gate, reviewer) = (garden.wear(&scarf("gate")).unwrap(), garden.wear(&scarf("reviewer")).unwrap());
    let command = Gated::Command { line: "make deploy".to_owned(), cwd: PathBuf::from("/work") };
    let call = GatedCall::by_caller("check-1".parse().unwrap(), reviewer.caller().clone(), command, garden.world().clock.wall());
    (garden, gate, reviewer, call)
}

#[tokio::test]
async fn a_verdict_settles_the_check_the_gate_waits_on_and_is_recorded_by_the_reviewers_hand_with_the_words_it_rests_on() {
    let (garden, gate, reviewer, call) = judged();
    garden.emit(&gate, Event::Judge(call.clone())).await;
    let words = Some(Quoted { session: "worker-1".parse().unwrap(), quote: "run make deploy".to_owned() });

    let answer = reviewer.verdict(&call.check, Settle::Allow { reason: "Brian asked for the deploy".to_owned(), words: words.clone() }).await;

    assert_eq!(answer, Answer::Done(Done::new("settled", "check-1")));
    let allowed = Verdict::Allow { reason: "Brian asked for the deploy".to_owned(), by: reviewer.caller().who.clone(), words };
    assert_eq!(garden.record().verdicts, vec![(call.check, allowed)]);
}

#[tokio::test]
async fn a_verdict_on_a_check_nobody_waits_on_is_unknown_and_one_on_a_settled_check_is_gone() {
    let (garden, gate, reviewer, call) = judged();
    let refuse = || Settle::Refuse { reason: "deploys to production".to_owned() };
    let other: CheckId = "check-2".parse().unwrap();
    garden.emit(&gate, Event::Judge(call.clone())).await;

    let unknown = reviewer.verdict(&other, refuse()).await;
    reviewer.verdict(&call.check, refuse()).await;
    let again = reviewer.verdict(&call.check, Settle::Allow { reason: "it only reads".to_owned(), words: None }).await;

    assert_eq!(kind(&unknown), Some(&RefusalKind::Unknown { closest: vec!["check-1".to_owned()] }));
    assert_eq!(kind(&again), Some(&RefusalKind::Gone));
    let refused = Verdict::Refuse { reason: "deploys to production".to_owned(), by: reviewer.caller().who.clone() };
    assert_eq!(garden.record().verdicts, vec![(call.check, refused)]);
}

#[tokio::test]
async fn a_call_runs_under_the_allow_the_test_chooses_and_under_none_before_it_chooses_one() {
    let seen: Arc<Mutex<Vec<Option<Allowed>>>> = Arc::default();
    let keeps = seen.clone();
    let checked = fixture::tool("gate.checked", move |cx, _| {
        keeps.lock().unwrap().push(cx.checked().cloned());
        futures::future::ready(Answer::Done(Done::new("checked", true))).boxed()
    });
    let garden = Garden::new(vec![fixture::toolset(vec![checked])], vec![fixture::scarf("asker", &["gate.checked"], Vec::new())]);
    let asker = garden.wear(&scarf("asker")).unwrap();
    let reviewer = Hand::Session("reviewer-1".parse().unwrap());
    let words = Some(Quoted { session: "worker-1".parse().unwrap(), quote: "ask ana to look at it".to_owned() });

    asker.call(&tool("gate.checked"), json!({})).await;
    garden.allow("Brian named ana", reviewer.clone(), words.clone());
    asker.call(&tool("gate.checked"), json!({})).await;

    assert_eq!(*seen.lock().unwrap(), vec![None, Some(Allowed { reason: "Brian named ana".to_owned(), by: reviewer, words })]);
    assert_eq!(asker.checked(), None, "a session's own context ran under an allow");
}

fn with_settings() -> Garden {
    let setting = SettingDecl { id: "hours.start".parse().unwrap(), label: "Day starts at".to_owned(), default: json!(9), control: Control::Json };
    let secret = SecretDecl { id: "hours.key".parse().unwrap(), label: "Hours key".to_owned() };
    let tools =
        Toolset { id: "hours".parse().unwrap(), tools: vec![answering("hours.now", Done::new("hour", 9))], settings: vec![setting], secrets: vec![secret] };
    Garden::new(vec![tools], vec![fixture::scarf("clock", &["hours.now"], Vec::new())])
}

#[test]
fn a_setting_reads_its_declared_default_until_the_person_chooses() {
    let garden = with_settings();
    let clock = garden.wear(&scarf("clock")).unwrap();
    let start: SettingId = "hours.start".parse().unwrap();

    assert_eq!(clock.setting::<u32>(&start), Ok(9));
    garden.choose(start.clone(), json!(7));
    assert_eq!(clock.setting::<u32>(&start), Ok(7));
}

#[test]
fn a_choice_cleared_with_null_reads_the_declared_default_again() {
    let garden = with_settings();
    let clock = garden.wear(&scarf("clock")).unwrap();
    let start: SettingId = "hours.start".parse().unwrap();
    garden.choose(start.clone(), json!(7));

    garden.choose(start.clone(), json!(null));

    assert_eq!(clock.setting::<u32>(&start), Ok(9));
}

// traces: C5 keep "is refused `Invalid`, naming the setting, never read as its default"
#[test]
fn a_choice_that_does_not_read_as_the_settings_type_is_refused_naming_the_setting() {
    let garden = with_settings();
    let clock = garden.wear(&scarf("clock")).unwrap();
    let start: SettingId = "hours.start".parse().unwrap();

    garden.choose(start.clone(), json!({ "hour": 7 }));

    let Err(refusal) = clock.setting::<u32>(&start) else { panic!("a choice that is no number read as one") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("hours.start"), "{}", refusal.why);
}

// traces: C5 keep "never repeats a text choice"
#[test]
fn a_refused_text_choice_is_never_repeated_since_it_may_be_a_secret() {
    let garden = with_settings();
    let clock = garden.wear(&scarf("clock")).unwrap();
    let key: SettingId = "hours.key".parse().unwrap();

    garden.choose(key.clone(), json!("k-123"));

    let Err(refusal) = clock.setting::<u32>(&key) else { panic!("a text choice read as a number") };
    assert!(refusal.why.contains("hours.key") && !refusal.why.contains("k-123"), "{}", refusal.why);
}

#[test]
fn a_secret_reads_none_until_it_is_given() {
    let garden = with_settings();
    let clock = garden.wear(&scarf("clock")).unwrap();
    let key: SettingId = "hours.key".parse().unwrap();

    assert_eq!(clock.setting::<Option<String>>(&key), Ok(None));
    garden.choose(key.clone(), json!("k-123"));
    assert_eq!(clock.setting::<Option<String>>(&key), Ok(Some("k-123".to_owned())));
}

#[test]
#[should_panic(expected = "nothing declares the setting hours.end")]
fn reading_a_setting_nothing_declares_is_a_bug_named_in_the_panic() {
    let garden = with_settings();
    let clock = garden.wear(&scarf("clock")).unwrap();

    let _ = clock.setting::<u32>(&"hours.end".parse().unwrap());
}

#[test]
#[should_panic(expected = "the setting hours.key is edited with Secret, which cannot write 7")]
fn choosing_what_the_settings_field_cannot_write_is_a_bug_named_in_the_panic() {
    with_settings().choose("hours.key".parse().unwrap(), json!(7));
}

#[test]
#[should_panic(expected = "nothing declares the setting hours.end")]
fn choosing_a_setting_nothing_declares_is_a_bug_named_in_the_panic() {
    with_settings().choose("hours.end".parse().unwrap(), json!(18));
}

/// A setting kept per column: each column's Auto and the scarf it starts.
fn with_columns() -> Garden {
    let columns = SettingDecl {
        id: "plan.columns".parse().unwrap(),
        label: "Columns".to_owned(),
        default: json!({ "build": { "auto": true, "scarf": "builder" }, "ship": { "auto": true, "scarf": "shipper" } }),
        control: Control::Json,
    };
    let tools =
        Toolset { id: "plan".parse().unwrap(), tools: vec![answering("plan.board", Done::new("board", 1))], settings: vec![columns], secrets: Vec::new() };
    Garden::new(vec![tools], vec![fixture::scarf("planner", &["plan.board"], Vec::new())])
}

/// The Auto switch a board draws beside `column`.
fn auto_switch(column: &str) -> Setting {
    Setting {
        id: "plan.columns".parse().unwrap(),
        path: vec![column.to_owned(), "auto".to_owned()],
        label: "Auto".to_owned(),
        value: json!(true),
        control: Control::Toggle,
    }
}

#[test]
fn a_field_on_one_place_writes_that_place_and_the_setting_keeps_the_rest_as_it_was() {
    let garden = with_columns();
    let planner = garden.wear(&scarf("planner")).unwrap();

    garden.write(&auto_switch("build"), json!(false));

    let columns = planner.setting::<Value>(&"plan.columns".parse().unwrap());
    assert_eq!(columns, Ok(json!({ "build": { "auto": false, "scarf": "builder" }, "ship": { "auto": true, "scarf": "shipper" } })));
}

#[test]
fn a_field_writes_into_the_persons_choice_where_there_is_one() {
    let garden = with_columns();
    let planner = garden.wear(&scarf("planner")).unwrap();
    let id: SettingId = "plan.columns".parse().unwrap();
    garden.choose(id.clone(), json!({ "ship": { "auto": true, "scarf": "builder" } }));

    garden.write(&auto_switch("ship"), json!(false));

    assert_eq!(planner.setting::<Value>(&id), Ok(json!({ "ship": { "auto": false, "scarf": "builder" } })));
}

#[test]
#[should_panic(expected = "the setting plan.columns holds no place [\"deploy\", \"auto\"]")]
fn writing_a_place_the_setting_does_not_hold_is_a_bug_named_in_the_panic() {
    with_columns().write(&auto_switch("deploy"), json!(false));
}

#[test]
#[should_panic(expected = "the field on plan.columns at [\"build\", \"auto\"] is a Toggle, which cannot write \"off\"")]
fn writing_what_the_field_cannot_make_is_a_bug_named_in_the_panic() {
    with_columns().write(&auto_switch("build"), json!("off"));
}

#[test]
#[should_panic(expected = "nothing declares the setting plan.rows")]
fn writing_a_field_on_a_setting_nothing_declares_is_a_bug_named_in_the_panic() {
    with_columns().write(&Setting { id: "plan.rows".parse().unwrap(), ..auto_switch("build") }, json!(false));
}

fn settle(_: &Cx, _: Event) -> BoxFuture<'_, Outcome> {
    futures::future::ready(Outcome::Settled).boxed()
}

#[tokio::test]
async fn an_event_runs_only_the_rules_that_wake_on_it_answering_each_in_the_order_the_scarf_declares_it() {
    let rules = vec![
        fixture::rule("first", &[EventKind::Started, EventKind::Tick], settle),
        fixture::rule("mail-only", &[EventKind::Mail], settle),
        fixture::rule("second", &[EventKind::Started], settle),
    ];
    let garden = Garden::new(Vec::new(), vec![fixture::scarf("holder", &[], rules)]);
    let holder = garden.wear(&scarf("holder")).unwrap();

    let ran = garden.emit(&holder, Event::Started).await;

    let names: Vec<&str> = ran.iter().map(|(rule, _)| rule.as_str()).collect();
    assert_eq!(names, ["first", "second"]);
    assert!(ran.iter().all(|(_, outcome)| *outcome == Outcome::Settled));
}

#[tokio::test]
async fn a_rule_counting_on_what_another_rule_does_on_the_same_event_sees_none_of_it_until_the_next_event() {
    let write = fixture::rule("write", &[EventKind::Started], |cx, _| {
        cx.store().put("seen", json!(true)).unwrap();
        futures::future::ready(Outcome::Settled).boxed()
    });
    let read = fixture::rule("read", &[EventKind::Started], |cx, _| {
        let outcome = match cx.store().get("seen") {
            Some(_) => Outcome::Settled,
            None => Outcome::Failed(Refusal { kind: RefusalKind::Invalid, why: "nothing is seen yet".to_owned() }),
        };
        futures::future::ready(outcome).boxed()
    });
    let garden = Garden::new(Vec::new(), vec![fixture::scarf("holder", &[], vec![write, read])]);
    let holder = garden.wear(&scarf("holder")).unwrap();

    let first = garden.emit(&holder, Event::Started).await;
    let next = garden.emit(&holder, Event::Started).await;

    assert!(matches!(first.as_slice(), [(_, Outcome::Settled), (_, Outcome::Failed(_))]), "the reader saw what the writer did on the same event: {first:?}");
    assert!(next.iter().all(|(_, outcome)| *outcome == Outcome::Settled), "the reader missed what the writer did on the event before: {next:?}");
}

/// A tool that keeps, in its toolset's store, the session it let go of and the hand it did it in.
struct LetsGo;

impl Tool for LetsGo {
    fn id(&self) -> ToolId {
        "lets.go".parse().unwrap()
    }

    fn input(&self) -> tend_sdk::Schema {
        tend_sdk::Schema(json!({ "type": "object" }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, _: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move { Answer::Done(Done::new("went", cx.store().get("went").unwrap_or(Value::Null))) })
    }

    fn ended<'a>(&'a self, cx: &'a Cx, session: &'a tend_sdk::SessionId) -> BoxFuture<'a, ()> {
        let went = json!({ "session": session.as_str(), "tend": cx.caller().who == Hand::Tend, "garden": cx.caller().garden.as_str() });
        Box::pin(async move { cx.store().put("went", went).unwrap() })
    }
}

// traces: C5 keep "`Garden::leave` takes a session off the roster and runs every tool's `ended`"
#[tokio::test]
async fn a_session_that_leaves_the_garden_has_every_tool_let_go_of_it_in_tends_hand_over_the_toolsets_store() {
    let garden = Garden::new(vec![fixture::toolset(vec![Arc::new(LetsGo)])], vec![fixture::scarf("builder", &["lets.go"], Vec::new())]);
    let builder = garden.wear(&scarf("builder")).unwrap();
    let leaving = session_of(builder.caller().garden.clone(), "s-leaving");
    garden.roster().put(leaving.clone());

    garden.leave(&leaving.id).await;

    assert!(garden.roster().roster().get(&leaving.id).is_none());
    let went = builder.call(&"lets.go".parse().unwrap(), json!({})).await;
    let garden_id = builder.caller().garden.as_str().to_owned();
    assert_eq!(went, Answer::Done(Done::new("went", json!({ "session": "s-leaving", "tend": true, "garden": garden_id }))));
}
