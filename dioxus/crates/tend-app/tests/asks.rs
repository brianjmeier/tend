//! Asks (A9): the card, the region, answers that go out at once and roll back, Undo, drafts on a
//! board, the time left, and the one notifier.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::collections::BTreeSet;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use common::{El, render, render_in};
use dioxus::prelude::*;
use futures::channel::oneshot;
use futures::executor::LocalPool;
use futures::task::LocalSpawnExt;
use tend_app::catalog::ask::{Answer, Answers, AskCard, AskView, Asking, Change, Field, Shape, ShowAsk, ShowAskProps, answer, new_notices, undo};
use tend_app::catalog::asks_region::{AsksRegion, AsksRegionProps, ShowAsks, ShowAsksProps, in_scope};
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::time_left::{ShowTimeLeft, ShowTimeLeftProps, share_left};
use tend_view::{Asker, At, BoardPath, Data};
use tend_wire::next::{AskEntry, AskId, TimeLeft};
use tend_world::{Clock, FakeWorld};

fn at(text: &str) -> At {
    text.parse().unwrap()
}

fn id(text: &str) -> AskId {
    text.parse().unwrap()
}

fn view(n: usize) -> AskView {
    let data = Data::fixture();
    AskView::of(&data.asks[n], &data)
}

fn card(ask: AskView) -> Element {
    rsx! { AskCard { ask, shape: Shape::Whole, on_answer: |_| {} } }
}

fn shown(ask: AskView) -> El {
    render(card, ask, BoardPath::home())
}

fn on_home(ask: AskView) -> Element {
    rsx! { AskCard { ask, shape: Shape::Options, on_answer: |_| {} } }
}

fn row(ask: AskView) -> Element {
    rsx! { AskCard { ask, shape: Shape::Row, on_answer: |_| {} } }
}

/// The daemon's ask calls: each answer waits until the test settles it.
#[derive(Default)]
struct Daemon {
    pending: RefCell<Vec<oneshot::Sender<Result<At, String>>>>,
    answered: RefCell<Vec<Answer>>,
    undo: RefCell<Option<String>>,
}

impl Answers for Daemon {
    fn answer<'a>(&'a self, answer: &'a Answer) -> Call<'a, At> {
        let (tx, rx) = oneshot::channel();
        self.pending.borrow_mut().push(tx);
        self.answered.borrow_mut().push(answer.clone());
        Box::pin(async move { rx.await.unwrap_or_else(|_| Err("the daemon went away".to_owned())) })
    }

    fn undo<'a>(&'a self, _ask: &'a AskId) -> Call<'a, ()> {
        Box::pin(async move { self.undo.borrow().clone().map_or(Ok(()), Err) })
    }
}

fn person(ask: &str, session: &str, value: &str) -> Answer {
    Answer { ask: id(ask), from: Asker::Session(session.parse().unwrap()), values: vec![value.to_owned()], secret: false }
}

/// A region's asks driven through `answer`/`undo` on the fake daemon.
struct Region {
    daemon: Rc<Daemon>,
    asking: Rc<RefCell<Asking>>,
    pool: LocalPool,
}

impl Region {
    fn new() -> Region {
        let asking = Asking { known: Data::fixture().asks, ..Asking::default() };
        Region { daemon: Rc::default(), asking: Rc::new(RefCell::new(asking)), pool: LocalPool::new() }
    }

    fn answer(&mut self, given: Answer) {
        let (daemon, asking) = (self.daemon.clone(), self.asking.clone());
        self.pool.spawner().spawn_local(async move { answer(daemon.as_ref(), given, &mut |change| asking.borrow_mut().apply(change)).await }).unwrap();
        self.pool.run_until_stalled();
    }

    fn undo(&mut self, ask: AskId) {
        let (daemon, asking) = (self.daemon.clone(), self.asking.clone());
        self.pool.spawner().spawn_local(async move { undo(daemon.as_ref(), ask, &mut |change| asking.borrow_mut().apply(change)).await }).unwrap();
        self.pool.run_until_stalled();
    }

