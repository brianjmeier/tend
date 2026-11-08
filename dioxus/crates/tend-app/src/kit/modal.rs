//! A modal dialog on the `dialog` or `alert_dialog` primitive. It stays mounted while closed, so its
//! focus trap can hand the focus back to what had it when Esc, a click outside or `on_close` closes
//! it, and the board under it never hears that Esc.

use std::rc::Rc;

use dioxus::prelude::*;
use dioxus_primitives::alert_dialog::{AlertDialogContent, AlertDialogDescription, AlertDialogRoot, AlertDialogTitle};
use dioxus_primitives::dialog::{DialogContent, DialogDescription, DialogRoot, DialogTitle};

/// What closes a modal besides its own presses.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Closes {
    /// Esc or a click outside.
    Anywhere,
    /// Esc only: the person answers it, as an `alertdialog`.
    ByAnswer,
}

/// The press that opens a modal. It takes the focus as it is pressed, which WebKit does not give a
/// button, so the modal has it to hand back.
#[derive(Clone, Copy)]
pub struct Opener(Signal<Option<Rc<MountedData>>>);

pub fn use_opener() -> Opener {
    Opener(use_signal(|| None))
}

impl Opener {
    pub fn mounted(self) -> impl FnMut(MountedEvent) {
        move |event| self.holds(event.data())
    }

    pub fn holds(self, press: Rc<MountedData>) {
        let Opener(mut held) = self;
        held.set(Some(press));
    }

    pub async fn focus(self) {
        let held = self.0.peek().clone();
        if let Some(press) = held {
            let _ = press.set_focus(true).await;
        }
    }

    /// The press's click: it takes the focus, then opens `open`.
    pub fn opens(self, mut open: Signal<bool>) -> impl FnMut(MouseEvent) {
        move |_| {
            spawn(async move {
                self.focus().await;
                open.set(true);
            });
        }
    }
}

/// A modal under its `title`, and `says` as its description when it has one.
#[component]
pub fn Modal(open: bool, title: String, says: Option<String>, look: &'static str, closes: Closes, on_close: EventHandler<()>, children: Element) -> Element {
    let on_open_change = move |open: bool| {
        if !open {
            on_close.call(());
        }
    };
    let held = rsx! {
        div {
            "data-modal-keys": "",
            onkeydown: move |event: KeyboardEvent| {
                if event.key() == Key::Escape {
                    event.stop_propagation();
                }
            },
            {children}
        }
    };
    match closes {
        Closes::Anywhere => rsx! {
            DialogRoot { open: Some(open), on_open_change, "data-modal-root": look,
                DialogContent { class: "", "data-modal": look,
                    DialogTitle { {title} }
                    if let Some(says) = says {
                        DialogDescription { {says} }
                    }
                    {held}
                }
            }
        },
        Closes::ByAnswer => rsx! {
            AlertDialogRoot { open: Some(open), on_open_change, "data-modal-root": look,
                AlertDialogContent { class: "", "data-modal": look,
                    AlertDialogTitle { {title} }
                    if let Some(says) = says {
                        AlertDialogDescription { {says} }
                    }
                    {held}
                }
            }
        },
    }
}
