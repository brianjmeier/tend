//! K6's edges into K3's app regions, from the side that builds the daemon modules behind them:
//! D5 (turns) -> A10 (the transcript's rows) and A11 (the composer), and D27 (asks) -> A9 (asks).
//! Rows are built the way D5 writes them; the daemon calls answer the way D2 maps D5's and D27's
//! answers onto the wire (`Delivered` other than `Refused` is a sent turn, `Stopped.withdrawn` the
//! person's queued words, an answer's `undo_until` how long Undo lasts).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::collections::BTreeSet;
use std::path::PathBuf;
use std::rc::Rc;
use std::time::Duration;

use dioxus::prelude::*;
use futures::channel::{mpsc, oneshot};
use futures::executor::block_on;
use futures::future::poll_immediate;
use tend_app::catalog::ask::{self, AskCard, AskView, Asking, BoardDraft, Field, Route, new_notices};
use tend_app::catalog::conversation::composer::{self, Call, ComposerPorts, Composing, DraftOf, Drafts, STOP_GRACE, Turns, draft_store, keep_drafts};
use tend_app::catalog::conversation::rows::{RowView, Rows, RowsProps, Sender, ToolState, rows_of};
use tend_view::{Ask, Asker, At, BoardPath, Data, SessionId};
use tend_wire::r#gen::types::{
    ConversationItem, ConversationItemRole, ConversationPart, ConversationPartNoteNote, ConversationPartToolState, ConversationTranscriptRow, Letter,
    LetterContent, LetterSender, Said,
};
use tend_wire::next::AskId;
use tend_world::FakeWorld;

fn id<T: std::str::FromStr>(text: &str) -> T
where
    T::Err: std::fmt::Debug,
{
    text.parse().unwrap()
}

// ---------------------------------------------------------------------------------------------
// D5 -> A10: rows as D5's assembler and conversation write them.
// ---------------------------------------------------------------------------------------------

fn row(n: usize, role: ConversationItemRole, part: ConversationPart) -> ConversationTranscriptRow {
    ConversationTranscriptRow {
        item: ConversationItem { role, parts: vec![part], at: Some(FakeWorld::START.to_string()), detail: None },
        cursor: Some(n.to_string()),
        preview: None,
        turn: None,
        said: None,
    }
}

fn tool(name: &str, input: Option<serde_json::Value>, state: ConversationPartToolState, output: Option<&str>) -> ConversationPart {
    ConversationPart::Tool {
        call_id: "call-0".to_owned(),
        name: name.to_owned(),
        input,
        input_completeness: None,
        state,
        output: output.map(str::to_owned),
        detail: None,
    }
}

fn note(kind: ConversationPartNoteNote, text: &str) -> ConversationPart {
    ConversationPart::Note { text: text.to_owned(), note: Some(kind), switched: None }
}

/// Words delivered into the conversation, as D5 writes them: a `User` row, `said` naming who
/// unless it was the person.
fn words(n: usize, body: &str, from: Option<LetterSender>) -> ConversationTranscriptRow {
    let mut row = row(n, ConversationItemRole::User, ConversationPart::Text { text: body.to_owned() });
    row.said = from.map(|from| Said { letters: vec![Letter { from, mail: None, content: LetterContent::Words { body: body.to_owned() } }] });
    row
}

fn shown(rows: &[ConversationTranscriptRow]) -> common::El {
    let rows = rows.iter().flat_map(rows_of).collect();
    common::render(Rows, RowsProps { session: id("s-bold-finch"), rows }, BoardPath::home())
}

fn alerts(page: &common::El) -> usize {
    page.all().into_iter().filter(|el| el.attr("role") == Some("alert")).count()
}

#[test]
fn a_background_agent_d5_holds_its_turn_open_for_shows_as_a_subagent_card_naming_the_agent() {
    let agent = row(3, ConversationItemRole::Tool, tool("agent", Some(serde_json::json!({ "name": "scout" })), ConversationPartToolState::Running, None));

    assert_eq!(rows_of(&agent), vec![RowView::Subagent { task: "scout".to_owned(), state: ToolState::Running }]);
}

#[test]
fn a_programs_own_command_shows_the_line_it_ran() {
    let command = row(
        4,
        ConversationItemRole::Tool,
        tool("command", Some(serde_json::json!({ "line": "cargo test -p tend-turns" })), ConversationPartToolState::Done, Some("ok")),
    );

    assert!(shown(&[command]).words().contains("cargo test -p tend-turns"));
}

