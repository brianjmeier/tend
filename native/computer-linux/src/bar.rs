//! Shows who uses this desktop, over every window and workspace, until its input closes.

use std::cell::{Cell, RefCell};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicU8, AtomicU32, Ordering};
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};

use gtk::prelude::*;
use gtk::{cairo, gdk, glib};
use serde::Deserialize;
use x11rb::connection::Connection as _;
use x11rb::protocol::shape::{ConnectionExt as _, SK, SO};
use x11rb::protocol::xproto::{ClipOrdering, ConnectionExt as _, ImageFormat};

use crate::Spot;
use crate::acting::Actor;
use crate::answers::{Answers, Question};
use crate::frames::Frame;
use crate::hand::{self, Did};
use crate::pointer;
use crate::windows::Desk;

const EDGE: i32 = 5;
const GAP: i32 = 10;
/// How wide each line is, whatever its words, so that the bar never moves and a hand on its way to a button finds it. Beside the longest
/// button this leaves the words about what they get on the Mac.
const LINE: i32 = 640;
/// A bar the person cannot see for this long ends every use of the computer.
const UNSEEN_FOR: Duration = Duration::from_secs(1);
/// Mutter goes on painting a popup over a bar that was raised over it, until the bar goes and comes back.
const REMAPS_AFTER: u8 = 3;

// The dark theme's paper, ink, accent, accent-foreground and leaf in apps/app/src/design-system.css.
const STYLE: &str = "
.pill { background-color: rgba(16, 25, 21, 0.96); border: 1px solid rgba(237, 246, 239, 0.18); border-radius: 14px; padding: 7px 7px 7px 14px; }
.pill label { color: rgb(237, 246, 239); font-size: 13px; }
.dot { background-color: rgb(191, 212, 116); border-radius: 4px; }
.front .dot, .edge { background-color: rgb(135, 223, 185); }
.pill button { background-image: none; background-color: rgba(237, 246, 239, 0.16); border: none; box-shadow: none; text-shadow: none; border-radius: 9px; padding: 4px 12px; min-height: 20px; }
.pill button label { font-weight: 600; }
.pill .front button { background-color: rgb(135, 223, 185); }
.pill .front button label { color: rgb(12, 45, 32); }
.front label { font-weight: 600; }
";

/// One Tendy that uses this desktop now, as the bar shows it.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Row {
    pub tendy: String,
    pub words: String,
    pub press: String,
    pub front: bool,
    pub face: String,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Deed {
    Click,
    Type,
    Go,
}

/// What the Tendy that has this desktop does now, and where.
#[derive(Clone, Debug, Deserialize, PartialEq)]
pub struct Act {
    pub does: Deed,
    pub at: Option<Spot>,
}

#[derive(Debug, Default, Deserialize)]
struct Sent {
    rows: Option<Vec<Row>>,
    act: Option<Act>,
}

/// A window the window manager never sees, so no workspace, full screen or window rule hides it.
fn over_all() -> gtk::Window {
    let window = gtk::Window::new(gtk::WindowType::Popup);
    window.set_title("tend-computer");
    window.set_app_paintable(true);
    window.set_accept_focus(false);
    // The driver takes any other window like these for an open menu.
    window.set_type_hint(gdk::WindowTypeHint::Notification);
    window.set_visual(GtkWindowExt::screen(&window).and_then(|screen| screen.rgba_visual()).as_ref());
    // GTK waits for the window manager after each frame. It answers only for windows it manages, so this one would stop drawing.
    window.realize();
    if let Some(own) = window.window().and_downcast::<gdkx11::X11Window>() {
        own.set_frame_sync_enabled(false);
    }
    window
}

/// Where on the screen the bar's mark is. None while no Tendy is on it.
static MARK_AT: Mutex<Option<(i16, i16)>> = Mutex::new(None);
/// Which of two shades the mark has. Another one on the screen says that the desktop painted since.
static SHADE: AtomicU8 = AtomicU8::new(0);
const MARK_X: i32 = 6;

fn shade() -> [u8; 3] {
    // Next to STYLE's paper, so nobody notices it.
    let more = 4 * SHADE.load(Ordering::SeqCst);
    [16 + more, 25 + more, 21 + more]
}

