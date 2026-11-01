//! What K11's daemon modules need from K2's app across two edges: D31 comments takes the letters
//! A18's one Send makes (one per recipient, every asker's answers before any comment, a refusing
//! recipient keeping its drafts) and is the truth A18's pending resolves and replies give way to;
//! D21 boards keeps the one filter per board A19's palette saves and reads back (KI-27).
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::rc::Rc;

use common::{El, render_in};
use dioxus::prelude::*;
use futures::executor::block_on;
use tend_app::catalog::ask::Answer;
use tend_app::catalog::comments::outbox::{Draft, Kept, Letter, Outbox, letters, send};
use tend_app::catalog::comments::{Change, Commenting};
use tend_app::catalog::conversation::composer::Call;
use tend_app::palette::{Filter, FilterStore, Kind, Palette, PaletteIndex, PalettePorts, Reports, SavedFilters, index};
use tend_view::{Asker, BoardPath, Data, Hand, Mark, PageId, Point, Reply, SessionId, Subject, Thread, ThreadId};
use tend_wire::next::AskId;

fn session(text: &str) -> SessionId {
    text.parse().unwrap()
}

fn page(text: &str) -> PageId {
    text.parse().unwrap()
}

fn draft(id: u64, to: &str, on: &str, body: &str) -> Draft {
    Draft { id, to: session(to), page: page(on), element: "#plan".to_owned(), quote: "the plan".to_owned(), body: body.to_owned(), mark: None }
}

fn answer(ask: &str, from: Asker) -> Answer {
    Answer { ask: ask.parse::<AskId>().unwrap(), from, values: vec!["Ship it".to_owned()] }
}

fn asked_by(text: &str) -> Asker {
    Asker::Session(session(text))
}

fn tendy(text: &str) -> Asker {
    Asker::Tendy(text.parse().unwrap())
}

/// Who a letter is for, as D31 would address it.
fn recipient(letter: &Letter) -> String {
    match letter {
        Letter::Answers { to: Asker::Session(to), .. } | Letter::Comments { to, .. } => to.to_string(),
        Letter::Answers { to: Asker::Tendy(to), .. } => to.to_string(),
    }
}

/// D31 as the app reaches it: each letter recorded in the order it arrives, every letter for a
/// recipient in `refuses` refused in the daemon's own words.
#[derive(Default)]
struct Daemon {
    arrived: RefCell<Vec<Letter>>,
    refuses: Vec<String>,
}

impl Daemon {
    fn refusing(who: &[&str]) -> Daemon {
        Daemon { arrived: RefCell::default(), refuses: who.iter().map(|who| (*who).to_owned()).collect() }
    }
}

impl Outbox for Daemon {
    fn deliver<'a>(&'a self, letter: &'a Letter) -> Call<'a, ()> {
        Box::pin(async move {
            let to = recipient(letter);
            if self.refuses.contains(&to) {
                return Err(format!("{to} has ended and takes no letters"));
            }
            self.arrived.borrow_mut().push(letter.clone());
            Ok(())
        })
    }

    fn reply<'a>(&'a self, _thread: &'a ThreadId, _body: &'a str) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }

    fn resolve<'a>(&'a self, _thread: &'a ThreadId) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }
}

#[test]
fn one_send_makes_one_letter_per_recipient_holding_every_draft_it_has_on_the_board() {
    let drafts =
        vec![draft(1, "s-bold-finch", "report", "Why two?"), draft(2, "s-calm-otter", "plan", "Too wide"), draft(3, "s-bold-finch", "plan", "And here")];

    let made = letters(Vec::new(), drafts.clone());

    assert_eq!(
        made,
        [
            Letter::Comments { to: session("s-bold-finch"), comments: vec![drafts[0].clone(), drafts[2].clone()] },
            Letter::Comments { to: session("s-calm-otter"), comments: vec![drafts[1].clone()] },
        ],
        "one letter each, in the order each recipient's first draft was made, a draft on any page of the board in it"
    );
}