    fn settle(&mut self, with: Result<At, String>) {
        let tx = self.daemon.pending.borrow_mut().remove(0);
        tx.send(with).unwrap();
        self.pool.run_until_stalled();
    }

    fn open(&self) -> Vec<String> {
        self.asking.borrow().open().iter().map(|ask| ask.id.to_string()).collect()
    }
}

#[test]
fn an_ask_card_shows_its_question_each_option_with_its_consequence_and_the_lean() {
    let page = shown(view(0));

    assert_eq!(page.with("data-question-title")[0].words(), "When should refunds go out?");
    let options: Vec<_> = page.with("data-opt-title").iter().map(|el| el.words()).collect();
    assert_eq!(options, ["Nightly A lean", "On every request B"]);
    assert_eq!(page.with("data-lean").len(), 1);
    let consequences: Vec<_> = page.with("data-consequence").iter().map(|el| el.words()).collect();
    assert_eq!(consequences, ["One batch a day, simpler to check", "Faster, more calls to the bank"]);
}

#[test]
fn an_ask_says_whether_its_agent_stops_for_the_answer_or_what_it_assumes() {
    assert_eq!(shown(view(0)).with("data-wait")[0].words(), "It waits for your answer.");
    assert_eq!(shown(view(1)).with("data-wait")[0].words(), "It keeps going, assuming \"Whole refunds only for now\".");
}

#[test]
fn on_home_an_ask_says_who_asks_where_and_when_with_options_but_no_consequences() {
    let page = render(on_home, view(0), BoardPath::home());

    assert_eq!(page.with("data-asker-who")[0].words(), "calm-otter · Spec writer · Payments");
    assert_eq!(page.tagged("time")[0].words(), "08:02");
    assert!(page.with("data-consequence").is_empty());
    assert!(page.with("data-send").is_empty(), "one question answers in one press");
    assert_eq!(page.with("data-btn")[0].words(), "Open calm-otter");
}

#[test]
fn a_row_shows_its_question_and_opens_its_asker() {
    let page = render(row, view(0), BoardPath::home());

    assert!(page.with("data-opt").is_empty());
    assert_eq!(page.with("data-question-title")[0].words(), "When should refunds go out?");
    assert_eq!(page.with("data-ask-opens")[0].attr("aria-label"), Some("Open calm-otter"));
}

#[test]
fn an_ask_past_its_time_says_so_in_the_past_and_still_waits() {
    let mut late = view(0);
    late.answer_by = At::constant(0, 0);

    let page = render(row, late, BoardPath::home());

    assert!(page.with("data-due")[0].words().ends_with("passed · still waits"), "{}", page.with("data-due")[0].words());
    assert_eq!(page.with("data-due-bar")[0].attr("data-due-bar"), Some("gone"));
}

#[test]
fn several_questions_share_one_send_that_waits_until_each_is_picked() {
    let mut ask = view(0);
    ask.questions.push(ask.questions[0].clone());

    let page = shown(ask);

    assert_eq!(page.with("data-send")[0].attr("disabled"), Some("true"));
    assert_eq!(page.with("data-send")[0].words(), "Send answers");
}

#[test]
fn the_whole_ask_holds_every_option_a_display_cap_clipped_as_its_asker_wrote_it() {
    let page = shown(view(1));

    let whole = page.tagged("details")[0].words();
    assert!(whole.contains("Yes: Built blind against the docs, so nothing checks a partial refund before it ships"), "{whole:?}");
    assert!(!whole.contains("Later:"), "an option nothing clipped shows once, on its press: {whole:?}");
}

#[test]
fn an_ask_whose_asker_is_gone_says_so_and_takes_no_answer() {
    let mut ask = view(0);
    (ask.who, ask.gone) = ("s-calm-otter".to_owned(), true);

    let page = shown(ask);

    assert_eq!(page.with("data-asker-gone")[0].words(), "s-calm-otter is gone, so nobody hears an answer");
    assert!(page.tagged("button").iter().all(|button| button.attr("disabled") == Some("true")));
}