fn mark(cairo: &cairo::Context, height: i32) {
    let [red, green, blue] = shade().map(|part| f64::from(part) / 255.0);
    cairo.set_source_rgb(red, green, blue);
    cairo.rectangle(f64::from(MARK_X), f64::from(height / 2), 1.0, 1.0);
    let _ = cairo.fill();
}

/// Whether the person can see the bar now, read from the screen itself. A window can be there without being painted, or lie under a locked screen.
fn is_seen(desk: &Desk) -> bool {
    let Some((x, y)) = *MARK_AT.lock().unwrap_or_else(PoisonError::into_inner) else { return false };
    let read = || desk.x.get_image(ImageFormat::Z_PIXMAP, desk.root, x, y, 1, 1, !0).ok()?.reply().ok();
    // A screen of more or fewer colours cannot be read this way.
    read().is_some_and(|image| !matches!(image.depth, 24 | 32) || matches!(image.data[..], [blue, green, red, ..] if [red, green, blue] == shade()))
}

/// Lets every pointer through the window.
pub fn let_through(window: &gtk::Window) {
    window.input_shape_combine_region(Some(&cairo::Region::create()));
}

/// The bar's own window, or 0 while no Tendy is on it.
static WINDOW: AtomicU32 = AtomicU32::new(0);

/// Does something while the bar lets every press through, as a Tendy's own can be for what lies under it. At any other time what the
/// person presses on the bar stays there, also with a finger, which gives no sign before it presses.
pub fn aside<T>(desk: &Desk, what: impl FnOnce() -> T) -> T {
    let window = WINDOW.load(Ordering::SeqCst);
    if window == 0 {
        return what();
    }
    let sent = desk.x.shape_rectangles(SO::SET, SK::INPUT, ClipOrdering::UNSORTED, window, 0, 0, &[]).map(|sent| sent.ignore_error());
    let done = what();
    let taken = desk.x.shape_mask(SO::SET, SK::INPUT, window, 0, 0, x11rb::NONE).map(|sent| sent.ignore_error());
    // An error here means that the X server is gone, and the bar with it.
    let _ = (sent, taken, desk.x.flush());
    done
}

/// The presses that count, each once, by whichever way it is heard first.
#[derive(Default)]
struct Presses(Option<u32>);

impl Presses {
    fn is_new(&mut self, time: u32) -> bool {
        self.0.replace(time) != Some(time)
    }
}

struct Bar {
    faces: PathBuf,
    rows: Vec<Row>,
    /// The button of each row.
    buttons: Vec<(String, gtk::Button)>,
    presses: Presses,
    pill: gtk::Window,
    edges: Vec<gtk::Window>,
    actor: Option<Actor>,
    is_raising: bool,
    /// How many rounds the bar was on top and yet not seen.
    unseen: u8,
}

type Shared = Rc<RefCell<Bar>>;

fn tell(line: &str) {
    let mut out = std::io::stdout().lock();
    if writeln!(out, "{line}").and_then(|()| out.flush()).is_err() {
        std::process::exit(0);
    }
}

/// The person pressed that row's button.
fn pressed(bar: &Shared, tendy: &str, time: u32) {
    let is_new = bar.borrow_mut().presses.is_new(time);
    if is_new {
        stop(bar, tendy);
    }
}

fn stop(bar: &Shared, tendy: &str) {
    pointer::stopped();
    tell(&serde_json::json!({ "kind": "stop", "tendy": tendy }).to_string());
    let left = bar.borrow().rows.iter().filter(|row| row.tendy != tendy).cloned().collect();
    show(bar, left);
}

