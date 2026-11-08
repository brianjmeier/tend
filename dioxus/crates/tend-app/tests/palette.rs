//! ⌘K (A19): one search over what the app already streams, Enter opens the board, verbs with their
//! keys, a verb that files a report, and filters saved per board through the daemon.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::rc::Rc;

use common::{El, render_settled_in};
use dioxus::prelude::*;
use tend_app::catalog::conversation::composer::Call;
use tend_app::palette::{Command, Does, Filter, FilterStore, Kind, Palette, PaletteIndex, PalettePorts, Reports, SavedFilters, command_of, index, keymap};
use tend_view::{BoardPath, Data, Drawn, Subject, TendyDrawn};
use tend_wire::next::{Grid, GridRow, Press, Stack, View};

fn labels(index: &PaletteIndex, filter: &Filter) -> Vec<String> {
    index.search(filter).into_iter().map(|entry| entry.label.clone()).collect()
}

fn words(text: &str) -> Filter {
    Filter { words: text.to_owned(), kinds: Vec::new() }
}

#[test]
fn the_index_holds_every_garden_agent_code_tendy_and_ask_the_app_already_has() {
    let data = Data::fixture();

    let all = index(&data);
    let found = all.search(&Filter::default());

    let count = |kind| found.iter().filter(|entry| entry.kind == kind).count();
    assert_eq!(count(Kind::Garden), data.gardens.len());
    assert_eq!(count(Kind::Agent), data.agents.len());
    assert_eq!(count(Kind::CodeTendy), data.code_tendies.len());
    assert_eq!(count(Kind::Ask), data.asks.len());
}

#[test]
fn a_search_finds_by_name_ignoring_case_and_accents_with_names_that_start_with_it_first() {
    let all = index(&Data::fixture());

    assert_eq!(labels(&all, &Filter { kinds: vec![Kind::Agent], ..words("BÓLD") }), ["bold-finch"]);
    let found = labels(&all, &Filter { kinds: vec![Kind::Garden], ..words("pay") });
    assert_eq!(found, ["Payments"]);
}

#[test]
fn every_word_typed_must_appear_somewhere_in_a_result() {
    let all = index(&Data::fixture());

    assert_eq!(labels(&all, &Filter { kinds: vec![Kind::Agent], ..words("builder silent") }), ["quiet-heron"]);
}

#[test]
fn enter_on_an_agent_opens_its_board_and_an_ask_opens_its_askers() {
    let all = index(&Data::fixture());

    let agent = all.search(&Filter { kinds: vec![Kind::Agent], ..words("calm-otter") })[0].does.clone();
    let ask = all.search(&Filter { kinds: vec![Kind::Ask], ..words("partial refunds") })[0].does.clone();

    assert_eq!(agent, Does::Open(Subject::Agent("s-calm-otter".parse().unwrap())));
    assert!(matches!(ask, Does::Open(Subject::Agent(_) | Subject::CodeTendy(_))), "{ask:?}");
}

#[test]
fn a_kind_filter_keeps_only_that_kind() {
    let all = index(&Data::fixture());

    let found = all.search(&Filter { kinds: vec![Kind::Garden], ..Filter::default() });

    assert!(found.iter().all(|entry| entry.kind == Kind::Garden));
}

#[test]
fn verbs_show_the_keys_that_do_the_same() {
    let all = index(&Data::fixture());

    let settings = all.search(&Filter { kinds: vec![Kind::Verb], ..words("settings") });

    assert_eq!(settings[0].keys, Some("⌘,"));
    assert_eq!(settings[0].does, Does::Run(Command::Settings));
}

#[test]
fn new_window_is_a_verb_the_palette_runs() {
    let all = index(&Data::fixture());

    let found = all.search(&Filter { kinds: vec![Kind::Verb], ..words("new window") });

    assert_eq!(found[0].does, Does::Run(Command::NewWindow));
}

#[test]
fn report_a_problem_is_offered_for_whatever_words_are_typed() {
    let all = index(&Data::fixture());

    let found = all.search(&words("the board went blank after a restart"));

    assert_eq!(found.iter().map(|entry| &entry.does).collect::<Vec<_>>(), [&Does::Report]);
}

#[test]
fn the_keymap_has_one_binding_per_key() {
    for (at, binding) in keymap().iter().enumerate() {
        assert!(!keymap()[at + 1..].iter().any(|other| other.key == binding.key && other.shift == binding.shift), "{} is bound twice", binding.chord);
    }
}

