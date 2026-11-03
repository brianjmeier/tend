//! What K2's A1 tokens, A2 view-model, A3 catalog, A4 board and A5 face need from K3's regions
//! (A8 home regions, A9 asks, A10 transcript, A11 composer, A12 agent header, A13 desk, A15 plan
//! grid, A25 workflow): each own region drawn where the board puts it, faces whose word and colour
//! come only from `resolve`, roll-ups that agree with `roll_up`, state lines that agree with
//! `fill`'s, asks scoped as `Own::Asks` names them, data text through the catalog's prose, the
//! composer under the conversation entry, and sheets styled only on the tokens A1 copied.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

use common::{El, render, render_in, render_with};
use serde_json::json;
use tend_app::board::{Board, BoardProps};
use tend_app::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};
use tend_app::catalog::conversation::rows::{Rows, RowsProps, rows_of};
use tend_app::catalog::workflow::{Edge, Phase, Workflow, WorkflowProps, WorkflowView};
use tend_app::catalog::{Show, ShowOwn, ShowOwnProps, ShowProps};
use tend_view::fixture::templates;
use tend_view::{Asker, At, BoardPath, Data, Filled, Own, SessionId, Shown, Subject, Templates, View, WorkState, fill, resolve, roll_up};
use tend_wire::r#gen::types::ConversationTranscriptRow;
use tend_wire::next::{Chip, Face, Grid, GridColumn, GridRow, Source};
use tend_world::FakeWorld;

/// The fake clock's start, which `common` gives every render.
fn now() -> At {
    FakeWorld::START
}

fn session(id: &str) -> SessionId {
    id.parse().unwrap()
}

fn template(id: &str) -> tend_view::Template {
    templates().into_iter().find(|template| template.id.as_str() == id).unwrap()
}

fn filled(subject: &Subject) -> Filled {
    let templates = Templates::new(templates()).unwrap();
    fill(subject, templates.for_subject(subject), &Data::fixture(), now())
}

fn own(own: Own) -> El {
    render(ShowOwn, ShowOwnProps { own }, BoardPath::home())
}

fn own_with(own: Own, data: Data) -> El {
    render_with(ShowOwn, ShowOwnProps { own }, data, BoardPath::home())
}

fn show(view: View) -> El {
    render(Show, ShowProps { view }, BoardPath::home())
}

/// What A5's face says of `session`: callsign, scarf name and the word A2's `resolve` gives.
fn face_label(data: &Data, session: &SessionId) -> String {
    let agent = data.agents.iter().find(|agent| agent.session == *session).unwrap();
    let scarf = data.scarves.iter().find(|scarf| scarf.id == agent.scarf).unwrap();
    format!("{}, {}, {}", agent.callsign, scarf.name, resolve(&agent.state).word)
}

fn faces(page: &El) -> Vec<String> {
    page.with("data-face").iter().filter_map(|face| face.attr("aria-label")).map(str::to_owned).collect()
}

fn region<'a>(page: &'a El, id: &str) -> &'a El {
    page.all().into_iter().find(|el| el.attr("data-region") == Some(id)).unwrap_or_else(|| panic!("no {id} region"))
}

fn questions(data: &Data) -> Vec<(tend_view::Ask, String)> {
    data.asks.iter().map(|ask| (ask.clone(), ask.questions[0].question.clone())).collect()
}

#[test]
fn the_board_draws_each_own_region_in_the_region_fill_gave_it() {
    let home = Filled {
        template: template("home"),
        views: vec![
            ("standup".parse().unwrap(), Shown::Own(Own::Standup)),
            ("asks".parse().unwrap(), Shown::Own(Own::Asks(None))),
            ("gardens".parse().unwrap(), Shown::Own(Own::Gardens)),
            ("code-tendies".parse().unwrap(), Shown::Own(Own::CodeTendies)),
        ],
    };
    let page = render(Board, BoardProps { board: home }, BoardPath::home());

    for (id, mark) in [("standup", "standup"), ("asks", "asks"), ("gardens", "gardens"), ("code-tendies", "codeTendies")] {
        let marks: Vec<&str> = region(&page, id).with("data-own").iter().filter_map(|el| el.attr("data-own")).collect();
        assert_eq!(marks.first().copied(), Some(mark), "the {id} region draws its own region first: {marks:?}");
    }
}

