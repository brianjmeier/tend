//! The fakes app modules render against until the daemon serves templates and data: the five
//! shipped templates, Home's locked, and one `Data` holding every state a board shows.

use std::fmt::Display;
use std::str::FromStr;
use std::time::Duration;

use tend_wire::next::{AskOption, Asker, At, Card, GardenSuggestion, Heading, NewGarden, Note, Prose, Question, TendyState, Wait, Whole};

use crate::{Agent, Ask, CodeTendy, Data, Drawn, DrawnPage, Garden, Hand, Mark, PageBody, Point, Rect, Reply, ScarfInfo, Template, Thread, View, WorkState};

const TEMPLATES: &str = include_str!("../fixtures/templates.json");

/// Home (locked), Garden, Agent, Code Tendy and Settings, in the wire's shape.
pub fn templates() -> Vec<Template> {
    serde_json::from_str(TEMPLATES).unwrap_or_else(|error| panic!("fixtures/templates.json: {error}"))
}

fn parsed<T: FromStr>(text: &str) -> T
where
    T::Err: Display,
{
    text.parse().unwrap_or_else(|error| panic!("{text:?}: {error}"))
}

fn at(text: &str) -> At {
    parsed(text)
}

fn scarf(id: &str, name: &str, slot: u8, code_only: bool) -> ScarfInfo {
    ScarfInfo { id: parsed(id), name: name.to_owned(), slot, code_only, base: true, pickable: id != "home" && id != "safety-gate" }
}

fn agent(callsign: &str, scarf: &str, garden: Option<&str>, state: WorkState) -> Agent {
    Agent {
        session: parsed(&format!("s-{callsign}")),
        callsign: callsign.to_owned(),
        scarf: parsed(scarf),
        garden: garden.map(parsed),
        state,
        facts: Vec::new(),
        runs: None,
        worktree: true,
        gated: true,
        away: None,
        last_line: None,
    }
}

fn tendy(id: &str, name: &str, scarf: &str, state: TendyState) -> CodeTendy {
    CodeTendy { id: parsed(id), name: name.to_owned(), scarf: parsed(scarf), garden: parsed("home"), state }
}

fn option(label: &str, consequence: &str, lean: bool) -> AskOption {
    AskOption { label: label.to_owned(), consequence: consequence.to_owned(), lean, whole: None }
}

fn thread(id: &str, body: &str, mark: Mark) -> Thread {
    Thread {
        id: parsed(id),
        session: parsed("s-quiet-heron"),
        page: parsed("report"),
        element: "#cause".to_owned(),
        quote: "The bank's sandbox stopped answering at 08:42.".to_owned(),
        body: body.to_owned(),
        replies: Vec::new(),
        resolved: false,
        mark: Some(mark),
    }
}