#[test]
fn an_asker_the_data_no_longer_holds_is_gone() {
    let mut data = Data::fixture();
    data.agents.retain(|agent| agent.callsign != "calm-otter");
    data.code_tendies.retain(|tendy| tendy.name != "Lander");

    let gone: Vec<_> = data.asks.iter().map(|ask| AskView::of(ask, &data)).map(|view| (view.who, view.gone)).collect();
    assert_eq!(gone, [("s-calm-otter".to_owned(), true), ("bold-finch".to_owned(), false), ("lander".to_owned(), true)]);
}

#[test]
fn a_code_tendys_ask_shows_its_context_whole_under_its_question_so_a_press_covers_what_it_was_shown() {
    let page = render(ShowAsks, ShowAsksProps { asker: None }, BoardPath::home());

    let code = page.with("data-ask").into_iter().find(|ask| ask.attr("data-ask-shape") == Some("code")).unwrap();
    let shown: Vec<String> = code.with("data-context").iter().map(|line| line.words()).collect();
    assert_eq!(shown, ["The refund webhook's checks never finished at its last three heads. Its builder rested since."]);
}

#[test]
fn a_code_tendy_asks_by_its_name() {
    let data = Data::fixture();

    let view = AskView::of(&data.asks[2], &data);

    assert_eq!((view.who.as_str(), view.gone), ("Lander", false));
    assert!(render(on_home, view, BoardPath::home()).with("data-asker-who")[0].words().starts_with("Lander"));
}

#[test]
fn a_secret_is_a_hidden_field_sent_at_once_and_a_sign_in_is_a_link_that_can_be_pressed_again() {
    let mut secret = view(0);
    secret.field = Field::Secret { sign_in: None };
    let page = shown(secret);
    assert_eq!(page.tagged("input")[0].attr("type"), Some("password"));
    assert_eq!(page.with("data-send")[0].words(), "Send now");
    assert!(page.with("data-sign-in").is_empty());

    let mut sign_in = view(0);
    sign_in.field = Field::SignIn { url: "https://accounts.example/device".to_owned() };
    let page = shown(sign_in);
    assert_eq!(page.with("data-sign-in")[0].attr("href"), Some("https://accounts.example/device"));
    assert!(page.words().contains("If it did not open, press Sign in again."));
}

// traces: A9 keep "A secret ask that names its sign-in page shows the field and a link to the page beside it"
#[test]
fn a_secret_ask_carrying_its_sign_in_page_renders_both_the_field_and_the_link() {
    let mut secret = view(0);
    secret.field = Field::Secret { sign_in: Some("https://accounts.example.com/o/oauth2/auth?client=cli".to_owned()) };

    let page = shown(secret);

    assert_eq!(page.tagged("input")[0].attr("type"), Some("password"));
    let link = &page.with("data-sign-in")[0];
    assert_eq!(link.attr("href"), Some("https://accounts.example.com/o/oauth2/auth?client=cli"));
    assert_eq!(link.words(), "Open sign-in page");
    assert!(page.words().contains("accounts.example.com · press it again if it did not open"), "{}", page.words());
}

// traces: A9 keep "A secret or sign-in ask from the wire answers in its own field (650eae4b66)"
#[test]
fn a_secret_or_sign_in_ask_from_the_wire_answers_in_its_own_field() {
    let mut data = Data::fixture();
    let page = "https://accounts.example.com/o/oauth2/auth?client=cli".to_owned();
    data.asks[0].field = tend_wire::next::AskField::Secret { sign_in: Some(page.clone()) };
    data.asks[1].field = tend_wire::next::AskField::SignIn { url: "https://login.example.com/device".to_owned() };

    let (secret, sign_in) = (AskView::of(&data.asks[0], &data), AskView::of(&data.asks[1], &data));

    assert_eq!(secret.field, Field::Secret { sign_in: Some(page.clone()) });
    assert_eq!(sign_in.field, Field::SignIn { url: "https://login.example.com/device".to_owned() });
    assert_eq!(shown(secret).with("data-sign-in")[0].attr("href"), Some(page.as_str()));
}