fn drawn(bar: &Shared, rows: &[Row]) -> (gtk::Box, Vec<(String, gtk::Button)>) {
    let mut buttons = Vec::new();
    let pill = gtk::Box::new(gtk::Orientation::Vertical, 6);
    pill.style_context().add_class("pill");
    for row in rows {
        let line = gtk::Box::new(gtk::Orientation::Horizontal, 10);
        line.set_size_request(LINE, -1);
        if row.front {
            line.style_context().add_class("front");
        }
        let dot = gtk::Box::new(gtk::Orientation::Horizontal, 0);
        dot.set_size_request(8, 8);
        dot.set_valign(gtk::Align::Center);
        dot.style_context().add_class("dot");
        let words = gtk::Label::new(Some(&row.words));
        words.set_ellipsize(gtk::pango::EllipsizeMode::End);
        // They ask for next to nothing and get all that the button leaves.
        words.set_max_width_chars(1);
        words.set_xalign(0.0);
        let press = gtk::Button::with_label(&if row.front { format!("{}  esc", row.press) } else { row.press.clone() });
        if let Some(named) = press.accessible() {
            named.set_name(&row.press);
        }
        press.set_can_focus(false);
        let (kept, tendy) = (Rc::downgrade(bar), row.tendy.clone());
        // The row may be a new one under a button that was pressed on another.
        let began = Rc::new(Cell::new(None));
        let begins = Rc::clone(&began);
        press.connect_button_press_event(move |_, event| {
            begins.set(Some(event.time()));
            glib::Propagation::Proceed
        });
        // "clicked" also comes from a program that asks the accessibility tree, so only a real press counts. A press by the
        // person's mouse is heard sooner, and even while a menu of an app holds the mouse, as `Did::Pressed`.
        press.connect_button_release_event(move |press, event| {
            let (x, y) = event.position();
            let is_on_it = x >= 0.0 && y >= 0.0 && x < press.allocated_width().into() && y < press.allocated_height().into();
            if let (Some(bar), Some(time)) = (kept.upgrade().filter(|_| is_on_it && event.button() == 1), began.take()) {
                let is_front = bar.borrow().rows.iter().any(|row| row.front);
                if !is_front || is_by_hand(event) {
                    pressed(&bar, &tendy, time);
                }
            }
            glib::Propagation::Proceed
        });
        line.pack_start(&dot, false, false, 0);
        line.pack_start(&words, true, true, 0);
        line.pack_end(&press, false, false, 0);
        pill.pack_start(&line, false, false, 0);
        buttons.push((row.tendy.clone(), press));
    }
    (pill, buttons)
}

/// Whose button is at a place on the screen, when nothing lies over it.
fn button_at(bar: &Bar, at: (i32, i32)) -> Option<String> {
    let (left, top) = bar.pill.position();
    let is_there = |button: &gtk::Button| {
        let (x, y) = button.translate_coordinates(&bar.pill, 0, 0)?;
        Some(Frame { x: left + x, y: top + y, w: button.allocated_width(), h: button.allocated_height() }.holds(at))
    };
    let (tendy, _) = bar.buttons.iter().find(|(_, button)| is_there(button) == Some(true))?;
    let id = |window: &gtk::Window| window.window().and_downcast::<gdkx11::X11Window>().map(|own| own.xid() as u32);
    let clear: Vec<u32> = bar.edges.iter().chain(bar.actor.iter().map(|actor| &actor.window)).filter_map(id).collect();
    (Desk::open().ok()?.top_at(at, &clear) == id(&bar.pill)).then(|| tendy.clone())
}

/// While a Tendy has the pointer, only a press from the person's own device counts.
fn is_by_hand(event: &gdk::Event) -> bool {
    event.source_device().and_then(|device| device.name()).is_some_and(|name| !name.contains("XTEST") && !name.starts_with("CUA"))
}

