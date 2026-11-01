//! Comments on a page's elements: a pin beside each element a thread is on, the threads and the
//! person's drafts in a list, Reply and Resolve, the board's one Send, and the Smart draw mark a
//! comment can start with. Pins step clear of each other, of the elements they point at and of
//! every mark, so nothing covers anything. A comment anchors to a page element by its id or
//! `data-board-*` attribute, never to a shape or a place on the page.

pub mod outbox;
pub mod place;
pub mod smart;

use std::collections::BTreeSet;
use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Data, PageId, RegionId, SessionId};
use tend_wire::next::Hand;

use self::outbox::{Draft, Kept, Outbox};
use self::place::{GAP, Pin, Point, Rect, place};
use self::smart::{Mark, recognize};
use crate::catalog::ask::{BoardDraft, Field};

/// An element of a page that comments can be on, where the page last measured it.
#[derive(Debug, Clone, PartialEq)]
pub struct Anchor {
    /// The session that drew the page; comments on it go to that session.
    pub session: SessionId,
    pub page: PageId,
    /// `#<id>`, or the element's first `data-board-*` attribute as a selector.
    pub element: String,
    pub text: String,
    pub bounds: Rect,
}

/// A comment the daemon holds, with its replies.
#[derive(Debug, Clone, PartialEq)]
pub struct Thread {
    pub id: String,
    pub page: PageId,
    pub element: String,
    pub quote: String,
    pub body: String,
    pub replies: Vec<Reply>,
    pub resolved: bool,
    pub mark: Option<Mark>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Reply {
    pub from: Hand,
    pub body: String,
}

/// What happened to a board's comments, applied by [`Commenting::apply`].
#[derive(Debug, Clone, PartialEq)]
pub enum Change {
    Read(Vec<Thread>),
    Started {
        on: Anchor,
        mark: Option<Mark>,
    },
    Wrote {
        draft: u64,
        body: String,
    },
    Discarded(u64),
    /// The drafts went out with a Send.
    Sending,
    /// What the Send kept.
    Sent(Kept),
    Resolving(String),
    ResolveRefused {
        thread: String,
        why: String,
    },
    Replying {
        thread: String,
        body: String,
    },
    ReplyRefused {
        thread: String,
        body: String,
        why: String,
    },
}

/// A board's comments as the person has touched them: the drafts, what is on its way to the
/// daemon until a read shows it landed, and why a call was refused. The board holds one, so its
/// Send carries the drafts on every page it shows.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Commenting {
    pub drafts: Vec<Draft>,
    started: u64,
    resolving: BTreeSet<String>,
    replying: Vec<(String, String)>,
    pub refused: Vec<String>,
}

impl Commenting {
    pub fn apply(&mut self, change: Change) {
        match change {
            Change::Read(threads) => {
                let open = |id: &str| threads.iter().find(|thread| thread.id == id && !thread.resolved);
                self.resolving.retain(|id| open(id).is_some());
                self.replying
                    .retain(|(id, body)| open(id).is_some_and(|thread| !thread.replies.iter().any(|reply| reply.from == Hand::Person && reply.body == *body)));
            }
            Change::Started { on, mark } => {
                self.started += 1;
                self.drafts.push(Draft { id: self.started, to: on.session, page: on.page, element: on.element, quote: on.text, body: String::new(), mark });
            }
            Change::Wrote { draft, body } => self.drafts.iter_mut().filter(|held| held.id == draft).for_each(|held| held.body = body.clone()),
            Change::Discarded(draft) => self.drafts.retain(|held| held.id != draft),
            Change::Sending => {
                self.refused.clear();
                self.drafts.clear();
            }
            Change::Sent(kept) => {
                self.drafts.splice(0..0, kept.drafts);
                self.refused.extend(kept.refused);
            }
            Change::Resolving(thread) => {
                self.resolving.insert(thread);
            }
            Change::ResolveRefused { thread, why } => {
                self.resolving.remove(&thread);
                self.refused.push(why);
            }
            Change::Replying { thread, body } => self.replying.push((thread, body)),
            Change::ReplyRefused { thread, body, why } => {
                if let Some(at) = self.replying.iter().position(|held| *held == (thread.clone(), body.clone())) {
                    self.replying.remove(at);
                }
                self.refused.push(why);
            }
        }
    }

