//! Take over: a session's terminal (`sessions.attach`), drawn in the chat region in place of its
//! conversation. What the session prints shows in a dxterm view; the person's keys and the view's
//! size go back in the order they were made. Leaving the terminal lets the attachment go, and the
//! program keeps running for its session.

use std::collections::BTreeSet;
use std::rc::Rc;

use dioxus::prelude::*;
use dxterm::{TerminalView, use_terminal_writer};
use futures::StreamExt;
use futures::channel::mpsc::UnboundedSender;
use futures::stream::LocalBoxStream;
use tend_view::{Data, SessionId};
use tend_wire::next::Terminal as TerminalEntry;

use super::conversation::composer::Call;

/// The sessions the person has taken over: each one's board shows its terminal in place of its
/// chat. The root provides it as a `Signal<TakenOver>`, so the header's Take over and the chat's
/// share it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TakenOver(BTreeSet<SessionId>);

impl TakenOver {
    pub fn holds(&self, session: &SessionId) -> bool {
        self.0.contains(session)
    }

    /// Takes `session` over, or gives it back when it is taken.
    pub fn toggle(&mut self, session: &SessionId) {
        if !self.0.remove(session) {
            self.0.insert(session.clone());
        }
    }
}

/// What the app sends a taken-over session.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Input {
    Keys(Vec<u8>),
    Resize { cols: u16, rows: u16 },
}

/// An attachment: what the session prints, until the daemon ends it, and where the app's input
/// goes. Dropping `input` detaches.
pub struct Attached {
    pub screen: LocalBoxStream<'static, Vec<u8>>,
    pub input: UnboundedSender<Input>,
}

/// The daemon's `sessions.attach`.
pub trait Attaches {
    fn attach<'a>(&'a self, session: &'a SessionId) -> Call<'a, Attached>;
}

/// The way input reaches an attached session; the last one dropped detaches it.
#[derive(Debug, Clone)]
pub struct Keys(UnboundedSender<Input>);

impl Keys {
    /// Sends `input`; false once the attachment is gone.
    pub fn send(&self, input: Input) -> bool {
        self.0.unbounded_send(input).is_ok()
    }
}

/// Where a take over stands.
#[derive(Debug, Clone)]
pub enum Taking {
    Attaching,
    Attached(Keys),
    /// The daemon ended the attachment: the session's program left, or the daemon stopped it.
    Ended,
    Refused(String),
}

/// Attaches to `session`, `show`ing each chunk it prints in order until the daemon ends it.
pub async fn take_over(attaches: &dyn Attaches, session: &SessionId, set: &mut dyn FnMut(Taking), mut show: impl AsyncFnMut(Vec<u8>)) {
    match attaches.attach(session).await {
        Err(why) => set(Taking::Refused(why)),
        Ok(Attached { mut screen, input }) => {
            set(Taking::Attached(Keys(input)));
            while let Some(bytes) = screen.next().await {
                show(bytes).await;
            }
            set(Taking::Ended);
        }
    }
}

/// Hands each state on to `set`, first sending an attached session the view's last measured `size`:
/// dxterm measures once on mount, usually while the take over is still attaching.
pub fn sending_size(size: impl Fn() -> Option<(u16, u16)>, mut set: impl FnMut(Taking)) -> impl FnMut(Taking) {
    move |now| {
        if let (Taking::Attached(keys), Some((cols, rows))) = (&now, size()) {
            keys.send(Input::Resize { cols, rows });
        }
        set(now);
    }
}

#[component]
pub fn Terminal(session: SessionId) -> Element {
    // shortcut: until C8 names `Rc<dyn Attaches>` as a root context, a terminal without one says so.
    let Some(attaches) = try_use_context::<Rc<dyn Attaches>>() else {
        return rsx! { p { "data-terminal": "{session}", "This terminal is not reachable from here" } };
    };
    let data = use_context::<Signal<Data>>();
    let writer = use_terminal_writer();
    let mut taking = use_signal(|| Taking::Attaching);
    let mut size = use_signal(|| None);
    use_future({
        let session = session.clone();
        move || {
            let (attaches, session) = (attaches.clone(), session.clone());
            let mut set = sending_size(move || *size.peek(), move |now| taking.set(now));
            async move { take_over(attaches.as_ref(), &session, &mut set, async |bytes| writer.write(bytes).await).await }
        }
    });
    let send = move |input: Input| {
        if let Taking::Attached(keys) = &*taking.peek() {
            keys.send(input);
        }
    };
    let callsign = data.read().agents.iter().find(|agent| agent.session == session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone());
    let line = match &*taking.read() {
        Taking::Attaching => Some("Opening the terminal…".to_owned()),
        Taking::Attached(_) => None,
        Taking::Ended => Some(format!("{callsign}'s terminal closed. The last output stays above.")),
        Taking::Refused(why) => Some(why.clone()),
    };
    let refused = matches!(*taking.read(), Taking::Refused(_));
    rsx! {
        div { "data-terminal": "{session}",
            if let Some(line) = line {
                p { role: if refused { "alert" } else { "status" }, "{line}" }
            }
            TerminalView {
                writer,
                on_input: move |bytes| send(Input::Keys(bytes)),
                on_resize: move |(cols, rows)| {
                    size.set(Some((cols, rows)));
                    send(Input::Resize { cols, rows });
                },
                on_link: move |_| {},
                on_selection: move |_| {},
            }
        }
    }
}

#[component]
pub fn ShowTerminal(entry: TerminalEntry) -> Element {
    rsx! {
        div { "data-view": "terminal",
            Terminal { session: entry.session }
        }
    }
}