#[test]
fn one_askers_answers_arrive_as_one_letter() {
    let first = answer("ask-1", asked_by("s-bold-finch"));
    let second = answer("ask-2", asked_by("s-bold-finch"));

    let made = letters(vec![first.clone(), second.clone()], Vec::new());

    assert_eq!(made, [Letter::Answers { to: asked_by("s-bold-finch"), answers: vec![first, second] }]);
}

#[test]
fn every_askers_answers_arrive_before_any_comment_a_code_tendys_among_them() {
    let daemon = Daemon::default();
    let drafts = vec![draft(1, "s-calm-otter", "report", "Why two?"), draft(2, "s-bold-finch", "report", "And here")];
    let answers = vec![answer("ask-1", asked_by("s-bold-finch")), answer("ask-2", tendy("pantry"))];

    let kept = block_on(send(&daemon, answers, drafts));

    assert_eq!(kept, Kept::default(), "nothing kept when every recipient takes its letter");
    let arrived = daemon.arrived.borrow();
    let kinds: Vec<(&str, String)> = arrived
        .iter()
        .map(|letter| match letter {
            Letter::Answers { .. } => ("answers", recipient(letter)),
            Letter::Comments { .. } => ("comments", recipient(letter)),
        })
        .collect();
    assert_eq!(
        kinds,
        [
            ("answers", "s-bold-finch".to_owned()),
            ("answers", "pantry".to_owned()),
            ("comments", "s-calm-otter".to_owned()),
            ("comments", "s-bold-finch".to_owned())
        ]
    );
}

#[test]
fn a_refusing_recipient_keeps_its_drafts_with_the_daemons_words_and_the_others_still_land() {
    let daemon = Daemon::refusing(&["s-calm-otter"]);
    let refused = draft(2, "s-calm-otter", "report", "Too wide");
    let drafts = vec![draft(1, "s-bold-finch", "report", "Why two?"), refused.clone()];

    let kept = block_on(send(&daemon, Vec::new(), drafts.clone()));

    assert_eq!(kept.drafts, [refused], "the refused draft comes back as written");
    assert!(kept.answers.is_empty());
    assert!(kept.refused.iter().any(|why| why.contains("s-calm-otter has ended and takes no letters")), "{:?}", kept.refused);
    assert_eq!(*daemon.arrived.borrow(), [Letter::Comments { to: session("s-bold-finch"), comments: vec![drafts[0].clone()] }]);
}

#[test]
fn a_code_tendy_refusing_its_answers_keeps_them_and_every_session_still_gets_its_letters() {
    let daemon = Daemon::refusing(&["pantry"]);
    let to_tendy = answer("ask-2", tendy("pantry"));
    let to_agent = answer("ask-1", asked_by("s-bold-finch"));
    let comment = draft(1, "s-bold-finch", "report", "Why two?");

    let kept = block_on(send(&daemon, vec![to_tendy.clone(), to_agent.clone()], vec![comment.clone()]));

    assert_eq!(kept.answers, [to_tendy]);
    assert!(kept.drafts.is_empty());
    assert_eq!(
        *daemon.arrived.borrow(),
        [Letter::Answers { to: asked_by("s-bold-finch"), answers: vec![to_agent] }, Letter::Comments { to: session("s-bold-finch"), comments: vec![comment] }]
    );
}

#[test]
fn a_session_that_refused_its_answers_is_sent_no_comment_before_them() {
    let daemon = Daemon::refusing(&["s-bold-finch"]);
    let to_it = answer("ask-1", asked_by("s-bold-finch"));
    let comment = draft(1, "s-bold-finch", "report", "Why two?");

    let kept = block_on(send(&daemon, vec![to_it.clone()], vec![comment.clone()]));

    assert!(daemon.arrived.borrow().is_empty(), "no comment reaches it ahead of its answers");
    assert_eq!(kept.answers, [to_it]);
    assert_eq!(kept.drafts, [comment]);
}

#[test]
fn a_send_with_nothing_drafted_reaches_the_daemon_not_at_all() {
    let daemon = Daemon::default();

    let kept = block_on(send(&daemon, Vec::new(), Vec::new()));

    assert_eq!(kept, Kept::default());
    assert!(daemon.arrived.borrow().is_empty());
}