// traces: A9 keep "A sign-in page opens only as an absolute https address"
#[test]
fn a_sign_in_page_that_is_not_an_absolute_https_address_draws_no_link() {
    let mut secret = view(0);
    secret.field = Field::Secret { sign_in: Some("javascript:alert(document.cookie)".to_owned()) };
    let mut sign_in = view(1);
    sign_in.field = Field::SignIn { url: "http://accounts.example.com/device".to_owned() };

    let (secret, sign_in) = (shown(secret), shown(sign_in));

    assert!(secret.with("data-sign-in").is_empty(), "no link to a javascript: page");
    assert_eq!(secret.tagged("input")[0].attr("type"), Some("password"), "the secret field stays");
    assert!(sign_in.with("data-sign-in").is_empty(), "no link to a plain http page");
    assert!(sign_in.words().contains("not an https address"), "{}", sign_in.words());
}

#[test]
fn an_answer_leaves_the_region_at_once_and_stays_gone_once_the_daemon_takes_it() {
    let mut region = Region::new();

    region.answer(person("ask-7", "s-calm-otter", "Nightly"));
    assert_eq!(region.open(), ["ask-8", "ask-9"]);

    region.settle(Ok(at("2026-01-05T09:00:10Z")));
    assert_eq!(region.open(), ["ask-8", "ask-9"]);
    assert_eq!(region.daemon.answered.borrow()[0].values, ["Nightly"]);
}

#[test]
fn a_refused_answer_brings_its_ask_back_with_why() {
    let mut region = Region::new();

    region.answer(person("ask-7", "s-calm-otter", "Nightly"));
    region.settle(Err("calm-otter was replaced by bold-finch".to_owned()));

    assert_eq!(region.open(), ["ask-7", "ask-8", "ask-9"]);
    assert_eq!(region.asking.borrow().refused.get(&id("ask-7")).unwrap(), "calm-otter was replaced by bold-finch");
}

#[test]
fn undo_lasts_until_the_daemons_deadline_and_brings_the_ask_back() {
    let mut region = Region::new();
    region.answer(person("ask-7", "s-calm-otter", "Nightly"));
    region.settle(Ok(at("2026-01-05T09:00:10Z")));

    assert_eq!(region.asking.borrow().undoable(at("2026-01-05T09:00:05Z")), [&id("ask-7")]);
    assert!(region.asking.borrow().undoable(at("2026-01-05T09:00:10Z")).is_empty());

    region.undo(id("ask-7"));
    assert_eq!(region.open(), ["ask-7", "ask-8", "ask-9"]);
}

#[test]
fn a_refused_undo_keeps_the_answer_and_says_why() {
    let mut region = Region::new();
    region.answer(person("ask-7", "s-calm-otter", "Nightly"));
    region.settle(Ok(at("2026-01-05T09:00:10Z")));
    *region.daemon.undo.borrow_mut() = Some("the agent already acted on it".to_owned());

    region.undo(id("ask-7"));

    assert_eq!(region.open(), ["ask-8", "ask-9"], "an answer the daemon kept is never offered again");
    assert_eq!(region.asking.borrow().refused.get(&id("ask-7")).unwrap(), "the agent already acted on it");
}

#[test]
fn a_refusal_leaves_with_its_ask_once_a_read_drops_it() {
    let mut region = Region::new();
    region.answer(person("ask-7", "s-calm-otter", "Nightly"));
    region.settle(Err("calm-otter withdrew it".to_owned()));

    let rest = Data::fixture().asks.into_iter().filter(|ask| ask.id != id("ask-7")).collect();
    region.asking.borrow_mut().apply(Change::Read(rest));

    assert!(region.asking.borrow().refused.is_empty());
}

// traces: A9 not "KI-26 (UPK-132): swapping the surface to `failed` on a read error"
#[test]
fn a_read_error_keeps_the_last_asks_seen_and_only_marks_them_stale() {
    let mut asking = Asking { known: Data::fixture().asks, ..Asking::default() };

    asking.apply(Change::ReadFailed("the daemon did not answer".to_owned()));

    assert_eq!(asking.open().len(), 3);
    assert_eq!(asking.stale.as_deref(), Some("the daemon did not answer"));
    asking.apply(Change::Read(Data::fixture().asks));
    assert_eq!(asking.stale, None);
}