#[test]
fn the_board_ships_the_regions_sheet_with_its_own() {
    let page = render(Board, BoardProps { board: filled(&Subject::Home) }, BoardPath::home());

    let sheets: String = page.tagged("style").iter().map(|style| style.text.as_str()).collect();

    assert!(sheets.contains(include_str!("../src/catalog/regions.css").trim()), "the regions' sheet rides in the board's style");
}

#[test]
fn garden_cards_group_their_faces_in_the_gardens_scarf_order_each_face_worded_by_resolve() {
    let data = Data::fixture();

    let page = own(Own::Gardens);

    let expected: Vec<String> = ["s-calm-otter", "s-bold-finch", "s-quiet-heron", "s-swift-wren", "s-still-moth", "s-brave-lark"]
        .iter()
        .map(|id| face_label(&data, &session(id)))
        .collect();
    assert_eq!(faces(&page), expected, "spec writer, builders, checker in Payments, then Onboarding's builders");
}

#[test]
fn a_garden_card_says_its_roll_up_in_words_and_opens_its_garden_by_name() {
    let data = Data::fixture();
    let payments: Vec<WorkState> =
        data.agents.iter().filter(|agent| agent.garden.as_ref().map(|g| g.as_str()) == Some("payments")).map(|agent| agent.state.clone()).collect();
    let attention = roll_up(&payments);

    let page = own(Own::Gardens);
    let words = page.words();

    for part in [format!("{} working", attention.working), format!("{} stalled", attention.stalled), format!("{} waiting on you", attention.waiting)] {
        assert!(words.contains(&part), "{part:?} in {words:?}");
    }
    assert_eq!(words.matches("end met").count(), 1, "only Onboarding's end is met: {words:?}");
    let presses: Vec<String> = page.tagged("button").iter().map(|button| button.words()).collect();
    assert!(presses.iter().any(|w| w == "Payments") && presses.iter().any(|w| w == "Onboarding"), "{presses:?}");
}

#[test]
fn a_garden_card_carries_the_dot_its_roll_up_gives() {
    let page = own(Own::Gardens);

    let dots = |els: Vec<&El>| -> Vec<String> { els.into_iter().filter_map(|el| el.attr("data-state-dot")).map(str::to_owned).collect() };
    let mut card_dots = dots(page.all());
    for face_dot in page.with("data-face").into_iter().flat_map(|face| dots(face.all())) {
        let at = card_dots.iter().position(|dot| *dot == face_dot).unwrap();
        card_dots.remove(at);
    }

    assert_eq!(card_dots, ["stall"], "Payments' stalled agent outranks its wait; Onboarding has neither, so no dot");
}

#[test]
fn the_roster_marks_only_the_agent_whose_program_runs_ungated() {
    let page = own(Own::Roster("payments".parse().unwrap()));

    let marked: Vec<String> = page.all().into_iter().filter(|el| el.text.contains("runs ungated")).map(|el| el.text.clone()).collect();

    assert_eq!(marked.len(), 1, "swift-wren alone: {marked:?}");
    assert_eq!(faces(&page).len(), 4, "every Payments agent has a row");
}

#[test]
fn the_standup_counts_agree_with_roll_up_over_every_agent() {
    let data = Data::fixture();
    let states: Vec<WorkState> = data.agents.iter().map(|agent| agent.state.clone()).collect();
    let attention = roll_up(&states);

    let words = own(Own::Standup).words();

    assert!(words.contains(&format!("{} working", attention.working)), "the bar's count and the stand-up agree: {words:?}");
}

#[test]
fn a_code_tendy_row_says_the_same_state_line_its_own_board_does() {
    let data = Data::fixture();
    let page = own(Own::CodeTendies);
    let words = page.words();

    for tendy in &data.code_tendies {
        let subject = Subject::CodeTendy(tendy.id.clone());
        let board = filled(&subject);
        let state = board.template.regions.iter().find(|region| region.source == Source::State).unwrap();
        let line = board.views.iter().find(|(id, _)| *id == state.id).map(|(_, shown)| shown.clone()).unwrap();
        let Shown::View(line) = line else { panic!("fill draws the state line as a view") };
        let line = show(line).words();
        let without_how_long = line.split(" for ").next().unwrap();
        assert!(words.contains(&format!("{} · {without_how_long}", tendy.name)), "{}: {line:?} in {words:?}", tendy.name);
    }
}