#[test]
fn a_tool_d5_failed_when_its_turn_ended_or_its_gate_blocked_shows_failed_with_the_why() {
    let blocked = row(5, ConversationItemRole::Tool, tool("Bash", None, ConversationPartToolState::Failed, Some("blocked: writes outside the desk")));

    assert!(matches!(rows_of(&blocked).as_slice(), [RowView::Tool { state: ToolState::Failed, .. }]));
    assert!(shown(&[blocked]).words().contains("blocked: writes outside the desk"));
}

#[test]
fn the_programs_end_d5_records_is_a_plain_note_never_a_refusal_card() {
    let ended = row(6, ConversationItemRole::Note, note(ConversationPartNoteNote::System, "The program ended."));

    assert_eq!(rows_of(&ended), vec![RowView::Note { text: "The program ended.".to_owned() }]);
    let page = shown(&[ended]);
    assert!(page.words().contains("The program ended."));
    assert_eq!(alerts(&page), 0);
}

#[test]
fn a_model_refusal_d5_records_shows_as_a_refusal_card_in_d5s_words() {
    let refused = row(7, ConversationItemRole::Note, note(ConversationPartNoteNote::Error, "The model is rate limited for now."));

    let page = shown(&[refused]);
    assert_eq!(alerts(&page), 1);
    assert!(page.words().contains("The model is rate limited for now."));
}

#[test]
fn a_reset_context_d5_records_folds_as_compaction_and_a_stop_as_aborted() {
    let reset = row(8, ConversationItemRole::Note, note(ConversationPartNoteNote::Compaction, "The conversation's context started over."));
    let stopped = row(9, ConversationItemRole::Note, note(ConversationPartNoteNote::Aborted, "Stopped."));

    assert!(matches!(rows_of(&reset).as_slice(), [RowView::Compaction { .. }]));
    assert_eq!(rows_of(&stopped), vec![RowView::Aborted]);
}

#[test]
fn an_agent_message_d5_has_opened_but_not_yet_filled_draws_nothing() {
    let opened = row(10, ConversationItemRole::Agent, ConversationPart::Text { text: String::new() });

    assert_eq!(shown(&[opened]).words(), shown(&[]).words());
}

#[test]
fn a_row_d5_could_not_read_keeps_its_place_and_says_so() {
    let before = words(0, "first words", None);
    let unread = row(1, ConversationItemRole::Note, note(ConversationPartNoteNote::Error, "This row could not be read."));
    let after = words(2, "later words", None);

    let page = shown(&[before, unread, after]).words();
    let at = |text: &str| page.find(text).unwrap();
    assert!(at("first words") < at("This row could not be read.") && at("This row could not be read.") < at("later words"));
}

#[test]
fn the_persons_own_words_are_their_turn_and_words_from_another_session_are_mail_under_its_callsign() {
    let own = words(0, "check the refunds", None);
    let peer = words(1, "the webhook is green", Some(LetterSender::Session { name: "s-calm-otter".to_owned() }));

    assert_eq!(rows_of(&own), vec![RowView::Person { words: "check the refunds".to_owned() }]);
    assert!(matches!(rows_of(&peer).as_slice(), [RowView::Mail { from: Sender::Session(session), .. }] if *session == id::<SessionId>("s-calm-otter")));
    let page = shown(&[peer]).words();
    assert!(page.contains("calm-otter") && page.contains("the webhook is green"));
}

#[test]
fn words_tend_or_a_tendy_delivered_are_mail_from_tend() {
    let tend = words(0, "revive and carry on", Some(LetterSender::Tend {}));

    assert!(matches!(rows_of(&tend).as_slice(), [RowView::Mail { from: Sender::Tend, .. }]));
}

// ---------------------------------------------------------------------------------------------
// D5 -> A11: the composer over D2's turn calls.
// ---------------------------------------------------------------------------------------------

/// D5 behind D2: each call answers what the test scripts, and the words it took are kept.
#[derive(Default)]
struct Daemon {
    prompt_refusal: Option<String>,
    steer_refusal: Option<String>,
    withdrawn: Vec<String>,
    stop_answer: RefCell<Option<oneshot::Receiver<()>>>,
    prompted: RefCell<Vec<String>>,
    steered: RefCell<Vec<String>>,
}