// traces: A9 keep "An answer goes in one press, on a board as on the Questions page"
#[test]
fn an_answer_goes_to_the_daemon_in_one_press_and_never_waits_for_a_boards_send() {
    let mut region = Region::new();

    region.answer(person("ask-7", "s-calm-otter", "Nightly"));

    assert_eq!(*region.daemon.answered.borrow(), [person("ask-7", "s-calm-otter", "Nightly")], "the press itself answers");
    assert!(!region.open().contains(&"ask-7".to_owned()), "{:?}", region.open());
}

// traces: A9 not "KI-20 per-surface notices"
#[test]
fn a_new_ask_is_noticed_once_whatever_regions_show_it_and_never_for_the_agent_in_view() {
    let asks = Data::fixture().asks;
    let mut noticed = BTreeSet::new();
    let viewing = Asker::Session("s-bold-finch".parse().unwrap());

    let first: Vec<_> = new_notices(&mut noticed, &asks, Some(&viewing)).iter().map(|ask| ask.id.to_string()).collect();
    let again = new_notices(&mut noticed, &asks, None);

    assert_eq!(first, ["ask-7", "ask-9"]);
    assert_eq!(again.iter().map(|ask| ask.id.to_string()).collect::<Vec<_>>(), ["ask-8"]);
    assert!(new_notices(&mut noticed, &asks, None).is_empty());
}

#[test]
fn the_time_left_is_a_share_that_shrinks_to_nothing() {
    let started = at("2026-01-05T09:00:00Z");

    assert!((share_left(started, 600_000, started) - 1.0).abs() < f64::EPSILON);
    assert!((share_left(started, 600_000, at("2026-01-05T09:05:00Z")) - 0.5).abs() < f64::EPSILON);
    assert!(share_left(started, 600_000, at("2026-01-05T10:00:00Z")).abs() < f64::EPSILON);
    assert!(share_left(started, 0, started).abs() < f64::EPSILON);
}

#[test]
fn the_time_left_is_drawn_as_a_bar_on_the_apps_clock_with_no_count_of_seconds() {
    let world = FakeWorld::new();
    let clock: Arc<dyn Clock> = world.world.clock.clone();
    let entry = TimeLeft { started_at: FakeWorld::START, ms: 600_000 };
    world.clock.advance(Duration::from_secs(150));

    let page = render_in(ShowTimeLeft, ShowTimeLeftProps { entry }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(clock.clone()));

    let meter = &page.with("data-view")[0];
    assert_eq!(meter.attr("aria-valuenow"), Some("75"));
    assert_eq!(meter.attr("aria-valuetext"), Some("until 2026-01-05T09:10:00Z"));
    assert_eq!(meter.words(), "");
    assert_eq!(page.with("data-bar")[0].attr("style"), Some("width: 75%; animation-duration: 450000ms"));
}

#[test]
fn home_shows_every_askers_asks_and_an_askers_board_only_its_own() {
    let asking = Asking { known: Data::fixture().asks, ..Asking::default() };

    let ids = |asker: Option<Asker>| in_scope(asker.as_ref(), &asking).iter().map(|ask| ask.id.to_string()).collect::<Vec<_>>();
    assert_eq!(ids(None), ["ask-7", "ask-8", "ask-9"]);
    assert_eq!(ids(Some(Asker::Session("s-bold-finch".parse().unwrap()))), ["ask-8"]);
    assert_eq!(ids(Some(Asker::Tendy("lander".parse().unwrap()))), ["ask-9"]);
    assert!(ids(Some(Asker::Session("s-still-moth".parse().unwrap()))).is_empty());
}

