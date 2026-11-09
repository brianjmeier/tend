//! `fill`: the one place that knows what each region's source reads. A source the daemon serves no
//! data for yet, or one the board's subject has none of, leaves its region empty.

use tend_wire::next::{AskScope, Asker, Conversation, Desk, HOME, Region, Source};

use crate::{CodeTendy, Data, Filled, Garden, Own, Shown, Subject, Template, View};

/// The scarf whose Tendy decides each call: what it refused shows on its board.
pub const GATE: &str = "safety-gate";
/// The scarf whose Tendy reads every machine's log groups and reports: they show on its board.
const UPKEEP: &str = "upkeep";

/// The board `subject` opens: `template`, with what each region `data` fills shows.
pub fn fill(subject: &Subject, template: &Template, data: &Data) -> Filled {
    let views = template.regions.iter().filter_map(|region| Some((region.id.clone(), shown(subject, region, data)?))).collect();
    Filled { template: template.clone(), views }
}

/// What `region` shows: an agent's header and each Settings section are the app's own regions, the
/// rest a catalog entry.
fn shown(subject: &Subject, region: &Region, data: &Data) -> Option<Shown> {
    match (&region.source, subject) {
        (Source::Header, Subject::Agent(session)) => Some(Shown::Own(Own::Header(session.clone()))),
        (Source::Goal, _) => Some(Shown::Own(Own::Goal(garden(subject, data)?.id.clone()))),
        (Source::Section(section), _) => Some(Shown::Own(Own::Section(section.clone()))),
        (Source::Roster, _) => Some(Shown::Own(Own::Roster(garden(subject, data)?.id.clone()))),
        (Source::Helpers, Subject::Agent(session)) => data.helpers_of(session).next().map(|_| Shown::Own(Own::Helpers(session.clone()))),
        (Source::PlanGrid, _) => {
            let garden = garden(subject, data)?;
            garden.plan.is_some().then(|| Shown::Own(Own::Plan(garden.id.clone())))
        }
        (Source::Notes, _) => {
            let garden = garden(subject, data)?;
            (!garden.notes.is_empty()).then(|| Shown::Own(Own::Notes(garden.id.clone())))
        }
        (Source::Standup, _) => match data.standup() {
            Some(View::Placed(placed)) if shows_on_a_garden(&placed.source) && placed.source != Source::Standup => {
                shown(subject, &Region { source: placed.source.clone(), ..region.clone() }, data)
            }
            Some(View::Placed(_)) => None,
            _ => Some(Shown::Own(Own::Standup)),
        },
        (Source::Gardens, Subject::Home) => Some(Shown::Own(Own::Gardens(HOME))),
        (Source::Gardens, _) => Some(Shown::Own(Own::Gardens(garden(subject, data)?.id.clone()))),
        (Source::Asks(AskScope::Everyone), _) => Some(Shown::Own(Own::Asks(None))),
        (Source::Asks(AskScope::ThisAgent), Subject::Agent(session)) => {
            let asker = Asker::Session(session.clone());
            data.asks.iter().any(|ask| ask.from == asker).then_some(Shown::Own(Own::Asks(Some(asker))))
        }
        (Source::CodeTendies, _) => Some(Shown::Own(Own::CodeTendies)),
        (Source::Health, _) => Some(Shown::Own(Own::Health)),
        (Source::SettingsBand, _) => Some(Shown::Own(Own::Foot)),
        (Source::Refusals, _) => (tendy(subject, data)?.scarf.as_str() == GATE).then_some(Shown::Own(Own::Refusals)),
        (Source::Logs, _) => (tendy(subject, data)?.scarf.as_str() == UPKEEP).then_some(Shown::Own(Own::Logs)),
        (Source::Reports, _) => (tendy(subject, data)?.scarf.as_str() == UPKEEP).then_some(Shown::Own(Own::Reports)),
        (Source::Safety, _) => (tendy(subject, data)?.scarf.as_str() == GATE).then_some(Shown::Own(Own::Safety)),
        (Source::State, Subject::CodeTendy(_)) => Some(Shown::Own(Own::TendyState(tendy(subject, data)?.id.clone()))),
        (Source::Log, Subject::CodeTendy(_)) => Some(Shown::Own(Own::Log(tendy(subject, data)?.id.clone()))),
        (Source::Buttons, Subject::CodeTendy(_)) => Some(Shown::Own(Own::TendyButtons(tendy(subject, data)?.id.clone()))),
        (Source::Scarf, Subject::CodeTendy(_)) => Some(Shown::Own(Own::Scarf(tendy(subject, data)?.id.clone()))),
        (Source::Drawn, Subject::Agent(session)) => {
            let drawn = data.drawn.iter().find(|drawn| drawn.session == *session && drawn.region == region.id)?;
            match &drawn.view {
                View::Placed(placed) if shows_on_an_agent(&placed.source) => shown(subject, &Region { source: placed.source.clone(), ..region.clone() }, data),
                View::Placed(_) => None,
                view => Some(Shown::Own(Own::Drawn(session.clone(), Box::new(view.clone())))),
            }
        }
        (Source::Tendy(at), _) => data.drawn_by_tendy(&at.tendy, at.region.as_str()).cloned().map(Shown::View),
        (Source::Desk, Subject::Agent(session)) => {
            data.agents.iter().any(|agent| agent.session == *session && agent.worktree).then(|| Shown::View(View::Desk(Desk { session: session.clone() })))
        }
        _ => view(subject, region, data).map(Shown::View),
    }
}

