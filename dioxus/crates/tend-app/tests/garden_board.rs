//! The Garden board's own regions: Scarves, Notes, Goal and Delete garden, and a plan's cells.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use common::{El, render_with};
use tend_app::catalog::garden_card::{ShowRoster, ShowRosterProps};
use tend_app::catalog::goal::{ShowGoal, ShowGoalProps};
use tend_app::catalog::grid::{Grid, GridProps};
use tend_app::catalog::plan::{ShowNotes, ShowNotesProps};
use tend_view::{BoardPath, Data, GardenId};
use tend_wire::next::{Chip, Face, GardenNote, GardenPlan, Grid as GridView, GridColumn, GridRow, NoteKind, View, WorkState};

fn payments() -> GardenId {
    "payments".parse().unwrap()
}

fn roster(data: Data) -> El {
    render_with(ShowRoster, ShowRosterProps { garden: payments() }, data, BoardPath::home())
}

#[test]
fn scarves_lists_a_row_per_scarf_it_picks_with_its_wearers_faces_and_the_count() {
    let data = Data::fixture();
    let page = roster(data.clone());
    let rows = page.with("data-scarf-row");
    let garden = data.gardens.iter().find(|garden| garden.id == payments()).unwrap();
    assert_eq!(rows.len(), data.roster_of(garden).len());
    let wearing = data.agents.iter().filter(|agent| agent.garden == Some(payments())).count();
    let scarves_with_a_face = data.roster_of(garden).iter().filter(|scarf| !data.scarves.iter().any(|info| info.id == **scarf && info.code_only)).count();
    assert_eq!(page.with("data-face").len(), scarves_with_a_face + wearing);
}

#[test]
fn a_garden_that_picks_nothing_says_so() {
    let mut data = Data::fixture();
    data.agents.clear();
    data.code_tendies.clear();
    data.gardens.iter_mut().find(|garden| garden.id == payments()).unwrap().scarves.clear();
    assert_eq!(roster(data).with("data-roster-none")[0].words(), "This garden picks no scarves yet.");
}

#[test]
fn a_code_tendy_in_the_garden_has_a_row_with_the_code_chip_that_opens_its_board() {
    let mut data = Data::fixture();
    let mut lander = data.code_tendies[0].clone();
    lander.garden = payments();
    data.code_tendies = vec![lander];
    let page = roster(data);
    let chips = page.with("data-code-chip");
    assert_eq!(chips.len(), 1);
    assert!(page.with("data-scarf-name").iter().any(|name| name.tag == "button" && name.attr("onclick").is_some()));
}

#[test]
fn notes_show_newest_first_tendys_signed_in_a_wash_a_refusal_labelled_by_what_refused() {
    let mut data = Data::fixture();
    let garden = data.gardens.iter_mut().find(|garden| garden.id == payments()).unwrap();
    let at = "2026-01-05T10:05:00Z".parse().unwrap();
    garden.notes.push(GardenNote { kind: NoteKind::SteppedIn, at, text: "Merged it into BIL-36.".to_owned() });
    garden.notes.push(GardenNote { kind: NoteKind::RefusedBy("the plan".to_owned()), at, text: "tidal-wren holds it.".to_owned() });

    let page = render_with(ShowNotes, ShowNotesProps { garden: payments() }, data, BoardPath::home());

    let notes = page.with("data-garden-note");
    assert_eq!(notes.iter().map(|note| note.attr("data-garden-note").unwrap()).collect::<Vec<_>>(), ["refused", "tendy"]);
    assert_eq!(page.with("data-note-head")[0].words(), "Refused by the plan · 10:05");
    assert_eq!(page.with("data-standup-by")[0].words(), "Tendy stepped in · 10:05");
}

#[test]
fn goal_offers_delete_outside_errands_and_counts_the_plan() {
    let mut data = Data::fixture();
    data.agents.clear();
    let row = |state| GridRow { header: String::new(), beside: Vec::new(), cells: vec![View::Chip(Chip { state })], press: None, menu: Vec::new() };
    let rows = vec![row(WorkState::Done { handed_to: None }), row(WorkState::Idle)];
    let at = data.gardens.iter().position(|garden| garden.id == payments()).unwrap();
    data.gardens[at].plan = Some(GardenPlan { corner: String::new(), view: View::Grid(GridView { columns: Vec::new(), rows }), finished: vec![true, false] });

    let page = render_with(ShowGoal, ShowGoalProps { garden: payments() }, data.clone(), BoardPath::home());
    assert_eq!(page.with("data-st")[0].words(), "on track");
    assert_eq!(page.with("data-goal-count")[0].words(), "1 of 2 shipped");
    assert!(page.tagged("button").iter().any(|button| button.words() == "Delete garden"));

    let errands = render_with(ShowGoal, ShowGoalProps { garden: tend_wire::next::ERRANDS }, data, BoardPath::home());
    assert!(!errands.tagged("button").iter().any(|button| button.words() == "Delete garden"), "Errands always stands");
}

