#![allow(clippy::unwrap_used, clippy::expect_used)]

use tend_view::fixture::templates;
use tend_view::{Data, Filled, Own, Shown, Subject, Template, Templates, Tone, View, Word, fill};
use tend_wire::next::{Asker, Conversation, Desk};

/// Twenty minutes after the fixture's tunnels outage began.
fn board(subject: Subject) -> Filled {
    let shipped = Templates::new(templates()).unwrap();
    fill(&subject, shipped.for_subject(&subject), &Data::fixture())
}

fn region(filled: &Filled, id: &str) -> Option<View> {
    filled.views.iter().find(|(region, _)| region.as_str() == id).map(|(_, shown)| match shown {
        Shown::View(view) => view.clone(),
        Shown::Own(own) => panic!("{id} shows the app's own {own:?}"),
    })
}

fn own(filled: &Filled, id: &str) -> Option<Own> {
    filled.views.iter().find(|(region, _)| region.as_str() == id).and_then(|(_, shown)| match shown {
        Shown::Own(own) => Some(own.clone()),
        Shown::View(_) => None,
    })
}

#[test]
fn each_settings_section_shows_the_apps_own_section_region_and_refused_calls_and_logs_are_elsewhere() {
    let filled = board(Subject::Settings);

    let sections: Vec<Own> = filled.views.iter().filter_map(|(id, _)| own(&filled, id.as_str())).collect();

    assert!(!sections.is_empty(), "the Settings board showed no section");
    assert!(sections.iter().all(|own| matches!(own, Own::Section(_) | Own::Health)), "{sections:?}");
}

#[test]
fn the_safety_gates_board_lists_what_it_refused_and_upkeeps_the_log_groups_and_reports_and_no_other_either() {
    let mut data = Data::fixture();
    let shipped = Templates::new(templates()).unwrap();
    let mut wearing = |scarf: &str| {
        let mut tendy = data.code_tendies[0].clone();
        tendy.scarf = scarf.parse().unwrap();
        data.code_tendies = vec![tendy.clone()];
        let subject = Subject::CodeTendy(tendy.id);
        filled_regions(&fill(&subject, shipped.for_subject(&subject), &data)).into_iter().map(str::to_owned).collect::<Vec<_>>()
    };

    let (gate, upkeep, tunnels) = (wearing("safety-gate"), wearing("upkeep"), wearing("tunnels"));

    assert!(gate.contains(&"refusals".to_owned()) && !gate.contains(&"logs".to_owned()), "{gate:?}");
    assert!(upkeep.contains(&"logs".to_owned()) && upkeep.contains(&"reports".to_owned()) && !upkeep.contains(&"refusals".to_owned()), "{upkeep:?}");
    assert!(!gate.contains(&"reports".to_owned()), "{gate:?}");
    assert!(!tunnels.contains(&"logs".to_owned()) && !tunnels.contains(&"reports".to_owned()) && !tunnels.contains(&"refusals".to_owned()), "{tunnels:?}");
}

fn filled_regions(filled: &Filled) -> Vec<&str> {
    filled.views.iter().map(|(region, _)| region.as_str()).collect()
}

fn agent(callsign: &str) -> Subject {
    Subject::Agent(format!("s-{callsign}").parse().unwrap())
}

#[test]
fn a_filled_board_keeps_its_template_and_fills_only_regions_it_has_something_for() {
    let filled = board(Subject::Home);

    assert_eq!(filled.template.id.as_str(), "home");
    assert_eq!(filled_regions(&filled), ["standup", "asks", "gardens", "code-tendies", "settings"]);
}

#[test]
fn home_has_no_chat_region() {
    assert_eq!(own(&board(Subject::Home), "chat"), None);
}

#[test]
fn homes_tendy_floats_on_every_board_but_an_agents() {
    let data = Data::fixture();
    let tendy = data.home_tendy.as_ref();
    let garden = Subject::Garden(data.gardens[0].id.clone());

    assert_eq!(data.floating_tendy(&Subject::Home), tendy);
    assert_eq!(data.floating_tendy(&garden), tendy);
    assert_eq!(data.floating_tendy(&Subject::Settings), tendy);
    assert_eq!(data.floating_tendy(&Subject::Agent(data.agents[0].session.clone())), None);
}

