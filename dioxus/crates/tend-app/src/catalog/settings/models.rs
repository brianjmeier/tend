//! Settings › Models: Home's ladders, each listing the scarves it serves, and beside them each
//! scarf's fence (F9), edited through the one settings write, with any crossing of a ladder over a
//! fence in the one sentence D6 words it in, its remedy among the words. A scarf never names a
//! ladder; only a ladder names the scarves it serves.

use dioxus::prelude::*;
use tend_view::{Data, ScarfId};

use crate::catalog::setting::{Setting, SettingView};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LadderView {
    pub name: String,
    /// Each rung in words, best first.
    pub rungs: Vec<String>,
    pub serves: Vec<ScarfId>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FenceView {
    pub scarf: ScarfId,
    /// The scarf's fence, `fence.<scarf>` in Home's settings.
    pub fence: SettingView,
    /// Each ladder crossing this fence, as D6's `Crossing::words` says it, remedy and all.
    pub crossings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelsView {
    pub ladders: Vec<LadderView>,
    pub fences: Vec<FenceView>,
}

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
                        p { "{serves(ladder, &data)}" }
                        ol {
                            for (at, rung) in ladder.rungs.iter().enumerate() {
                                li { key: "{at}", "{rung}" }
                            }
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
