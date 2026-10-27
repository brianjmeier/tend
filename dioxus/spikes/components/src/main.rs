use dioxus::prelude::*;
use dioxus_primitives::combobox::{
    Combobox, ComboboxEmpty, ComboboxInput, ComboboxList, ComboboxOption,
};
use dioxus_primitives::dialog::{DialogContent, DialogDescription, DialogRoot, DialogTitle};

const STATIONS: &[&str] = &["Workers", "PRs", "Pantry", "Backlog", "Upkeep"];

fn main() {
    dioxus::launch(App);
}

#[component]
fn App() -> Element {
    let mut open = use_signal(|| false);
    let mut picked = use_signal(|| None::<String>);

    rsx! {
        main {
            button { id: "open-dialog", onclick: move |_| open.set(true), "Open dialog" }
            DialogRoot { open: open(), on_open_change: move |v| open.set(v),
                DialogContent {
                    DialogTitle { "Spike dialog" }
                    DialogDescription { "Focus should land inside and return on Esc." }
                    button { id: "close-dialog", onclick: move |_| open.set(false), "Close" }
                }
            }
            Combobox::<String> {
                on_value_change: move |v| picked.set(v),
                ComboboxInput { aria_label: "Station", placeholder: "Pick a station" }
                ComboboxList { aria_label: "Stations",
                    ComboboxEmpty { "No station" }
                    for (i, name) in STATIONS.iter().enumerate() {
                        ComboboxOption::<String> {
                            index: i,
                            value: name.to_string(),
                            text_value: name.to_string(),
                            "{name}"
                        }
                    }
                }
            }
            p { id: "picked", "{picked().unwrap_or_default()}" }
        }
    }
}
