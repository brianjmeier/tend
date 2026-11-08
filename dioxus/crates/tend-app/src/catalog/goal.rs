//! A garden's Goal region: its name, what it is for, when it ends, and how its agents stand. Errands
//! is where a new agent starts, so its Goal holds New agent.

use std::rc::Rc;

use dioxus::prelude::*;
use tend_view::{Attention, BoardPath, Data, Garden, GardenId, Step, roll_up};
use tend_wire::next::ERRANDS;

use super::conversation::new_agent::NewAgent;
use super::garden_card::{Glyph, Tile, attention_words};
use super::new_garden::{GardenVerb, GardenVerbs};
use super::press::{Pressing, TRASH, run};

/// What the garden is for, when it has a goal, and when it ends, as one line.
pub fn purpose(garden: &Garden) -> String {
    let ends = match &garden.end_condition {
        Some(end) => format!("Ends when {end}."),
        None => "Ongoing, no end set.".to_owned(),
    };
    match &garden.goal {
        Some(goal) => format!("{}. {ends}", goal.trim_end_matches('.')),
        None => ends,
    }
}

/// The state word, and how it looks: what most needs the person, else that its plan is on track.
fn stands(attention: &Attention, plan: Option<&[Step]>) -> Option<(&'static str, String)> {
    let look = if attention.stalled > 0 {
        "stall"
    } else if attention.waiting > 0 {
        "you"
    } else {
        "work"
    };
    match (look, plan) {
        ("work", Some(_)) => Some(("work", "on track".to_owned())),
        _ => Some(attention_words(attention)).filter(|words| !words.is_empty()).map(|words| (look, words)),
    }
}

/// A garden's one count: how far its plan is, or with no end to reach, how much is open.
pub(super) fn plan_count(track: &[Step], ends: bool) -> String {
    let (total, shipped) = (track.len(), track.iter().filter(|step| **step == Step::Shipped).count());
    if ends { format!("{shipped} of {total} shipped") } else { format!("{} open", total - shipped) }
}

#[component]
pub fn ShowGoal(garden: GardenId) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let Some(shown) = data.garden(&garden) else { return rsx! {} };
    let states: Vec<_> = data.agents.iter().filter(|agent| agent.garden.as_ref() == Some(&garden)).map(|agent| agent.state.clone()).collect();
    let track = data.plan_track(&garden);
    let word = stands(&roll_up(&states), track.as_deref());
    let count = track.as_deref().map(|track| plan_count(track, shown.end_condition.is_some()));
    let name = shown.name.clone();
    rsx! {
        div { "data-own": "goal",
            div {
                h2 {
                    Tile { slot: shown.slot, large: true }
                    "{shown.name}"
                }
                p { {purpose(shown)} }
            }
            if word.is_some() || count.is_some() {
                div { "data-goal-stands": "",
                    if let Some((look, word)) = word {
                        span { "data-st": look, "{word}" }
                    }
                    if let Some(count) = count {
                        span { "data-goal-count": "", "{count}" }
                    }
                }
            }
            if garden == ERRANDS {
                NewAgent { garden: garden.clone() }
            } else {
                DeleteGarden { garden: garden.clone(), name }
            }
        }
    }
}

/// Delete garden, which asks first, as `04-menus-feedback` draws it. Done, the board rises to Home.
#[component]
fn DeleteGarden(garden: GardenId, name: String) -> Element {
    let verbs = try_use_context::<Rc<dyn GardenVerbs>>();
    let mut path = use_context::<Signal<BoardPath>>();
    let mut asking = use_signal(|| false);
    let mut pressing = use_signal(Pressing::default);
    let busy = *pressing.read() == Pressing::Busy;
    rsx! {
        button { r#type: "button", "data-btn": "sm-quiet", onclick: move |_| asking.set(true),
            Glyph { d: TRASH }
            "Delete garden"
        }
        if asking() {
            div { "data-scrim": "",
                onkeydown: move |event| {
                    if event.key() == Key::Escape {
                        event.stop_propagation();
                        asking.set(false);
                    }
                },
                div { role: "alertdialog", aria_modal: "true", aria_label: "Delete garden", "data-dialog": "",
                    h3 { "Delete {name}?" }
                    p { "Its plan and notes go. Its PRs stay on the code host." }
                    if let Pressing::Refused(why) = &*pressing.read() {
                        p { role: "alert", "data-refused": "", "{why}" }
                    }
                    div { "data-dialog-acts": "",
                        button { r#type: "button", "data-btn": "quiet", autofocus: true, onclick: move |_| asking.set(false),
                            Glyph { d: "M6 6l12 12M18 6L6 18" }
                            "Keep it"
                        }
                        button { r#type: "button", "data-btn": "danger", disabled: verbs.is_none() || busy, aria_busy: busy,
                            onclick: move |_| {
                                if let Some(verbs) = verbs.clone() {
                                    let verb = GardenVerb::Delete(garden.clone());
                                    spawn(async move {
                                        run(verbs.act(&verb), &mut |now| pressing.set(now)).await;
                                        if *pressing.peek() == Pressing::Ready {
                                            asking.set(false);
                                            path.write().rise();
                                        }
                                    });
                                }
                            },
                            Glyph { d: TRASH }
                            "Delete garden"
                        }
                    }
                }
            }
        }
    }
}
