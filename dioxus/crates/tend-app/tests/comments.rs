//! Comments (A18): pins beside page elements that never cover each other or what they point at,
//! the threads, Reply and Resolve, the Smart draw mark, and the board's one Send.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::rc::Rc;

use common::{El, render_in};
use dioxus::prelude::*;
use futures::executor::block_on;
use tend_app::catalog::ask::Answer;
use tend_app::catalog::comments::outbox::{Draft, Kept, Letter, Outbox, send};
use tend_app::catalog::comments::place::{PIN, Pin, centre, overlaps, place};
use tend_app::catalog::comments::smart::recognize;
use tend_app::catalog::comments::{Anchor, Change, Commenting, Comments, CommentsProps};
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::{Show, ShowProps};
use tend_view::{Asker, BoardPath, Data, Hand, Mark, PageId, Point, Rect, RegionId, Reply, SessionId, Thread, ThreadId};
use tend_wire::next::{AskId, View};

fn session(text: &str) -> SessionId {
    text.parse().unwrap()
}

fn page() -> PageId {
    "report".parse().unwrap()
}

fn id(text: &str) -> ThreadId {
    text.parse().unwrap()
}

fn rect(x: f32, y: f32, w: f32, h: f32) -> Rect {
    Rect { x, y, w, h }
}

fn anchor(element: &str, text: &str, bounds: Rect) -> Anchor {
    Anchor { session: session("s-bold-finch"), page: page(), element: element.to_owned(), text: text.to_owned(), bounds }
}

fn thread(thread: &str, element: &str) -> Thread {
    Thread {
        id: id(thread),
        session: session("s-bold-finch"),
        page: page(),
        element: element.to_owned(),
        quote: "Refund webhook".to_owned(),
        body: "Why two retries?".to_owned(),
        replies: Vec::new(),
        resolved: false,
        mark: None,
    }
}

fn draft(id: u64, to: &str, body: &str) -> Draft {
    Draft { id, to: session(to), page: page(), element: "#plan".to_owned(), quote: "the plan".to_owned(), body: body.to_owned(), mark: None }
}

fn answer(ask: &str, asker: &str) -> Answer {
    Answer { ask: ask.parse::<AskId>().unwrap(), from: Asker::Session(session(asker)), values: vec!["Ship it".to_owned()] }
}

/// The daemon's comment calls: every letter is recorded as it would arrive; a recipient named in
/// `refuses` is refused.
#[derive(Default)]
struct Daemon {
    arrived: RefCell<Vec<Letter>>,
    refuses: Vec<SessionId>,
}

