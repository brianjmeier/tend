//! Settings › Updates: the update line the board shows, Install when a build is ready
//! (`updates.install`) and Switch now while it waits for idle conversations (`updates.switch`).

use std::rc::Rc;

use dioxus::prelude::*;

use crate::catalog::conversation::composer::Call;
use crate::catalog::press::Pressing;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdatePress {
    /// A build is ready: install it once conversations are idle.
    Install,
    /// A build waits for conversations: switch now, cutting them off.
    SwitchNow,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdatesView {
    /// `updates.status`'s line, as `alpha.86 ready`.
    pub line: String,
    pub press: Option<UpdatePress>,
}

/// The daemon's `updates.install` and `updates.switch`.
pub trait UpdatePresses {
    fn press(&self, press: UpdatePress) -> Call<'_, ()>;
}

/// Runs `press`: busy until the daemon answers, then ready again or refused with why.
pub async fn run(presses: &dyn UpdatePresses, press: UpdatePress, set: &mut dyn FnMut(Pressing)) {
    set(Pressing::Busy);
    match presses.press(press).await {
        Ok(()) => set(Pressing::Ready),
        Err(why) => set(Pressing::Refused(why)),
    }
}

#[component]
pub fn Updates(u: UpdatesView) -> Element {
    // shortcut: until C8 names `Rc<dyn UpdatePresses>` as a root context, the press is drawn
    // disabled without one.
    let presses = try_use_context::<Rc<dyn UpdatePresses>>();
    let mut pressing = use_signal(Pressing::default);
    let busy = *pressing.read() == Pressing::Busy;
    rsx! {
        div { "data-updates": "",
            p { "data-update-line": "", "{u.line}" }
            if let Some(press) = u.press {
                button {
                    r#type: "button",
                    disabled: presses.is_none() || busy,
                    aria_busy: busy,
                    onclick: move |_| {
                        if let Some(presses) = presses.clone() {
                            spawn(async move { run(presses.as_ref(), press, &mut |now| pressing.set(now)).await });
                        }
                    },
                    match press {
                        UpdatePress::Install => "Install",
                        UpdatePress::SwitchNow => "Switch now",
                    }
                }
            }
            if let Pressing::Refused(why) = &*pressing.read() {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}