impl Turns for Daemon {
    fn prompt<'a>(&'a self, _: &'a SessionId, words: &'a str) -> Call<'a, ()> {
        Box::pin(async move {
            match &self.prompt_refusal {
                Some(why) => Err(why.clone()),
                None => {
                    self.prompted.borrow_mut().push(words.to_owned());
                    Ok(())
                }
            }
        })
    }

    fn steer<'a>(&'a self, _: &'a SessionId, words: &'a str) -> Call<'a, ()> {
        Box::pin(async move {
            match &self.steer_refusal {
                Some(why) => Err(why.clone()),
                None => {
                    self.steered.borrow_mut().push(words.to_owned());
                    Ok(())
                }
            }
        })
    }

    fn stop<'a>(&'a self, _: &'a SessionId) -> Call<'a, Vec<String>> {
        let answer = self.stop_answer.borrow_mut().take();
        Box::pin(async move {
            if let Some(answer) = answer {
                let _ = answer.await;
            }
            Ok(self.withdrawn.clone())
        })
    }
}

struct Desk {
    fake: FakeWorld,
    daemon: Rc<Daemon>,
    ports: ComposerPorts,
    session: SessionId,
    state: RefCell<Composing>,
}

impl Desk {
    fn new(daemon: Daemon) -> Desk {
        let fake = FakeWorld::new();
        let daemon = Rc::new(daemon);
        let ports = ComposerPorts {
            turns: daemon.clone(),
            drafts: draft_store(fake.world.files.clone(), PathBuf::from("/app/drafts")),
            clock: fake.world.clock.clone(),
            timers: fake.world.timers.clone(),
        };
        Desk { fake, daemon, ports, session: id("s-bold-finch"), state: RefCell::new(Composing::default()) }
    }

    fn of(&self) -> DraftOf {
        DraftOf::Session(self.session.clone())
    }

    fn drafts(&self) -> &Drafts {
        &self.ports.drafts
    }

    fn apply(&self) -> impl FnMut(composer::Change) -> String + '_ {
        |change| {
            let mut state = self.state.borrow_mut();
            state.apply(change);
            state.text.clone()
        }
    }

    /// Runs `act` with the composer's keeper wired to the drafts loop, then lets every kept edit land.
    fn with_drafts(&self, act: impl AsyncFnOnce(&dyn Fn(String))) {
        let (tx, rx) = mpsc::unbounded();
        let keep = move |words: String| {
            let _ = tx.unbounded_send(words);
        };
        block_on(async {
            act(&keep).await;
            drop(keep);
            let mut apply = self.apply();
            keep_drafts(self.drafts(), &self.of(), rx, &mut apply).await;
        });
    }

    fn type_words(&self, words: &str) {
        self.with_drafts(async |keep| composer::edit(words.to_owned(), &mut self.apply(), keep));
    }

    fn text(&self) -> String {
        self.state.borrow().text.clone()
    }

    fn draft(&self) -> String {
        block_on(self.drafts().read(&self.of())).unwrap()
    }
}

#[test]
fn words_d5_takes_as_a_turn_leave_the_composer_and_the_draft() {
    let desk = Desk::new(Daemon::default());
    desk.type_words("check the refunds");

    desk.with_drafts(async |keep| composer::send(&desk.ports, &desk.session, "check the refunds".to_owned(), &mut desk.apply(), keep).await);

    assert_eq!(desk.text(), "");
    assert_eq!(desk.draft(), "");
    assert_eq!(desk.state.borrow().refused, None);
    assert_eq!(*desk.daemon.prompted.borrow(), ["check the refunds"]);
}

#[test]
fn words_d5_refuses_stay_in_the_composer_and_the_draft_with_d5s_why() {
    let desk = Desk::new(Daemon { prompt_refusal: Some("this conversation has ended".to_owned()), ..Daemon::default() });
    desk.type_words("check the refunds");

    desk.with_drafts(async |keep| composer::send(&desk.ports, &desk.session, "check the refunds".to_owned(), &mut desk.apply(), keep).await);

    assert_eq!(desk.text(), "check the refunds");
    assert_eq!(desk.draft(), "check the refunds");
    assert_eq!(desk.state.borrow().refused.as_deref(), Some("this conversation has ended"));
}