impl Outbox for Daemon {
    fn deliver<'a>(&'a self, letter: &'a Letter) -> Call<'a, ()> {
        let to = match letter {
            Letter::Answers { to: Asker::Session(to), .. } | Letter::Comments { to, .. } => Some(to.clone()),
            Letter::Answers { .. } => None,
        };
        Box::pin(async move {
            if let Some(to) = to.filter(|to| self.refuses.contains(to)) {
                return Err(format!("{to} could not be reached"));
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

// traces: A18 keep "Send delivers every draft on the board at once: answers to the asker first, then comments"
#[test]
fn send_delivers_every_draft_on_the_board_at_once_answers_to_the_asker_first_then_comments() {
    let daemon = Daemon::default();
    let answers = vec![answer("a-1", "s-quiet-heron"), answer("a-2", "s-bold-finch"), answer("a-3", "s-quiet-heron")];
    let drafts = vec![draft(1, "s-bold-finch", "too wide"), draft(2, "s-calm-otter", "typo"), draft(3, "s-bold-finch", "and here")];

    let kept = block_on(send(&daemon, answers, drafts));

    assert_eq!(kept, Kept::default(), "nothing is kept when every recipient takes its letter");
    let arrived = daemon.arrived.borrow();
    let to: Vec<String> = arrived
        .iter()
        .map(|letter| match letter {
            Letter::Answers { to: Asker::Session(to), answers } => format!("answers {to} {}", answers.len()),
            Letter::Answers { .. } => "answers to a code Tendy".to_owned(),
            Letter::Comments { to, comments } => format!("comments {to} {}", comments.len()),
        })
        .collect();
    assert_eq!(to, ["answers s-quiet-heron 2", "answers s-bold-finch 1", "comments s-bold-finch 2", "comments s-calm-otter 1"]);
}

// traces: A18 keep "a failing recipient keeps its drafts"
#[test]
fn a_failing_recipient_keeps_its_drafts_while_the_others_get_theirs() {
    let daemon = Daemon { refuses: vec![session("s-calm-otter")], ..Daemon::default() };

    let kept = block_on(send(&daemon, vec![answer("a-1", "s-quiet-heron")], vec![draft(1, "s-calm-otter", "typo"), draft(2, "s-bold-finch", "too wide")]));

    assert_eq!(kept.drafts, vec![draft(1, "s-calm-otter", "typo")]);
    assert!(kept.answers.is_empty());
    assert_eq!(kept.refused, ["s-calm-otter could not be reached"]);
    assert_eq!(daemon.arrived.borrow().len(), 2, "the asker and the other recipient got theirs");
}

#[test]
fn a_recipient_whose_answers_were_refused_keeps_its_comments_too_so_it_never_reads_them_first() {
    let daemon = Daemon { refuses: vec![session("s-bold-finch")], ..Daemon::default() };

    let kept = block_on(send(&daemon, vec![answer("a-2", "s-bold-finch")], vec![draft(1, "s-bold-finch", "too wide")]));

    assert_eq!(kept.answers, vec![answer("a-2", "s-bold-finch")]);
    assert_eq!(kept.drafts, vec![draft(1, "s-bold-finch", "too wide")]);
    assert_eq!(kept.refused.len(), 1, "one refusal, the answers'; the comments only waited");
    assert!(daemon.arrived.borrow().is_empty());
}

#[test]
fn drafts_kept_by_a_send_come_back_to_the_board_with_why() {
    let mut commenting = Commenting::default();
    commenting.apply(Change::Started { on: anchor("#plan", "the plan", rect(0.0, 0.0, 100.0, 20.0)), mark: None });
    commenting.apply(Change::Sending);
    assert!(commenting.drafts.is_empty(), "the drafts are on their way");

    commenting.apply(Change::Sent(Kept {
        answers: Vec::new(),
        drafts: vec![draft(1, "s-bold-finch", "")],
        refused: vec!["s-bold-finch could not be reached".to_owned()],
    }));

    assert_eq!(commenting.drafts.len(), 1);
    assert_eq!(commenting.refused, ["s-bold-finch could not be reached"]);
}

#[test]
fn a_pin_with_room_sits_where_it_asked() {
    let placed = place(&[Pin { thread: "c-1".to_owned(), at: Point { x: 200.0, y: 10.0 } }], &[rect(0.0, 0.0, 196.0, 30.0)]);

    assert_eq!(placed[0].at, Point { x: 200.0, y: 10.0 });
}

#[test]
fn pins_never_cover_each_other_or_what_they_point_at() {
    let element = rect(0.0, 0.0, 200.0, 40.0);
    let mark = rect(150.0, 0.0, 120.0, 60.0);
    let wants = Point { x: 204.0, y: 0.0 };
    let pins: Vec<Pin> = ["c-1", "c-2", "c-3"].iter().map(|id| Pin { thread: (*id).to_owned(), at: wants }).collect();

    let placed = place(&pins, &[element, mark]);

    let squares: Vec<Rect> = placed.iter().map(|pin| rect(pin.at.x, pin.at.y, PIN, PIN)).collect();
    for (at, square) in squares.iter().enumerate() {
        assert!(!overlaps(square, &element) && !overlaps(square, &mark), "pin {at} covers what it points at: {square:?}");
        for other in &squares[at + 1..] {
            assert!(!overlaps(square, other), "{square:?} covers {other:?}");
        }
    }
}

fn stroke(points: &[(f32, f32)]) -> Vec<Point> {
    points.iter().map(|(x, y)| Point { x: *x, y: *y }).collect()
}

#[test]
fn a_stroke_that_closes_on_itself_rings_what_it_circles() {
    let around: Vec<(f32, f32)> =
        (0..=24).map(|step| (step as f32 / 24.0 * std::f32::consts::TAU).sin_cos()).map(|(s, c)| (100.0 + 60.0 * c, 50.0 + 30.0 * s)).collect();

    let Mark::Ring(ring) = recognize(&stroke(&around)) else { panic!("a closed stroke is a ring") };

    let middle = centre(&ring);
    assert!((middle.x - 100.0).abs() < 2.0 && (middle.y - 50.0).abs() < 2.0, "{ring:?}");
}

#[test]
fn a_straight_stroke_is_a_line_under_what_it_marks() {
    let mark = recognize(&stroke(&[(10.0, 40.0), (40.0, 41.0), (70.0, 40.0), (100.0, 41.0)]));

    assert_eq!(mark, Mark::Line { from: Point { x: 10.0, y: 40.0 }, to: Point { x: 100.0, y: 41.0 } });
}

#[test]
fn a_stroke_with_a_head_is_an_arrow_to_its_tip() {
    let shaft = [(0.0, 0.0), (20.0, 0.0), (40.0, 0.0), (60.0, 0.0), (80.0, 0.0), (100.0, 0.0)];
    let wings = [(85.0, -12.0), (100.0, 0.0), (85.0, 12.0)];

    let mark = recognize(&stroke(&[&shaft[..], &wings[..]].concat()));

    assert_eq!(mark, Mark::Arrow { from: Point { x: 0.0, y: 0.0 }, to: Point { x: 100.0, y: 0.0 } });
}

#[test]
fn a_scribble_stays_the_path_drawn() {
    let points = stroke(&[(0.0, 0.0), (30.0, 30.0), (0.0, 60.0), (60.0, 60.0), (90.0, 0.0)]);

    assert_eq!(recognize(&points), Mark::Path(points));
}

#[test]
fn resolving_a_thread_takes_it_and_its_mark_off_the_page_at_once_and_a_refusal_brings_it_back_with_why() {
    let threads = vec![thread("c-1", "#plan")];
    let mut commenting = Commenting::default();

    commenting.apply(Change::Resolving(id("c-1")));
    assert!(commenting.open(&threads).is_empty());

    commenting.apply(Change::ResolveRefused { thread: id("c-1"), why: "The daemon is not reachable".to_owned() });
    assert_eq!(commenting.open(&threads).len(), 1);
    assert_eq!(commenting.refused, ["The daemon is not reachable"]);
}

#[test]
fn a_thread_reopened_after_its_resolve_landed_shows_again() {
    let mut commenting = Commenting::default();
    commenting.apply(Change::Resolving(id("c-1")));
    commenting.apply(Change::Read(vec![Thread { resolved: true, ..thread("c-1", "#plan") }]));

    assert_eq!(commenting.open(&[thread("c-1", "#plan")]).len(), 1);
}

#[test]
fn a_reply_shows_at_once_until_the_daemon_holds_it_and_a_refused_one_is_taken_back() {
    let threads = vec![thread("c-1", "#plan")];
    let reply = Reply { from: Hand::Person, body: "Because the queue drops".to_owned() };
    let mut commenting = Commenting::default();

    commenting.apply(Change::Replying { thread: id("c-1"), body: reply.body.clone() });
    assert_eq!(commenting.open(&threads)[0].replies, vec![reply.clone()]);
    let landed = vec![Thread { replies: vec![reply.clone()], ..thread("c-1", "#plan") }];
    commenting.apply(Change::Read(landed.clone()));
    assert_eq!(commenting.open(&landed)[0].replies, vec![reply.clone()], "shown once, from the daemon");

    commenting.apply(Change::Replying { thread: id("c-1"), body: "and twice".to_owned() });
    commenting.apply(Change::ReplyRefused { thread: id("c-1"), body: "and twice".to_owned(), why: "refused".to_owned() });
    assert_eq!(commenting.open(&landed)[0].replies, vec![reply]);
}

#[test]
fn every_draft_on_the_board_waits_for_one_send_whichever_page_it_is_on() {
    let mut board = Commenting::default();
    board.apply(Change::Started { on: anchor("#plan", "the plan", rect(0.0, 0.0, 100.0, 20.0)), mark: None });
    let other = Anchor { page: "summary".parse().unwrap(), ..anchor("#total", "the total", rect(0.0, 0.0, 100.0, 20.0)) };
    board.apply(Change::Started { on: other, mark: None });
    let region: RegionId = "chat".parse().unwrap();

    let shown = render_in(
        Comments,
        CommentsProps { region, anchors: vec![anchor("#plan", "the plan", rect(0.0, 0.0, 100.0, 20.0))] },
        Data::fixture(),
        BoardPath::home(),
        |dom| {
            let board = dom.in_scope(ScopeId::ROOT, || Signal::new(board));
            dom.provide_root_context(board);
            dom.provide_root_context(Rc::new(Daemon::default()) as Rc<dyn Outbox>);
        },
    );

    assert_eq!(shown.with("data-draft").len(), 1, "this page lists its own draft");
    assert_eq!(shown.with("data-send")[0].words(), "➤ Send 2", "the board's one Send carries both");
}

fn layer(anchors: Vec<Anchor>, threads: Vec<Thread>) -> El {
    let region: RegionId = "chat".parse().unwrap();
    render_in(Comments, CommentsProps { region, anchors }, Data { threads, ..Data::fixture() }, BoardPath::home(), |_| {})
}

#[test]
fn the_threads_shown_are_the_ones_the_app_data_holds_for_this_sessions_page() {
    let cause = Anchor { session: session("s-quiet-heron"), ..anchor("#cause", "The sandbox timed out", rect(16.0, 40.0, 300.0, 24.0)) };
    let region: RegionId = "chat".parse().unwrap();

    let shown = render_in(Comments, CommentsProps { region, anchors: vec![cause] }, Data::fixture(), BoardPath::home(), |_| {});

    let listed = shown.with("data-thread");
    assert_eq!(listed.len(), 1, "the fixture's open thread; its resolved one shows no entry");
    assert!(listed[0].words().contains("Has it answered since?"), "{}", listed[0].words());
    assert_eq!(shown.with("data-reply")[0].words(), "quiet-heron: Not yet; I try it again every ten minutes.");
    assert_eq!(shown.with("data-mark").len(), 1, "the open thread's arrow, not the resolved one's ring");
}

#[test]
fn a_thread_on_another_sessions_page_of_the_same_id_has_no_pin_and_no_entry_here() {
    let theirs = Thread { session: session("s-calm-otter"), ..thread("c-1", "#plan") };

    let shown = layer(vec![anchor("#plan", "Refund webhook", rect(16.0, 40.0, 300.0, 24.0))], vec![theirs]);

    assert!(shown.with("data-pin").is_empty());
    assert!(shown.with("data-thread").is_empty(), "the thread is on s-calm-otter's page, not on s-bold-finch's");
}

#[test]
fn each_open_thread_on_a_measured_element_has_a_numbered_pin_beside_it_and_a_place_in_the_list() {
    let shown = layer(vec![anchor("#plan", "Refund webhook", rect(16.0, 40.0, 300.0, 24.0))], vec![thread("c-1", "#plan")]);

    let pins = shown.with("data-pin");
    assert_eq!(pins.len(), 1);
    assert_eq!(pins[0].text, "1");
    assert!(pins[0].attr("style").unwrap().contains("left: 320px"), "beside the element, not over it");
    let listed = shown.with("data-thread");
    assert_eq!(listed[0].words(), "1 · on “Refund webhook” Why two retries?");
}

#[test]
fn a_resolved_thread_shows_no_pin_no_mark_and_no_entry() {
    let resolved =
        Thread { resolved: true, mark: Some(Mark::Line { from: Point { x: 0.0, y: 0.0 }, to: Point { x: 80.0, y: 0.0 } }), ..thread("c-1", "#plan") };

    let shown = layer(vec![anchor("#plan", "Refund webhook", rect(16.0, 40.0, 300.0, 24.0))], vec![resolved]);

    assert!(shown.with("data-pin").is_empty());
    assert!(shown.with("data-mark").is_empty());
    assert!(shown.with("data-thread").is_empty());
}

#[test]
fn a_mark_is_drawn_where_its_element_is_now() {
    let marked = Thread { mark: Some(Mark::Line { from: Point { x: 0.0, y: 30.0 }, to: Point { x: 80.0, y: 30.0 } }), ..thread("c-1", "#plan") };

    let shown = layer(vec![anchor("#plan", "Refund webhook", rect(16.0, 40.0, 300.0, 24.0))], vec![marked]);

    let line = shown.with("data-mark")[0];
    assert_eq!((line.attr("x1"), line.attr("y1"), line.attr("x2")), (Some("16"), Some("70"), Some("96")));
}

// traces: A18 not "Shape anchors"
#[test]
fn a_thread_whose_element_the_page_no_longer_shows_has_no_pin_and_says_so_in_the_list() {
    let shown = layer(vec![anchor("#plan", "Refund webhook", rect(16.0, 40.0, 300.0, 24.0))], vec![thread("c-2", "#gone")]);

    assert!(shown.with("data-pin").is_empty(), "a comment is only ever on an element, never left at a place on the page");
    assert_eq!(shown.with("data-thread")[0].attr("data-gone"), Some("true"));
    assert!(shown.with("data-thread")[0].words().contains("which the page no longer shows"));
}

// traces: A18 not "the other 10 drawing tools"
#[test]
fn commenting_offers_one_pen_and_no_drawing_tools() {
    let shown = layer(vec![anchor("#plan", "Refund webhook", rect(16.0, 40.0, 300.0, 24.0))], Vec::new());

    assert!(shown.with("data-tool").is_empty());
    let modes: Vec<&El> = shown.tagged("button").into_iter().filter(|button| button.attr("aria-pressed").is_some()).collect();
    assert_eq!(modes.len(), 1, "one mode: commenting, where a stroke is read as its mark");
    assert_eq!(modes[0].words(), "✎ Comment");
}

fn page_entry(session: &str, page: &str) -> El {
    let view = View::Page(tend_wire::next::Page { session: session.parse().unwrap(), page: page.parse().unwrap() });
    render_in(Show, ShowProps { view }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context("chat".parse::<RegionId>().unwrap()))
}

#[test]
fn an_html_page_in_a_board_region_carries_its_comments_and_a_markdown_page_none() {
    let html = page_entry("s-quiet-heron", "report");
    let markdown = page_entry("s-calm-otter", "refund-timing");

    assert_eq!(html.with("data-comments")[0].attr("data-comments"), Some("chat"));
    assert_eq!(html.with("data-page-of")[0].attr("data-page-of"), Some("s-quiet-heron"), "the app measures the frame of this session's page");
    assert!(markdown.with("data-comments").is_empty());
}

#[test]
fn without_the_daemon_a_thread_offers_no_reply_or_resolve() {
    let shown = layer(vec![anchor("#plan", "Refund webhook", rect(16.0, 40.0, 300.0, 24.0))], vec![thread("c-1", "#plan")]);

    assert!(shown.with("data-resolve").is_empty());
    assert!(shown.with("data-send").is_empty());
}

#[test]
fn with_the_daemon_each_thread_can_be_replied_to_and_resolved() {
    let region: RegionId = "chat".parse().unwrap();
    let anchors = vec![anchor("#plan", "Refund webhook", rect(16.0, 40.0, 300.0, 24.0))];
    let data = Data { threads: vec![thread("c-1", "#plan")], ..Data::fixture() };
    let shown = render_in(Comments, CommentsProps { region, anchors }, data, BoardPath::home(), |dom| {
        dom.provide_root_context(Rc::new(Daemon::default()) as Rc<dyn Outbox>);
    });

    assert_eq!(shown.with("data-resolve")[0].words(), "✓ Resolve");
    assert_eq!(shown.tagged("textarea")[0].attr("aria-label"), Some("Reply to comment 1"));
}
