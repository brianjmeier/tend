//! A session's terminal (`sessions.attach`), where a board draws the `Terminal` view. What the
//! session prints shows in a dxterm view; the person's keys and the view's
//! size go back in the order they were made. Leaving the terminal lets the attachment go, and the
//! program keeps running for its session.

use std::rc::Rc;

use dioxus::prelude::*;
use dxterm::{TerminalView, use_terminal_writer};
use futures::StreamExt;
use futures::channel::mpsc::UnboundedSender;
use futures::stream::LocalBoxStream;
use tend_view::{Data, SessionId};

use super::conversation::composer::Call;

/// What the app sends an attached session.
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

/// Where an attachment stands.
#[derive(Debug, Clone)]
pub enum Attachment {
    Attaching,
    Attached(Keys),
    /// The daemon ended the attachment: the session's program left, or the daemon stopped it.
    Ended,
    Refused(String),
}

/// Attaches to `session`, `show`ing each chunk it prints in order until the daemon ends it.
pub async fn attach_and_show(attaches: &dyn Attaches, session: &SessionId, set: &mut dyn FnMut(Attachment), mut show: impl AsyncFnMut(Vec<u8>)) {
    match attaches.attach(session).await {
        Err(why) => set(Attachment::Refused(why)),
        Ok(Attached { mut screen, input }) => {
            set(Attachment::Attached(Keys(input)));
            while let Some(bytes) = screen.next().await {
                show(bytes).await;
            }
            set(Attachment::Ended);
        }
    }
}

/// Hands each state on to `set`, first sending an attached session the view's last measured `size`:
/// dxterm measures once on mount, usually while it is still attaching.
pub fn sending_size(size: impl Fn() -> Option<(u16, u16)>, mut set: impl FnMut(Attachment)) -> impl FnMut(Attachment) {
    move |now| {
        if let (Attachment::Attached(keys), Some((cols, rows))) = (&now, size()) {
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
    let mut attachment = use_signal(|| Attachment::Attaching);
    let mut size = use_signal(|| None);
    use_future({
        let session = session.clone();
        move || {
            let (attaches, session) = (attaches.clone(), session.clone());
            let mut set = sending_size(move || *size.peek(), move |now| attachment.set(now));
            async move { attach_and_show(attaches.as_ref(), &session, &mut set, async |bytes| writer.write(bytes).await).await }
        }
    });
    let send = move |input: Input| {
        if let Attachment::Attached(keys) = &*attachment.peek() {
            keys.send(input);
        }
    };
    let callsign = data.read().agents.iter().find(|agent| agent.session == session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone());
    let line = match &*attachment.read() {
        Attachment::Attaching => Some("Opening the terminal…".to_owned()),
        Attachment::Attached(_) => None,
        Attachment::Ended => Some(format!("{callsign}'s terminal closed. The last output stays above.")),
        Attachment::Refused(why) => Some(why.clone()),
    };
    let refused = matches!(*attachment.read(), Attachment::Refused(_));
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