impl Data {
    /// Two gardens, one whose end is met; an agent in each work state, one of them on a program
    /// with no blocking hook; a code Tendy in each of its states; an agent's ask that blocks, one
    /// that carries on with an assumption and holds an option its caps clipped, and the ask the
    /// code Tendy waiting on the person raised; one drawn card; the Home Tendy's stand-up; an HTML page and a markdown page;
    /// and on the HTML page's element, an open thread with a reply and a resolved one, each marked.
    pub fn fixture() -> Data {
        Data {
            tendy_drawn: Vec::new(),
            gardens: vec![
                Garden {
                    id: parsed("payments"),
                    name: "Payments".to_owned(),
                    goal: Some("Refunds go out the day they are asked for".to_owned()),
                    end_condition: Some("Every refund step ships".to_owned()),
                    end_met: None,
                    scarves: vec![parsed("spec-writer"), parsed("builder"), parsed("checker")],
                    slot: 1,
                    machine: String::new(),
                    notes: Vec::new(),
                    plan: None,
                    safety: tend_wire::next::SafetySetting::Reviewing,
                    template: None,
                    within: Some(tend_wire::next::HOME),
                },
                Garden {
                    id: parsed("onboarding"),
                    name: "Onboarding".to_owned(),
                    goal: Some("A new teammate is set up in an hour".to_owned()),
                    end_condition: Some("The setup guide is done".to_owned()),
                    end_met: Some(tend_wire::next::EndMet {
                        why: "The setup guide shipped".to_owned(),
                        by: tend_wire::next::Hand::Tend,
                        at: at("2026-01-05T06:10:00Z"),
                    }),
                    scarves: vec![parsed("builder")],
                    slot: 2,
                    machine: String::new(),
                    notes: Vec::new(),
                    plan: None,
                    safety: tend_wire::next::SafetySetting::Reviewing,
                    template: None,
                    within: Some(tend_wire::next::HOME),
                },
                Garden {
                    id: tend_wire::next::ERRANDS,
                    name: "Errands".to_owned(),
                    goal: Some("One-off work that needs no garden of its own".to_owned()),
                    end_condition: None,
                    end_met: None,
                    scarves: vec![parsed("builder")],
                    slot: 3,
                    machine: String::new(),
                    notes: Vec::new(),
                    plan: None,
                    safety: tend_wire::next::SafetySetting::Reviewing,
                    template: None,
                    within: None,
                },
            ],
            suggestions: vec![GardenSuggestion {
                garden: parsed("refund-audit"),
                new: NewGarden {
                    name: "Refund audit".to_owned(),
                    goal: "Every refund since March is checked".to_owned(),
                    end_condition: Some("the March batch is checked".to_owned()),
                    scarves: vec![parsed("builder"), parsed("checker")],
                    roles: std::collections::BTreeMap::from([(parsed("auditor"), parsed("checker"))]),
                },
                template: tend_wire::next::GARDEN_TEMPLATE,
                within: tend_wire::next::HOME,
                why: "3 tasks drafted from your notes on Monday.".to_owned(),
                by: Hand::Tend,
                at: at("2026-01-05T08:10:00Z"),
            }],
            scarves: vec![
                scarf("home", "Home", 0, false),
                scarf("builder", "Builder", 1, false),
                scarf("checker", "Checker", 3, false),
                scarf("spec-writer", "Spec writer", 4, false),
                scarf("larder", "Larder", 2, true),
                scarf("upkeep", "Upkeep", 0, true),
            ],
            agents: vec![
                agent("bold-finch", "builder", Some("payments"), WorkState::Working { verb: "building".to_owned() }),
                agent("quiet-heron", "builder", Some("payments"), WorkState::Stalled { silent_for: Duration::from_secs(18 * 60) }),
                agent("calm-otter", "spec-writer", Some("payments"), WorkState::WaitingOnYou { ask: parsed("ask-7"), since: at("2026-01-05T08:02:00Z") }),
                Agent { gated: false, ..agent("swift-wren", "checker", Some("payments"), WorkState::Done { handed_to: Some(parsed("builder")) }) },
                agent("still-moth", "builder", Some("onboarding"), WorkState::Waits { for_step: "spec".to_owned() }),
                agent("brave-lark", "builder", Some("onboarding"), WorkState::StoppedByDaemon),
                agent("tendy", "home", None, WorkState::Idle),
            ],
            home_tendy: Some(parsed("s-tendy")),
            code_tendies: vec![
                tendy("larder", "Larder", "larder", TendyState::Working { word: "3 databases".to_owned() }),
                tendy(
                    "tunnels",
                    "Tunnels",
                    "larder",
                    TendyState::Outage { cause: "devbox unreachable".to_owned(), since: at("2026-01-05T08:40:00Z"), failed: 2 },
                ),
                tendy("upkeep", "Upkeep", "upkeep", TendyState::Restarting { since: at("2026-01-05T08:58:00Z") }),
                tendy("safety-gate", "Safety gate", "safety-gate", TendyState::Stopped { since: at("2026-01-05T07:30:00Z") }),
                tendy("lander", "Lander", "larder", TendyState::WaitingOnYou { ask: parsed("ask-9"), since: at("2026-01-05T08:30:00Z") }),
            ],
            asks: vec![
                Ask {
                    id: parsed("ask-7"),
                    from: Asker::Session(parsed("s-calm-otter")),
                    context: "The refund step can run nightly or on every request.".to_owned(),
                    questions: vec![Question {
                        question: "When should refunds go out?".to_owned(),
                        options: vec![
                            option("Nightly", "One batch a day, simpler to check", true),
                            option("On every request", "Faster, more calls to the bank", false),
                        ],
                    }],
                    wait: Wait::Blocks,
                    raised_at: at("2026-01-05T08:02:00Z"),
                    answer_by: at("2026-01-05T12:00:00Z"),
                    field: Default::default(),
                },
                Ask {
                    id: parsed("ask-8"),
                    from: Asker::Session(parsed("s-bold-finch")),
                    context: "The bank's sandbox has no partial refunds.".to_owned(),
                    questions: vec![Question {
                        question: "Build partial refunds now?".to_owned(),
                        options: vec![
                            AskOption {
                                whole: Some(Whole {
                                    label: "Yes".to_owned(),
                                    consequence: "Built blind against the docs, so nothing checks a partial refund before it ships".to_owned(),
                                }),
                                ..option("Yes", "Built blind against the docs…", false)
                            },
                            option("Later", "Whole refunds only for now", true),
                        ],
                    }],
                    wait: Wait::Assumption("Whole refunds only for now".to_owned()),
                    raised_at: at("2026-01-05T08:20:00Z"),
                    answer_by: at("2026-01-05T17:00:00Z"),
                    field: Default::default(),
                },
                Ask {
                    id: parsed("ask-9"),
                    from: Asker::Tendy(parsed("lander")),
                    context: "The refund webhook's checks never finished at its last three heads.\nIts builder rested since.".to_owned(),
                    questions: vec![Question {
                        question: "What should happen to the refund webhook?".to_owned(),
                        options: vec![option("Retry it", "The checks run once more", true), option("Give it back", "Its builder takes it again", false)],
                    }],
                    wait: Wait::Blocks,
                    raised_at: at("2026-01-05T08:30:00Z"),
                    answer_by: at("2026-01-05T18:00:00Z"),
                    field: Default::default(),
                },
            ],
            drawn: vec![
                Drawn {
                    session: parsed("s-bold-finch"),
                    region: parsed("card"),
                    view: View::Card(Card {
                        items: vec![
                            View::Heading(Heading { text: "Refund webhook".to_owned(), level: 2 }),
                            View::Prose(Prose { markdown: "**2** of 6 steps shipped".to_owned() }),
                        ],
                    }),
                },
                Drawn {
                    session: parsed("s-tendy"),
                    region: parsed("standup"),
                    view: View::Note(Note {
                        by: "Tendy".to_owned(),
                        at: at("2026-01-05T09:00:00Z"),
                        text: "1. Ship the refund webhook.\n2. Answer when refunds go out.\n\n#### Overnight\n\nOne agent finished.".to_owned(),
                    }),
                },
            ],
            pages: vec![
                DrawnPage {
                    session: parsed("s-quiet-heron"),
                    page: parsed("report"),
                    body: PageBody::Html(
                        "<h1>Why the refund webhook stalled</h1><p id=\"cause\">The bank's sandbox stopped answering at 08:42.</p>".to_owned(),
                    ),
                },
                DrawnPage {
                    session: parsed("s-calm-otter"),
                    page: parsed("refund-timing"),
                    body: PageBody::Markdown("# Refund timing\n\nNightly is simpler to check; every request is faster.".to_owned()),
                },
            ],
            threads: vec![
                Thread {
                    replies: vec![Reply { from: Hand::Session(parsed("s-quiet-heron")), body: "Not yet; I try it again every ten minutes.".to_owned() }],
                    ..thread("thread-1", "Has it answered since?", Mark::Arrow { from: Point { x: -48.0, y: 10.0 }, to: Point { x: -6.0, y: 10.0 } })
                },
                Thread { resolved: true, ..thread("thread-2", "Say which sandbox.", Mark::Ring(Rect { x: -4.0, y: -4.0, w: 340.0, h: 28.0 })) },
            ],
        }
    }
}
