#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeSet;

use tend_view::fixture::templates;
use tend_view::{Data, Hand, PageBody, Subject, Template, Thread, WorkState};
use tend_wire::next::{AskScope, Asker, Source, TendyState};

fn template<'a>(all: &'a [Template], id: &str) -> &'a Template {
    all.iter().find(|template| template.id.as_str() == id).unwrap()
}

// traces: C8 keep "The five shipped templates' ids are what D14 serves"
#[test]
fn the_shipped_templates_are_home_garden_agent_code_tendy_and_settings_and_only_home_is_locked() {
    let shipped = templates();

    let ids: Vec<&str> = shipped.iter().map(|template| template.id.as_str()).collect();
    let locked: Vec<&str> = shipped.iter().filter(|template| template.locked).map(|template| template.id.as_str()).collect();
    assert_eq!(ids, ["home", "garden", "agent", "code-tendy", "settings"]);
    assert_eq!(locked, ["home"]);
}

#[test]
fn every_shipped_region_fits_the_twelve_column_grid_overlaps_no_other_and_stacks_in_one_place() {
    for template in templates() {
        let fits = |(start, end): (u8, u8), last: u8| (1..end).contains(&start) && end <= last;
        for region in &template.regions {
            assert!(fits(region.area.columns, 13) && fits(region.area.rows, u8::MAX), "{} {}", template.id, region.id);
        }
        for (n, one) in template.regions.iter().enumerate() {
            for other in &template.regions[n + 1..] {
                let apart = |a: (u8, u8), b: (u8, u8)| a.1 <= b.0 || b.1 <= a.0;
                let overlaps = !apart(one.area.columns, other.area.columns) && !apart(one.area.rows, other.area.rows);
                assert!(!overlaps, "{}: {} overlaps {}", template.id, one.id, other.id);
            }
        }
        let ids: BTreeSet<&str> = template.regions.iter().map(|region| region.id.as_str()).collect();
        let stacked: BTreeSet<u8> = template.regions.iter().map(|region| region.stacked).collect();
        let places: BTreeSet<u8> = (0..).take(template.regions.len()).collect();
        assert_eq!((ids.len(), &stacked), (template.regions.len(), &places), "{}", template.id);
    }
}

#[test]
fn home_collects_every_agents_asks_while_an_agent_board_shows_only_its_own() {
    let shipped = templates();

    let asks = |id: &str| template(&shipped, id).regions.iter().map(|region| region.source.clone()).find(|source| matches!(source, Source::Asks(_)));
    assert_eq!(asks("home"), Some(Source::Asks(AskScope::Everyone)));
    assert_eq!(asks("agent"), Some(Source::Asks(AskScope::ThisAgent)));
}

const WORK_STATES: [&str; 7] = ["working", "stalled", "waitingOnYou", "done", "waits", "idle", "stoppedByDaemon"];

fn work_state(state: &WorkState) -> &'static str {
    match state {
        WorkState::Working { .. } => "working",
        WorkState::Stalled { .. } => "stalled",
        WorkState::WaitingOnYou { .. } => "waitingOnYou",
        WorkState::Done { .. } => "done",
        WorkState::Waits { .. } => "waits",
        WorkState::Idle => "idle",
        WorkState::StoppedByDaemon => "stoppedByDaemon",
    }
}

const TENDY_STATES: [&str; 5] = ["working", "restarting", "outage", "stopped", "waitingOnYou"];

fn tendy_state(state: &TendyState) -> &'static str {
    match state {
        TendyState::Working { .. } => "working",
        TendyState::Restarting { .. } => "restarting",
        TendyState::Outage { .. } => "outage",
        TendyState::Stopped { .. } => "stopped",
        TendyState::WaitingOnYou { .. } => "waitingOnYou",
    }
}

#[test]
fn the_fixture_data_holds_every_work_state_and_every_code_tendy_state() {
    let data = Data::fixture();

    let agents: BTreeSet<&str> = data.agents.iter().map(|agent| work_state(&agent.state)).collect();
    let tendies: BTreeSet<&str> = data.code_tendies.iter().map(|tendy| tendy_state(&tendy.state)).collect();
    assert_eq!(agents, WORK_STATES.into_iter().collect());
    assert_eq!(tendies, TENDY_STATES.into_iter().collect());
}