#[test]
fn the_asks_region_shows_the_asks_of_the_asker_fill_resolved_it_to() {
    let data = Data::fixture();
    let all = questions(&data);
    let shown = |asker: Option<Asker>| {
        let words = own(Own::Asks(asker)).words();
        all.iter().filter(|(_, question)| words.contains(question.as_str())).map(|(ask, _)| ask.id.to_string()).collect::<Vec<_>>()
    };

    assert_eq!(shown(None), ["ask-7", "ask-8", "ask-9"], "Home's region shows every asker's");
    assert_eq!(shown(Some(Asker::Session(session("s-calm-otter")))), ["ask-7"]);
    assert_eq!(shown(Some(Asker::Tendy("lander".parse().unwrap()))), ["ask-9"]);
    assert!(shown(Some(Asker::Session(session("s-still-moth")))).is_empty(), "an agent with no asks shows none");
}

#[test]
fn homes_asks_region_as_fill_draws_it_today_shows_every_ask_the_top_bar_counts() {
    let data = Data::fixture();
    let page = render(Board, BoardProps { board: filled(&Subject::Home) }, BoardPath::home());

    let words = region(&page, "asks").words();

    for (_, question) in questions(&data) {
        assert!(words.contains(question.as_str()), "{question:?} in {words:?}");
    }
}

#[test]
fn an_ask_whose_asker_is_gone_disables_every_press() {
    let mut data = Data::fixture();
    data.agents.retain(|agent| agent.session != session("s-calm-otter"));

    let page = own_with(Own::Asks(Some(Asker::Session(session("s-calm-otter")))), data);

    let presses = page.tagged("button");
    assert!(!presses.is_empty(), "the gone asker's ask is still shown");
    assert!(presses.iter().all(|press| press.attr("disabled") == Some("true")), "no press answers a gone asker");
}

#[test]
fn an_asks_time_left_is_told_until_its_end_and_never_in_seconds() {
    let words = own(Own::Asks(Some(Asker::Session(session("s-calm-otter"))))).words();

    assert!(words.contains("until"), "{words:?}");
    let seconds = words
        .split_whitespace()
        .any(|word| word.contains("second") || word.strip_suffix('s').is_some_and(|n| !n.is_empty() && n.chars().all(|c| c.is_ascii_digit())));
    assert!(!seconds, "{words:?}");
}

#[test]
fn the_header_shows_its_agents_face_callsign_and_the_word_resolve_gives() {
    let data = Data::fixture();
    let heron = session("s-quiet-heron");

    let page = own(Own::Header(heron.clone()));

    assert_eq!(faces(&page), [face_label(&data, &heron)], "the face is A5's, live from the data");
    let words = page.words();
    let agent = data.agents.iter().find(|agent| agent.session == heron).unwrap();
    assert!(words.contains(&agent.callsign) && words.contains(&resolve(&agent.state).word), "{words:?}");
}

#[test]
fn a_code_tendys_log_with_nothing_logged_says_so() {
    let words = own(Own::Log("pantry".parse().unwrap())).words();

    assert!(words.contains("Nothing yet"), "{words:?}");
}

#[test]
fn an_agent_boards_desk_region_never_draws_blank_without_its_files() {
    let page = render(Board, BoardProps { board: filled(&Subject::Agent(session("s-bold-finch"))) }, BoardPath::home());

    let desk = region(&page, "desk");

    assert!(!desk.with("data-view").is_empty());
    assert!(!desk.words().is_empty(), "the desk says why it shows no files");
}

struct Answering;

impl Turns for Answering {
    fn prompt<'a>(&'a self, _: &'a SessionId, _: &'a str) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }
    fn steer<'a>(&'a self, _: &'a SessionId, _: &'a str) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }
    fn stop<'a>(&'a self, _: &'a SessionId) -> Call<'a, Vec<String>> {
        Box::pin(async { Ok(Vec::new()) })
    }
}

