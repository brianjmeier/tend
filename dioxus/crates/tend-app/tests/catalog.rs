#![allow(clippy::unwrap_used, clippy::expect_used)]

use dioxus::dioxus_core::{AttributeValue, DynamicNode, ScopeId, TemplateAttribute, TemplateNode, VNode, VirtualDom};
use dioxus::prelude::Signal;
use tend_app::catalog::{Show, ShowProps};
use tend_view::Data;
use tend_wire::next::{Card, List, Row, Stack, View};

const VIEWS: &str = include_str!("../../tend-wire/fixtures/next/view.json");

fn drawn() -> Vec<View> {
    let views: Vec<View> = serde_json::from_str(VIEWS).unwrap();
    views.into_iter().flat_map(with_nested).collect()
}

fn with_nested(view: View) -> Vec<View> {
    let nested = match &view {
        View::Stack(Stack { items }) | View::Row(Row { items }) | View::Card(Card { items }) | View::List(List { items }) => items.clone(),
        View::Grid(grid) => grid.rows.iter().flat_map(|row| row.cells.clone()).collect(),
        _ => Vec::new(),
    };
    std::iter::once(view).chain(nested.into_iter().flat_map(with_nested)).collect()
}

fn shown(view: View) -> Vec<String> {
    let mut dom = VirtualDom::new_with_props(Show, ShowProps { view });
    let data = dom.in_scope(ScopeId::ROOT, || Signal::new(Data::fixture()));
    dom.provide_root_context(data);
    dom.rebuild_in_place();
    let mut kinds = Vec::new();
    walk(&dom, dom.base_scope().root_node(), &mut kinds);
    kinds
}

fn walk(dom: &VirtualDom, vnode: &VNode, kinds: &mut Vec<String>) {
    vnode.template.roots.iter().for_each(|root| node(dom, vnode, root, kinds));
}

fn node(dom: &VirtualDom, vnode: &VNode, at: &TemplateNode, kinds: &mut Vec<String>) {
    match at {
        TemplateNode::Element { attrs, children, .. } => {
            kinds.extend(attrs.iter().flat_map(|attr| marked(vnode, attr)));
            children.iter().for_each(|child| node(dom, vnode, child, kinds));
        }
        TemplateNode::Text { .. } => {}
        TemplateNode::Dynamic { id } => match &vnode.dynamic_nodes[*id] {
            DynamicNode::Component(component) => walk(dom, component.mounted_scope(*id, vnode, dom).unwrap().root_node(), kinds),
            DynamicNode::Fragment(nodes) => nodes.iter().for_each(|nested| walk(dom, nested, kinds)),
            DynamicNode::Text(_) | DynamicNode::Placeholder(_) => {}
        },
    }
}

fn marked(vnode: &VNode, attr: &TemplateAttribute) -> Vec<String> {
    match attr {
        TemplateAttribute::Static { name, value, .. } if *name == "data-view" => vec![value.to_string()],
        TemplateAttribute::Static { .. } => Vec::new(),
        TemplateAttribute::Dynamic { id } => vnode.dynamic_attrs[*id]
            .iter()
            .filter(|attr| attr.name == "data-view")
            .filter_map(|attr| match &attr.value {
                AttributeValue::Text(text) => Some(text.clone()),
                _ => None,
            })
            .collect(),
    }
}

#[test]
fn show_draws_every_entry_a_draw_can_name_through_that_entrys_own_component() {
    for view in drawn() {
        let kind = view.kind().unwrap_or("unknown");

        let shown = shown(view);

        assert_eq!(shown.first().map(String::as_str), Some(kind), "{shown:?}");
    }
}

#[test]
fn a_draw_this_build_cannot_read_shows_the_unknown_entry_instead_of_nothing() {
    let unreadable = [
        serde_json::json!({ "kind": "sparkline", "points": [1, 2, 3] }),
        serde_json::json!({ "kind": "heading", "text": "Payments" }),
        serde_json::json!({ "items": [] }),
    ];

    let shown: Vec<Vec<String>> = unreadable.into_iter().map(|value| shown(View::from_value(value))).collect();

    assert_eq!(shown, vec![vec!["unknown".to_owned()]; 3]);
}
