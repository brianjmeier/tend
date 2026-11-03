#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render};
use tend_app::board::{Board, PaneHead, Route};
use tend_view::fixture::templates;
use tend_view::{BoardPath, Filled, Shown, Subject, Template, View};
use tend_wire::next::{Area, Card, Conversation, Heading};

fn shipped(id: &str) -> Template {
    templates().into_iter().find(|template| template.id.as_str() == id).unwrap()
}

fn heading(text: &str) -> View {
    View::Heading(Heading { text: text.to_owned(), level: 2 })
}

/// Every region of `template` filled with a heading.
fn filled(template: Template) -> Filled {
    let views = template.regions.iter().map(|region| (region.id.clone(), Shown::View(heading(region.id.as_str())))).collect();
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

/// The stack holding the region `id`.
fn stack_of<'a>(page: &'a El, id: &str) -> &'a El {
    page.with("data-stack").into_iter().find(|stack| stack.children.iter().any(|child| child.attr("data-region") == Some(id))).unwrap()
}

/// Stack by stack, its columns and its regions.
fn stacks(page: &El) -> Vec<(String, Vec<String>)> {
    let columns = |stack: &El| style(stack).split(';').next().unwrap().trim_start_matches("--columns: ").to_owned();
    let held = |stack: &El| stack.children.iter().filter_map(|child| child.attr("data-region").map(str::to_owned)).collect();
    page.with("data-stack").into_iter().map(|stack| (columns(stack), held(stack))).collect()
}

fn stack(columns: &str, regions: &[&str]) -> (String, Vec<String>) {
    (columns.to_owned(), regions.iter().map(|region| (*region).to_owned()).collect())
}

#[test]
fn each_column_of_a_template_is_one_stack_so_a_tall_region_pushes_no_other_column() {
    let home = board(filled(shipped("home")));

    assert_eq!(stacks(&home), [stack("1 / 4", &["standup", "code-tendies"]), stack("4 / 10", &["gardens"]), stack("10 / 13", &["asks"]),]);
    assert_eq!(home.with("data-foot").iter().map(|foot| foot.attr("data-region").unwrap()).collect::<Vec<_>>(), ["settings"]);
}

#[test]
fn a_region_across_two_columns_joins_them_rather_than_overlapping() {
    let mut template = test_only();
    template.regions[0].area = Area { columns: (1, 3), rows: (1, 2) };
    template.regions[1].area = Area { columns: (3, 5), rows: (1, 3) };
    template.regions[2].area = Area { columns: (1, 5), rows: (2, 3) };

    let page = board(filled(template));

    assert_eq!(stacks(&page).len(), 1, "{:?}", stacks(&page));
}

#[test]
fn editing_a_template_moves_its_regions_with_no_code_change() {
    let mut moved = test_only();
    let right = moved.regions.iter_mut().find(|region| region.id.as_str() == "right").unwrap();
    right.area.columns = (4, 5);

    let page = board(filled(moved));

    assert!(style(stack_of(&page, "wide")).contains("--columns: 1 / 5"), "{}", style(stack_of(&page, "wide")));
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

    let order = |id: &str| style(regions(&page).into_iter().find(|el| el.attr("data-region") == Some(id)).unwrap()).to_owned();
    assert_eq!([order("right"), order("left"), order("wide")], ["--stacked: 0", "--stacked: 1", "--stacked: 2"]);
}

#[test]
fn a_region_with_nothing_to_show_takes_no_space() {
    let template = shipped("agent");
    let views = vec![("chat".parse().unwrap(), Shown::View(heading("chat")))];

    let page = board(Filled { template, views });

    assert_eq!(region_ids(&page), ["chat"]);
}

#[test]
fn a_view_for_a_region_the_template_does_not_have_is_not_drawn() {
    let template = test_only();
    let views = vec![("right".parse().unwrap(), Shown::View(heading("right"))), ("elsewhere".parse().unwrap(), Shown::View(heading("elsewhere")))];

    let page = board(Filled { template, views });

    assert_eq!(region_ids(&page), ["right"]);
}

#[test]
fn a_region_shows_its_view_through_the_catalog_with_no_header_naming_its_kind() {
    let template = test_only();
    let views = vec![
        ("right".parse().unwrap(), Shown::View(View::Conversation(Conversation { session: "s-bold-finch".parse().unwrap() }))),
        ("left".parse().unwrap(), Shown::View(View::Card(Card { items: vec![heading("Refund webhook")] }))),
        ("wide".parse().unwrap(), Shown::View(View::from_value(serde_json::json!({ "kind": "sparkline" })))),
    ];

    let page = board(Filled { template, views });

    let shown: Vec<(&str, usize, Option<&str>)> = regions(&page)
        .into_iter()
        .map(|region| {
            (
                region.text.trim(),
                region.children.iter().filter(|child| child.attr("data-region-head").is_none()).count(),
                region.children.last().and_then(|child| child.attr("data-view")),
            )
        })
        .collect();
    assert_eq!(shown, [("", 1, Some("card")), ("", 1, Some("conversation")), ("", 1, Some("unknown"))]);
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
    let narrow = sheet.split("@container pane (width < 640px)").nth(1).unwrap();
    assert!(narrow.contains("grid-template-columns: minmax(0, 1fr)"), "{narrow}");
    assert!(narrow.contains("display: contents") && narrow.contains("order: var(--stacked)"), "{narrow}");
}