#[test]
fn keys_resolve_to_their_commands_shifted_brackets_as_typed() {
    assert_eq!(command_of("k", false), Some(Command::Palette));
    assert_eq!(command_of("K", false), Some(Command::Palette));
    assert_eq!(command_of(",", false), Some(Command::Settings));
    assert_eq!(command_of("w", false), Some(Command::Close));
    assert_eq!(command_of("t", false), Some(Command::NewTab));
    assert_eq!(command_of("n", false), Some(Command::NewWindow));
    assert_eq!(command_of("|", true), Some(Command::SplitDown));
    assert_eq!(command_of("}", true), Some(Command::NextTab));
    assert_eq!(command_of("[", false), Some(Command::Back));
    assert_eq!(command_of("]", false), Some(Command::Forward));
    assert_eq!(command_of("k", true), None);
}

struct Daemon;

impl FilterStore for Daemon {
    fn save<'a>(&'a self, _board: &'a Subject, _filter: &'a Filter) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }

    fn read<'a>(&'a self, _board: &'a Subject) -> Call<'a, Option<Filter>> {
        Box::pin(async { Ok(None) })
    }
}

impl Reports for Daemon {
    fn file<'a>(&'a self, _words: &'a str) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }
}

fn opened(index: PaletteIndex) -> Element {
    rsx! { Palette { open: true, index, on_close: |()| {}, on_command: |_| {} } }
}

fn palette(on: Subject, saved: SavedFilters) -> El {
    let mut path = BoardPath::home();
    path.open(on);
    let data = Data::fixture();
    render_settled_in(opened, index(&data), data, path, move |dom| {
        let saved = dom.in_scope(ScopeId::ROOT, || Signal::new(saved));
        dom.provide_root_context(saved);
        dom.provide_root_context(PalettePorts { filters: Rc::new(Daemon), reports: Rc::new(Daemon) });
    })
}

// traces: A19 not "KI-27: a filter per page"
#[test]
fn the_palette_opens_with_the_filter_the_daemon_saved_for_the_open_board_and_no_other() {
    let payments = Subject::Garden("payments".parse().unwrap());
    let saved = SavedFilters(vec![(payments.clone(), Filter { words: "builder".to_owned(), kinds: vec![Kind::Agent] }), (Subject::Home, words("onboarding"))]);

    let shown = palette(payments, saved);

    assert_eq!(shown.tagged("input")[0].attr("value"), Some("builder"));
    let results: Vec<String> = shown.with("data-result").iter().map(|result| result.words()).collect();
    assert!(results.iter().all(|result| result.to_lowercase().contains("builder")), "{results:?}");
    let pressed: Vec<&str> =
        shown.with("data-kind").iter().filter(|kind| kind.attr("aria-pressed") == Some("true")).map(|kind| kind.attr("data-kind").unwrap()).collect();
    assert_eq!(pressed, ["Agents"]);
}

#[test]
fn the_palette_is_a_dialog_with_a_combobox_over_its_results() {
    let shown = palette(Subject::Home, SavedFilters::default());

    assert_eq!(shown.with("role").iter().filter(|el| el.attr("role") == Some("dialog")).count(), 1);
    let search = &shown.tagged("input")[0];
    assert_eq!(search.attr("role"), Some("combobox"));
    let results = shown.with("role").into_iter().find(|el| el.attr("role") == Some("listbox")).expect("a listbox of results");
    assert_eq!(search.attr("aria-controls"), results.attr("id"));
    assert!(!shown.with("data-result").is_empty());
    assert_eq!(shown.with("data-save-filter")[0].words(), "★ Start here on this board");
}

fn press(label: &str, action: &str) -> Press {
    Press { label: label.to_owned(), action: action.parse().unwrap(), input: serde_json::json!({ "row": 412 }), glyph: None }
}

/// The fixture's data with a grid of one row, its press and its ⋯ menu, drawn by quiet-heron, and a
/// press bold-finch drew inside a stack on its card.
fn with_presses() -> Data {
    let grid = View::Grid(Grid {
        columns: Vec::new(),
        rows: vec![GridRow {
            header: "#412".to_owned(),
            beside: Vec::new(),
            cells: Vec::new(),
            press: Some(press("Merge", "merge-412")),
            menu: vec![press("Close", "close-412")],
        }],
    });
    let mut data = Data::fixture();
    data.drawn.push(Drawn { session: "s-quiet-heron".parse().unwrap(), region: "list".parse().unwrap(), view: grid });
    data.drawn.push(Drawn {
        session: "s-bold-finch".parse().unwrap(),
        region: "buttons".parse().unwrap(),
        view: View::Stack(Stack { items: vec![View::Press(press("Ship it", "ship"))] }),
    });
    data
}