fn show(bar: &Shared, next: Vec<Row>) {
    if bar.borrow().rows == next {
        return;
    }
    let front = next.iter().find(|row| row.front).cloned();
    let (content, buttons) = drawn(bar, &next);
    let mut held = bar.borrow_mut();
    (held.rows, held.buttons) = (next, buttons);
    let mut mark_at = None;
    if held.rows.is_empty() {
        held.pill.hide();
    } else {
        let pill = held.pill.clone();
        if let Some(old) = pill.child() {
            pill.remove(&old);
        }
        pill.add(&content);
        content.show_all();
        let (_, size) = content.preferred_size();
        pill.resize(size.width, size.height);
        let area = gdk::Display::default().and_then(|display| display.primary_monitor().or_else(|| display.monitor(0))).map(|monitor| monitor.workarea());
        let place = area.map(|area| (area.x() + (area.width() - size.width) / 2, area.y() + GAP));
        pill.show();
        // Otherwise the new buttons have no place until the next frame, and a press until then would find none.
        pill.check_resize();
        // A window that was hidden comes back where it was, so it is moved once it is there.
        if let Some((x, y)) = place {
            pill.move_(x, y);
            mark_at = i16::try_from(x + MARK_X).ok().zip(i16::try_from(y + size.height / 2).ok());
        }
    }
    let window = held.pill.window().filter(|_| !held.rows.is_empty()).and_downcast::<gdkx11::X11Window>();
    WINDOW.store(window.map_or(0, |own| own.xid() as u32), Ordering::SeqCst);
    *MARK_AT.lock().unwrap_or_else(PoisonError::into_inner) = mark_at;
    if front.is_none() {
        for edge in held.edges.drain(..) {
            unsafe { edge.destroy() };
        }
    } else if held.edges.is_empty() {
        held.edges = edged();
    }
    match front {
        Some(row) if held.actor.as_ref().is_none_or(|actor| actor.face != row.face) => {
            let window = over_all();
            held.actor = Actor::new(&row.face, &held.faces, window);
        }
        None => held.actor = None,
        _ => {}
    }
    // The Tendy flies behind the bar, never over its words.
    if let Some(window) = held.pill.window() {
        window.raise();
    }
}

/// Four thin windows around each screen, so none covers what the person does.
fn edged() -> Vec<gtk::Window> {
    let Some(display) = gdk::Display::default() else { return Vec::new() };
    let screens = (0..display.n_monitors()).filter_map(|number| display.monitor(number)).map(|monitor| monitor.geometry());
    screens
        .flat_map(|at| {
            let (x, y, w, h) = (at.x(), at.y(), at.width(), at.height());
            [(x, y, w, EDGE), (x, y + h - EDGE, w, EDGE), (x, y, EDGE, h), (x + w - EDGE, y, EDGE, h)]
        })
        .map(|(x, y, w, h)| {
            let window = over_all();
            let line = gtk::Box::new(gtk::Orientation::Horizontal, 0);
            line.style_context().add_class("edge");
            window.add(&line);
            window.set_default_size(w, h);
            window.move_(x, y);
            window.show_all();
            let_through(&window);
            window
        })
        .collect()
}

fn happened(bar: &Shared, did: Did) {
    let front: Vec<String> = bar.borrow().rows.iter().filter(|row| row.front).map(|row| row.tendy.clone()).collect();
    match did {
        Did::Restacked => raise_soon(bar),
        Did::Pressed { at, time } => {
            let on = button_at(&bar.borrow(), at);
            if let Some(tendy) = on {
                pressed(bar, &tendy, time);
            }
        }
        _ if front.is_empty() => {}
        Did::ProgramMoved(x, y) => {
            if let Some(actor) = &bar.borrow().actor {
                actor.follow(Spot { x: x.into(), y: y.into() });
            }
        }
        // Whatever they type is theirs, and would mix with what the Tendy types.
        Did::Key => front.iter().for_each(|tendy| stop(bar, tendy)),
    }
}

/// Another window that comes up may cover these, so they are raised again, a few times a second at most, until the person sees the bar.
fn raise_soon(bar: &Shared) {
    if std::mem::replace(&mut bar.borrow_mut().is_raising, true) {
        return;
    }
    let kept = Rc::downgrade(bar);
    glib::timeout_add_local_once(Duration::from_millis(60), move || {
        let Some(bar) = kept.upgrade() else { return };
        bar.borrow_mut().is_raising = false;
        let is_up = {
            let held = bar.borrow();
            let ours: Vec<gdk::Window> = held
                .edges
                .iter()
                .chain(held.actor.iter().map(|actor| &actor.window))
                .chain([&held.pill])
                .filter(|window| window.is_visible())
                .filter_map(|window| window.window())
                .collect();
            if held.rows.is_empty() { Some(true) } else { Desk::open().ok().and_then(|desk| is_up(&desk, &ours)) }
        };
        let mut held = bar.borrow_mut();
        held.unseen = if is_up == Some(false) { held.unseen + 1 } else { 0 };
        if held.unseen >= REMAPS_AFTER {
            held.unseen = 0;
            held.pill.hide();
            held.pill.show();
        }
        drop(held);
        if is_up != Some(true) {
            raise_soon(&bar);
        }
    });
}

