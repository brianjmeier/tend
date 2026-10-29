use dioxus::prelude::*;
use tend_view::{Data, Dot, Pose, Resolved, resolve};
use tend_wire::next::Face as FaceEntry;

use crate::face::Face;

/// A drawn face names only its session; its callsign, scarf and live state come from the app's
/// data as it renders. A code-only scarf wears the grey ring; a session the data no longer holds
/// shows a quiet grey face that says it is gone.
#[component]
pub fn ShowFace(entry: FaceEntry) -> Element {
    let data = use_context::<Signal<Data>>();
    let data = data.read();
    let agent = data.agents.iter().find(|agent| agent.session == entry.session);
    let face = match agent {
        Some(agent) => {
            let scarf = data.scarves.iter().find(|scarf| scarf.id == agent.scarf);
            let name = scarf.map_or_else(|| agent.scarf.to_string(), |scarf| scarf.name.clone());
            let slot = scarf.filter(|scarf| !scarf.code_only).map_or(0, |scarf| scarf.slot);
            rsx! { Face { callsign: agent.callsign.clone(), scarf: name, scarf_slot: slot, resolved: resolve(&agent.state) } }
        }
        None => {
            let gone = Resolved { dot: Dot::None, pose: Pose::Quiet, word: "gone".to_owned() };
            rsx! { Face { callsign: entry.session.to_string(), scarf: String::new(), scarf_slot: 0, resolved: gone } }
        }
    };
    rsx! {
        span { "data-view": "face", {face} }
    }
}