#[test]
fn no_tendy_floats_while_the_data_holds_none() {
    let home = |home_tendy: Option<&str>| {
        let data = Data { home_tendy: home_tendy.map(|session| session.parse().unwrap()), ..Data::fixture() };
        data.floating_tendy(&Subject::Home).cloned()
    };

    assert_eq!(home(None), None);
    assert_eq!(home(Some("s-gone")), None);
}

#[test]
fn homes_asks_region_is_every_askers_and_an_agents_only_its_own() {
    let home = board(Subject::Home);
    assert_eq!(own(&home, "asks"), Some(Own::Asks(None)));

    let asking = board(agent("calm-otter"));
    let quiet = board(agent("swift-wren"));
    assert_eq!(own(&asking, "asks"), Some(Own::Asks(Some(Asker::Session("s-calm-otter".parse().unwrap())))));
    assert_eq!(own(&quiet, "asks"), None);
}

#[test]
fn homes_gardens_region_is_the_apps_own() {
    let filled = board(Subject::Home);

    let shown = filled.views.iter().find(|(id, _)| id.as_str() == "gardens").map(|(_, shown)| shown);
    assert_eq!(shown, Some(&Shown::Own(Own::Gardens(tend_wire::next::HOME))));
}

#[test]
fn homes_code_tendies_region_is_the_apps_own() {
    let filled = board(Subject::Home);

    let shown = filled.views.iter().find(|(id, _)| id.as_str() == "code-tendies").map(|(_, shown)| shown);
    assert_eq!(shown, Some(&Shown::Own(Own::CodeTendies)));
}

#[test]
fn homes_settings_band_is_its_foot() {
    assert_eq!(own(&board(Subject::Home), "settings"), Some(Own::Foot));
}

#[test]
fn an_agents_board_holds_its_face_its_chat_its_desk_and_what_it_drew() {
    let finch = board(agent("bold-finch"));
    let session = || "s-bold-finch".parse().unwrap();

    assert_eq!(filled_regions(&finch), ["header", "asks", "chat", "card", "desk"]);
    assert_eq!(own(&finch, "header"), Some(Own::Header(session())));
    assert_eq!(region(&finch, "chat"), Some(View::Conversation(Conversation { session: session() })));
    assert_eq!(region(&finch, "desk"), Some(View::Desk(Desk { session: session() })));
    assert_eq!(own(&finch, "card"), Some(Own::Drawn(session(), Box::new(Data::fixture().drawn[0].view.clone()))));
}

// traces: A2 keep "An agent's board shows its helpers"
#[test]
fn an_agents_helpers_show_on_its_board_once_it_has_one_and_on_no_other() {
    let finch: tend_wire::next::SessionId = "s-bold-finch".parse().unwrap();
    let mut data = Data::fixture();
    let mut helper = data.agents[0].clone();
    (helper.session, helper.callsign, helper.garden) =
        ("s-calm-heron".parse().unwrap(), "calm-heron".to_owned(), Some(tend_wire::next::GardenId::of_session(&finch)));
    let shipped = Templates::new(templates()).unwrap();
    let on = |data: &Data, subject: Subject| fill(&subject, shipped.for_subject(&subject), data);

    assert_eq!(own(&on(&data, agent("bold-finch")), "helpers"), None, "no helpers, no region");
    data.agents.push(helper);

    assert_eq!(own(&on(&data, agent("bold-finch")), "helpers"), Some(Own::Helpers(finch)));
    assert_eq!(own(&on(&data, agent("quiet-heron")), "helpers"), None);
}

#[test]
fn what_one_agent_drew_never_shows_on_another_agents_board() {
    let otter = board(agent("calm-otter"));

    assert_eq!(own(&otter, "card"), None);
}

