//! The one switch over work nobody pressed for, as the TS rail's `off · on`: off, nothing starts,
//! wakes or writes outside on its own; on, it does. Tend acts on its own in a rule woken by
//! anything but the person (a tick, a session's change, a monitor, a Tendy's mail), and as a code
//! Tendy or Tend outside a run. While off, such a context's starts, hand-offs, mail and pushes, its
//! calls of tools that do more than read, and its writes out through HTTP (any method but GET, and a
//! GraphQL mutation), are held: each answers
//! queued on `Waits::Automations`, and the held work goes once the switch is on, the rule that held
//! it running again on the same event and a verb held outside a run acting as it was asked.
//! Everything else runs, so reads and draws show what would happen.

use std::sync::{Arc, Mutex, OnceLock};

use futures::FutureExt;
use serde_json::{Value, json};
use tend_sdk::wire::Control;
use tend_sdk::world::{Http, HttpFault, HttpRequest, HttpResponse, Method};
use tend_sdk::{BoxFuture, Caller, Condition, Event, Hand, SettingDecl, SettingId, Toolset, ToolsetId, Verb, Waits};
use tokio::sync::watch;

use crate::runs::lock;

/// The Home setting that holds the switch, written `off` or `on`.
pub const SETTING: SettingId = SettingId::from_static("automations.run");

/// What held work says it waits for.
pub const OFF: &str = "Automations are off";

/// What declares the switch, written down as off, so Settings shows it and the person turns it on
/// there.
pub fn toolset() -> Toolset {
    let run = SettingDecl {
        id: SETTING,
        label: "Automations: off holds every agent a station, a monitor or a Tendy would start or wake on its own, and what it would post, push or merge for them, until you turn them on; what you start yourself always runs".to_owned(),
        default: json!("off"),
        control: Control::Select { options: vec!["off".to_owned(), "on".to_owned()] },
    };
    Toolset { id: ToolsetId::from_static("automations"), tools: Vec::new(), settings: vec![run], secrets: Vec::new() }
}

/// Whether a written choice of the switch turns automations on.
pub fn is_on(value: &Value) -> bool {
    value.as_str() == Some("on")
}

/// Whom a context acts for: the person (their press, their answer, an agent's own call), or Tend on
/// its own, in a rule run woken by `(to, event)` or outside any run.
#[derive(Clone)]
pub(crate) enum Origin {
    Person,
    Own(Option<Arc<(Caller, Event)>>),
}

/// Tend acts on its own for a code Tendy or for itself; a session's hand, the person's and a
/// linked machine's act for the person.
fn own(hand: &Hand) -> bool {
    matches!(hand, Hand::Tendy(_) | Hand::Tend)
}

impl Origin {
    /// A context outside any run, as `hand`'s.
    pub(crate) fn of(hand: &Hand) -> Origin {
        if own(hand) { Origin::Own(None) } else { Origin::Person }
    }

    /// A rule run of `to` woken by `e`: the person's when the person (or an agent) pressed, answered
    /// or mailed, or a call it judges was theirs; Tend's own otherwise.
    pub(crate) fn of_run(to: &Caller, e: &Event) -> Origin {
        let persons = match e {
            Event::Pressed { by, .. } => !own(by),
            Event::Mail { from, .. } => !own(from),
            Event::Answered(answered) => answered.by == tend_sdk::wire::AnsweredBy::Person,
            Event::Judge(call) => !own(&call.caller.who),
            Event::Started | Event::Tick { .. } | Event::SessionChanged { .. } | Event::Monitor { .. } => false,
        };
        if persons { Origin::Person } else { Origin::Own(Some(Arc::new((to.clone(), e.clone())))) }
    }
}

/// What lets held work go: the rule that held it runs again on the same event, or the verb held
/// outside a run acts as it was asked.
#[derive(Clone)]
pub(crate) enum Again {
    Rerun(Caller, Event),
    Act(Caller, Verb),
}