#[test]
fn a_garden_made_without_a_goal_says_only_when_it_ends() {
    let mut data = Data::fixture();
    let at = data.gardens.iter().position(|garden| garden.id == payments()).unwrap();
    data.gardens[at].goal = None;

    let page = render_with(ShowGoal, ShowGoalProps { garden: payments() }, data, BoardPath::home());

    assert!(page.tagged("p").iter().any(|line| line.words() == "Ends when Every refund step ships."));
}

#[test]
fn a_cell_says_what_is_on_it_in_the_boards_words() {
    let data = Data::fixture();
    let waiting = data.agents.iter().find(|agent| agent.callsign == "calm-otter").unwrap().session.clone();
    let cells = vec![
        View::Chip(Chip { state: WorkState::Done { handed_to: None } }),
        View::Chip(Chip { state: WorkState::Idle }),
        View::Chip(Chip { state: WorkState::Waits { for_step: "Later".to_owned() } }),
        View::Face(Face { session: waiting }),
    ];
    let column = |label: &str| GridColumn { label: label.to_owned(), beside: Vec::new() };
    let grid = GridView {
        columns: vec![column("a"), column("b"), column("c"), column("d")],
        rows: vec![GridRow { header: "One".to_owned(), beside: Vec::new(), cells, press: None, menu: Vec::new() }],
    };

    let page = render_with(Grid, GridProps { grid, corner: "Row".to_owned() }, data, BoardPath::home());

    assert_eq!(page.with("data-corner")[0].words(), "Row");
    let looks: Vec<_> = page.with("data-cell").iter().map(|cell| (cell.attr("data-cell").unwrap().to_owned(), cell.words())).collect();
    assert_eq!(looks[0], ("done".to_owned(), "done".to_owned()));
    assert_eq!(looks[1], ("wait".to_owned(), "·".to_owned()));
    assert_eq!(looks[2], ("wait".to_owned(), "waits for Later".to_owned()));
    assert_eq!(looks[3].0, "you");
    assert!(looks[3].1.contains("asked you") && looks[3].1.contains("calm-otter"), "{:?}", looks[3]);
}

#[test]
fn a_scarfs_count_says_working_and_shows_only_when_any_are() {
    let mut data = Data::fixture();
    let garden = data.gardens[0].id.clone();
    data.agents.retain(|agent| agent.garden.as_ref() != Some(&garden));
    let mut idle = Data::fixture().agents[0].clone();
    idle.garden = Some(garden.clone());
    idle.state = tend_view::WorkState::Idle;
    let mut working = idle.clone();
    working.session = "s-at-work".parse().unwrap();
    working.state = tend_view::WorkState::Working { verb: "building".to_owned() };
    data.agents.push(idle);
    let quiet = roster(data.clone());
    assert!(quiet.with("data-scarf-count").is_empty());
    data.agents.push(working);
    assert_eq!(roster(data).with("data-scarf-count")[0].words(), "1 working");
}

#[test]
fn a_holders_cell_says_its_step_for_the_row_a_phone_draws_with_no_column_head() {
    let data = Data::fixture();
    let column = |label: &str| GridColumn { label: label.to_owned(), beside: Vec::new() };
    let session = data.agents[0].session.clone();
    let row = GridRow {
        header: "A".to_owned(),
        beside: Vec::new(),
        cells: vec![View::Chip(Chip { state: WorkState::Idle }), View::Face(Face { session })],
        press: None,
        menu: Vec::new(),
    };
    let grid = GridView { columns: vec![column("Spec"), column("Build")], rows: vec![row] };
    let page = render_with(Grid, GridProps { grid, corner: "Row".to_owned() }, data, BoardPath::home());
    assert_eq!(page.with("data-holder-step")[0].words(), "Build");
}