#[test]
fn a_gardens_board_is_its_goal_and_scarves_until_it_has_a_plan_or_notes() {
    let id: tend_view::GardenId = "payments".parse().unwrap();
    assert_eq!(filled_regions(&board(Subject::Garden(id.clone()))), ["goal", "roster"]);

    let mut data = Data::fixture();
    data.gardens[0].plan = Some(tend_wire::next::GardenPlan {
        corner: String::new(),
        view: View::Grid(tend_wire::next::Grid { columns: Vec::new(), rows: Vec::new() }),
        finished: Vec::new(),
    });
    data.gardens[0].notes.push(tend_wire::next::GardenNote {
        kind: tend_wire::next::NoteKind::SteppedIn,
        at: "2026-01-05T08:10:00Z".parse().unwrap(),
        text: "Merged it".to_owned(),
    });
    let shipped = Templates::new(templates()).unwrap();
    let subject = Subject::Garden(id.clone());
    let filled = fill(&subject, shipped.for_subject(&subject), &data);

    assert_eq!(own(&filled, "plan"), Some(Own::Plan(id.clone())));
    assert_eq!(own(&filled, "notes"), Some(Own::Notes(id.clone())));
    assert_eq!(own(&filled, "roster"), Some(Own::Roster(id)));
}

#[test]
fn a_plans_track_says_what_its_rules_finished_and_how_each_other_row_stands() {
    use tend_view::Step;
    use tend_wire::next::{Chip, Face, GardenPlan, Grid, GridRow, WorkState};
    let mut data = Data::fixture();
    let id: tend_view::GardenId = "payments".parse().unwrap();
    let row = |cells| GridRow { header: String::new(), beside: Vec::new(), cells, press: None, menu: Vec::new() };
    let working = data.agents.iter().find(|agent| agent.callsign == "quiet-heron").unwrap().session.clone();
    let rows = vec![row(Vec::new()), row(vec![View::Face(Face { session: working })]), row(vec![View::Chip(Chip { state: WorkState::Idle })])];
    assert_eq!(data.plan_track(&id), None);
    data.gardens[0].plan = Some(GardenPlan { corner: String::new(), view: View::Grid(Grid { columns: Vec::new(), rows }), finished: vec![true, false, false] });

    let track = data.plan_track(&id).unwrap();

    assert_eq!(track[0], Step::Shipped);
    assert_eq!(track[2], Step::NotYet);
}

#[test]
fn a_board_whose_subject_the_data_no_longer_holds_fills_nothing_it_would_read_from_it() {
    let gone_garden = board(Subject::Garden("archived".parse().unwrap()));
    let gone_tendy = board(Subject::CodeTendy("retired".parse().unwrap()));

    assert!(gone_garden.views.is_empty());
    assert!(gone_tendy.views.is_empty());
}

#[test]
fn a_regions_source_decides_what_fills_it_whichever_board_it_sits_on() {
    let template: Template = serde_json::from_value(serde_json::json!({
        "id": "test-only",
        "locked": false,
        "regions": [
            { "id": "mine", "source": { "asks": "thisAgent" }, "area": { "columns": [1, 2], "rows": [1, 2] }, "stacked": 0 },
            { "id": "band", "source": "settingsBand", "area": { "columns": [2, 3], "rows": [1, 2] }, "stacked": 1 }
        ]
    }))
    .unwrap();

    let filled = fill(&agent("calm-otter"), &template, &Data::fixture());

    assert_eq!(
        filled.views,
        [
            ("mine".parse().unwrap(), Shown::Own(Own::Asks(Some(Asker::Session("s-calm-otter".parse().unwrap()))))),
            ("band".parse().unwrap(), Shown::Own(Own::Foot))
        ]
    );
}