/// Whether two held reruns are one: the same caller woken by the same event, every tick one.
fn same(a: &Again, b: &Again) -> bool {
    match (a, b) {
        (Again::Rerun(to, e), Again::Rerun(other, f)) => to == other && (e == f || matches!((e, f), (Event::Tick { .. }, Event::Tick { .. }))),
        _ => false,
    }
}

/// One piece of held work: what lets it go, and each thing it held, in words.
struct Held {
    again: Again,
    what: Vec<String>,
}

/// The switch as R2 resolves it from Home's setting, and the work held while it is off.
#[derive(Default)]
pub(crate) struct Switch {
    on: OnceLock<watch::Receiver<bool>>,
    held: Mutex<Vec<Held>>,
}

impl Switch {
    pub(crate) fn hand_over(&self, on: watch::Receiver<bool>) {
        let _ = self.on.set(on);
    }

    /// Off until R2 hands over Home's choice.
    pub(crate) fn is_on(&self) -> bool {
        self.on.get().is_some_and(|on| *on.borrow())
    }

    /// Whether work for `origin` is held now: Tend's own while the switch is off.
    pub(crate) fn holds(&self, origin: &Origin) -> bool {
        matches!(origin, Origin::Own(_)) && !self.is_on()
    }

    /// Holds what `what` names when `holds(origin)`, answering what it waits for. Held in a rule
    /// run, the rule runs again once on; held outside one, `act` (when it names a verb) acts.
    pub(crate) fn hold(&self, origin: &Origin, what: impl FnOnce() -> String, act: impl FnOnce() -> Option<Again>) -> Option<Condition> {
        let Origin::Own(run) = origin else { return None };
        if self.is_on() {
            return None;
        }
        let what = what();
        tracing::info!(what, "held: {OFF}");
        let again = match run {
            Some(run) => Some(Again::Rerun(run.0.clone(), run.1.clone())),
            None => act(),
        };
        if let Some(again) = again {
            let mut held = lock(&self.held);
            match held.iter_mut().find(|other| same(&other.again, &again)) {
                Some(other) if !other.what.contains(&what) => other.what.push(what),
                Some(_) => {}
                None => held.push(Held { again, what: vec![what] }),
            }
        }
        Some(Condition { waits_for: OFF.to_owned(), on: Waits::Automations })
    }

    /// The held work to let go now that the switch is on; none while it is off.
    pub(crate) fn let_go(&self) -> Vec<Again> {
        if !self.is_on() {
            return Vec::new();
        }
        std::mem::take(&mut *lock(&self.held)).into_iter().map(|held| held.again).collect()
    }

    /// Each thing held now, in words, in the order it was held.
    pub(crate) fn held(&self) -> Vec<String> {
        lock(&self.held).iter().flat_map(|held| held.what.clone()).collect()
    }
}

/// Whether `req` writes out: any method but GET, and a GraphQL request whose operation is a mutation.
fn writes(req: &HttpRequest) -> bool {
    match req.method {
        Method::Get => false,
        Method::Post if req.url.ends_with("/graphql") => serde_json::from_slice::<Value>(&req.body)
            .map_or(true, |body| body["query"].as_str().is_none_or(|query| query.trim_start().starts_with("mutation"))),
        Method::Post | Method::Put | Method::Patch | Method::Delete => true,
    }
}

/// The HTTP a context of Tend's own writes out through: a read goes as asked, a write is held while
/// the switch is off.
pub(crate) struct HeldWrites {
    pub(crate) http: Arc<dyn Http>,
    pub(crate) switch: Arc<Switch>,
    pub(crate) origin: Origin,
}

impl Http for HeldWrites {
    fn send(&self, req: HttpRequest) -> BoxFuture<'_, Result<HttpResponse, HttpFault>> {
        if self.switch.holds(&self.origin) && writes(&req) {
            let what = || format!("writing {:?} {}", req.method, req.url);
            if let Some(waits) = self.switch.hold(&self.origin, what, || None) {
                return futures::future::ready(Err(HttpFault::Unreachable(format!("held: {}", waits.waits_for)))).boxed();
            }
        }
        self.http.send(req)
    }
}