    /// `threads` that are open as the person sees them now: one being resolved is gone at once,
    /// and a reply on its way shows already.
    pub fn open(&self, threads: &[Thread]) -> Vec<Thread> {
        let mut open: Vec<Thread> = threads.iter().filter(|thread| !thread.resolved && !self.resolving.contains(&thread.id)).cloned().collect();
        for (thread, body) in &self.replying {
            if let Some(held) = open.iter_mut().find(|held| held.id == *thread) {
                held.replies.push(Reply { from: Hand::Person, body: body.clone() });
            }
        }
        open
    }
}

/// One thread or draft as the layer draws it: its pin's number, and what it is on.
#[derive(Debug, Clone, PartialEq)]
struct Shown {
    key: String,
    page: PageId,
    element: String,
    mark: Option<Mark>,
}

/// The comments on the pages in `region` whose elements `anchors` measured: pins and marks over
/// the page, the threads and drafts in a list beside it. Reads the threads from the root's
/// `Signal<Vec<Thread>>`, the daemon's calls from `Rc<dyn Outbox>`, the board's drafted answers
/// from `Signal<BoardDraft>`, which Send carries first, and the board's `Signal<Commenting>`.
#[component]
pub fn Comments(region: RegionId, anchors: Vec<Anchor>) -> Element {
    let data = use_context::<Signal<Data>>();
    // shortcut: until C8's `Data` carries the threads D31 serves, they come from their own root
    // context, and a board without it shows only the person's drafts.
    let threads = try_use_context::<Signal<Vec<Thread>>>();
    // shortcut: as A9's asks region, a board without the daemon's calls offers no Send, Reply or Resolve.
    let outbox = try_use_context::<Rc<dyn Outbox>>();
    let answers = try_use_context::<Signal<BoardDraft>>();
    let mut commenting = use_hook(|| try_consume_context::<Signal<Commenting>>().unwrap_or_else(|| Signal::new(Commenting::default())));
    let mut active = use_signal(|| false);
    let mut stroke = use_signal(Vec::<Point>::new);
    use_effect(move || {
        if let Some(threads) = threads {
            commenting.write().apply(Change::Read(threads.read().clone()));
        }
    });

    let on_page = |page: &PageId| anchors.iter().any(|anchor| anchor.page == *page);
    let anchor_of = |page: &PageId, element: &str| anchors.iter().find(|anchor| anchor.page == *page && anchor.element == element);
    let held = threads.map(|threads| threads.read().clone()).unwrap_or_default();
    let open: Vec<Thread> = commenting.read().open(&held).into_iter().filter(|thread| on_page(&thread.page)).collect();
    let waiting = commenting.read().drafts.len();
    let drafts: Vec<Draft> = commenting.read().drafts.iter().filter(|draft| on_page(&draft.page)).cloned().collect();
    let shown: Vec<Shown> = open
        .iter()
        .map(|thread| Shown { key: thread.id.clone(), page: thread.page.clone(), element: thread.element.clone(), mark: thread.mark.clone() })
        .chain(drafts.iter().map(|draft| Shown {
            key: format!("draft-{}", draft.id),
            page: draft.page.clone(),
            element: draft.element.clone(),
            mark: draft.mark.clone(),
        }))
        .collect();
    let mut pins = Vec::new();
    let mut avoid = Vec::new();
    let mut marks = Vec::new();
    for item in &shown {
        let Some(anchor) = anchor_of(&item.page, &item.element) else { continue };
        let on = anchor.bounds;
        pins.push(Pin { thread: item.key.clone(), at: Point { x: on.x + on.w + GAP, y: on.y } });
        avoid.push(on);
        if let Some(mark) = &item.mark {
            let mark = mark.moved(Point { x: on.x, y: on.y });
            avoid.push(mark.bounds());
            marks.push(mark);
        }
    }
    let placed = place(&pins, &avoid);
    let number = |key: &str| shown.iter().position(|item| item.key == key).map_or(0, |at| at + 1);
    let gone: BTreeSet<String> = shown.iter().filter(|item| anchor_of(&item.page, &item.element).is_none()).map(|item| item.key.clone()).collect();
    let open_count = open.len();
    let refused = commenting.read().refused.clone();
    let measured = anchors.clone();

    let send = {
        let outbox = outbox.clone();
        move |_| {
            let Some(port) = outbox.clone() else { return };
            let drafts = commenting.peek().drafts.clone();
            let given = answers.map(|mut answers| answers.write().send(Vec::new()).answers).unwrap_or_default();
            commenting.write().apply(Change::Sending);
            spawn(async move {
                let kept = outbox::send(port.as_ref(), given, drafts).await;
                if let Some(mut answers) = answers {
                    kept.answers.iter().cloned().for_each(|answer| {
                        answers.write().add(&Field::Choice, answer);
                    });
                }
                commenting.write().apply(Change::Sent(kept));
            });
        }
    };

    rsx! {
        section { "data-comments": "{region}",
            div {
                "data-pins": "",
                "data-active": active(),
                onpointerdown: move |event| {
                    if active() {
                        let at = event.element_coordinates();
                        stroke.set(vec![Point { x: at.x as f32, y: at.y as f32 }]);
                    }
                },
                onpointermove: move |event| {
                    if !stroke.peek().is_empty() {
                        let at = event.element_coordinates();
                        stroke.write().push(Point { x: at.x as f32, y: at.y as f32 });
                    }
                },
                onpointerup: move |_| {
                    let points = std::mem::take(&mut *stroke.write());
                    if points.len() < 2 {
                        return;
                    }
                    let mark = recognize(&points);
                    if let Some(on) = measured.iter().find(|anchor| anchor.bounds.contains(mark.bounds().centre())).cloned() {
                        let mark = mark.moved(Point { x: -on.bounds.x, y: -on.bounds.y });
                        commenting.write().apply(Change::Started { on, mark: Some(mark) });
                    }
                },
                if active() {
                    for anchor in anchors.clone() {
                        button {
                            key: "{anchor.page}{anchor.element}",
                            r#type: "button",
                            "data-anchor": "{anchor.element}",
                            aria_label: "Comment on “{anchor.text}”",
                            style: "{area(anchor.bounds)}",
                            onclick: move |_| commenting.write().apply(Change::Started { on: anchor.clone(), mark: None }),
                        }
                    }
                }
                svg { "data-marks": "", "aria-hidden": "true",
                    defs {
                        marker { id: "tend-head", "viewBox": "0 0 8 8", "refX": "8", "refY": "4", "markerWidth": "8", "markerHeight": "8", orient: "auto",
                            path { d: "M0,0 L8,4 L0,8" }
                        }
                    }
                    for mark in marks {
                        {drawn(&mark)}
                    }
                }
                for pin in placed {
                    span {
                        key: "{pin.thread}",
                        "data-pin": "{pin.thread}",
                        aria_hidden: "true",
                        style: "left: {pin.at.x}px; top: {pin.at.y}px",
                        "{number(&pin.thread)}"
                    }
                }
            }
            div { "data-comment-bar": "",
                button {
                    r#type: "button",
                    "data-commenting": "",
                    aria_pressed: active(),
                    onclick: move |_| active.toggle(),
                    "✎ Comment"
                }
                if outbox.is_some() && waiting > 0 {
                    button { r#type: "button", "data-send": "", onclick: send, "➤ Send {waiting}" }
                }
            }
            for why in refused {
                p { role: "alert", "data-refused": "", "{why}" }
            }
            ol { "data-threads": "", aria_label: "Comments",
                for thread in open {
                    ThreadItem {
                        key: "{thread.id}",
                        number: number(&thread.id),
                        gone: gone.contains(&thread.id),
                        names: names(&thread, &data.read()),
                        thread: thread.clone(),
                        outbox: outbox.clone().map(Port),
                        commenting,
                    }
                }
                for (n, draft) in drafts.iter().cloned().enumerate().map(|(at, draft)| (open_count + at + 1, draft)) {
                    li { key: "draft-{draft.id}", "data-draft": "{draft.id}",
                        p { "data-on": "", "{n} · on “{draft.quote}”" }
                        textarea {
                            aria_label: "Comment on “{draft.quote}”",
                            value: "{draft.body}",
                            oninput: move |event| commenting.write().apply(Change::Wrote { draft: draft.id, body: event.value() }),
                        }
                        button { r#type: "button", onclick: move |_| commenting.write().apply(Change::Discarded(draft.id)), "✕ Discard" }
                    }
                }
            }
        }
    }
}

/// The daemon's calls, compared by identity so a thread's props stay comparable.
#[derive(Clone)]
struct Port(Rc<dyn Outbox>);

impl PartialEq for Port {
    fn eq(&self, other: &Port) -> bool {
        Rc::ptr_eq(&self.0, &other.0)
    }
}

/// Who wrote each reply, in words.
fn names(thread: &Thread, data: &Data) -> Vec<String> {
    thread
        .replies
        .iter()
        .map(|reply| match &reply.from {
            Hand::Person => "You".to_owned(),
            Hand::Session(session) => {
                data.agents.iter().find(|agent| agent.session == *session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone())
            }
            Hand::Tendy(tendy) => data.code_tendies.iter().find(|code| code.id == *tendy).map_or_else(|| tendy.to_string(), |code| code.name.clone()),
            Hand::Tend => "Tend".to_owned(),
            Hand::Machine(machine) => machine.clone(),
        })
        .collect()
}

#[component]
fn ThreadItem(
    number: usize,
    gone: bool,
    names: Vec<String>,
    thread: Thread,
    #[props(!optional)] outbox: Option<Port>,
    commenting: Signal<Commenting>,
) -> Element {
    let mut commenting = commenting;
    let mut reply = use_signal(String::new);
    let id = thread.id.clone();
    let on =
        if gone { format!("{number} · on “{}”, which the page no longer shows", thread.quote) } else { format!("{number} · on “{}”", thread.quote) };
    let resolve = {
        let (outbox, id) = (outbox.clone(), id.clone());
        move |_| {
            let Some(Port(port)) = outbox.clone() else { return };
            let thread = id.clone();
            commenting.write().apply(Change::Resolving(thread.clone()));
            spawn(async move {
                if let Err(why) = port.resolve(&thread).await {
                    commenting.write().apply(Change::ResolveRefused { thread, why });
                }
            });
        }
    };
    let send_reply = {
        let (outbox, id) = (outbox.clone(), id.clone());
        move |_| {
            let Some(Port(port)) = outbox.clone() else { return };
            let (thread, body) = (id.clone(), reply.peek().trim().to_owned());
            if body.is_empty() {
                return;
            }
            reply.set(String::new());
            commenting.write().apply(Change::Replying { thread: thread.clone(), body: body.clone() });
            spawn(async move {
                if let Err(why) = port.reply(&thread, &body).await {
                    commenting.write().apply(Change::ReplyRefused { thread, body, why });
                }
            });
        }
    };
    rsx! {
        li { "data-thread": "{id}", "data-gone": gone,
            p { "data-on": "", "{on}" }
            p { "{thread.body}" }
            for (reply, who) in thread.replies.iter().zip(names) {
                p { "data-reply": "", "{who}: {reply.body}" }
            }
            if outbox.is_some() {
                textarea { aria_label: "Reply to comment {number}", value: "{reply}", oninput: move |event| reply.set(event.value()) }
                button { r#type: "button", onclick: send_reply, "↩ Reply" }
                button { r#type: "button", "data-resolve": "{id}", onclick: resolve, "✓ Resolve" }
            }
        }
    }
}

fn area(at: Rect) -> String {
    format!("left: {}px; top: {}px; width: {}px; height: {}px", at.x, at.y, at.w, at.h)
}

fn drawn(mark: &Mark) -> Element {
    match mark {
        Mark::Arrow { from, to } => rsx! {
            line { "data-mark": "arrow", x1: "{from.x}", y1: "{from.y}", x2: "{to.x}", y2: "{to.y}", "marker-end": "url(#tend-head)" }
        },
        Mark::Line { from, to } => rsx! {
            line { "data-mark": "line", x1: "{from.x}", y1: "{from.y}", x2: "{to.x}", y2: "{to.y}" }
        },
        Mark::Ring(ring) => rsx! {
            ellipse { "data-mark": "ring", cx: "{ring.centre().x}", cy: "{ring.centre().y}", rx: "{ring.w / 2.0}", ry: "{ring.h / 2.0}" }
        },
        Mark::Path(points) => {
            let path: Vec<String> = points.iter().map(|at| format!("{},{}", at.x, at.y)).collect();
            rsx! {
                polyline { "data-mark": "path", points: "{path.join(\" \")}" }
            }
        }
    }
}