#[test]
fn a_code_tendys_board_is_its_state_its_buttons_its_log_and_its_scarf() {
    let tendy = Data::fixture().code_tendies[0].clone();
    let filled = board(Subject::CodeTendy(tendy.id.clone()));

    assert_eq!(filled_regions(&filled), ["state", "buttons", "log", "scarf"]);
    assert_eq!(own(&filled, "state"), Some(Own::TendyState(tendy.id.clone())));
    assert_eq!(own(&filled, "buttons"), Some(Own::TendyButtons(tendy.id.clone())));
    assert_eq!(own(&filled, "log"), Some(Own::Log(tendy.id.clone())));
    assert_eq!(own(&filled, "scarf"), Some(Own::Scarf(tendy.id)));
}

// traces: D14 keep "A region may show what a code Tendy draws in one of its regions"
#[test]
fn a_saved_region_shows_what_a_code_tendy_draws_there_live_and_nothing_while_it_draws_nothing() {
    let mut data = Data::fixture();
    let larder = data.code_tendies[0].id.clone();
    let mut saved = templates().into_iter().find(|template| template.id.as_str() == "garden").unwrap();
    saved.id = "billing-board".parse().unwrap();
    let pulls = tend_wire::next::TendyRegion { tendy: larder.clone(), region: "pulls".parse().unwrap() };
    saved.regions[0].source = tend_wire::next::Source::Tendy(pulls);
    let at = saved.regions[0].id.to_string();
    let subject = Subject::Garden(data.gardens[0].id.clone());

    let before = fill(&subject, &saved, &data);
    let rows = View::Word(Word { words: "3 open".to_owned(), tone: Tone::Calm });
    data.tendy_drawn.push(tend_view::TendyDrawn { tendy: larder, region: "pulls".parse().unwrap(), view: rows.clone() });
    let after = fill(&subject, &saved, &data);

    assert_eq!(region(&before, &at), None);
    assert_eq!(region(&after, &at), Some(rows));
}

#[test]
fn a_code_tendys_word_is_the_first_it_drew_of_how_it_stands_and_only_its_own() {
    let mut data = Data::fixture();
    let (larder, tunnels) = (data.code_tendies[0].id.clone(), data.code_tendies[1].id.clone());
    let word = Word { words: "disk 94%".to_owned(), tone: Tone::Amber };
    let view = View::Stack(tend_wire::next::Stack { items: vec![View::Word(word.clone())] });
    data.tendy_drawn.push(tend_view::TendyDrawn { tendy: larder.clone(), region: "state".parse().unwrap(), view });

    assert_eq!(data.tendy_word(&larder), Some(&word));
    assert_eq!(data.tendy_word(&tunnels), None);
}

#[test]
fn the_gate_says_yolo_where_it_says_how_it_stands_and_only_its_board_lists_each_garden() {
    let mut data = Data::fixture();
    assert_eq!(data.safety_word(), None, "reviewing everywhere says nothing new");
    data.gardens[1].safety = tend_wire::next::SafetySetting::Yolo;
    let name = data.gardens[1].name.clone();
    assert_eq!(data.safety_word().unwrap().words, format!("Yolo in {name}"));
    data.gardens[2].safety = tend_wire::next::SafetySetting::Yolo;
    assert_eq!(data.safety_word().unwrap().words, "Yolo in 2 gardens");

    let gate = data.code_tendies.iter().find(|tendy| tendy.scarf.as_str() == tend_view::GATE).unwrap().id.clone();
    let other = data.code_tendies.iter().find(|tendy| tendy.scarf.as_str() != tend_view::GATE).unwrap().id.clone();
    let shipped = Templates::new(templates()).unwrap();
    let regions = |tendy: &tend_view::TendyId| {
        let subject = Subject::CodeTendy(tendy.clone());
        fill(&subject, shipped.for_subject(&subject), &data).views.into_iter().map(|(id, _)| id.to_string()).collect::<Vec<_>>()
    };
    assert!(regions(&gate).contains(&"safety".to_owned()));
    assert!(!regions(&other).contains(&"safety".to_owned()));
}

