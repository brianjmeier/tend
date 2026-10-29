#![allow(clippy::unwrap_used, clippy::expect_used)]

use dioxus::dioxus_core::{AttributeValue, DynamicNode, ScopeId, TemplateAttribute, TemplateNode, VNode, VirtualDom};
use dioxus::prelude::*;
use tend_app::board::{Board, Route, TopBar};
use tend_view::fixture::templates;
use tend_view::{BoardPath, Data, Filled, Subject, Template, View};
use tend_wire::next::{Card, Conversation, Heading};

/// An element as the page would hold it: its tag, its attributes, its own text and its children.
struct El {
    tag: &'static str,
    attrs: Vec<(String, String)>,
    text: String,
    children: Vec<El>,
}

impl El {
    fn attr(&self, name: &str) -> Option<&str> {
        self.attrs.iter().find(|(n, _)| n == name).map(|(_, v)| v.as_str())
    }

    fn all(&self) -> Vec<&El> {
        std::iter::once(self).chain(self.children.iter().flat_map(El::all)).collect()
    }

    fn with(&self, name: &str) -> Vec<&El> {
        self.all().into_iter().filter(|el| el.attr(name).is_some()).collect()
    }

    fn words(&self) -> String {
        let text: Vec<&str> = self.all().into_iter().flat_map(|el| el.text.split_whitespace()).collect();
        text.join(" ")
    }
}

fn render<P: Clone + 'static>(component: fn(P) -> Element, props: P, path: BoardPath) -> El {
    let mut dom = VirtualDom::new_with_props(component, props);
    let data = dom.in_scope(ScopeId::ROOT, || Signal::new(Data::fixture()));
    let path = dom.in_scope(ScopeId::ROOT, || Signal::new(path));
    dom.provide_root_context(data);
    dom.provide_root_context(path);
    dom.rebuild_in_place();
    let mut page = El { tag: "page", attrs: Vec::new(), text: String::new(), children: Vec::new() };
    walk(&dom, dom.base_scope().root_node(), &mut page);
    page
}

fn walk(dom: &VirtualDom, vnode: &VNode, parent: &mut El) {
    vnode.template.roots.iter().for_each(|root| node(dom, vnode, root, parent));
}

fn node(dom: &VirtualDom, vnode: &VNode, at: &TemplateNode, parent: &mut El) {
    match at {
        TemplateNode::Element { tag, attrs, children, .. } => {
            let mut el = El { tag, attrs: attrs.iter().flat_map(|attr| attributes(vnode, attr)).collect(), text: String::new(), children: Vec::new() };
            children.iter().for_each(|child| node(dom, vnode, child, &mut el));
            parent.children.push(el);
        }
        TemplateNode::Text { text } => parent.text.push_str(text),
        TemplateNode::Dynamic { id } => match &vnode.dynamic_nodes[*id] {
            DynamicNode::Component(component) => walk(dom, component.mounted_scope(*id, vnode, dom).unwrap().root_node(), parent),
            DynamicNode::Fragment(nodes) => nodes.iter().for_each(|nested| walk(dom, nested, parent)),
            DynamicNode::Text(text) => parent.text.push_str(&text.value),
            DynamicNode::Placeholder(_) => {}
        },
    }
}

fn attributes(vnode: &VNode, attr: &TemplateAttribute) -> Vec<(String, String)> {
    match attr {
        TemplateAttribute::Static { name, value, .. } => vec![(name.to_string(), value.to_string())],
        TemplateAttribute::Dynamic { id } => vnode.dynamic_attrs[*id]
            .iter()
            .filter_map(|attr| match &attr.value {
                AttributeValue::Text(text) => Some((attr.name.to_owned(), text.clone())),
                AttributeValue::Bool(on) => Some((attr.name.to_owned(), on.to_string())),
                AttributeValue::Int(n) => Some((attr.name.to_owned(), n.to_string())),
                _ => None,
            })
            .collect(),
    }
}

fn shipped(id: &str) -> Template {
    templates().into_iter().find(|template| template.id.as_str() == id).unwrap()
}

fn heading(text: &str) -> View {
    View::Heading(Heading { text: text.to_owned(), level: 2 })
}

/// Every region of `template` filled with a heading.
fn filled(template: Template) -> Filled {
    let views = template.regions.iter().map(|region| (region.id.clone(), heading(region.id.as_str()))).collect();
    Filled { template, views }
}