#[test]
fn every_name_in_the_fixture_data_points_at_something_it_holds() {
    let data = Data::fixture();
    let agent_board = template(&templates(), "agent").clone();

    let sessions: BTreeSet<_> = data.agents.iter().map(|agent| agent.session.clone()).collect();
    let tendies: BTreeSet<_> = data.code_tendies.iter().map(|tendy| tendy.id.clone()).collect();
    let gardens: BTreeSet<_> = data.gardens.iter().map(|garden| garden.id.clone()).collect();
    let scarves: BTreeSet<_> = data.scarves.iter().map(|scarf| scarf.id.clone()).collect();
    let drawn_regions: BTreeSet<_> = agent_board.regions.iter().filter(|region| region.source == Source::Drawn).map(|region| region.id.clone()).collect();
    let asks: Vec<_> = data.asks.iter().map(|ask| (ask.from.clone(), ask.id.clone())).collect();
    let agents_waiting = data.agents.iter().filter_map(|agent| match &agent.state {
        WorkState::WaitingOnYou { ask, .. } => Some((Asker::Session(agent.session.clone()), ask.clone())),
        _ => None,
    });
    let tendies_waiting = data.code_tendies.iter().filter_map(|tendy| match &tendy.state {
        TendyState::WaitingOnYou { ask, .. } => Some((Asker::Tendy(tendy.id.clone()), ask.clone())),
        _ => None,
    });
    assert!(data.agents.iter().all(|agent| scarves.contains(&agent.scarf) && agent.garden.iter().all(|garden| gardens.contains(garden))));
    assert!(data.gardens.iter().all(|garden| garden.scarves.iter().all(|scarf| scarves.contains(scarf))));
    assert!(data.asks.iter().all(|ask| match &ask.from {
        Asker::Session(session) => sessions.contains(session),
        Asker::Tendy(tendy) => tendies.contains(tendy),
    }));
    assert!(agents_waiting.chain(tendies_waiting).all(|waits| asks.contains(&waits)), "an agent or code Tendy waits on an ask of its own the data lacks");
    assert!(data.drawn.iter().all(|drawn| sessions.contains(&drawn.session) && (drawn_regions.contains(&drawn.region) || drawn.region.as_str() == "standup")));
    assert!(data.pages.iter().all(|page| sessions.contains(&page.session)), "a page was drawn by a session the fixture lacks");
    assert!(data.home_tendy.as_ref().is_some_and(|tendy| sessions.contains(tendy)), "Home's chat region shows no agent the fixture holds");
    let on_an_html_element = |thread: &Thread| {
        let page = data.pages.iter().find(|page| page.session == thread.session && page.page == thread.page).map(|page| &page.body);
        matches!((page, thread.element.strip_prefix('#')), (Some(PageBody::Html(html)), Some(id)) if html.contains(&format!("id=\"{id}\"")))
    };
    assert!(data.threads.iter().all(on_an_html_element), "a thread is on an element no HTML page of the fixture holds");
    let mut repliers = data.threads.iter().flat_map(|thread| &thread.replies).filter_map(|reply| match &reply.from {
        Hand::Session(session) => Some(session),
        Hand::Person | Hand::Tendy(_) | Hand::Tend | Hand::Machine(_) => None,
    });
    assert!(repliers.all(|session| sessions.contains(session)), "a session the fixture lacks replied on a thread");
}

#[test]
fn the_fixture_data_holds_an_html_page_and_a_markdown_page() {
    let data = Data::fixture();

    let kinds: BTreeSet<&str> = data
        .pages
        .iter()
        .map(|page| match page.body {
            PageBody::Html(_) => "html",
            PageBody::Markdown(_) => "markdown",
        })
        .collect();
    assert_eq!(kinds, ["html", "markdown"].into_iter().collect());
}

#[test]
fn the_fixture_data_holds_a_marked_thread_that_is_open_and_one_that_is_resolved() {
    let data = Data::fixture();

    let marked: BTreeSet<bool> = data.threads.iter().filter(|thread| thread.mark.is_some()).map(|thread| thread.resolved).collect();

    assert_eq!(marked, [false, true].into_iter().collect());
}

#[test]
fn a_garden_in_the_fixture_data_holds_an_agent_the_gate_judges_and_one_that_runs_ungated() {
    let data = Data::fixture();

    let payments: BTreeSet<bool> = data.agents.iter().filter(|agent| agent.garden == Some(data.gardens[0].id.clone())).map(|agent| agent.gated).collect();

    assert_eq!(payments, [false, true].into_iter().collect());
}

#[test]
fn the_fixture_data_holds_an_option_its_caps_clipped_and_options_written_within_them() {
    let data = Data::fixture();

    let clipped: BTreeSet<bool> =
        data.asks.iter().flat_map(|ask| &ask.questions).flat_map(|question| &question.options).map(|option| option.whole.is_some()).collect();

    assert_eq!(clipped, [false, true].into_iter().collect());
}

#[test]
fn a_subject_names_a_garden_and_a_code_tendy_by_their_ids() {
    let data = Data::fixture();

    let garden = Subject::Garden(data.gardens[0].id.clone());
    let tendy = Subject::CodeTendy(data.code_tendies[0].id.clone());

    assert_eq!(serde_json::to_value(&garden).unwrap(), serde_json::json!({ "garden": "payments" }));
    assert_eq!(serde_json::to_value(&tendy).unwrap(), serde_json::json!({ "codeTendy": "larder" }));
}

#[test]
fn home_stacks_its_asks_first_on_a_phone() {
    let shipped = tend_view::fixture::templates();
    let home = shipped.iter().find(|template| template.id.as_str() == "home").unwrap();
    let first = home.regions.iter().min_by_key(|region| region.stacked).unwrap();
    assert_eq!(first.id.as_str(), "asks");
}