#[test]
fn a_garden_opens_on_the_template_it_names_when_that_exists_and_new_garden_offers_only_what_exists() {
    let mut written = templates().into_iter().find(|template| template.id.as_str() == "garden").unwrap();
    written.id = "mine".parse().unwrap();
    let mut all = templates();
    all.push(written);
    let shipped = Templates::new(all).unwrap();
    assert_eq!(shipped.for_gardens().map(|template| template.id.as_str()).collect::<Vec<_>>(), ["garden", "mine"]);
    assert_eq!(Templates::new(templates()).unwrap().for_gardens().count(), 1, "one template is nothing to pick");

    let mut data = Data::fixture();
    let subject = Subject::Garden(data.gardens[1].id.clone());
    assert_eq!(shipped.opening(&subject, &data).id.as_str(), "garden");
    data.gardens[1].template = Some("mine".parse().unwrap());
    assert_eq!(shipped.opening(&subject, &data).id.as_str(), "mine");
    data.gardens[1].template = Some("gone".parse().unwrap());
    assert_eq!(shipped.opening(&subject, &data).id.as_str(), "garden", "one that no longer exists opens on the shipped one");
}

// traces: D21 keep "A template saved from an agent's board leaves out each region that would fill nothing on a garden's"
#[test]
fn a_garden_board_fills_every_source_said_to_show_on_a_garden_and_none_other() {
    use tend_wire::next::{AskScope, Source, TendyRegion};
    let mut data = Data::fixture();
    data.gardens[0].plan = Some(tend_wire::next::GardenPlan {
        corner: String::new(),
        view: View::Grid(tend_wire::next::Grid { columns: Vec::new(), rows: Vec::new() }),
        finished: Vec::new(),
    });
    data.gardens[0].notes.push(tend_wire::next::GardenNote {
        kind: tend_wire::next::NoteKind::SteppedIn,
        at: "2026-01-05T08:10:00Z".parse().unwrap(),
        text: "Merged it".to_owned(),
    });
    let tendy = data.code_tendies[0].id.clone();
    data.tendy_drawn.push(tend_view::TendyDrawn {
        tendy: tendy.clone(),
        region: "pulls".parse().unwrap(),
        view: View::Word(Word { words: "3 open".to_owned(), tone: Tone::Calm }),
    });
    let sources = [
        Source::Goal,
        Source::Standup,
        Source::Gardens,
        Source::CodeTendies,
        Source::Asks(AskScope::Everyone),
        Source::Asks(AskScope::ThisAgent),
        Source::Chat,
        Source::SettingsBand,
        Source::PlanGrid,
        Source::Roster,
        Source::Notes,
        Source::Header,
        Source::Drawn,
        Source::Desk,
        Source::State,
        Source::Log,
        Source::Buttons,
        Source::Scarf,
        Source::Health,
        Source::Section(tend_view::SettingsSection::Models),
        Source::Refusals,
        Source::Logs,
        Source::Reports,
        Source::Safety,
        Source::Tendy(TendyRegion { tendy, region: "pulls".parse().unwrap() }),
    ];
    let regions: Vec<serde_json::Value> = sources
        .iter()
        .enumerate()
        .map(|(n, source)| serde_json::json!({ "id": format!("r{n}"), "source": source, "area": { "columns": [1, 2], "rows": [1, 2] }, "stacked": n }))
        .collect();
    let template: Template = serde_json::from_value(serde_json::json!({ "id": "every-source", "locked": false, "regions": regions })).unwrap();

    let filled = fill(&Subject::Garden(data.gardens[0].id.clone()), &template, &data);

    let shown: Vec<String> = filled.views.iter().map(|(region, _)| region.to_string()).collect();
    let said: Vec<String> = sources.iter().enumerate().filter(|(_, source)| tend_view::shows_on_a_garden(source)).map(|(n, _)| format!("r{n}")).collect();
    assert_eq!(shown, said);
}