#[test]
fn the_conversation_entry_an_agent_board_draws_in_its_chat_region_mounts_the_composer() {
    let fake = FakeWorld::new();
    let ports = ComposerPorts {
        turns: Rc::new(Answering),
        drafts: draft_store(fake.world.files.clone(), "/drafts".into()),
        clock: fake.world.clock.clone(),
        timers: fake.world.timers.clone(),
    };
    let board = filled(&Subject::Agent(session("s-bold-finch")));

    let page = render_in(Board, BoardProps { board }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(ports));

    let chat = region(&page, "chat");
    assert!(!chat.with("data-view").is_empty());
    assert_eq!(chat.tagged("textarea").len(), 1, "C8: the conversation entry mounts A11's Composer");
}

fn transcript_row(value: serde_json::Value) -> ConversationTranscriptRow {
    serde_json::from_value(value).unwrap()
}

fn mail(from: &str, body: &str) -> ConversationTranscriptRow {
    transcript_row(json!({
        "item": { "role": "user", "parts": [{ "kind": "text", "text": body }] },
        "cursor": "1",
        "said": { "letters": [{ "from": { "kind": "session", "name": from }, "mail": { "via": null, "tags": [], "revision": 3 }, "content": { "kind": "words", "body": body } }] }
    }))
}

fn rows(transcript: &[ConversationTranscriptRow]) -> El {
    let rows = transcript.iter().flat_map(rows_of).collect();
    render(Rows, RowsProps { session: session("s-tendy"), rows }, BoardPath::home())
}

#[test]
fn a_mail_row_names_its_sending_session_by_the_callsign_the_roster_holds_or_its_id() {
    let words = rows(&[mail("s-bold-finch", "Ready when you are"), mail("s-long-gone", "Still here?")]).words();

    assert!(words.contains("Message from bold-finch"), "{words:?}");
    assert!(words.contains("Message from s-long-gone"), "{words:?}");
}

#[test]
fn an_agents_words_reach_the_page_through_the_catalogs_prose() {
    let agent = transcript_row(json!({
        "item": { "role": "agent", "parts": [{ "kind": "text", "text": "**Done** <script>alert(1)</script>" }] },
        "cursor": "2"
    }));

    let page = rows(&[agent]);

    assert!(!page.tagged("strong").is_empty(), "markdown renders");
    assert!(page.tagged("script").is_empty(), "raw HTML never becomes markup");
    assert!(page.words().contains("alert(1)"), "raw HTML shows as text: {:?}", page.words());
}

#[test]
fn a_grid_cell_held_by_a_session_is_a5s_face_and_every_cell_a_catalog_entry() {
    let data = Data::fixture();
    let finch = session("s-bold-finch");
    let grid = Grid {
        columns: vec![GridColumn { label: "Spec".to_owned(), beside: Vec::new() }, GridColumn { label: "Build".to_owned(), beside: Vec::new() }],
        rows: vec![GridRow {
            header: "Refund webhook".to_owned(),
            beside: Vec::new(),
            cells: vec![View::Chip(Chip { state: WorkState::Waits { for_step: "spec".to_owned() } }), View::Face(Face { session: finch.clone() })],
            press: None,
            menu: Vec::new(),
        }],
    };

    let page = show(View::Grid(grid));

    let cells: Vec<&El> = page.all().into_iter().filter(|el| el.attr("role") == Some("gridcell")).collect();
    assert_eq!(cells.len(), 2, "one cell per column");
    let kinds: Vec<Vec<&str>> = cells.iter().map(|cell| cell.with("data-view").iter().filter_map(|el| el.attr("data-view")).collect()).collect();
    assert_eq!(kinds, [vec!["chip"], vec!["face"]], "each cell through Show, never unknown");
    assert_eq!(faces(cells[1]), [face_label(&data, &finch)]);
    let stops = page.all().into_iter().filter(|el| el.attr("tabindex") == Some("0")).count();
    assert_eq!(stops, 1, "one tab stop on the whole grid");
}

