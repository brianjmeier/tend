#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::PathBuf;
use std::rc::Rc;
use std::sync::Arc;

use dioxus::dioxus_core::{AttributeValue, DynamicNode, ScopeId, TemplateAttribute, TemplateNode, VNode, VirtualDom};
use dioxus::prelude::*;
use futures::stream::LocalBoxStream;
use serde_json::Value;
use tend_app::board::{Board, BoardProps};
use tend_app::catalog::ask::{Answer, Answers};
use tend_app::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};
use tend_app::catalog::desk::{DeskFiles, Entry};
use tend_app::catalog::header::{SessionVerbs, Verb};
use tend_app::catalog::press::Actions;
use tend_app::catalog::{Show, ShowOwn, ShowOwnProps, ShowProps};
use tend_view::fixture::templates;
use tend_view::{At, BoardPath, Data, Filled, Own, SessionId, SettingsSection, Shown};
use tend_wire::next::{ActionId, AskId, Card, Heading, List, Row, Stack, View};
use tend_world::{Clock, FakeWorld};

const VIEWS: &str = include_str!("../../tend-wire/fixtures/next/view.json");

fn drawn() -> Vec<View> {
    let views: Vec<View> = serde_json::from_str(VIEWS).unwrap();
    views.into_iter().flat_map(with_nested).collect()
}

fn with_nested(view: View) -> Vec<View> {
    let nested = match &view {
        View::Stack(Stack { items }) | View::Row(Row { items }) | View::Card(Card { items }) | View::List(List { items }) => items.clone(),
        View::Grid(grid) => {
            let beside_labels = grid.columns.iter().flat_map(|column| column.beside.clone());
            let rows = grid
                .rows
                .iter()
                .flat_map(|row| row.beside.iter().chain(&row.cells).cloned().chain(row.press.iter().chain(&row.menu).cloned().map(View::Press)));
            beside_labels.chain(rows).collect()
        }
        _ => Vec::new(),
    };
    std::iter::once(view).chain(nested.into_iter().flat_map(with_nested)).collect()
}

/// A daemon that refuses every call: an entry's own tests drive the calls it makes.
struct Refusing;

fn refused<'a, T>() -> Call<'a, T> {
    Box::pin(async { Err("the catalog test runs no daemon".to_owned()) })
}

impl Turns for Refusing {
    fn prompt<'a>(&'a self, _session: &'a SessionId, _words: &'a str) -> Call<'a, ()> {
        refused()
    }

    fn steer<'a>(&'a self, _session: &'a SessionId, _words: &'a str) -> Call<'a, ()> {
        refused()
    }

    fn stop<'a>(&'a self, _session: &'a SessionId) -> Call<'a, Vec<String>> {
        refused()
    }
}

impl Answers for Refusing {
    fn answer<'a>(&'a self, _answer: &'a Answer) -> Call<'a, At> {
        refused()
    }

    fn undo<'a>(&'a self, _ask: &'a AskId) -> Call<'a, ()> {
        refused()
    }
}

impl Actions for Refusing {
    fn invoke<'a>(&'a self, _board: &'a tend_wire::next::Subject, _action: &'a ActionId, _input: &'a Value) -> Call<'a, ()> {
        refused()
    }
}

impl SessionVerbs for Refusing {
    fn press<'a>(&'a self, _session: &'a SessionId, _verb: &'a Verb) -> Call<'a, ()> {
        refused()
    }

    fn hosting<'a>(&'a self, _session: &'a SessionId) -> Call<'a, tend_wire::next::SessionHosting> {
        refused()
    }
}

impl DeskFiles for Refusing {
    fn list<'a>(&'a self, _session: &'a SessionId, _folder: &'a str) -> Call<'a, Vec<Entry>> {
        refused()
    }

    fn read<'a>(&'a self, _session: &'a SessionId, _path: &'a str) -> Call<'a, String> {
        refused()
    }

    fn reveals(&self, _session: &SessionId) -> LocalBoxStream<'static, String> {
        Box::pin(futures::stream::empty())
    }
    fn saved(&self, _session: &SessionId) -> LocalBoxStream<'static, Result<Vec<tend_wire::r#gen::types::SavedCode>, String>> {
        Box::pin(futures::stream::empty())
    }

    fn write<'a>(&'a self, _session: &'a SessionId, _path: &'a str, _text: &'a str) -> Call<'a, ()> {
        refused()
    }
}