/// A template only this test knows: four columns, its regions listed in another order than they stack.
fn test_only() -> Template {
    serde_json::from_value(serde_json::json!({
        "id": "test-only",
        "locked": false,
        "regions": [
            { "id": "wide", "source": "notes", "area": { "columns": [1, 5], "rows": [2, 3] }, "stacked": 2 },
            { "id": "left", "source": "roster", "area": { "columns": [1, 3], "rows": [1, 2] }, "stacked": 1 },
            { "id": "right", "source": "drawn", "area": { "columns": [3, 5], "rows": [1, 2] }, "stacked": 0 }
        ]
    }))
    .unwrap()
}

fn board(filled: Filled) -> El {
    render(Board, tend_app::board::BoardProps { board: filled }, BoardPath::home())
}

fn regions(page: &El) -> Vec<&El> {
    page.with("data-region")
}

fn region_ids(page: &El) -> Vec<String> {
    regions(page).iter().map(|el| el.attr("data-region").unwrap().to_owned()).collect()
}

fn style(el: &El) -> &str {
    el.attr("style").unwrap_or_default()
}

#[test]
fn each_region_lands_in_the_grid_area_its_template_gives_it() {
    for template in [shipped("home"), shipped("agent"), test_only()] {
        let page = board(filled(template.clone()));

        for region in &template.regions {
            let el = regions(&page).into_iter().find(|el| el.attr("data-region") == Some(region.id.as_str())).unwrap();
            let (columns, rows) = (region.area.columns, region.area.rows);
            assert!(style(el).contains(&format!("--columns: {} / {}", columns.0, columns.1)), "{}: {}", region.id, style(el));
            assert!(style(el).contains(&format!("--rows: {} / {}", rows.0, rows.1)), "{}: {}", region.id, style(el));
        }
    }
}

#[test]
fn editing_a_template_moves_its_regions_with_no_code_change() {
    let mut moved = shipped("agent");
    let chat = moved.regions.iter_mut().find(|region| region.id.as_str() == "chat").unwrap();
    chat.area.columns = (5, 13);

    let page = board(filled(moved));

    let el = regions(&page).into_iter().find(|el| el.attr("data-region") == Some("chat")).unwrap();
    assert!(style(el).contains("--columns: 5 / 13"), "{}", style(el));
}

#[test]
fn the_grid_has_as_many_columns_as_its_template_spans() {
    let narrow = board(filled(test_only()));
    let shipped = board(filled(shipped("home")));

    let columns = |page: &El| page.with("data-board").first().map(|el| style(el).to_owned()).unwrap();
    assert!(columns(&narrow).contains("--board-columns: 4"), "{}", columns(&narrow));
    assert!(columns(&shipped).contains("--board-columns: 12"), "{}", columns(&shipped));
}

#[test]
fn regions_follow_their_stacked_order_so_a_narrow_board_reads_top_to_bottom_in_it() {
    let page = board(filled(test_only()));

    assert_eq!(region_ids(&page), ["right", "left", "wide"]);
}

#[test]
fn a_region_with_nothing_to_show_takes_no_space() {
    let template = shipped("agent");
    let views = vec![("chat".parse().unwrap(), heading("chat"))];

    let page = board(Filled { template, views });

    assert_eq!(region_ids(&page), ["chat"]);
}

#[test]
fn a_view_for_a_region_the_template_does_not_have_is_not_drawn() {
    let template = test_only();
    let views = vec![("right".parse().unwrap(), heading("right")), ("elsewhere".parse().unwrap(), heading("elsewhere"))];

    let page = board(Filled { template, views });

    assert_eq!(region_ids(&page), ["right"]);
}

#[test]
fn a_region_shows_its_view_through_the_catalog_with_no_header_naming_its_kind() {
    let template = test_only();
    let views = vec![
        ("right".parse().unwrap(), View::Conversation(Conversation { session: "s-bold-finch".parse().unwrap() })),
        ("left".parse().unwrap(), View::Card(Card { items: vec![heading("Refund webhook")] })),
        ("wide".parse().unwrap(), View::from_value(serde_json::json!({ "kind": "sparkline" }))),
    ];

    let page = board(Filled { template, views });

    let shown: Vec<(&str, usize, Option<&str>)> = regions(&page)
        .into_iter()
        .map(|region| (region.text.trim(), region.children.len(), region.children.first().and_then(|child| child.attr("data-view"))))
        .collect();
    assert_eq!(shown, [("", 1, Some("conversation")), ("", 1, Some("card")), ("", 1, Some("unknown"))]);
}

