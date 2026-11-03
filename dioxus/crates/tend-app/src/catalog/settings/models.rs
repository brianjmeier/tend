//! Settings › Models: Home's ladders, each listing the scarves it serves, and beside them each
//! scarf's fence (F9), edited through the one settings write, with any crossing of a ladder over a
//! fence in the one sentence D6 words it in, its remedy among the words. A scarf never names a
//! ladder; only a ladder names the scarves it serves.

use dioxus::prelude::*;
use tend_view::{Data, Dot, Pose, Resolved, ScarfId};

use crate::catalog::setting::Setting;
use crate::face::{Edition, Face};

/// Each ladder with its rungs in words and the scarves it serves, each scarf's fence with any
/// crossing of it, and the models on offer, as `models.view` answers.
pub use tend_wire::next::{FenceView, LadderView, ModelsView};

fn name_of(scarf: &ScarfId, data: &Data) -> String {
    data.scarves.iter().find(|info| info.id == *scarf).map_or_else(|| scarf.to_string(), |info| info.name.clone())
}

/// A ladder's served scarves in words.
pub fn serves(ladder: &LadderView, data: &Data) -> String {
    match ladder.serves.as_slice() {
        [] => "Serves no scarf".to_owned(),
        scarves => format!("Serves {}", scarves.iter().map(|scarf| name_of(scarf, data)).collect::<Vec<_>>().join(", ")),
    }
}

fn face(scarf: &ScarfId, data: &Data) -> Element {
    let info = data.scarves.iter().find(|info| info.id == *scarf);
    let edition = info.map_or(Edition::Grey, Edition::of);
    let name = name_of(scarf, data);
    let resolved = Resolved { dot: Dot::None, pose: Pose::Quiet, word: String::new() };
    rsx! { Face { key: "{scarf}", callsign: name.clone(), scarf: name, edition, resolved } }
}

#[component]
pub fn Models(view: ModelsView) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    rsx! {
        div { "data-models": "",
            ul { "data-ladders": "",
                for ladder in view.ladders.iter() {
                    li { key: "{ladder.name}", "data-ladder": "{ladder.name}",
                        h3 { "{ladder.name}" }
                        for scarf in ladder.serves.iter() {
                            {face(scarf, &data)}
                        }
                        p { "{serves(ladder, &data)}" }
                        ol {
                            for (at, rung) in ladder.rungs.iter().enumerate() {
                                li { key: "{at}", "{rung}" }
                            }
                        }
                    }
                }
            }
            details { "data-fold": "",
                summary { "Models on offer and each scarf's fence" }
            if !view.offered.is_empty() {
                section { "data-offered": "", aria_label: "Models on offer",
                    h3 { "On offer" }
                    ul {
                        for model in view.offered.iter() {
                            li { key: "{model}", "{model}" }
                        }
                    }
                }
            }
            ul { "data-fences": "",
                for FenceView { scarf, fence, crossings } in view.fences.iter().cloned() {
                    li { key: "{scarf}", "data-fence": "{scarf}",
                        h3 { "{name_of(&scarf, &data)}" }
                        Setting { s: fence }
                        for words in crossings {
                            p { key: "{words}", role: "alert", "data-crossing": "", "{words}" }
                        }
                    }
                }
            }
            }
        }
    }
}
