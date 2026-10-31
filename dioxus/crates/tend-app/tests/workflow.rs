//! The workflow region (A25), drawn from fixture `WorkflowView`s.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render};
use tend_app::catalog::workflow::{Edge, Phase, Workflow, WorkflowProps, WorkflowView, board_of, place};
use tend_view::{BoardPath, SessionId, Subject};

fn s(id: &str) -> SessionId {
    id.parse().unwrap()
}

fn refunds() -> WorkflowView {
    WorkflowView {
        phases: vec![
            Phase { name: "Spec".to_owned(), nodes: vec![s("s-calm-otter")] },
            Phase { name: "Build".to_owned(), nodes: vec![s("s-bold-finch"), s("s-quiet-heron")] },
            Phase { name: "Check".to_owned(), nodes: vec![s("s-swift-wren")] },
        ],
        edges: vec![
            Edge { from: s("s-calm-otter"), to: s("s-bold-finch"), label: "hands off".to_owned() },
            Edge { from: s("s-bold-finch"), to: s("s-swift-wren"), label: "checked by".to_owned() },
            Edge { from: s("s-swift-wren"), to: s("s-bold-finch"), label: "sends back".to_owned() },
            Edge { from: s("s-quiet-heron"), to: s("s-bold-finch"), label: "waits on".to_owned() },
        ],
    }
}

fn shown(view: WorkflowView) -> El {
    render(Workflow, WorkflowProps { view }, BoardPath::home())
}

#[test]
fn each_phase_is_a_column_of_its_tendies_faces_in_order() {
    let page = shown(refunds());

    let phases = page.with("data-phase");
    assert_eq!(phases.iter().map(|phase| phase.tagged("h3")[0].words()).collect::<Vec<_>>(), ["Spec", "Build", "Check"]);
    let nodes: Vec<Vec<&str>> = phases.iter().map(|phase| phase.with("data-node").iter().map(|node| node.attr("data-node").unwrap()).collect()).collect();
    assert_eq!(nodes, [vec!["s-calm-otter"], vec!["s-bold-finch", "s-quiet-heron"], vec!["s-swift-wren"]]);
}

#[test]
fn a_node_wears_its_scarfs_ring_and_its_live_state() {
    let page = shown(refunds());

    let finch = page.with("data-node").into_iter().find(|node| node.attr("data-node") == Some("s-bold-finch")).unwrap();
    let face = &finch.with("data-face")[0];
    assert_eq!(face.attr("aria-label"), Some("bold-finch, Builder, building"));
    assert_eq!(face.attr("style"), Some("--scarf: var(--color-station-1-mark)"));
    let heron = page.with("data-node").into_iter().find(|node| node.attr("data-node") == Some("s-quiet-heron")).unwrap();
    assert_eq!(heron.with("data-state-dot")[0].attr("data-state-dot"), Some("stall"));
}

#[test]
fn a_press_on_a_node_opens_that_tendys_board() {
    let mut path = BoardPath::home();

    path.open(board_of(&s("s-bold-finch")));

    assert_eq!(path.subjects().last(), Some(&Subject::Agent(s("s-bold-finch"))));
    assert!(shown(refunds()).with("data-node").iter().all(|node| node.tag == "button" && node.attr("onclick").is_some()));
}

#[test]
fn every_edge_is_a_line_between_its_nodes_centres_and_a_sentence_in_the_workflows_own_words() {
    let view = refunds();
    assert_eq!(place(&view).get(&s("s-quiet-heron")), Some(&(1, 1)));

    let page = shown(view);

    let lines = page.tagged("line");
    assert_eq!(["x1", "y1", "x2", "y2"].map(|at| lines[0].attr(at).unwrap()), ["50", "50", "150", "50"]);
    assert_eq!(page.tagged("svg")[0].attr("viewBox"), Some("0 0 300 200"));
    let said: Vec<_> = page.with("data-edge-list")[0].tagged("li").iter().map(|item| item.words()).collect();
    assert_eq!(
        said,
        [
            "calm-otter → bold-finch: hands off",
            "bold-finch → swift-wren: checked by",
            "swift-wren → bold-finch: sends back",
            "quiet-heron → bold-finch: waits on",
        ]
    );
}

#[test]
fn an_edge_to_a_node_the_view_does_not_place_draws_no_line() {
    let mut view = refunds();
    view.edges.push(Edge { from: s("s-calm-otter"), to: s("s-nobody"), label: "hands off".to_owned() });

    assert_eq!(shown(view).tagged("line").len(), 4);
}

#[test]
fn the_region_offers_nothing_to_edit_only_presses_that_open_boards() {
    let page = shown(refunds());

    assert!(page.tagged("input").is_empty() && page.tagged("textarea").is_empty());
    assert_eq!(page.tagged("button").len(), page.with("data-node").len());
}