#[test]
fn a_workflow_node_is_a5s_face_that_opens_its_agents_board_and_edges_read_by_callsign() {
    let data = Data::fixture();
    let (otter, finch, heron) = (session("s-calm-otter"), session("s-bold-finch"), session("s-quiet-heron"));
    let view = WorkflowView {
        phases: vec![
            Phase { name: "Spec".to_owned(), nodes: vec![otter.clone()] },
            Phase { name: "Build".to_owned(), nodes: vec![finch.clone(), heron.clone()] },
        ],
        edges: vec![
            Edge { from: otter.clone(), to: finch.clone(), label: "hands the spec".to_owned() },
            Edge { from: finch.clone(), to: session("s-not-placed"), label: "nowhere".to_owned() },
        ],
    };

    let page = render(Workflow, WorkflowProps { view }, BoardPath::home());

    assert_eq!(faces(&page), [face_label(&data, &otter), face_label(&data, &finch), face_label(&data, &heron)]);
    assert!(page.words().contains("calm-otter → bold-finch: hands the spec"), "{:?}", page.words());
    assert_eq!(page.tagged("line").len(), 1, "an edge to a node the view does not place draws no line");
    let pressable = page.tagged("button").iter().filter(|button| !button.with("data-face").is_empty()).count();
    assert_eq!(pressable, 3, "each node is a press");
}

/// The custom properties a sheet reads, `var(--name …)`.
fn reads(sheet: &str) -> BTreeSet<String> {
    sheet
        .split("var(--")
        .skip(1)
        .map(|rest| rest.split(|c: char| !(c.is_alphanumeric() || c == '-' || c == '_')).next().unwrap_or_default().to_owned())
        .collect()
}

/// The custom properties `text` sets, `--name:`.
fn sets(text: &str) -> BTreeSet<String> {
    text.split("--")
        .skip(1)
        .filter_map(|rest| {
            let name: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == '-' || *c == '_').collect();
            rest[name.len()..].trim_start().starts_with(':').then_some(name)
        })
        .collect()
}

const REGIONS: &str = include_str!("../src/catalog/regions.css");

/// Every place a custom property is set: A1's copied tokens, the board's, catalog's and face's
/// sheets, and the inline styles of the board, the face and K3's regions.
const SETTERS: [&str; 24] = [
    include_str!("../tailwind.css"),
    include_str!("../src/board/board.css"),
    include_str!("../src/board/pane_head.css"),
    include_str!("../src/board/mod.rs"),
    include_str!("../src/catalog/catalog.css"),
    REGIONS,
    include_str!("../src/face/face.css"),
    include_str!("../src/face/mod.rs"),
    include_str!("../src/catalog/garden_card.rs"),
    include_str!("../src/catalog/code_tendies.rs"),
    include_str!("../src/catalog/standup.rs"),
    include_str!("../src/catalog/health.rs"),
    include_str!("../src/catalog/ask.rs"),
    include_str!("../src/catalog/asks_region.rs"),
    include_str!("../src/catalog/time_left.rs"),
    include_str!("../src/catalog/header.rs"),
    include_str!("../src/catalog/code_tendy.rs"),
    include_str!("../src/catalog/desk.rs"),
    include_str!("../src/catalog/grid.rs"),
    include_str!("../src/catalog/workflow.rs"),
    include_str!("../src/catalog/note.rs"),
    include_str!("../src/catalog/press.rs"),
    include_str!("../src/catalog/conversation/rows.rs"),
    include_str!("../src/catalog/conversation/composer.rs"),
];

#[test]
fn the_regions_sheet_reads_only_tokens_a1_copied_or_properties_someone_sets() {
    let set: BTreeSet<String> = SETTERS.iter().flat_map(|text| sets(text)).collect();

    let unset: Vec<String> = reads(REGIONS).into_iter().filter(|name| !set.contains(name)).collect();

    assert!(unset.is_empty(), "regions.css reads properties nothing defines: {unset:?}");
}