/// `dom` rendered under the root contexts the app root provides.
fn rendered(mut dom: VirtualDom) -> VirtualDom {
    let world = FakeWorld::new().world;
    dom.provide_root_context(jiff::tz::TimeZone::UTC);
    let ports = ComposerPorts {
        turns: Rc::new(Refusing),
        drafts: draft_store(world.files, PathBuf::from("/app/drafts")),
        clock: world.clock.clone(),
        timers: world.timers,
    };
    let (data, path) = dom.in_scope(ScopeId::ROOT, || (Signal::new(Data::fixture()), Signal::new(BoardPath::home())));
    dom.provide_root_context(data);
    dom.provide_root_context(path);
    dom.provide_root_context(ports);
    dom.provide_root_context(world.clock);
    dom.provide_root_context(Rc::new(Refusing) as Rc<dyn Answers>);
    dom.provide_root_context(Rc::new(Refusing) as Rc<dyn Actions>);
    dom.provide_root_context(Rc::new(Refusing) as Rc<dyn SessionVerbs>);
    dom.provide_root_context(Rc::new(Refusing) as Rc<dyn DeskFiles>);
    dom.rebuild_in_place();
    dom
}

/// The values of every `mark` attribute `dom` rendered, in document order.
fn marks(dom: &VirtualDom, mark: &str) -> Vec<String> {
    let mut marks = Vec::new();
    walk(dom, dom.base_scope().root_node(), mark, &mut marks);
    marks
}

fn kinds(dom: &VirtualDom) -> Vec<String> {
    marks(dom, "data-view")
}

fn shown(view: View) -> Vec<String> {
    kinds(&rendered(VirtualDom::new_with_props(Show, ShowProps { view })))
}

fn walk(dom: &VirtualDom, vnode: &VNode, mark: &str, marks: &mut Vec<String>) {
    vnode.template.roots.iter().for_each(|root| node(dom, vnode, root, mark, marks));
}

fn node(dom: &VirtualDom, vnode: &VNode, at: &TemplateNode, mark: &str, marks: &mut Vec<String>) {
    match at {
        TemplateNode::Element { attrs, children, .. } => {
            marks.extend(attrs.iter().flat_map(|attr| marked(vnode, attr, mark)));
            children.iter().for_each(|child| node(dom, vnode, child, mark, marks));
        }
        TemplateNode::Text { .. } => {}
        TemplateNode::Dynamic { id } => match &vnode.dynamic_nodes[*id] {
            DynamicNode::Component(component) => walk(dom, component.mounted_scope(*id, vnode, dom).unwrap().root_node(), mark, marks),
            DynamicNode::Fragment(nodes) => nodes.iter().for_each(|nested| walk(dom, nested, mark, marks)),
            DynamicNode::Text(_) | DynamicNode::Placeholder(_) => {}
        },
    }
}

fn marked(vnode: &VNode, attr: &TemplateAttribute, mark: &str) -> Vec<String> {
    match attr {
        TemplateAttribute::Static { name, value, .. } if *name == mark => vec![value.to_string()],
        TemplateAttribute::Static { .. } => Vec::new(),
        TemplateAttribute::Dynamic { id } => vnode.dynamic_attrs[*id]
            .iter()
            .filter(|attr| attr.name == mark)
            .filter_map(|attr| match &attr.value {
                AttributeValue::Text(text) => Some(text.clone()),
                _ => None,
            })
            .collect(),
    }
}

