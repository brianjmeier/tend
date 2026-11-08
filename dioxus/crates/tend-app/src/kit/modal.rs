//! A modal dialog on the `dialog` primitive. It stays mounted while closed, so its focus trap can
//! hand the focus back to what had it when Esc, a click outside or `on_close` closes it, and the
//! board under it never hears that Esc.

use dioxus::prelude::*;
use dioxus_primitives::dialog::{DialogContent, DialogRoot, DialogTitle};

#[component]
pub fn Modal(open: bool, label: String, look: &'static str, on_close: EventHandler<()>, children: Element) -> Element {
    rsx! {
        DialogRoot {
            open: Some(open),
            on_open_change: move |open: bool| {
                if !open {
                    on_close.call(());
                }
            },
            DialogContent { class: "", "data-modal": look,
                DialogTitle { class: "sr-only", {label} }
                div {
                    "data-modal-keys": "",
                    onkeydown: move |event: KeyboardEvent| {
                        if event.key() == Key::Escape {
                            event.stop_propagation();
                        }
                    },
                    {children}
                }
            }
        }
    }
}