// traces: D14 keep "A garden shows the gardens made just inside it where its template has a Gardens region"
#[test]
fn a_gardens_region_shows_the_gardens_made_just_inside_its_garden_and_homes_shows_errands_too() {
    let mut data = Data::fixture();
    let payments = data.gardens[0].id.clone();
    let inside =
        |id: &str, within: &tend_view::GardenId| tend_view::Garden { id: id.parse().unwrap(), within: Some(within.clone()), ..data.gardens[1].clone() };
    let tax = inside("tax", &payments);
    let rounding = inside("rounding", &tax.id);
    data.gardens.extend([tax, rounding]);
    let mut saved = templates().into_iter().find(|template| template.id.as_str() == "garden").unwrap();
    saved.id = "payments-board".parse().unwrap();
    saved.regions[0].source = tend_wire::next::Source::Gardens;
    let at = saved.regions[0].id.to_string();

    let shown = fill(&Subject::Garden(payments.clone()), &saved, &data);
    let ids = |g: &str| data.gardens_in(&g.parse().unwrap()).map(|garden| garden.id.to_string()).collect::<Vec<_>>();

    assert_eq!(own(&shown, &at), Some(Own::Gardens(payments)));
    assert_eq!(ids("payments"), ["tax"]);
    assert_eq!(ids("tax"), ["rounding"]);
    assert_eq!(ids("home"), ["payments", "onboarding", "errands"]);
}

// traces: D14 keep "A component placed on an agent's own board shows its live source there"
#[test]
fn a_component_placed_on_an_agents_board_shows_its_code_tendys_region_live_and_a_source_the_board_cannot_show_fills_nothing() {
    let mut data = Data::fixture();
    let larder = data.code_tendies[0].id.clone();
    let pulls = tend_wire::next::Source::Tendy(tend_wire::next::TendyRegion { tendy: larder.clone(), region: "pulls".parse().unwrap() });
    let placed = |source| View::Placed(tend_wire::next::Placed { component: "lease-count".parse().unwrap(), source });
    data.drawn[0].view = placed(pulls);
    let subject = Subject::Agent(data.drawn[0].session.clone());

    let before = board_with(&subject, &data);
    let rows = View::Word(Word { words: "3 open".to_owned(), tone: Tone::Calm });
    data.tendy_drawn.push(tend_view::TendyDrawn { tendy: larder.clone(), region: "pulls".parse().unwrap(), view: rows.clone() });
    let after = board_with(&subject, &data);
    let moved = View::Word(Word { words: "1 open".to_owned(), tone: Tone::Calm });
    data.tendy_drawn.last_mut().unwrap().view = moved.clone();
    let later = board_with(&subject, &data);
    data.drawn[0].view = placed(tend_wire::next::Source::PlanGrid);
    let plan = board_with(&subject, &data);

    assert_eq!(region(&before, "card"), None, "nothing shows while the code Tendy draws nothing");
    assert_eq!(region(&after, "card"), Some(rows));
    assert_eq!(region(&later, "card"), Some(moved), "the region follows the code Tendy's drawing, with no agent rewriting it");
    assert!(!filled_regions(&plan).contains(&"card"), "a garden's plan fills nothing on an agent's board");
}

// traces: D14 keep "A component placed on an agent's own board shows its live source there"
#[test]
fn a_component_homes_tendy_placed_on_its_standup_shows_a_code_tendys_region_on_home() {
    let mut data = Data::fixture();
    let larder = data.code_tendies[0].id.clone();
    let state = tend_wire::next::Source::Tendy(tend_wire::next::TendyRegion { tendy: larder.clone(), region: "state".parse().unwrap() });
    let standup = data.drawn.iter_mut().find(|drawn| drawn.region.as_str() == "standup").unwrap();
    standup.view = View::Placed(tend_wire::next::Placed { component: "larder".parse().unwrap(), source: state });
    let word = View::Word(Word { words: "0 running, 0 leased".to_owned(), tone: Tone::Calm });
    data.tendy_drawn.push(tend_view::TendyDrawn { tendy: larder, region: "state".parse().unwrap(), view: word.clone() });

    assert_eq!(region(&board_with(&Subject::Home, &data), "standup"), Some(word));
}

fn board_with(subject: &Subject, data: &Data) -> Filled {
    let shipped = Templates::new(templates()).unwrap();
    fill(subject, shipped.for_subject(subject), data)
}
