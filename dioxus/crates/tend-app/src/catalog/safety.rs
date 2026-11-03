//! The Safety checker's setting. It always stands, so a garden is either reviewing or on Yolo, and
//! the person sets that for each garden on the Safety gate's board.

use std::rc::Rc;

use dioxus::prelude::*;
use serde_json::json;
use tend_view::Data;
use tend_wire::next::{GardenId, SAFETY, SafetySetting};

use super::new_garden::GardenVerbs;
use super::press::{Pressing, run};

/// One press per setting, the chosen one held down.
#[component]
pub fn SafetyBar(chosen: SafetySetting, off: bool, on_pick: EventHandler<SafetySetting>) -> Element {
    rsx! {
        div { "data-statebar": "", role: "group", aria_label: "Safety",
            for (setting, label) in [(SafetySetting::Reviewing, "Reviewing"), (SafetySetting::Yolo, "Yolo")] {
                button { key: "{label}", r#type: "button", aria_pressed: chosen == setting, disabled: off, onclick: move |_| on_pick.call(setting), "{label}" }
            }
        }
    }
}

/// One garden's row: its name and its setting.
#[component]
fn SafetyRow(garden: GardenId, name: String, chosen: SafetySetting) -> Element {
    let verbs = try_use_context::<Rc<dyn GardenVerbs>>();
    let mut pressing = use_signal(Pressing::default);
    let off = verbs.is_none() || *pressing.read() == Pressing::Busy;
    let on_pick = move |setting: SafetySetting| {
        let Some(verbs) = verbs.clone() else { return };
        let garden = garden.clone();
        spawn(async move {
            let value = json!(setting);
            run(verbs.set(&garden, &SAFETY, &[], &value), &mut |now| pressing.set(now)).await;
        });
    };
    rsx! {
        div { "data-setrow": "",
            b { "data-grow": "", "{name}" }
            SafetyBar { chosen, off, on_pick }
        }
        if let Pressing::Refused(why) = &*pressing.read() {
            p { role: "alert", "data-refused": "", "{why}" }
        }
    }
}

/// The Safety gate's Gardens region: every garden, each on its own setting.
#[component]
pub fn ShowSafety() -> Element {
    let data = use_context::<Signal<Data>>();
    let gardens: Vec<_> = data.read().gardens.iter().map(|garden| (garden.id.clone(), garden.name.clone(), garden.safety)).collect();
    rsx! {
        div { "data-own": "safety",
            for (garden, name, chosen) in gardens {
                SafetyRow { key: "{garden}", garden, name, chosen }
            }
        }
    }
}
