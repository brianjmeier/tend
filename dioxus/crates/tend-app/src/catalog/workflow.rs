//! The workflow region: the phases as columns, each node a Tendy's face in its scarf's ring with
//! its live state, and the edges between them, each named by the workflow that drew it.
//! A press on a node opens that Tendy's board. It is drawn only from the `WorkflowView` the
//! workflow's code and run produce (KI-25); nothing on it is edited by hand.

use std::collections::BTreeMap;

use dioxus::prelude::*;
use tend_view::{BoardPath, Data, SessionId, Subject, View};
use tend_wire::next::Face;

use super::Show;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Phase {
    pub name: String,
    pub nodes: Vec<SessionId>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Edge {
    pub from: SessionId,
    pub to: SessionId,
    /// What the workflow calls this edge; the region reads no meaning into it.
    pub label: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WorkflowView {
    pub phases: Vec<Phase>,
    pub edges: Vec<Edge>,
}

/// Each node's place: its phase's column and its row within the phase.
pub fn place(view: &WorkflowView) -> BTreeMap<SessionId, (usize, usize)> {
    view.phases.iter().enumerate().flat_map(|(column, phase)| phase.nodes.iter().enumerate().map(move |(row, node)| (node.clone(), (column, row)))).collect()
}

/// The board a press on `node` opens: that Tendy's own.
pub fn board_of(node: &SessionId) -> Subject {
    Subject::Agent(node.clone())
}

/// One cell of the edge drawing; a node's centre sits in the middle of its cell.
const CELL: usize = 100;

#[component]
pub fn Workflow(view: WorkflowView) -> Element {
    let mut path = use_context::<Signal<BoardPath>>();
    let data = use_context::<Signal<Data>>();
    let places = place(&view);
    let columns = view.phases.len().max(1);
    let rows = view.phases.iter().map(|phase| phase.nodes.len()).max().unwrap_or(0).max(1);
    let centre = |at: usize| at * CELL + CELL / 2;
    let callsign = |session: &SessionId| {
        data.read().agents.iter().find(|agent| agent.session == *session).map_or_else(|| session.to_string(), |agent| agent.callsign.clone())
    };
    let lines: Vec<_> = view
        .edges
        .iter()
        .filter_map(|edge| {
            let (from, to) = (places.get(&edge.from)?, places.get(&edge.to)?);
            Some((centre(from.0), centre(from.1), centre(to.0), centre(to.1)))
        })
        .collect();
    let said: Vec<_> = view.edges.iter().map(|edge| format!("{} → {}: {}", callsign(&edge.from), callsign(&edge.to), edge.label)).collect();
    rsx! {
        section { "data-workflow": "", aria_label: "Workflow", style: "--phases: {columns}",
            svg { "data-edges": "", "aria-hidden": "true", view_box: "0 0 {columns * CELL} {rows * CELL}", preserve_aspect_ratio: "none",
                for (at, (x1, y1, x2, y2)) in lines.into_iter().enumerate() {
                    line { key: "{at}", x1: "{x1}", y1: "{y1}", x2: "{x2}", y2: "{y2}" }
                }
            }
            for (at, Phase { name, nodes }) in view.phases.into_iter().enumerate() {
                div { key: "{at}", "data-phase": "",
                    h3 { "{name}" }
                    for session in nodes {
                        button {
                            key: "{session}",
                            r#type: "button",
                            "data-node": "{session}",
                            onclick: {
                                let session = session.clone();
                                move |_| path.write().open(board_of(&session))
                            },
                            Show { view: View::Face(Face { session: session.clone() }) }
                        }
                    }
                }
            }
            ul { "data-edge-list": "",
                for (at, words) in said.into_iter().enumerate() {
                    li { key: "{at}", "{words}" }
                }
            }
        }
    }
}