#[test]
fn kept_drafts_sent_again_land_once_the_recipient_takes_them() {
    let comment = Draft { mark: Some(Mark::Ring(tend_view::Rect { x: 0.0, y: 0.0, w: 30.0, h: 20.0 })), ..draft(1, "s-calm-otter", "report", "Too wide") };
    let kept = block_on(send(&Daemon::refusing(&["s-calm-otter"]), Vec::new(), vec![comment.clone()]));

    let daemon = Daemon::default();
    let again = block_on(send(&daemon, kept.answers, kept.drafts));

    assert_eq!(again, Kept::default());
    assert_eq!(*daemon.arrived.borrow(), [Letter::Comments { to: session("s-calm-otter"), comments: vec![comment] }], "its mark rides along unchanged");
}

fn thread(id: &str, replies: Vec<Reply>, resolved: bool) -> Thread {
    Thread {
        id: id.parse().unwrap(),
        session: session("s-bold-finch"),
        page: page("report"),
        element: "#plan".to_owned(),
        quote: "the plan".to_owned(),
        body: "Why two retries?".to_owned(),
        replies,
        resolved,
        mark: Some(Mark::Path(vec![Point { x: 0.0, y: 0.0 }, Point { x: 4.0, y: 9.0 }])),
    }
}

fn shown(commenting: &Commenting, threads: &[Thread]) -> Vec<String> {
    commenting.open(threads).iter().map(|thread| thread.id.to_string()).collect()
}

#[test]
fn a_thread_the_daemon_holds_resolved_is_not_shown() {
    let threads = [thread("t-1", Vec::new(), false), thread("t-2", Vec::new(), true)];

    assert_eq!(shown(&Commenting::default(), &threads), ["t-1"]);
}

#[test]
fn a_resolve_the_daemon_refuses_brings_the_thread_back_with_its_words() {
    let threads = [thread("t-1", Vec::new(), false)];
    let mut commenting = Commenting::default();

    commenting.apply(Change::Resolving("t-1".parse().unwrap()));
    assert!(shown(&commenting, &threads).is_empty(), "hidden at once while the daemon resolves it");
    commenting.apply(Change::ResolveRefused { thread: "t-1".parse().unwrap(), why: "the page has ended".to_owned() });

    assert_eq!(shown(&commenting, &threads), ["t-1"]);
    assert!(commenting.refused.iter().any(|why| why.contains("the page has ended")), "{:?}", commenting.refused);
}

#[test]
fn a_resolve_the_daemon_took_stays_hidden_once_its_thread_reads_resolved() {
    let mut commenting = Commenting::default();
    commenting.apply(Change::Resolving("t-1".parse().unwrap()));

    let landed = [thread("t-1", Vec::new(), true)];
    commenting.apply(Change::Read(landed.to_vec()));

    assert!(shown(&commenting, &landed).is_empty());
    let reopened = [thread("t-1", Vec::new(), false)];
    assert_eq!(shown(&commenting, &reopened), ["t-1"], "once landed, the daemon's word on the thread is the one shown");
}

#[test]
fn a_reply_shows_at_once_and_once_only_after_the_daemons_thread_holds_it() {
    let mut commenting = Commenting::default();
    commenting.apply(Change::Replying { thread: "t-1".parse().unwrap(), body: "Two, for the slow bank".to_owned() });

    let before = commenting.open(&[thread("t-1", Vec::new(), false)]);
    let bodies = |threads: &[Thread]| threads[0].replies.iter().map(|reply| reply.body.clone()).collect::<Vec<_>>();
    assert_eq!(bodies(&before), ["Two, for the slow bank"]);

    let landed = [thread("t-1", vec![Reply { from: Hand::Person, body: "Two, for the slow bank".to_owned() }], false)];
    commenting.apply(Change::Read(landed.to_vec()));

    assert_eq!(bodies(&commenting.open(&landed)), ["Two, for the slow bank"], "the daemon's copy, not a second one");
}

/// D21's `save_filter` as the palette reaches it, taking every save.
struct Boards;

impl FilterStore for Boards {
    fn save<'a>(&'a self, _board: &'a Subject, _filter: &'a Filter) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }
}

