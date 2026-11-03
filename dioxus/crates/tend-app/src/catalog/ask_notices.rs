//! A new ask out of view: one notice under the top bar with Answer, and a system notification while
//! the app's window is away. One window raises them, however many are open, and a newer ask joins
//! the notice standing rather than stacking another (KI-20).

use std::collections::BTreeSet;
use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Ask, Asker, Data, Subject};
use tend_wire::next::{AskId, Wait};

use super::Show;
use super::ask::{AskView, new_notices};
use super::garden_card::Glyph;
use crate::windows::{Layout, Opening, WindowId};

const OPEN: &str = "M7 7h10v10M7 17 17 7";
const CROSS: &str = "M18 6 6 18M6 6l12 12";

/// What tells the person when the app's window is away.
pub trait AskNotifier {
    /// Whether the app's window has the person's attention.
    fn focused(&self) -> bool;
    fn notify(&self, title: &str, body: &str);
}

/// Which asks were raised, and which the notice under the bar holds.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Noticing {
    noticed: BTreeSet<AskId>,
    primed: bool,
    standing: Vec<AskId>,
}

impl Noticing {
    /// What the latest read raises: each ask once, none for an ask whose asker is in view, and none
    /// for those already open when the app first read them. An ask that closes leaves the notice.
    pub fn read<'a>(&mut self, asks: &'a [Ask], in_view: &[Asker]) -> Vec<&'a Ask> {
        let unseen = new_notices(&mut self.noticed, asks, None);
        if !self.primed {
            self.primed = true;
            return Vec::new();
        }
        let fresh: Vec<&Ask> = unseen.into_iter().filter(|ask| !in_view.contains(&ask.from)).collect();
        self.standing.retain(|id| asks.iter().any(|ask| &ask.id == id));
        self.standing.extend(fresh.iter().map(|ask| ask.id.clone()));
        fresh
    }

    pub fn standing(&self) -> &[AskId] {
        &self.standing
    }

    pub fn dismiss(&mut self) {
        self.standing.clear();
    }
}

/// A system notification's words for an ask: who asks, and its first question's first line.
pub fn note_of(ask: &Ask, data: &Data) -> (String, String) {
    let line = ask.questions.first().map_or(ask.context.as_str(), |question| question.question.as_str());
    let line = line.lines().next().unwrap_or_default();
    let body = match ask.wait {
        Wait::Blocks => format!("Waiting: {line}"),
        Wait::Assumption(_) => line.to_owned(),
    };
    (AskView::of(ask, data).who, body)
}

/// Who the panes of every window's open tab show.
fn in_view(layout: &Layout) -> Vec<Asker> {
    let showing = |window: &crate::windows::WindowLayout| window.tabs.get(window.active).map(|tab| tab.open_boards().into_iter().cloned().collect::<Vec<_>>()).unwrap_or_default();
    layout
        .windows
        .iter()
        .flat_map(showing)
        .filter_map(|subject| match subject {
            Subject::Agent(session) => Some(Asker::Session(session)),
            Subject::CodeTendy(tendy) => Some(Asker::Tendy(tendy)),
            _ => None,
        })
        .collect()
}

/// The notice under window `id`'s top bar; only the first window raises.
#[component]
pub fn AskNotices(id: WindowId) -> Element {
    let mut layout = use_context::<Signal<Layout>>();
    let data = use_context::<Signal<Data>>();
    let notifier = try_use_context::<Rc<dyn AskNotifier>>();
    let mut noticing = use_signal(Noticing::default);
    let first = layout.read().windows.first().is_some_and(|window| window.id == id);
    use_effect(move || {
        let data = data.read();
        if !first || data.gardens.is_empty() {
            return;
        }
        let viewing = in_view(&layout.peek());
        let fresh = noticing.write().read(&data.asks, &viewing);
        if let Some(notifier) = notifier.as_ref().filter(|notifier| !notifier.focused()) {
            for ask in fresh {
                let (title, body) = note_of(ask, &data);
                notifier.notify(&title, &body);
            }
        }
    });
    let data = data.read();
    let standing: Vec<&Ask> = noticing.read().standing.iter().filter_map(|id| data.asks.iter().find(|ask| &ask.id == id)).collect();
    let [only] = standing.as_slice() else {
        if standing.is_empty() {
            return rsx! {};
        }
        let count = standing.len();
        return rsx! {
            div { "data-ask-notice": "", role: "status",
                div { "data-ask-notice-words": "", b { "{count} new asks" } }
                button { r#type: "button", "data-btn": "sm",
                    onclick: move |_| {
                        layout.write().open(id, Subject::Home, Opening::Here);
                        noticing.write().dismiss();
                    },
                    Glyph { d: OPEN }
                    "Answer"
                }
                button { r#type: "button", "data-press": "", aria_label: "Dismiss", onclick: move |_| noticing.write().dismiss(), Glyph { d: CROSS } }
            }
        };
    };
    let view = AskView::of(only, &data);
    let (_, line) = note_of(only, &data);
    let board = match &only.from {
        Asker::Session(session) => Subject::Agent(session.clone()),
        Asker::Tendy(tendy) => Subject::CodeTendy(tendy.clone()),
    };
    let garden = view.garden.as_ref().map(|(name, _)| format!(" · {name}"));
    rsx! {
        div { "data-ask-notice": "", role: "status",
            if let Asker::Session(session) = &only.from {
                Show { view: tend_view::View::Face(tend_wire::next::Face { session: session.clone() }) }
            }
            div { "data-ask-notice-words": "",
                b { "{view.who} asks" }
                if let Some(garden) = garden {
                    span { "{garden}" }
                }
                p { "{line}" }
            }
            button { r#type: "button", "data-btn": "sm",
                onclick: move |_| {
                    layout.write().open(id, board.clone(), Opening::Here);
                    noticing.write().dismiss();
                },
                Glyph { d: OPEN }
                "Answer"
            }
            button { r#type: "button", "data-press": "", aria_label: "Dismiss", onclick: move |_| noticing.write().dismiss(), Glyph { d: CROSS } }
        }
    }
}
