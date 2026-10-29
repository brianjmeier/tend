use dioxus::prelude::*;
use dioxus_primitives::radio_group::{RadioGroup, RadioItem};

use crate::model::{BoardView, Drawn, Look, ViewModel};

const STYLE: &str = r#"
:root { --paper: #f7f5f0; --ink: #24211c; --line: #c9c3b8; --muted: #6f685d; --card: #fff; }
@media (prefers-color-scheme: dark) { :root { --paper: #1b1a18; --ink: #ece8e1; --line: #4a463f; --muted: #a39b8e; --card: #26241f; } }
body { margin: 0; background: var(--paper); color: var(--ink); font: 13px system-ui; }
.screen { display: grid; grid-template-columns: 220px 1fr 340px; height: 100vh; }
.sessions { border-right: 1px solid var(--line); padding: 12px; overflow: auto; display: flex; flex-direction: column; gap: 4px; }
.session { text-align: left; background: none; border: 1px solid transparent; border-radius: 6px; padding: 6px 8px; color: inherit; font: inherit; }
.session[data-state="checked"] { border-color: var(--line); background: var(--card); }
.session small { display: block; color: var(--muted); }
.board { overflow: hidden; } .board svg { width: 100%; height: 100%; }
.board .shape { fill: var(--card); stroke: var(--line); } .board .stroke { fill: none; stroke: var(--muted); stroke-width: 1.5; }
.board .placeholder { fill: none; stroke: var(--line); stroke-dasharray: 6 4; } .board text { fill: var(--ink); }
.chat { border-left: 1px solid var(--line); padding: 12px; overflow: auto; }
.turn { margin: 0 0 10px; white-space: pre-wrap; } .turn b { display: block; color: var(--muted); font-weight: 500; }
.empty, .problem { color: var(--muted); padding: 12px; }
"#;

/// `children` sits under the picked session's turns: the composer, where the root mounts one.
#[component]
pub fn Screen(model: ViewModel, on_pick: EventHandler<String>, children: Element) -> Element {
    rsx! {
        style { {STYLE} }
        div { class: "screen",
            nav { class: "sessions",
                for problem in model.problems.iter() {
                    p { class: "problem", "{problem}" }
                }
                if model.sessions.is_empty() {
                    p { class: "empty", "No sessions yet" }
                }
                RadioGroup { value: model.picked.clone(), on_value_change: move |id| on_pick.call(id), aria_label: "Sessions",
                    for (index, row) in model.sessions.iter().enumerate() {
                        RadioItem { key: "{row.id}", class: "session", value: row.id.clone(), index, "data-session": "{row.id}",
                            "{row.name}"
                            small { if row.alive { "{row.detail}" } else { "{row.detail} · ended" } }
                        }
                    }
                }
            }
            main { class: "board",
                match model.board {
                    Some(board) => rsx! { Board { board } },
                    None => rsx! { p { class: "empty", "No board" } },
                }
            }
            section { class: "chat", "data-picked": model.picked.clone().unwrap_or_default(),
                for (index, turn) in model.turns.iter().enumerate() {
                    p { key: "{index}", class: "turn", "data-turn": "{turn.role}",
                        b { "{turn.role}" }
                        "{turn.text}"
                    }
                }
                {children}
            }
        }
    }
}

#[component]
fn Board(board: BoardView) -> Element {
    rsx! {
        svg { view_box: "{board.view_box}", "aria-label": "{board.name}",
            defs {
                marker { id: "arrow", "viewBox": "0 0 10 10", "refX": "9", "refY": "5", "markerWidth": "8", "markerHeight": "8", orient: "auto-start-reverse",
                    path { d: "M0,0 L10,5 L0,10 z", fill: "currentColor" }
                }
            }
            for drawn in board.shapes.iter() {
                Shape { key: "{drawn.id}", drawn: drawn.clone() }
            }
        }
    }
}

#[component]
fn Shape(drawn: Drawn) -> Element {
    let anchor = (drawn.look != Look::Text).then_some("middle");
    rsx! {
        g { "data-shape": "{drawn.id}",
            match drawn.look {
                Look::Rect { x, y, w, h } => rsx! { rect { class: "shape", x, y, width: w, height: h, rx: 8 } },
                Look::Ellipse { cx, cy, rx, ry } => rsx! { ellipse { class: "shape", cx, cy, rx, ry } },
                Look::Polygon { points } => rsx! { polygon { class: "shape", points } },
                Look::Polyline { points, arrow } => rsx! {
                    polyline { class: "stroke", points, marker_end: if arrow { "url(#arrow)" } }
                },
                Look::Placeholder { x, y, w, h } => rsx! {
                    rect { class: "placeholder", "data-placeholder": "{drawn.id}", x, y, width: w, height: h, rx: 8 }
                },
                Look::Text => rsx! {},
            }
            if let Some(label) = drawn.label {
                text { x: label.x, y: label.y, "text-anchor": anchor, "dominant-baseline": anchor, "{label.text}" }
            }
        }
    }
}