impl Reports for Boards {
    fn file<'a>(&'a self, _words: &'a str) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }
}

fn garden(text: &str) -> Subject {
    Subject::Garden(text.parse().unwrap())
}

fn agent(text: &str) -> Subject {
    Subject::Agent(session(text))
}

fn agents_with(words: &str) -> Filter {
    Filter { words: words.to_owned(), kinds: vec![Kind::Agent] }
}

#[test]
fn a_board_keeps_one_filter_and_saving_it_again_replaces_it() {
    let mut saved = SavedFilters::default();

    saved.set(garden("payments"), agents_with("builder"));
    saved.set(Subject::Home, agents_with("onboarding"));
    saved.set(garden("payments"), agents_with("silent"));

    assert_eq!(saved.0.iter().filter(|(board, _)| *board == garden("payments")).count(), 1, "one filter per board");
    assert_eq!(saved.of(&garden("payments")), agents_with("silent"));
    assert_eq!(saved.of(&Subject::Home), agents_with("onboarding"), "another board's filter untouched");
}

#[test]
fn a_board_with_no_saved_filter_starts_from_every_kind_and_no_words() {
    let data = Data::fixture();
    let all = index(&data);

    let start = SavedFilters::default().of(&Subject::Settings);

    assert_eq!(start, Filter::default());
    let kinds: std::collections::BTreeSet<Kind> = all.search(&start).iter().map(|entry| entry.kind).collect();
    assert!(kinds.contains(&Kind::Garden) && kinds.contains(&Kind::Agent) && kinds.contains(&Kind::Verb), "{kinds:?}");
}

#[test]
fn each_kind_has_a_word_of_its_own_so_a_saved_filter_reads_back_as_saved() {
    let words: Vec<&str> = Kind::ALL.iter().map(|kind| kind.word()).collect();

    for kind in Kind::ALL {
        let read_back: Vec<Kind> = Kind::ALL.into_iter().filter(|other| other.word() == kind.word()).collect();
        assert_eq!(read_back, [kind], "{words:?}");
    }
}

fn opened(index: PaletteIndex) -> Element {
    rsx! { Palette { index, on_close: |()| {}, on_command: |_| {} } }
}

fn palette_on(path: BoardPath, saved: SavedFilters) -> El {
    let data = Data::fixture();
    render_in(opened, index(&data), data, path, move |dom| {
        let saved = dom.in_scope(ScopeId::ROOT, || Signal::new(saved));
        dom.provide_root_context(saved);
        dom.provide_root_context(PalettePorts { filters: Rc::new(Boards), reports: Rc::new(Boards) });
    })
}

fn typed(page: &El) -> Option<String> {
    page.tagged("input").first().and_then(|input| input.attr("value")).map(str::to_owned)
}

#[test]
fn the_palette_reads_the_open_boards_filter_whatever_board_it_was_opened_from() {
    let saved = SavedFilters(vec![(garden("payments"), agents_with("garden words")), (agent("s-bold-finch"), agents_with("agent words"))]);
    let mut through_garden = BoardPath::home();
    through_garden.open(garden("payments"));
    through_garden.open(agent("s-bold-finch"));
    let mut from_home = BoardPath::home();
    from_home.open(agent("s-bold-finch"));

    let deep = palette_on(through_garden, saved.clone());
    let shallow = palette_on(from_home, saved);

    assert_eq!(typed(&deep).as_deref(), Some("agent words"), "the open board's filter, not the board it rose from");
    assert_eq!(typed(&shallow).as_deref(), Some("agent words"), "one filter per board, not per path to it");
}

#[test]
fn the_palette_saves_for_the_board_not_for_a_page() {
    let mut path = BoardPath::home();
    path.open(garden("payments"));

    let shown = palette_on(path, SavedFilters::default());

    let save: Vec<String> = shown.tagged("button").iter().map(|button| button.words()).filter(|words| words.contains("Save")).collect();
    assert_eq!(save.len(), 1, "{save:?}");
    assert!(save[0].contains("board") && !save[0].contains("page"), "{save:?}");
}