#[test]
fn a_press_a_code_tendy_drew_goes_to_that_tendys_board() {
    let mut data = Data::fixture();
    let tendy = data.code_tendies[0].clone();
    data.tendy_drawn.push(TendyDrawn { tendy: tendy.id.clone(), region: "buttons".parse().unwrap(), view: View::Press(press("Sweep", "sweep")) });

    let all = index(&data);
    let actions: Vec<(String, Does)> = all
        .search(&Filter { kinds: vec![Kind::Action], ..Filter::default() })
        .into_iter()
        .filter(|entry| entry.detail == tendy.name)
        .map(|entry| (entry.label.clone(), entry.does.clone()))
        .collect();

    assert_eq!(actions, [("Sweep".to_owned(), Does::Press(Subject::CodeTendy(tendy.id.clone()), press("Sweep", "sweep")))]);
}

#[test]
fn every_press_a_session_drew_is_an_action_named_by_its_label_beside_its_drawers_callsign() {
    let all = index(&with_presses());

    let actions: Vec<(String, String, Does)> = all
        .search(&Filter { kinds: vec![Kind::Action], ..Filter::default() })
        .into_iter()
        .map(|entry| (entry.label.clone(), entry.detail.clone(), entry.does.clone()))
        .collect();

    let heron = Subject::Agent("s-quiet-heron".parse().unwrap());
    let finch = Subject::Agent("s-bold-finch".parse().unwrap());
    assert_eq!(
        actions,
        [
            ("Merge".to_owned(), "quiet-heron".to_owned(), Does::Press(heron.clone(), press("Merge", "merge-412"))),
            ("Close".to_owned(), "quiet-heron".to_owned(), Does::Press(heron.clone(), press("Close", "close-412"))),
            ("Ship it".to_owned(), "bold-finch".to_owned(), Does::Press(finch.clone(), press("Ship it", "ship"))),
        ],
        "the very press each drawer drew, so Enter runs what its button runs"
    );
    assert_eq!(labels(&all, &Filter { kinds: vec![Kind::Action], ..words("heron") }), ["Merge", "Close"], "found by who drew it");
}

#[test]
fn the_palette_lists_the_drawn_actions_under_their_own_kind() {
    let data = with_presses();
    let shown = render_settled_in(opened, index(&data), data, BoardPath::home(), |_| {});

    assert!(shown.with("data-kind").iter().any(|kind| kind.attr("data-kind") == Some("Actions")));
    let actions: Vec<String> =
        shown.with("data-result").iter().filter(|result| result.attr("data-result") == Some("Actions")).map(|result| result.words()).collect();
    assert_eq!(actions, ["Merge quiet-heron", "Close quiet-heron", "Ship it bold-finch"]);
}

// traces: A19 not "a daemon search feed"
#[test]
fn the_palette_searches_only_the_data_the_app_holds() {
    let mut data = Data::fixture();
    let before = index(&data).search(&words("payments")).len();
    data.gardens.clear();

    assert!(index(&data).search(&words("payments")).len() < before, "a garden the app no longer holds is not found: nothing else feeds the search");
}

// traces: A19 keep "A code-only scarf a garden picks offers its start until its Tendy runs there"
#[test]
fn a_code_only_scarf_a_garden_picks_offers_its_start_until_its_tendy_runs_there() {
    let mut data = Data::fixture();
    let (scarf, garden) = (data.scarves.iter().find(|scarf| scarf.code_only).unwrap().id.clone(), data.gardens[0].id.clone());
    data.gardens[0].scarves.push(scarf.clone());
    data.code_tendies[0].scarf = scarf.clone();
    data.code_tendies[0].garden = garden.clone();
    let starts =
        |data: &Data| index(data).search(&Filter::default()).into_iter().filter(|entry| entry.does == Does::Start(scarf.clone(), garden.clone())).count();
    assert_eq!(starts(&data), 0, "a running Tendy's scarf still offers a start");

    data.code_tendies.clear();
    assert_eq!(starts(&data), 1, "a code scarf with no Tendy here offers no start");
}

// traces: A19 keep "A filter is kept by the daemon"
#[test]
fn a_filter_is_kept_by_the_daemon_as_its_words_and_kinds_and_read_back_whole() {
    let filter = Filter { kinds: vec![Kind::Agent, Kind::Ask], ..words("builder") };

    let kept = filter.to_wire();

    assert_eq!(kept.text, "builder");
    assert_eq!(Filter::of_wire(&kept), filter);
}