#[test]
fn a_steer_d5_speaks_into_the_running_turn_leaves_the_composer_and_is_never_sent_as_a_turn() {
    let desk = Desk::new(Daemon::default());
    desk.type_words("use the sandbox bank");

    desk.with_drafts(async |keep| composer::steer(&desk.ports, &desk.session, "use the sandbox bank".to_owned(), &mut desk.apply(), keep).await);

    assert_eq!(desk.text(), "");
    assert_eq!(desk.draft(), "");
    assert_eq!(*desk.daemon.steered.borrow(), ["use the sandbox bank"]);
    assert!(desk.daemon.prompted.borrow().is_empty());
}

#[test]
fn a_steer_d5_refuses_stays_in_the_composer_with_why() {
    let desk = Desk::new(Daemon { steer_refusal: Some("no turn is running".to_owned()), ..Daemon::default() });
    desk.type_words("use the sandbox bank");

    desk.with_drafts(async |keep| composer::steer(&desk.ports, &desk.session, "use the sandbox bank".to_owned(), &mut desk.apply(), keep).await);

    assert_eq!(desk.text(), "use the sandbox bank");
    assert_eq!(desk.state.borrow().refused.as_deref(), Some("no turn is running"));
}

#[test]
fn stopping_shows_until_d5_answers_the_stop_and_clears_on_its_answer() {
    let (answer, answered) = oneshot::channel();
    let desk = Desk::new(Daemon { stop_answer: RefCell::new(Some(answered)), ..Daemon::default() });
    let mut apply = desk.apply();
    let mut stop = Box::pin(composer::stop(&desk.ports, &desk.session, &mut apply));

    let _ = block_on(poll_immediate(&mut stop));
    assert_eq!(desk.state.borrow().status(true), Some("Stopping…"));

    answer.send(()).unwrap();
    let _ = block_on(poll_immediate(&mut stop));
    assert_eq!(desk.state.borrow().status(true), None);
}

#[test]
fn a_turn_that_outlives_d5s_grace_after_the_stop_reads_still_stopping_until_it_stops_running() {
    let desk = Desk::new(Daemon::default());
    let mut apply = desk.apply();
    let mut stop = Box::pin(composer::stop(&desk.ports, &desk.session, &mut apply));

    let _ = block_on(poll_immediate(&mut stop));
    desk.fake.clock.advance(STOP_GRACE);
    let _ = block_on(poll_immediate(&mut stop));

    assert_eq!(desk.state.borrow().status(true), Some("Still stopping…"));
    assert_eq!(desk.state.borrow().status(false), None);
}

#[test]
fn the_persons_queued_words_d5_withdraws_on_stop_come_back_to_an_empty_composer() {
    let desk = Desk::new(Daemon { withdrawn: vec!["and then the docs".to_owned()], ..Daemon::default() });
    let mut apply = desk.apply();
    let mut stop = Box::pin(composer::stop(&desk.ports, &desk.session, &mut apply));

    let _ = block_on(poll_immediate(&mut stop));

    assert_eq!(desk.text(), "and then the docs");
}

#[test]
fn withdrawn_words_never_replace_words_the_person_typed_while_the_stop_was_out() {
    let (answer, answered) = oneshot::channel();
    let desk = Desk::new(Daemon { withdrawn: vec!["and then the docs".to_owned()], stop_answer: RefCell::new(Some(answered)), ..Daemon::default() });
    let mut apply = desk.apply();
    let mut stop = Box::pin(composer::stop(&desk.ports, &desk.session, &mut apply));
    let _ = block_on(poll_immediate(&mut stop));

    desk.type_words("actually, stop there");
    answer.send(()).unwrap();
    let _ = block_on(poll_immediate(&mut stop));

    let text = desk.text();
    assert!(text.contains("actually, stop there"), "{text:?}");
    assert!(text.contains("and then the docs"), "{text:?}");
}

#[test]
fn after_a_stop_the_persons_next_words_go_out_as_a_turn_with_no_latch() {
    let desk = Desk::new(Daemon::default());
    {
        let mut apply = desk.apply();
        let _ = block_on(poll_immediate(Box::pin(composer::stop(&desk.ports, &desk.session, &mut apply))));
    }
    desk.type_words("carry on with the docs");

    desk.with_drafts(async |keep| composer::send(&desk.ports, &desk.session, "carry on with the docs".to_owned(), &mut desk.apply(), keep).await);

    assert_eq!(*desk.daemon.prompted.borrow(), ["carry on with the docs"]);
    assert_eq!(desk.text(), "");
}

