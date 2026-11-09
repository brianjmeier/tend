//! The web build's root: a window of the one route over C8's shipped templates and fixture `Data`, under the
//! root contexts C8 names, so a browser draws the boards a daemon would serve.

use std::path::PathBuf;
use std::rc::Rc;
use std::str::FromStr;
use std::sync::Arc;

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use serde_json::Value;
use tend_view::fixture::templates;
use tend_view::{At, BoardPath, Data, Filled, SessionId, Shown, Template, Templates};
use tend_wire::r#gen::types::{
    GatewayLine, GatewayLineKind, GatewayStatus, GatewayStatusCode, LogGroup, LogGroupKind, LogsGroupsAnswer, LogsGroupsAnswerHostsItem,
};
use tend_wire::next::{
    ActionId, Chip, Control, Face, GardenId, GardenPlan, Grid, GridColumn, GridRow, HealthFoot, KeptReport, LinkState, MachineLink, MachineReports, Press,
    PressGlyph, Prose, RungUse, SessionHosting, Setting, SettingId, Stack, Subject, View, WorkState,
};
use tend_world::{Clock, ManualClock, MemFiles, Timers};

use crate::board::Board;
use crate::catalog::conversation::composer::{Call, ComposerPorts, Turns, draft_store};
use crate::catalog::header::{SessionVerbs, Verb};
use crate::catalog::home_foot::FootReads;
use crate::catalog::logs::Logs;
use crate::catalog::new_garden::{GardenVerb, GardenVerbs};
use crate::catalog::press::Actions;
use crate::catalog::reports::KeptReports;
use crate::windows::{Layout, Window, WindowId, use_system_back};

/// 2026-01-05T09:00:00Z, twenty minutes into the fixture's tunnels outage, the wall time the
/// fixture's own times are read against. The fixture's clock stands still there.
const NOW: At = At::constant(1_767_603_600, 0);

/// The fixture has no daemon, so every turn and every press is refused in words.
struct NoDaemon;

fn refused<'a, T>() -> Call<'a, T> {
    Box::pin(async { Err("This board is the fixture; no daemon runs behind it.".to_owned()) })
}

impl Turns for NoDaemon {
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

impl GardenVerbs for NoDaemon {
    fn create<'a>(&'a self, _start: &'a tend_wire::next::GardenStart) -> Call<'a, ()> {
        refused()
    }

    fn act<'a>(&'a self, _verb: &'a GardenVerb) -> Call<'a, ()> {
        refused()
    }

    fn set<'a>(&'a self, _garden: &'a GardenId, _id: &'a SettingId, _path: &'a [String], _value: &'a Value) -> Call<'a, ()> {
        refused()
    }

    fn switch_safety<'a>(&'a self, _switch: &'a tend_wire::next::GardenSafety) -> Call<'a, ()> {
        refused()
    }
}

impl Actions for NoDaemon {
    fn invoke<'a>(&'a self, _board: &'a Subject, _action: &'a ActionId, _input: &'a Value) -> Call<'a, ()> {
        refused()
    }
}

impl crate::pairing::PhoneDoor for NoDaemon {
    fn invite(&self) -> Call<'_, GatewayStatus> {
        Box::pin(async { Ok(invitation()) })
    }

    fn status(&self) -> Call<'_, GatewayStatus> {
        Box::pin(async { Ok(invitation()) })
    }
}

/// A made-up invitation, so a browser draws the dialog as a home would fill it.
fn invitation() -> GatewayStatus {
    GatewayStatus {
        enabled: true,
        listening: true,
        port: 7520.into(),
        address: None,
        addresses: Vec::new(),
        away: None,
        devices: Vec::new(),
        grant_convergence: None,
        code: Some(GatewayStatusCode { code: "RKTM-4PWX".to_owned(), expires_at: "2026-01-05T09:10:00Z".to_owned(), url: None }),
        fingerprint: Some("fixture-seal".to_owned()),
        lines: vec![GatewayLine { kind: GatewayLineKind::Lan, url: "ws://192.0.2.7:7520/".to_owned() }],
        relay_url: None,
    }
}

impl SessionVerbs for NoDaemon {
    fn press<'a>(&'a self, _session: &'a SessionId, _verb: &'a Verb) -> Call<'a, ()> {
        refused()
    }

    fn hosting<'a>(&'a self, session: &'a SessionId) -> Call<'a, SessionHosting> {
        Box::pin(async move { Ok(hosting(session)) })
    }
}

