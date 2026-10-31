//! A press a station or agent drew: it calls `actions.invoke` with its action and input, is busy
//! until the daemon answers, and shows the refusal in the daemon's words (KI-3).

use std::rc::Rc;

use dioxus::prelude::*;
use serde_json::Value;
use tend_wire::next::{ActionId, Press};

use super::conversation::composer::Call;

/// The daemon's `actions.invoke`.
pub trait Actions {
    fn invoke<'a>(&'a self, action: &'a ActionId, input: &'a Value) -> Call<'a, ()>;
}

/// Where a press stands.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum Pressing {
    #[default]
    Ready,
    Busy,
    Refused(String),
}

/// Runs `press`: busy until the daemon answers, then ready again or refused with why.
pub async fn run(actions: &dyn Actions, press: &Press, set: &mut dyn FnMut(Pressing)) {
    set(Pressing::Busy);
    match actions.invoke(&press.action, &press.input).await {
        Ok(()) => set(Pressing::Ready),
        Err(why) => set(Pressing::Refused(why)),
    }
}

#[component]
pub fn ShowPress(entry: Press) -> Element {
    // shortcut: until C8 names `Rc<dyn Actions>` as a root context, a catalog without one draws the
    // press disabled.
    let actions = try_use_context::<Rc<dyn Actions>>();
    let mut pressing = use_signal(Pressing::default);
    let busy = *pressing.read() == Pressing::Busy;
    let label = entry.label.clone();
    rsx! {
        span { "data-view": "press",
            button {
                r#type: "button",
                disabled: actions.is_none() || busy,
                aria_busy: busy,
                onclick: move |_| {
                    if let Some(actions) = actions.clone() {
                        let press = entry.clone();
                        spawn(async move { run(actions.as_ref(), &press, &mut |now| pressing.set(now)).await });
                    }
                },
                "{label}"
            }
            if let Pressing::Refused(why) = &*pressing.read() {
                span { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}