#[test]
fn the_regions_sheets_container_queries_name_only_containers_that_exist() {
    let declared: BTreeSet<String> = SETTERS
        .iter()
        .flat_map(|text| text.split([';', '{', '}']))
        .filter_map(|declaration| declaration.trim().strip_prefix("container-name:").or_else(|| declaration.trim().strip_prefix("container:")))
        .flat_map(|names| names.split('/').next().unwrap_or_default().split_whitespace().map(str::to_owned).collect::<Vec<_>>())
        .collect();

    let named: Vec<String> = REGIONS
        .lines()
        .filter_map(|line| line.trim().strip_prefix("@container"))
        .filter_map(|query| query.split_whitespace().next().filter(|first| !first.starts_with('(')).map(str::to_owned))
        .filter(|name| !declared.contains(name))
        .collect();

    assert!(named.is_empty(), "queries a container no sheet declares: {named:?}");
}

/// Step 3: what A3's `Show` and A4's `Board` need from K3's Settings (A20 settings-agents, A21
/// settings-machines): each section region drawn through `SettingsSection` where the board puts it
/// and never blank, a drawn `Setting` entry shown through `Show` as A20's field, a secret's value
/// never on the page, every control named for the shared accessibility suite and disabled while no
/// daemon verb is bound (KI-28), and a machine's link in its own word, read against the root clock.
mod settings {
    use super::*;
    use tend_app::catalog::settings::machines::{MachineView, Machines, MachinesProps};
    use tend_view::SettingsSection;
    use tend_wire::next::LinkState;

    const SECTIONS: [(&str, SettingsSection); 8] = [
        ("agents", SettingsSection::Agents),
        ("models", SettingsSection::Models),
        ("accounts", SettingsSection::Accounts),
        ("secrets", SettingsSection::Secrets),
        ("appearance", SettingsSection::Appearance),
        ("machines", SettingsSection::Machines),
        ("updates", SettingsSection::Updates),
        ("storage", SettingsSection::Storage),
    ];

    const CONTROLS: [&str; 4] = ["input", "select", "textarea", "button"];

    fn settings_board() -> El {
        let board = Filled {
            template: template("settings"),
            views: SECTIONS.iter().map(|(id, section)| (id.parse().unwrap(), Shown::Own(Own::Section(*section)))).collect(),
        };
        render(Board, BoardProps { board }, BoardPath::home())
    }

    fn controls(page: &El) -> Vec<&El> {
        page.all().into_iter().filter(|el| CONTROLS.contains(&el.tag)).collect()
    }

    fn setting(value: serde_json::Value) -> View {
        View::Setting(serde_json::from_value(value).unwrap())
    }

    /// Whether `el` has a name a screen reader reads: its own `aria-label` or `aria-labelledby`, a
    /// `label` around it or naming its id, or, for a button, its words.
    fn named(page: &El, el: &El) -> bool {
        let labelled = el.attr("aria-label").is_some_and(|label| !label.trim().is_empty()) || el.attr("aria-labelledby").is_some();
        let for_id = el.attr("id").is_some_and(|id| page.tagged("label").iter().any(|label| label.attr("for") == Some(id)));
        let wrapped = page.tagged("label").iter().any(|label| label.all().iter().any(|inner| std::ptr::eq(*inner, el)));
        let worded = el.tag == "button" && !el.words().is_empty();
        labelled || for_id || wrapped || worded
    }