/// How a made-up machine hosts `session`: running, unpinned, with one ladder to pin it to.
fn hosting(session: &SessionId) -> SessionHosting {
    let data = Data::fixture();
    let agent = data.agents.iter().find(|agent| agent.session == *session);
    SessionHosting {
        display_name: agent.map_or_else(|| session.to_string(), |agent| agent.callsign.clone()),
        identity_revision: 1,
        alive: true,
        scarf: agent.map_or_else(|| known("pi"), |agent| agent.scarf.clone()),
        pinned: None,
        ladders: vec!["claude-code".to_owned()],
        worktree: false,
        gated: true,
    }
}

impl FootReads for NoDaemon {
    fn foot(&self) -> Call<'_, HealthFoot> {
        Box::pin(async { Ok(foot()) })
    }
}

/// The health the fixture's own story tells: the devbox gone since its tunnels' outage began.
pub fn foot() -> HealthFoot {
    let down = MachineLink { machine: "devbox".to_owned(), link: LinkState::Down { since: known("2026-01-05T08:40:00Z") }, seen: None };
    HealthFoot { main: Some(RungUse::Ready), fallback: None, links: vec![down], phones: Vec::new(), hours: None }
}

impl Logs for NoDaemon {
    fn groups(&self) -> Call<'_, LogsGroupsAnswer> {
        Box::pin(async { Ok(log_groups()) })
    }
}

/// One made-up group on this machine: the devbox's tunnels failing since its outage began.
fn log_groups() -> LogsGroupsAnswer {
    let group = LogGroup {
        key: "error:tunnels:devbox".to_owned(),
        kind: LogGroupKind::Error,
        message: "The devbox did not answer its tunnel's probe.".to_owned(),
        detail: Vec::new(),
        count: 4.into(),
        first_at: "2026-01-05T08:40:00Z".to_owned(),
        last_at: "2026-01-05T08:58:00Z".to_owned(),
        subjects: Vec::new(),
        more_subjects: 0.into(),
    };
    LogsGroupsAnswer { hosts: vec![LogsGroupsAnswerHostsItem { machine: "local".to_owned(), local: true, groups: vec![group] }], unreachable: Vec::new() }
}

impl KeptReports for NoDaemon {
    fn kept(&self) -> Call<'_, Vec<MachineReports>> {
        Box::pin(async { Ok(reports()) })
    }
}

/// Two made-up reports on this machine, and the devbox silent since its tunnels' outage began.
fn reports() -> Vec<MachineReports> {
    let report = |number, title: &str, fold: Option<&str>, count| KeptReport {
        number,
        title: title.to_owned(),
        build: "0.4.1".to_owned(),
        fold: fold.map(str::to_owned),
        count,
    };
    vec![
        MachineReports::Read {
            machine: "local".to_owned(),
            reports: vec![
                report(11, "A far ask did not answer", None, 1),
                report(12, "Tabs flicker when a pane resizes", Some("ResizeObserver loop completed with undelivered notifications"), 3),
            ],
        },
        MachineReports::Unread { machine: "devbox".to_owned(), why: "unreachable since 08:40".to_owned() },
    ]
}

/// The composer's ports with no daemon behind them, on `clock`.
pub fn ports(clock: &ManualClock) -> ComposerPorts {
    ComposerPorts {
        turns: Rc::new(NoDaemon),
        drafts: draft_store(Arc::new(MemFiles::default()), PathBuf::from("/drafts")),
        clock: Arc::new(clock.clone()),
        timers: Arc::new(clock.clone()),
    }
}

/// An id this file spells.
fn known<T: FromStr>(id: &str) -> T {
    id.parse().unwrap_or_else(|_| unreachable!("the fixture's id {id}"))
}