#[test]
fn a_board_whose_template_has_no_regions_draws_an_empty_grid() {
    let template = Template { regions: Vec::new(), ..test_only() };

    let page = board(Filled { template, views: Vec::new() });

    assert!(region_ids(&page).is_empty());
    assert_eq!(page.with("data-board").len(), 1);
}

/// Contract pin: the narrow layout is CSS the board ships, and no browser runs in `cargo test`; the
/// WebKit run at 1280 and 390 px proves it. This pins that the board's one DOM carries the rule.
#[test]
fn under_640px_the_same_dom_stacks_every_region_into_one_column() {
    let page = board(filled(shipped("home")));

    let sheet = page.all().into_iter().find(|el| el.tag == "style").map(|el| el.text.clone()).unwrap();
    let narrow = sheet.split("@container (width < 640px)").nth(1).unwrap();
    assert!(narrow.contains("grid-template-columns: minmax(0, 1fr)"), "{narrow}");
    assert!(narrow.contains("grid-column: auto") && narrow.contains("grid-row: auto"), "{narrow}");
}

fn path(subjects: &[Subject]) -> BoardPath {
    let mut path = BoardPath::home();
    subjects.iter().cloned().for_each(|subject| path.open(subject));
    path
}

fn top_bar(path: BoardPath, asks: u32, working: u32) -> El {
    render(TopBar, tend_app::board::TopBarProps { path: path.clone(), asks, working }, path)
}

fn crumbs(page: &El) -> Vec<String> {
    page.with("data-crumb").iter().map(|el| el.words()).collect()
}

#[test]
fn the_breadcrumb_names_each_board_on_the_path_from_home() {
    let open = path(&[Subject::Garden("payments".parse().unwrap()), Subject::Agent("s-bold-finch".parse().unwrap())]);

    let page = top_bar(open, 0, 0);

    assert_eq!(crumbs(&page), ["Home", "Payments", "bold-finch"]);
}

#[test]
fn the_breadcrumb_names_a_code_tendy_and_settings_by_their_names() {
    let open = path(&[Subject::CodeTendy("tunnels".parse().unwrap()), Subject::Settings]);

    let page = top_bar(open, 0, 0);

    assert_eq!(crumbs(&page), ["Home", "Tunnels", "Settings"]);
}

#[test]
fn a_board_the_data_no_longer_holds_is_named_by_its_id() {
    let open = path(&[Subject::Agent("s-gone-lark".parse().unwrap())]);

    let page = top_bar(open, 0, 0);

    assert_eq!(crumbs(&page), ["Home", "s-gone-lark"]);
}

#[test]
fn the_open_board_is_the_current_crumb_and_every_board_above_it_is_a_press() {
    let open = path(&[Subject::Garden("payments".parse().unwrap()), Subject::Settings]);

    let page = top_bar(open, 0, 0);

    let kinds: Vec<(&str, Option<&str>)> = page.with("data-crumb").iter().map(|el| (el.tag, el.attr("aria-current"))).collect();
    assert_eq!(kinds, [("button", None), ("button", None), ("span", Some("page"))]);
}

#[test]
fn the_top_bar_counts_open_asks_and_working_agents_in_words() {
    let counts = |asks, working| top_bar(BoardPath::home(), asks, working).with("data-count").iter().map(|el| el.words()).collect::<Vec<_>>();

    assert_eq!(counts(2, 3), ["2 asks", "3 working"]);
    assert_eq!(counts(1, 0), ["1 ask", "0 working"]);
}

#[test]
fn the_route_draws_the_top_bar_over_the_board_that_is_open() {
    let open = path(&[Subject::Agent("s-bold-finch".parse().unwrap())]);
    let template = shipped("agent");
    let views = vec![("chat".parse().unwrap(), View::Conversation(Conversation { session: "s-bold-finch".parse().unwrap() }))];
    let props = tend_app::board::RouteProps { board: Filled { template, views }, asks: 1, working: 2 };

    let page = render(Route, props, open);

    let parts: Vec<&str> =
        page.all().into_iter().filter_map(|el| el.attr("data-top-bar").map(|_| "top bar").or(el.attr("data-board").map(|_| "board"))).collect();
    assert_eq!(parts, ["top bar", "board"]);
    assert_eq!(crumbs(&page), ["Home", "bold-finch"]);
    assert_eq!(region_ids(&page), ["chat"]);
}
