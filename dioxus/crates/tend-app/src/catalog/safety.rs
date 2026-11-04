//! The Safety checker's setting. It always stands, so a garden is either reviewing or on Yolo, and
//! the person sets that for each garden on the Safety gate's board. Switching a garden carries every
//! garden made inside it, so that press asks first, naming each.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::Data;
use tend_wire::next::{Garden, GardenId, GardenSafety, SafetySetting};

use super::garden_card::Glyph;
use super::new_garden::GardenVerbs;
use super::press::{Pressing, run};

/// Every garden made inside `garden`, at any depth, whose setting switching it to `to` changes,
/// nearest first, with its name.
pub fn carried(gardens: &[Garden], garden: &GardenId, to: SafetySetting) -> Vec<(GardenId, String)> {
    Garden::inside(gardens, garden).into_iter().filter(|each| each.safety != to).map(|each| (each.id.clone(), each.name.clone())).collect()
}

/// What the confirmation says: its title, what it changes, and its press.
pub fn asking(name: &str, to: SafetySetting, carries: &[(GardenId, String)]) -> (String, String, String) {
    let names = carries.iter().map(|(_, name)| name.as_str()).collect::<Vec<_>>().join(", ");
    let count = carries.len() + 1;
    match to {
        SafetySetting::Yolo => (
            format!("Turn {name} Yolo?"),
            format!("The gardens inside it turn Yolo with it: {names}. Nothing in them is judged until you turn them back."),
            format!("Turn {count} gardens Yolo"),
        ),
        SafetySetting::Reviewing => (
            format!("Turn {name} back to Reviewing?"),
            format!("The gardens inside it go back to Reviewing with it: {names}."),
            format!("Turn {count} gardens back"),
        ),
    }
}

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

/// One garden's row: its name and its setting. A switch that carries gardens made inside it asks
/// first, naming them; one that carries none goes at once.
#[component]
fn SafetyRow(garden: GardenId, name: String, chosen: SafetySetting) -> Element {
    let data = use_context::<Signal<Data>>();
    let verbs = try_use_context::<Rc<dyn GardenVerbs>>();
    let mut pressing = use_signal(Pressing::default);
    let mut confirming = use_signal(|| None::<(SafetySetting, Vec<(GardenId, String)>)>);
    let off = verbs.is_none() || *pressing.read() == Pressing::Busy;
    let switch = {
        let garden = garden.clone();
        move |safety: SafetySetting, carries: Vec<GardenId>| {
            let Some(verbs) = verbs.clone() else { return };
            let switch = GardenSafety { garden: garden.clone(), safety, carries };
            spawn(async move {
                run(verbs.switch_safety(&switch), &mut |now| pressing.set(now)).await;
            });
        }
    };
    let on_pick = {
        let (garden, switch) = (garden.clone(), switch.clone());
        move |setting: SafetySetting| {
            let carries = carried(&data.read().gardens, &garden, setting);
            if carries.is_empty() {
                switch(setting, Vec::new());
            } else {
                confirming.set(Some((setting, carries)));
            }
        }
    };
    let asked = confirming.read().clone();
    rsx! {
        div { "data-setrow": "",
            b { "data-grow": "", "{name}" }
            SafetyBar { chosen, off, on_pick }
        }
        if let Pressing::Refused(why) = &*pressing.read() {
            p { role: "alert", "data-refused": "", "{why}" }
        }
        if let Some((to, carries)) = asked {
            {
                let (title, says, press) = asking(&name, to, &carries);
                let ids: Vec<GardenId> = carries.into_iter().map(|(id, _)| id).collect();
                let switch = switch.clone();
                rsx! {
                    div { "data-scrim": "",
                        onkeydown: move |event| {
                            if event.key() == Key::Escape {
                                event.stop_propagation();
                                confirming.set(None);
                            }
                        },
                        div { role: "alertdialog", aria_modal: "true", aria_label: "{title}", "data-dialog": "", "data-safety-confirm": "",
                            h3 { "{title}" }
                            p { "{says}" }
                            div { "data-dialog-acts": "",
                                button { r#type: "button", "data-btn": "quiet", autofocus: true, onclick: move |_| confirming.set(None),
                                    Glyph { d: "M6 6l12 12M18 6L6 18" }
                                    "Keep as is"
                                }
                                button {
                                    r#type: "button",
                                    "data-btn": "",
                                    onclick: move |_| {
                                        confirming.set(None);
                                        switch(to, ids.clone());
                                    },
                                    Glyph { d: "M5 12l5 5 9-10" }
                                    "{press}"
                                }
                            }
                        }
                    }
                }
            }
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

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used)]

    use super::*;

    fn garden(id: &str, within: Option<&str>, safety: SafetySetting) -> Garden {
        let mut shown = Data::fixture().gardens[0].clone();
        shown.id = id.parse().unwrap();
        shown.name = id.to_uppercase();
        shown.within = within.map(|within| within.parse().unwrap());
        shown.safety = safety;
        shown
    }

    #[test]
    fn a_switch_carries_every_garden_inside_at_any_depth_that_it_changes_and_no_other() {
        let gardens = [
            garden("home", None, SafetySetting::Reviewing),
            garden("billing", Some("home"), SafetySetting::Reviewing),
            garden("tax", Some("billing"), SafetySetting::Reviewing),
            garden("loose", Some("billing"), SafetySetting::Yolo),
            garden("other", Some("home"), SafetySetting::Reviewing),
        ];

        let carries = carried(&gardens, &"billing".parse().unwrap(), SafetySetting::Yolo);
        let (title, says, press) = asking("Billing", SafetySetting::Yolo, &carries);

        assert_eq!(carries, [("tax".parse().unwrap(), "TAX".to_owned())]);
        assert!(carried(&gardens, &"tax".parse().unwrap(), SafetySetting::Yolo).is_empty());
        assert_eq!(carried(&gardens, &"home".parse().unwrap(), SafetySetting::Reviewing).len(), 1, "only loose is not reviewing");
        assert_eq!((title.as_str(), press.as_str()), ("Turn Billing Yolo?", "Turn 2 gardens Yolo"));
        assert!(says.contains("TAX"), "{says}");
    }
}