/// Whether a region showing `source` can fill on a garden's board: what an agent's or a code
/// Tendy's own board reads from its subject never does there.
pub fn shows_on_a_garden(source: &Source) -> bool {
    match source {
        Source::Goal
        | Source::Standup
        | Source::Gardens
        | Source::CodeTendies
        | Source::Asks(AskScope::Everyone)
        | Source::SettingsBand
        | Source::PlanGrid
        | Source::Roster
        | Source::Notes
        | Source::Health
        | Source::Section(_)
        | Source::Tendy(_) => true,
        Source::Asks(AskScope::ThisAgent)
        | Source::Helpers
        | Source::Chat
        | Source::Header
        | Source::Drawn
        | Source::Desk
        | Source::State
        | Source::Log
        | Source::Buttons
        | Source::Scarf
        | Source::Refusals
        | Source::Logs
        | Source::Reports
        | Source::Safety => false,
    }
}

/// Whether a component of `source` placed on an agent's own board fills there: a code Tendy's
/// region, the agent's own asks, its helpers or its desk. What a garden's board reads of its garden,
/// and what a code Tendy's board reads of itself, fills nothing on an agent's.
pub fn shows_on_an_agent(source: &Source) -> bool {
    match source {
        Source::Tendy(_) | Source::Asks(AskScope::ThisAgent) | Source::Helpers | Source::Desk => true,
        Source::Goal
        | Source::Standup
        | Source::Gardens
        | Source::CodeTendies
        | Source::Asks(AskScope::Everyone)
        | Source::SettingsBand
        | Source::PlanGrid
        | Source::Roster
        | Source::Notes
        | Source::Health
        | Source::Section(_)
        | Source::Chat
        | Source::Header
        | Source::Drawn
        | Source::State
        | Source::Log
        | Source::Buttons
        | Source::Scarf
        | Source::Refusals
        | Source::Logs
        | Source::Reports
        | Source::Safety => false,
    }
}

fn view(subject: &Subject, region: &Region, data: &Data) -> Option<View> {
    let agent = match subject {
        Subject::Agent(session) => Some(session),
        Subject::Home | Subject::Garden(_) | Subject::CodeTendy(_) | Subject::Settings => None,
    };
    match &region.source {
        Source::Chat => Some(View::Conversation(Conversation { session: agent?.clone() })),
        Source::Drawn if matches!(subject, Subject::CodeTendy(_)) => {
            let Subject::CodeTendy(tendy) = subject else { return None };
            data.tendy_drawn.iter().find(|drawn| drawn.tendy == *tendy && drawn.region == region.id).map(|drawn| drawn.view.clone())
        }
        Source::Drawn
        | Source::Desk
        | Source::Goal
        | Source::CodeTendies
        | Source::Header
        | Source::Standup
        | Source::Gardens
        | Source::Asks(_)
        | Source::PlanGrid
        | Source::Notes
        | Source::Roster
        | Source::Helpers
        | Source::Log
        | Source::Buttons
        | Source::State
        | Source::Scarf
        | Source::Section(_)
        | Source::Health
        | Source::SettingsBand
        | Source::Refusals
        | Source::Safety
        | Source::Logs
        | Source::Reports
        | Source::Tendy(_) => None,
    }
}

fn garden<'a>(subject: &Subject, data: &'a Data) -> Option<&'a Garden> {
    let Subject::Garden(id) = subject else { return None };
    data.garden(id)
}

fn tendy<'a>(subject: &Subject, data: &'a Data) -> Option<&'a CodeTendy> {
    let Subject::CodeTendy(id) = subject else { return None };
    data.code_tendies.iter().find(|tendy| tendy.id == *id)
}
