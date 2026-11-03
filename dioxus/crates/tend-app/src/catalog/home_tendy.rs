//! Home's Tendy region: the Home Tendy's conversation under the largest face in the product, in
//! Home's blue scarf. The composer is the invitation; there is nothing to take over here.

use dioxus::prelude::*;
use tend_view::{Data, SessionId, resolve};

use super::conversation::composer::Composer;
use super::conversation::rows::{RowView, Rows};
use super::conversation::{said_in, use_rows};
use crate::face::{Edition, Face};

#[component]
pub fn ShowHomeTendy(session: SessionId) -> Element {
    let data = use_context::<Signal<Data>>();
    let (rows, unread) = use_rows(&session);
    let resolved = data.read().agents.iter().find(|agent| agent.session == session).map(|agent| resolve(&agent.state));
    let Some(resolved) = resolved else { return rsx! {} };
    let face = rsx! { Face { callsign: "Tendy", scarf: "", edition: Edition::Blue, resolved } };
    let rows = rows();
    let said = said_in(&rows);
    let spoken = rows.iter().any(|row| matches!(row, RowView::Agent { .. }));
    rsx! {
        div { "data-own": "homeTendy",
            if !spoken {
                div { "data-turn-row": "", {face.clone()} }
            }
            div { "data-chat-scroll": "", Rows { session: session.clone(), rows, face } }
            if let Some(why) = unread() {
                p { role: "alert", "data-unread": "", "{why}" }
            }
            Composer { key: "{session}", session, to: "Talk to Tendy", said }
        }
    }
}