#[test]
fn the_asks_region_draws_a_card_per_open_ask_and_says_when_nothing_waits() {
    let page = render(ShowAsks, ShowAsksProps { asker: None }, BoardPath::home());
    assert_eq!(page.with("data-own")[0].attr("data-own"), Some("asks"));
    assert_eq!(page.with("data-ask").len(), 3);

    let mut quiet = Data::fixture();
    quiet.asks.clear();
    let page = common::render_with(AsksRegion, AsksRegionProps { asker: None }, quiet, BoardPath::home());
    assert_eq!(page.with("data-no-asks")[0].words(), "Nothing waits for you.");
}

#[test]
fn home_puts_a_code_tendys_ask_on_top_then_what_waits_then_what_carries_on() {
    let page = render(ShowAsks, ShowAsksProps { asker: None }, BoardPath::home());

    let order: Vec<_> = page.with("data-ask").iter().map(|ask| (ask.attr("data-ask").unwrap(), ask.attr("data-ask-shape").unwrap())).collect();
    assert_eq!(order, [("ask-9", "code"), ("ask-7", "options"), ("ask-8", "options")]);
    let groups: Vec<_> = page.with("data-asks-group").iter().map(|group| group.words()).collect();
    assert_eq!(groups, ["Waits for you", "Carries on with a guess"]);
}

#[test]
fn a_drawn_ask_shows_the_live_ask_and_one_no_longer_held_says_it_was_answered_or_withdrawn() {
    let entry = AskEntry { from: Asker::Session("s-calm-otter".parse().unwrap()), ask: id("ask-7") };
    let page = render(ShowAsk, ShowAskProps { entry }, BoardPath::home());
    let asks: Vec<_> = page.with("data-ask").iter().map(|ask| ask.attr("data-ask").unwrap()).collect();
    assert_eq!(asks, ["ask-7"], "only the drawn ask, though its asker raised others");
    assert_eq!(page.with("data-asks-region").len(), 1, "a drawn ask answers as the asks region does: hidden at once, back with why, Undo while it lasts");

    let gone = AskEntry { from: Asker::Session("s-calm-otter".parse().unwrap()), ask: id("ask-99") };
    assert_eq!(render(ShowAsk, ShowAskProps { entry: gone }, BoardPath::home()).words(), "This ask was answered or withdrawn");
}

#[test]
fn a_secret_answer_is_never_kept_and_its_row_only_says_it_was_sent() {
    let ask = Data::fixture().asks[0].clone();
    let mut asking = Asking { known: vec![ask.clone()], ..Asking::default() };

    asking.apply(Change::Answering(Answer { ask: ask.id.clone(), from: ask.from.clone(), values: vec!["hunter2".to_owned()], secret: true }));

    let (_, kept) = asking.chosen.get(&ask.id).unwrap();
    assert!(kept.is_empty(), "the secret stayed in the app: {kept:?}");
    assert_eq!(tend_app::catalog::asks_region::answered_line(kept), "Sent");
    assert_eq!(tend_app::catalog::asks_region::answered_line(&["Nightly".to_owned()]), "You chose Nightly");
}

#[test]
fn past_the_two_a_phone_shows_home_counts_the_rest_by_who_asks() {
    let mut data = Data::fixture();
    let mut extra = data.asks[1].clone();
    extra.id = "ask-10".parse().unwrap();
    data.asks.push(extra);
    let page = common::render_with(ShowAsks, ShowAsksProps { asker: None }, data, BoardPath::home());
    let more = page.with("data-asks-more")[0];
    assert_eq!(more.text.trim(), "2 more: ,");
    let names: Vec<_> = more.tagged("button").into_iter().map(|name| (name.words(), name.attr("aria-label").unwrap().to_owned())).collect();
    assert_eq!(names, [("bold-finch".to_owned(), "Open bold-finch".to_owned()), ("bold-finch".to_owned(), "Open bold-finch".to_owned())]);
}

#[test]
fn two_asks_leave_nothing_for_a_phone_to_count() {
    let mut data = Data::fixture();
    data.asks.truncate(2);
    let page = common::render_with(ShowAsks, ShowAsksProps { asker: None }, data, BoardPath::home());
    assert!(page.with("data-asks-more").is_empty());
}