// ---------------------------------------------------------------------------------------------
// D27 -> A9: asks as D27 raises, answers, withdraws and undoes them.
// ---------------------------------------------------------------------------------------------

/// D27 behind R2: answers with how long Undo lasts, or refuses with D27's words.
struct AskDaemon {
    answer: Result<At, String>,
    undo: Result<(), String>,
}

impl ask::Answers for AskDaemon {
    fn answer<'a>(&'a self, _: &'a ask::Answer) -> Call<'a, At> {
        Box::pin(async move { self.answer.clone() })
    }

    fn undo<'a>(&'a self, _: &'a AskId) -> Call<'a, ()> {
        Box::pin(async move { self.undo.clone() })
    }
}

fn later(by: Duration) -> At {
    FakeWorld::START.checked_add(by).unwrap()
}

fn fixture_ask(ask: &str) -> Ask {
    Data::fixture().asks.into_iter().find(|it| it.id == id::<AskId>(ask)).unwrap()
}

fn answer_to(ask: &Ask) -> ask::Answer {
    ask::Answer { ask: ask.id.clone(), from: ask.from.clone(), values: vec![ask.questions[0].options[0].label.clone()] }
}

fn read(asks: Vec<Ask>) -> Asking {
    let mut asking = Asking::default();
    asking.apply(ask::Change::Read(asks));
    asking
}

fn open_ids(asking: &Asking) -> Vec<AskId> {
    asking.open().into_iter().map(|it| it.id.clone()).collect()
}

fn answered(asking: &mut Asking, port: &AskDaemon, ask: &Ask) {
    block_on(ask::answer(port, answer_to(ask), &mut |change| asking.apply(change)));
}

#[test]
fn an_answer_d27_takes_leaves_the_region_and_undo_lasts_exactly_as_long_as_d27_says() {
    let ask = fixture_ask("ask-7");
    let until = later(Duration::from_secs(30));
    let mut asking = read(vec![ask.clone()]);

    answered(&mut asking, &AskDaemon { answer: Ok(until), undo: Ok(()) }, &ask);

    assert!(open_ids(&asking).is_empty());
    assert_eq!(asking.undoable(later(Duration::from_secs(29))), vec![&ask.id]);
    assert!(asking.undoable(until).is_empty());
}

#[test]
fn an_answer_d27_refuses_because_the_asker_withdrew_it_brings_the_ask_back_with_d27s_why() {
    let ask = fixture_ask("ask-7");
    let mut asking = read(vec![ask.clone()]);

    answered(&mut asking, &AskDaemon { answer: Err("calm-otter withdrew this ask: the refunds run nightly now".to_owned()), undo: Ok(()) }, &ask);

    assert_eq!(open_ids(&asking), vec![ask.id.clone()]);
    assert_eq!(asking.refused.get(&ask.id).map(String::as_str), Some("calm-otter withdrew this ask: the refunds run nightly now"));
}

#[test]
fn an_ask_d27_withdrew_leaves_the_region_once_the_read_drops_it() {
    let ask = fixture_ask("ask-7");
    let mut asking = read(vec![ask.clone(), fixture_ask("ask-8")]);
    answered(&mut asking, &AskDaemon { answer: Err("withdrawn".to_owned()), undo: Ok(()) }, &ask);

    asking.apply(ask::Change::Read(vec![fixture_ask("ask-8")]));

    assert_eq!(open_ids(&asking), vec![id::<AskId>("ask-8")]);
}

#[test]
fn an_undo_d27_takes_shows_the_ask_again() {
    let ask = fixture_ask("ask-7");
    let port = AskDaemon { answer: Ok(later(Duration::from_secs(30))), undo: Ok(()) };
    let mut asking = read(vec![ask.clone()]);
    answered(&mut asking, &port, &ask);

    block_on(ask::undo(&port, ask.id.clone(), &mut |change| asking.apply(change)));

    assert_eq!(open_ids(&asking), vec![ask.id.clone()]);
}