/// Whether the person sees the bar, which is the last of these. None when they had to be raised first.
fn is_up(desk: &Desk, ours: &[gdk::Window]) -> Option<bool> {
    let ids: Vec<u32> = ours.iter().filter_map(|window| window.downcast_ref::<gdkx11::X11Window>()).map(|window| window.xid() as u32).collect();
    let children = desk.x.query_tree(desk.root).ok()?.reply().ok()?.children;
    let top: Vec<u32> = children.into_iter().rev().filter(|id| desk.is_shown(*id)).take(ids.len()).collect();
    if top.first() == ids.last() && top.iter().all(|id| ids.contains(id)) {
        return Some(is_seen(desk));
    }
    ours.iter().for_each(gdk::Window::raise);
    None
}

fn styled() -> Result<(), String> {
    let style = gtk::CssProvider::new();
    style.load_from_data(STYLE.as_bytes()).map_err(|error| error.to_string())?;
    if let Some(screen) = gdk::Screen::default() {
        gtk::StyleContext::add_provider_for_screen(&screen, &style, gtk::STYLE_PROVIDER_PRIORITY_APPLICATION);
    }
    Ok(())
}

/// The bar with no Tendy on it yet.
fn barred(faces: PathBuf) -> Shared {
    let pill = over_all();
    pill.connect_local("draw", true, |given| {
        if let [window, cairo, ..] = given
            && let (Ok(window), Ok(cairo)) = (window.get::<gtk::Window>(), cairo.get::<cairo::Context>())
        {
            mark(&cairo, window.allocated_height());
        }
        Some(false.to_value())
    });
    Rc::new(RefCell::new(Bar { faces, rows: Vec::new(), buttons: Vec::new(), presses: Presses::default(), pill, edges: Vec::new(), actor: None, is_raising: false, unseen: 0 }))
}

/// What became of the bar that an answer waits for.
#[derive(Debug, PartialEq)]
enum Sight {
    Seen,
    /// No Tendy is on it any more, as after a Stop.
    TakenDown,
    Never,
}

fn waits_for(is_seen: impl Fn() -> bool, is_up: impl Fn() -> bool, waits: impl Fn() -> bool) -> Sight {
    while !is_seen() {
        if !is_up() {
            return Sight::TakenDown;
        }
        if !waits() {
            return Sight::Never;
        }
    }
    Sight::Seen
}

/// What reaches the thread that draws.
enum Line {
    Sent(Sent),
    /// Answered once everything sent before it is drawn.
    Drawn(std::sync::mpsc::Sender<()>),
    Paint,
}