/// The mark each own region's component carries. The match is exhaustive, so a new region fails
/// to build here until this test draws it.
fn own_mark(own: &Own) -> &'static str {
    match own {
        Own::Goal(_) => "goal",
        Own::Standup => "standup",
        Own::Gardens(_) => "gardens",
        Own::CodeTendies => "codeTendies",
        Own::Asks(_) => "asks",
        Own::Roster(_) => "roster",
        Own::Helpers(_) => "helpers",
        Own::Plan(_) => "plan",
        Own::Notes(_) => "notes",
        Own::Header(_) => "header",
        Own::Drawn(..) => "drawn",
        Own::Log(_) => "log",
        Own::Section(_) => "section",
        Own::Health => "health",
        Own::Refusals => "refusals",
        Own::Logs => "logs",
        Own::Reports => "reports",
        Own::Safety => "safety",
        Own::Foot => "foot",
        Own::TendyState(_) => "tendyState",
        Own::TendyButtons(_) => "tendyButtons",
        Own::Scarf(_) => "scarf",
    }
}

/// Each own region, resolved to what the fixture data holds.
fn own_regions() -> Vec<Own> {
    let data = Data::fixture();
    vec![
        Own::Foot,
        Own::TendyState(data.code_tendies[0].id.clone()),
        Own::TendyButtons(data.code_tendies[0].id.clone()),
        Own::Scarf(data.code_tendies[0].id.clone()),
        Own::Standup,
        Own::Gardens(tend_wire::next::HOME),
        Own::CodeTendies,
        Own::Asks(None),
        Own::Asks(Some(data.asks[0].from.clone())),
        Own::Goal(data.gardens[0].id.clone()),
        Own::Roster(data.gardens[0].id.clone()),
        Own::Header(data.agents[0].session.clone()),
        Own::Helpers(data.agents[0].session.clone()),
        Own::Drawn(data.agents[0].session.clone(), Box::new(data.drawn[0].view.clone())),
        Own::Log(data.code_tendies[0].id.clone()),
        Own::Section(SettingsSection::Models),
        Own::Refusals,
        Own::Logs,
        Own::Reports,
        Own::Safety,
    ]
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

#[test]
fn show_own_draws_each_of_the_apps_own_regions_through_that_regions_own_component() {
    for own in own_regions() {
        let mark = own_mark(&own);

        let drawn = marks(&rendered(VirtualDom::new_with_props(ShowOwn, ShowOwnProps { own })), "data-own");

        assert_eq!(drawn.first().map(String::as_str), Some(mark), "{drawn:?}");
    }
}

#[test]
fn a_board_draws_an_own_region_through_its_own_component_and_an_entry_through_show() {
    let template = templates().into_iter().find(|template| template.id.as_str() == "home").unwrap();
    let heading = View::Heading(Heading { text: "Tendy".to_owned(), level: 2 });
    let views = vec![("standup".parse().unwrap(), Shown::Own(Own::Standup)), ("gardens".parse().unwrap(), Shown::View(heading))];

    let dom = rendered(VirtualDom::new_with_props(Board, BoardProps { board: Filled { template, views } }));

    assert_eq!(marks(&dom, "data-own"), ["standup"]);
    assert_eq!(kinds(&dom), ["prose", "heading"], "the stand-up draws its note, then the entry");
}

#[component]
fn ReadsTheRootContexts() -> Element {
    let _read = (use_context::<Signal<Data>>(), use_context::<Signal<BoardPath>>(), use_context::<ComposerPorts>(), use_context::<Arc<dyn Clock>>());
    let _verbs =
        (use_context::<Rc<dyn Answers>>(), use_context::<Rc<dyn Actions>>(), use_context::<Rc<dyn SessionVerbs>>(), use_context::<Rc<dyn DeskFiles>>());
    rsx! {
        div { "data-view": "reader" }
    }
}

#[test]
fn an_entry_reads_the_apps_data_the_open_board_path_the_composers_ports_the_wall_clock_and_the_daemons_verbs_from_the_root_context() {
    assert_eq!(kinds(&rendered(VirtualDom::new(ReadsTheRootContexts))), ["reader"]);
}