/// Contract pin, as above: a phone's rules answer the pane by name. An unnamed query answers whichever
/// container is nearest, so a region that became one would lose a Mac's cards to the phone's rows.
#[test]
fn a_phones_rules_name_the_pane_they_answer() {
    for sheet in [include_str!("../src/board/phone.css"), include_str!("../src/board/board.css"), include_str!("../src/windows/windows.css")] {
        assert!(!sheet.contains("@container ("), "{sheet}");
    }
}

/// Contract pin: Home's rows are 44 tall under a touch and keep the board's 29 under a pointer.
#[test]
fn homes_rows_stand_44_under_a_touch_and_29_under_a_pointer() {
    let sheet = include_str!("../src/board/phone.css");
    let (narrow, touch) = sheet.split_once("@media (pointer: coarse)").unwrap();
    for (rules, height) in [(narrow, "min-height: 29px"), (touch, "min-height: 44px")] {
        let rows = rules.split("[data-tendy-row] > button {").nth(1).unwrap();
        assert!(rows.split('}').next().unwrap().contains(height), "{rows}");
    }
}

fn path(subjects: &[Subject]) -> BoardPath {
    let mut path = BoardPath::home();
    subjects.iter().cloned().for_each(|subject| path.open(subject));
    path
}

fn head(path: BoardPath) -> El {
    render(PaneHead, tend_app::board::PaneHeadProps { path: path.clone() }, path)
}

fn crumbs(page: &El) -> Vec<String> {
    page.with("data-crumb").iter().map(|el| el.words()).collect()
}

#[test]
fn the_breadcrumb_names_each_board_on_the_path_from_home() {
    let open = path(&[Subject::Garden("payments".parse().unwrap()), Subject::Agent("s-bold-finch".parse().unwrap())]);

    let page = head(open);

    assert_eq!(crumbs(&page), ["Home", "Payments", "bold-finch"]);
}

#[test]
fn the_breadcrumb_names_a_code_tendy_and_settings_by_their_names() {
    let open = path(&[Subject::CodeTendy("tunnels".parse().unwrap()), Subject::Settings]);

    let page = head(open);

    assert_eq!(crumbs(&page), ["Home", "Tunnels", "Settings"]);
}

#[test]
fn a_board_the_data_no_longer_holds_is_named_by_its_id() {
    let open = path(&[Subject::Agent("s-gone-lark".parse().unwrap())]);

    let page = head(open);

    assert_eq!(crumbs(&page), ["Home", "s-gone-lark"]);
}

#[test]
fn the_open_board_is_the_current_crumb_and_every_board_above_it_is_a_press() {
    let open = path(&[Subject::Garden("payments".parse().unwrap()), Subject::Settings]);

    let page = head(open);

    let kinds: Vec<(&str, Option<&str>)> = page.with("data-crumb").iter().map(|el| (el.tag, el.attr("aria-current"))).collect();
    assert_eq!(kinds, [("button", None), ("button", None), ("span", Some("page"))]);
}

#[test]
fn the_route_draws_the_panes_head_over_the_board_that_is_open() {
    let open = path(&[Subject::Agent("s-bold-finch".parse().unwrap())]);
    let template = shipped("agent");
    let views = vec![("chat".parse().unwrap(), Shown::View(View::Conversation(Conversation { session: "s-bold-finch".parse().unwrap() })))];
    let props = tend_app::board::RouteProps { board: Filled { template, views } };

    let page = render(Route, props, open);

    let parts: Vec<&str> =
        page.all().into_iter().filter_map(|el| el.attr("data-pane-head").map(|_| "head").or(el.attr("data-board").map(|_| "board"))).collect();
    assert_eq!(parts, ["head", "board"]);
    assert_eq!(crumbs(&page), ["Home", "bold-finch"]);
    assert_eq!(region_ids(&page), ["chat"]);
}

#[test]
fn the_route_holds_one_region_for_the_toasts_any_entry_raises() {
    let props = tend_app::board::RouteProps { board: Filled { template: shipped("home"), views: Vec::new() } };

    let page = render(Route, props, BoardPath::home());

    let toasts = page.with("data-toasts");
    assert_eq!(toasts.len(), 1);
    assert_eq!((toasts[0].attr("role"), toasts[0].attr("aria-label")), (Some("region"), Some("0 notifications")));
}

#[test]
fn a_phones_way_up_is_a_press_naming_the_board_it_lands_on() {
    let mut path = BoardPath::home();
    path.open(Subject::Garden("payments".parse().unwrap()));
    let page = render(PaneHead, tend_app::board::PaneHeadProps { path: path.clone() }, path);
    let back = page.with("data-pane-back");
    assert_eq!(back[0].attr("aria-label"), Some("Back to Home"));
    assert!(back[0].attr("onclick").is_some());

    let home = render(PaneHead, tend_app::board::PaneHeadProps { path: BoardPath::home() }, BoardPath::home());
    assert!(home.with("data-pane-back").is_empty(), "nothing is above Home");
}