/// C8's data with a plan on Payments, as the plan's rules draw one, so a browser shows the grid.
fn with_a_plan(mut data: Data) -> Data {
    let chip = |state| View::Chip(Chip { state });
    let done = || chip(WorkState::Done { handed_to: None });
    let free = || chip(WorkState::Idle);
    let holds = |session: &str| View::Face(Face { session: known(session) });
    let row = |header: &str, mark: &str, cells: Vec<View>, menu: Vec<Press>| GridRow {
        header: header.to_owned(),
        beside: vec![View::Prose(Prose { markdown: mark.to_owned() })],
        cells,
        press: None,
        menu,
    };
    let press = |label: &str, glyph| Press { label: label.to_owned(), action: known("plan.start"), input: Value::Null, glyph: Some(glyph) };
    let steps = [("Spec", true), ("Build", true), ("Check", true), ("Approve", false), ("Land", true)];
    let columns = steps
        .map(|(step, auto)| GridColumn {
            label: step.to_owned(),
            beside: vec![View::Setting(Setting {
                id: known("plan.columns"),
                path: vec![step.to_owned(), "auto".to_owned()],
                label: "Auto".to_owned(),
                value: Value::Bool(auto),
                control: Control::Toggle,
            })],
        })
        .to_vec();
    let rows = vec![
        row(
            "Refund webhook",
            "PAY-12 · PR #418",
            vec![done(), holds("s-bold-finch"), free(), free(), free()],
            vec![press("Auto merge on acme/pay#418", PressGlyph::On)],
        ),
        row("When refunds go out", "PAY-14", vec![holds("s-calm-otter"), free(), free(), free(), free()], Vec::new()),
        row("Bank sandbox retries", "PAY-15", vec![done(), holds("s-quiet-heron"), free(), free(), free()], Vec::new()),
        row("Partial refunds", "PAY-16", vec![done(), done(), done(), View::Press(press("Start", PressGlyph::Play)), free()], Vec::new()),
        row("Refund receipts", "PAY-9 · PR #402", vec![done(), done(), done(), done(), done()], Vec::new()),
    ];
    let finished = vec![false, false, false, false, true];
    if let Some(payments) = data.gardens.first_mut() {
        payments.plan = Some(GardenPlan { corner: "Step".to_owned(), view: View::Grid(Grid { columns, rows }), finished });
    }
    data
}

#[component]
pub fn App() -> Element {
    let clock = use_hook(|| ManualClock::starting_at(NOW));
    use_hook(|| document::eval(crate::sheet::FOLLOW_THE_SYSTEM));
    use_context_provider(|| Arc::new(clock.clone()) as Arc<dyn Clock>);
    use_context_provider(|| Arc::new(clock.clone()) as Arc<dyn Timers>);
    use_context_provider(|| TimeZone::UTC);
    use_context_provider(|| ports(&clock));
    use_context_provider(|| Rc::new(NoDaemon) as Rc<dyn GardenVerbs>);
    use_context_provider(|| Rc::new(NoDaemon) as Rc<dyn Actions>);
    use_context_provider(|| Rc::new(NoDaemon) as Rc<dyn FootReads>);
    use_context_provider(|| Rc::new(NoDaemon) as Rc<dyn KeptReports>);
    use_context_provider(|| Rc::new(NoDaemon) as Rc<dyn Logs>);
    use_context_provider(|| Rc::new(NoDaemon) as Rc<dyn SessionVerbs>);
    use_context_provider(|| Rc::new(NoDaemon) as Rc<dyn crate::pairing::PhoneDoor>);
    use_context_provider(|| Signal::new(with_a_plan(Data::fixture())));
    let layout = use_context_provider(|| Signal::new(Layout::default()));
    use_system_back(layout, WindowId(0));
    let shipped = use_hook(|| Templates::new(templates()));
    let shipped = match shipped {
        Ok(shipped) => shipped,
        Err(missing) => return rsx! { p { role: "alert", "The fixture has {missing}" } },
    };
    use_context_provider(|| shipped);
    if history().current_route() == CATALOG {
        return rsx! { Catalog {} };
    }
    rsx! {
        crate::sheet::Sheet {}
        Window { id: WindowId(0) }
    }
}

/// Where the web build draws every catalog entry instead of the window, for axe in WebKit (A3,
/// `e2e/catalog.e2e.ts`).
const CATALOG: &str = "/catalog";

/// Every entry in tend-wire's view fixtures, as one stack in a board's one full-width region.
#[component]
fn Catalog() -> Element {
    use_context_provider(|| Signal::new(BoardPath::home()));
    let board = use_hook(catalog);
    let board = match board {
        Ok(board) => board,
        Err(why) => return rsx! { p { role: "alert", "The catalog does not read: {why}" } },
    };
    rsx! {
        crate::sheet::Sheet {}
        main { "data-catalog": "",
            Board { board }
        }
    }
}

fn catalog() -> Result<Filled, String> {
    let views: Vec<View> = serde_json::from_str(include_str!("../../tend-wire/fixtures/next/view.json")).map_err(|why| why.to_string())?;
    let template: Template = serde_json::from_value(serde_json::json!({
        "id": "catalog",
        "locked": true,
        "regions": [{ "id": "catalog", "source": "drawn", "area": { "columns": [1, 13], "rows": [1, 2] }, "stacked": 1 }],
    }))
    .map_err(|why| why.to_string())?;
    Ok(Filled { template, views: vec![(known("catalog"), Shown::View(View::Stack(Stack { items: views })))] })
}