    fn memory() -> tend_wire::r#gen::types::MemoryFacts {
        serde_json::from_value(json!({
            "totalBytes": 16_000_000_000_u64,
            "availableBytes": 9_000_000_000_u64,
            "floorBytes": 4_000_000_000_u64,
            "floor": "derived",
            "waiting": 0,
            "reservedBytes": 0
        }))
        .unwrap()
    }

    fn machine(link: LinkState) -> MachineView {
        MachineView { name: "devbox".to_owned(), link, memory: None }
    }

    fn machines(m: Vec<MachineView>) -> El {
        render(Machines, MachinesProps { m, linked: BTreeMap::new() }, BoardPath::home())
    }

    fn minutes_ago(minutes: i64) -> At {
        now().checked_sub(jiff::SignedDuration::from_mins(minutes)).unwrap()
    }

    #[test]
    fn the_settings_board_draws_each_section_region_through_settings_section() {
        let page = settings_board();

        for (id, _) in SECTIONS {
            let marks: Vec<&str> = region(&page, id).with("data-own").iter().filter_map(|el| el.attr("data-own")).collect();
            assert_eq!(marks.first().copied(), Some("section"), "the {id} region draws its section first: {marks:?}");
        }
    }

    #[test]
    fn a_settings_section_never_draws_blank_without_its_reads() {
        for (id, section) in SECTIONS {
            let page = own(Own::Section(section));

            assert!(!page.words().is_empty(), "the {id} section says something without its reads bound");
        }
    }

    #[test]
    fn no_control_on_the_settings_board_can_be_pressed_without_a_daemon_verb_bound() {
        let page = settings_board();

        let live: Vec<String> =
            controls(&page).iter().filter(|el| el.attr("disabled") != Some("true")).map(|el| format!("{} {}", el.tag, el.words())).collect();

        assert!(live.is_empty(), "controls with no verb behind them: {live:?}");
    }

    #[test]
    fn a_setting_a_draw_puts_on_a_board_shows_through_show_as_a_field_disabled_without_its_write() {
        let page = show(setting(json!({ "id": "agents.sound", "path": [], "label": "Sound", "value": true, "control": "toggle" })));

        assert_eq!(page.with("data-view").first().and_then(|el| el.attr("data-view")), Some("setting"));
        assert!(page.words().contains("Sound"), "the field carries its label: {}", page.words());
        let fields = controls(&page);
        assert!(!fields.is_empty(), "a toggle setting draws a control");
        assert!(fields.iter().all(|el| el.attr("disabled") == Some("true")), "no write port bound, so every control is disabled");
    }

    #[test]
    fn a_secret_setting_shown_through_show_never_puts_its_value_on_the_page() {
        let page = show(setting(json!({ "id": "calendar.token", "path": [], "label": "Calendar token", "value": "sk-live-4242", "control": "secret" })));

        let leaked = page.all().iter().any(|el| el.text.contains("sk-live-4242") || el.attrs.iter().any(|(_, value)| value.contains("sk-live-4242")));

        assert!(!leaked, "a secret's words never reach the page");
    }

    #[test]
    fn every_control_a_setting_draws_has_a_name_the_accessibility_suite_reads() {
        for control in [json!("toggle"), json!("text"), json!("secret"), json!("json"), json!({ "select": { "options": ["light", "dark"] } })] {
            let page = show(setting(json!({ "id": "appearance.theme", "path": [], "label": "Theme", "value": null, "control": control })));

            let nameless: Vec<&str> = controls(&page).into_iter().filter(|el| !named(&page, el)).map(|el| el.tag).collect();

            assert!(nameless.is_empty(), "{control} draws controls with no accessible name: {nameless:?}");
        }
    }

    #[test]
    fn each_link_state_has_its_own_word_and_none_is_reconnecting() {
        let states = [
            LinkState::Connected,
            LinkState::Slow,
            LinkState::DevboxBusy,
            LinkState::SignedOut,
            LinkState::Updating,
            LinkState::Down { since: minutes_ago(20) },
        ];

        let words: Vec<String> = states.into_iter().map(|link| machines(vec![machine(link)]).words()).collect();

        let distinct: BTreeSet<&String> = words.iter().collect();
        assert_eq!(distinct.len(), words.len(), "one word per link state: {words:?}");
        assert!(words.iter().all(|line| !line.contains("Reconnecting")), "never Reconnecting: {words:?}");
    }

    #[test]
    fn a_machine_down_reads_how_long_against_the_root_clock() {
        let page = machines(vec![machine(LinkState::Down { since: minutes_ago(20) })]);

        assert!(page.words().contains("20 min"), "down for 20 minutes by the root clock: {}", page.words());
    }

    #[test]
    fn a_machines_floor_cannot_be_written_without_its_daemon_verb_bound() {
        let page = machines(vec![MachineView { name: "devbox".to_owned(), link: LinkState::Connected, memory: Some(memory()) }]);

        let fields = controls(&page);
        assert!(!fields.is_empty(), "a machine with memory facts draws its floor's field");
        assert!(fields.iter().all(|el| el.attr("disabled") == Some("true")), "no memory.configure port bound, so the floor is read-only");
        let nameless: Vec<&str> = fields.into_iter().filter(|el| !named(&page, el)).map(|el| el.tag).collect();
        assert!(nameless.is_empty(), "the floor's controls are named: {nameless:?}");
    }
}