pub fn run(folder: &Path) -> Result<(), String> {
    if let Some(why) = crate::desktop::refusal() {
        return Err(why);
    }
    // On a screen with large pixels GTK would count in others than the X server does.
    // SAFETY: no other thread runs yet.
    unsafe { std::env::set_var("GDK_SCALE", "1") };
    gdk::set_allowed_backends("x11");
    gtk::init().map_err(|error| error.to_string())?;
    styled()?;
    let bar = barred(folder.with_file_name("share").join("tend/faces"));

    let mut answers = Answers::open(folder).ok_or("The X server of this desktop did not answer.")?;
    let session = crate::desktop::session(answers.desk().manager());
    let (say, heard) = std::sync::mpsc::channel::<Line>();
    let (notice, noticed) = std::sync::mpsc::channel::<Did>();
    // One question can wait for another, and a Stop meanwhile ends both, so each is told apart from it as it comes.
    let (comes, lines) = std::sync::mpsc::channel::<(u32, String)>();
    std::thread::spawn(move || {
        let read = std::io::stdin().lock().lines().map_while(Result::ok);
        read.map(|line| (pointer::stops(), line)).all(|line| comes.send(line).is_ok());
    });
    std::thread::spawn(move || {
        let sends = |line: Line| {
            let _ = say.send(line);
            glib::MainContext::default().wakeup();
        };
        for (came_at, line) in lines {
            pointer::begins(came_at);
            if let Ok(question) = serde_json::from_str::<Question>(&line) {
                // An answer means that the rows sent before it are drawn. It is worked out here, so an app that hangs never holds Stop.
                let (drawn, waits) = std::sync::mpsc::channel();
                sends(Line::Drawn(drawn));
                let _ = waits.recv();
                let seen = |desk: &Desk| {
                    let until = Instant::now() + UNSEEN_FOR;
                    let waits = || {
                        sends(Line::Paint);
                        std::thread::sleep(Duration::from_millis(5));
                        Instant::now() <= until
                    };
                    let sight = waits_for(|| is_seen(desk), || WINDOW.load(Ordering::SeqCst) != 0, waits);
                    if sight == Sight::Never {
                        eprintln!("The bar was not on the screen.");
                        std::process::exit(1);
                    }
                    sight == Sight::Seen
                };
                if !seen(answers.desk()) {
                    tell(&question.unanswered());
                    continue;
                }
                let painted = |desk: &Desk| {
                    SHADE.fetch_xor(1, Ordering::SeqCst);
                    // When it was taken down meanwhile, the person pressed Stop, which every action asks for itself.
                    seen(desk);
                };
                tell(&answers.line(&question, &painted));
            } else if let Ok(sent) = serde_json::from_str::<Sent>(&line) {
                if let Some(rows) = &sent.rows {
                    answers.hears(rows.iter().any(|row| row.front));
                }
                sends(Line::Sent(sent));
            }
        }
        std::process::exit(0);
    });
    std::thread::spawn(move || {
        let told = hand::watch(|did| {
            let _ = notice.send(did);
            glib::MainContext::default().wakeup();
        });
        // With nobody to tell a hand from a program, the bar could not be trusted.
        eprintln!("{told:?}");
        std::process::exit(1);
    });
    tell(&serde_json::json!({ "kind": "ready", "desktop": "x11", "session": session }).to_string());
    loop {
        glib::MainContext::default().iteration(true);
        while let Ok(line) = heard.try_recv() {
            let sent = match line {
                Line::Sent(sent) => sent,
                Line::Paint => {
                    bar.borrow().pill.queue_draw();
                    raise_soon(&bar);
                    continue;
                }
                Line::Drawn(waits) => {
                    if let Some(display) = gdk::Display::default() {
                        display.sync();
                    }
                    let _ = waits.send(());
                    continue;
                }
            };
            if let Some(rows) = sent.rows {
                show(&bar, rows);
            }
            if let (Some(act), Some(actor)) = (sent.act, &bar.borrow().actor) {
                actor.act(&act);
            }
        }
        // Only the last place matters.
        let mut last: Option<Did> = None;
        while let Ok(did) = noticed.try_recv() {
            match (&last, &did) {
                (Some(Did::ProgramMoved(..)), Did::ProgramMoved(..)) | (Some(Did::Restacked), Did::Restacked) | (None, _) => {}
                (Some(before), _) => happened(&bar, *before),
            }
            last = Some(did);
        }
        if let Some(did) = last {
            happened(&bar, did);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_answer_waits_for_the_bar_only_while_a_tendy_is_on_it() {
        let waited = |seen_after: u32, taken_down_after: u32| {
            let waits = Cell::new(0);
            let more = || {
                waits.set(waits.get() + 1);
                waits.get() < 200
            };
            (waits_for(|| waits.get() >= seen_after, || waits.get() < taken_down_after, more), waits.get())
        };
        assert_eq!(waited(0, 999), (Sight::Seen, 0));
        assert_eq!(waited(3, 999), (Sight::Seen, 3), "it takes a moment to be painted");
        assert_eq!(waited(999, 999), (Sight::Never, 200), "it should be there and cannot be seen");
        assert_eq!(waited(999, 2), (Sight::TakenDown, 2), "the person pressed Stop");
        assert_eq!(waited(999, 0), (Sight::TakenDown, 0));
    }

    #[test]
    fn a_press_counts_once_whichever_way_it_is_heard() {
        let mut presses = Presses::default();
        assert_eq!([7, 7, 9, 9].map(|time| presses.is_new(time)), [true, false, true, false]);
    }

    fn row(tendy: &str, words: &str, front: bool) -> Row {
        let press = if front { "Take it back" } else { "Stop" };
        Row { tendy: tendy.to_owned(), words: words.to_owned(), press: press.to_owned(), front, face: "role-1".to_owned() }
    }

    /// Where the bar is with these rows, and in it each row's button and the words a screen reader says.
    fn laid(bar: &Shared, rows: &[Row]) -> (Frame, Vec<Frame>, Vec<String>) {
        show(bar, rows.to_vec());
        // The X server shrinks the window, and says so.
        if let Some(display) = gdk::Display::default() {
            display.sync();
        }
        while gtk::events_pending() {
            gtk::main_iteration();
        }
        let held = bar.borrow();
        let ((x, y), w, h) = (held.pill.position(), held.pill.allocated_width(), held.pill.allocated_height());
        let place = |button: &gtk::Button| {
            let (left, top) = button.translate_coordinates(&held.pill, 0, 0).unwrap_or_default();
            Frame { x: x + left, y: y + top, w: button.allocated_width(), h: button.allocated_height() }
        };
        let lines = held.pill.child().and_downcast::<gtk::Box>().map(|all| all.children()).unwrap_or_default();
        let labels = lines.iter().filter_map(|line| line.downcast_ref::<gtk::Box>()?.children().into_iter().find_map(|one| one.downcast::<gtk::Label>().ok()));
        let said = labels.filter_map(|label| Some(label.accessible()?.name()?.to_string())).collect();
        (Frame { x, y, w, h }, held.buttons.iter().map(|(_, button)| place(button)).collect(), said)
    }

    /// GTK runs on one thread only, so whatever needs it is in this one test.
    #[test]
    fn the_bar_and_its_buttons_stay_where_they_are_whatever_the_words() {
        assert!(gtk::init().is_ok(), "this needs a screen, as xvfb-run gives");
        assert_eq!(styled(), Ok(()));
        let bar = barred(PathBuf::new());
        let long = "Perilla is using your computer: filling in the delivery address of the order ".repeat(4);
        let (frame, stop, _) = laid(&bar, &[row("t1", "Perilla is looking at Notes", false)]);
        let [stop] = stop[..] else { panic!("one button, not {stop:?}") };
        let end = |button: Frame| (button.x + button.w, button.y, button.h);
        for words in ["Perilla is looking at Notes", "", "P", &long] {
            assert_eq!(laid(&bar, &[row("t1", words, false)]), (frame, vec![stop], vec![words.to_owned()]));
            // Its button says more then, and covers the place where Stop was.
            let (now, back, said) = laid(&bar, &[row("t1", words, true)]);
            assert_eq!((now, end(back[0]), said), (frame, end(stop), vec![words.to_owned()]));
            assert!(back[0].w > stop.w, "{back:?} {stop:?}");
        }
        for (first, second) in [("P", long.as_str()), (long.as_str(), "P")] {
            let (both, stops, said) = laid(&bar, &[row("t1", first, false), row("t2", second, false)]);
            assert_eq!((both.x, both.y, both.w, said), (frame.x, frame.y, frame.w, vec![first.to_owned(), second.to_owned()]));
            assert_eq!((stops[0], Frame { y: stop.y, ..stops[1] }), (stop, stop));
            assert!(stops[1].y >= stop.y + stop.h, "{stops:?}");
        }
        assert_eq!(laid(&bar, &[row("t2", "P", false)]).0, frame, "one of the two is gone");
    }

    #[test]
    fn reads_rows_and_acts_as_the_mac_does() {
        let sent: Sent = serde_json::from_str(r#"{"rows":[{"tendy":"t1","words":"Perilla is looking at Notes","press":"Stop","front":false,"face":"role-1"}]}"#).unwrap_or_default();
        assert_eq!(sent.rows.map(|rows| rows.len()), Some(1));
        let sent: Sent = serde_json::from_str(r#"{"act":{"does":"click","at":{"x":4,"y":5.5}}}"#).unwrap_or_default();
        assert_eq!(sent.act, Some(Act { does: Deed::Click, at: Some(Spot { x: 4.0, y: 5.5 }) }));
    }
}
