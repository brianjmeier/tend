//! Settings › Models: Home's ladders, each listing the scarves it serves, and beside them each
//! scarf's fence (F9), edited through the one settings write, with any crossing of a ladder over a
//! fence in words: the scarf, the ladder, the rung it refuses, why, and what clears it. A scarf
//! never names a ladder; only a ladder names the scarves it serves.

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

/// A ladder rung a scarf's fence refuses.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Crossing {
    pub ladder: String,
    pub rung: String,
    pub why: String,
    /// What the person changes to clear it, in the daemon's words.
    pub remedy: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FenceView {
    pub scarf: ScarfId,
    /// The scarf's fence, `fence.<scarf>` in Home's settings.
    pub fence: SettingView,
    pub crossings: Vec<Crossing>,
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

/// A crossing as one sentence naming the scarf, the ladder, the refused rung, why, and the remedy.
pub fn crossing(scarf: &str, c: &Crossing) -> String {
    format!("{} crosses {scarf}'s fence at {}: {}. {}", c.ladder, c.rung, c.why, c.remedy)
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
                        for c in crossings.iter() {
                            p { key: "{c.ladder}.{c.rung}", role: "alert", "data-crossing": "", "{crossing(&name_of(&scarf, &data), c)}" }
                        }
                    }
                }
            }
        }
    }
}
