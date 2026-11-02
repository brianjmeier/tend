//! The gate's refusals (D28): each call the safety gate refused, newest first, naming the agent that
//! made it, what it ran and why it was refused. The person dismisses one; dismissed ones fold away
//! under their count. Read again every [`READ_EVERY`] where the root gives the daemon and a clock.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::Data;
use tend_wire::next::{CheckId, RefusalRecord, RefusedKind};

use super::conversation::READ_EVERY;
use super::conversation::composer::{Call, ComposerPorts};

/// The daemon's `refusals.list` and `refusals.dismiss`.
pub trait Refusals {
    fn list(&self) -> Call<'_, Vec<RefusalRecord>>;
    fn dismiss<'a>(&'a self, check: &'a CheckId) -> Call<'a, ()>;
}

/// A refusal's row: who made the call, what kind, and when.
fn head(record: &RefusalRecord, data: &Data) -> String {
    let agent = data.agents.iter().find(|agent| agent.session == record.session);
    let who = agent.map_or_else(|| record.session.to_string(), |agent| agent.callsign.clone());
    let kind = match record.kind {
        RefusedKind::Command => "command",
        RefusedKind::Tool => "tool call",
    };
    format!("{who} · {kind} · {}", record.at)
}

/// The refusals the daemon listed: open ones with a Dismiss press, dismissed ones folded.
#[component]
pub fn RefusalRows(records: Vec<RefusalRecord>, on_dismiss: EventHandler<CheckId>, off: bool) -> Element {
    let data = use_context::<Signal<Data>>();
    let (dismissed, open): (Vec<_>, Vec<_>) = records.into_iter().partition(|record| record.dismissed);
    let row = |record: RefusalRecord, press: bool| {
        let check = record.check.clone();
        rsx! {
            li { key: "{record.check}", "data-refusal": "{record.check}",
                p { "data-refusal-head": "", "{head(&record, &data.read())}" }
                code { "{record.subject}" }
                p { "{record.reason}" }
                if press {
                    button { r#type: "button", disabled: off, onclick: move |_| on_dismiss(check.clone()), "Dismiss" }
                }
            }
        }
    };
    rsx! {
        section { "data-refusals": "", aria_label: "Refused calls",
            h2 { "Refused calls" }
            if open.is_empty() {
                p { "Nothing refused" }
            }
            ul {
                for record in open {
                    {row(record, true)}
                }
            }
            if !dismissed.is_empty() {
                details { "data-dismissed": "",
                    summary { "{dismissed.len()} dismissed" }
                    ul {
                        for record in dismissed {
                            {row(record, false)}
                        }
                    }
                }
            }
        }
    }
}

/// The settings board's refusals region.
#[component]
pub fn ShowRefusals() -> Element {
    let (refusals, ports) = (try_use_context::<Rc<dyn Refusals>>(), try_use_context::<ComposerPorts>());
    let mut records = use_signal(Vec::<RefusalRecord>::new);
    let mut refused = use_signal(|| None::<String>);
    let reading = refusals.clone();
    use_future(move || {
        let (refusals, ports) = (reading.clone(), ports.clone());
        async move {
            let (Some(refusals), Some(ports)) = (refusals, ports) else { return };
            loop {
                match refusals.list().await {
                    Ok(read) if *records.peek() != read => records.set(read),
                    Ok(_) => {}
                    Err(why) => refused.set(Some(why)),
                }
                ports.timers.sleep_until(ports.clock.now() + READ_EVERY).await;
            }
        }
    });
    let off = refusals.is_none();
    let dismiss = move |check: CheckId| {
        if let Some(refusals) = refusals.clone() {
            spawn(async move {
                match refusals.dismiss(&check).await {
                    Ok(()) => records.write().iter_mut().filter(|record| record.check == check).for_each(|record| record.dismissed = true),
                    Err(why) => refused.set(Some(why)),
                }
            });
        }
    };
    rsx! {
        div { "data-own": "refusals",
            RefusalRows { records: records(), on_dismiss: dismiss, off }
            if let Some(why) = refused() {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}