#[test]
fn an_undo_d27_refuses_keeps_the_ask_answered_and_says_why() {
    let ask = fixture_ask("ask-7");
    let port = AskDaemon { answer: Ok(later(Duration::from_secs(30))), undo: Err("the answer already reached calm-otter".to_owned()) };
    let mut asking = read(vec![ask.clone()]);
    answered(&mut asking, &port, &ask);

    block_on(ask::undo(&port, ask.id.clone(), &mut |change| asking.apply(change)));

    assert!(open_ids(&asking).is_empty());
    assert_eq!(asking.refused.get(&ask.id).map(String::as_str), Some("the answer already reached calm-otter"));
}

#[test]
fn an_answer_d27_took_stays_answered_when_a_later_read_still_lists_the_ask() {
    let ask = fixture_ask("ask-7");
    let mut asking = read(vec![ask.clone()]);
    answered(&mut asking, &AskDaemon { answer: Ok(later(Duration::from_secs(30))), undo: Ok(()) }, &ask);

    asking.apply(ask::Change::Read(vec![ask.clone()]));

    assert!(open_ids(&asking).is_empty());
}

#[test]
fn a_secret_answer_goes_to_d27_at_once_and_is_never_drafted_on_a_board() {
    let ask = fixture_ask("ask-7");
    let mut draft = BoardDraft::default();

    assert_eq!(draft.add(&Field::Secret, answer_to(&ask)), Route::Now(answer_to(&ask)));
    assert_eq!(draft.add(&Field::SignIn { url: "https://sign-in.example/device".to_owned() }, answer_to(&ask)), Route::Now(answer_to(&ask)));
    assert!(draft.send(Vec::new()).answers.is_empty());
}

#[test]
fn an_ask_d27_raised_once_is_noticed_once_however_often_it_is_read() {
    let asks = vec![fixture_ask("ask-7")];
    let mut noticed = BTreeSet::new();

    assert_eq!(new_notices(&mut noticed, &asks, None).len(), 1);
    assert!(new_notices(&mut noticed, &asks, None).is_empty());
}

#[test]
fn a_code_tendys_ask_is_its_own_and_shows_under_its_name() {
    let view = AskView::of(&fixture_ask("ask-9"), &Data::fixture());

    assert_eq!(view.from, Asker::Tendy(id("lander")));
    assert_eq!(view.who, "Lander");
    assert!(!view.gone);
}

#[derive(Props, Clone, PartialEq)]
struct CardProps {
    ask: AskView,
}

#[allow(non_snake_case)]
fn Card(props: CardProps) -> Element {
    rsx! { AskCard { ask: props.ask, on_answer: |_| {} } }
}

fn presses(page: &common::El) -> Vec<&common::El> {
    page.tagged("button")
}

fn disabled(el: &common::El) -> bool {
    el.attr("disabled").is_some_and(|on| on != "false")
}

#[test]
fn a_gone_askers_card_names_it_and_offers_no_press_that_would_do_nothing() {
    let mut ask = fixture_ask("ask-7");
    ask.from = Asker::Session(id("s-long-gone"));
    let view = AskView::of(&ask, &Data::fixture());
    assert!(view.gone);

    let page = common::render(Card, CardProps { ask: view }, BoardPath::home());

    assert!(page.words().contains("s-long-gone"));
    assert!(!presses(&page).is_empty());
    assert!(presses(&page).into_iter().all(disabled));
}

#[test]
fn an_ask_past_its_answer_by_stays_open_and_answerable_since_answer_by_only_informs() {
    let ask = fixture_ask("ask-7");
    let card = |at: At| {
        let world = FakeWorld::starting_at(at);
        let view = AskView::of(&ask, &Data::fixture());
        let page =
            common::render_in(Card, CardProps { ask: view }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(world.world.clock.clone()));
        let presses: Vec<(String, bool)> = presses(&page).into_iter().map(|el| (el.words(), disabled(el))).collect();
        (page.words().contains("When should refunds go out?"), presses)
    };

    let before = card(FakeWorld::START);
    let after = card(ask.answer_by.checked_add(Duration::from_secs(3600)).unwrap());

    assert!(after.0);
    assert!(!after.1.is_empty());
    assert_eq!(after.1, before.1);
    assert_eq!(open_ids(&read(vec![ask.clone()])), vec![ask.id]);
}
