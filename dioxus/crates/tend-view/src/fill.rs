//! `fill`: the one place that knows what each region's source reads. A source the daemon serves no
//! data for yet, or one the board's subject has none of, leaves its region empty.

use tend_wire::next::{AskScope, Asker, Conversation, Desk, Face, Region, Row, Source};

use crate::{CodeTendy, Data, Filled, Garden, Own, Shown, Subject, Template, View};

/// The scarf whose Tendy decides each call: what it refused shows on its board.
pub const GATE: &str = "safety-gate";
/// The scarf whose Tendy reads every machine's log groups: they show on its board.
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
        (Source::Section(section), _) => Some(Shown::Own(Own::Section(*section))),
        (Source::Standup, _) => Some(Shown::Own(Own::Standup)),
        (Source::Gardens, _) => Some(Shown::Own(Own::Gardens)),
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
        (Source::State, Subject::CodeTendy(_)) => Some(Shown::Own(Own::TendyState(tendy(subject, data)?.id.clone()))),
        (Source::Log, Subject::CodeTendy(_)) => Some(Shown::Own(Own::Log(tendy(subject, data)?.id.clone()))),
        (Source::Buttons, Subject::CodeTendy(_)) => Some(Shown::Own(Own::TendyButtons(tendy(subject, data)?.id.clone()))),
        (Source::Scarf, Subject::CodeTendy(_)) => Some(Shown::Own(Own::Scarf(tendy(subject, data)?.id.clone()))),
        (Source::Drawn, Subject::Agent(session)) => {
            let drawn = data.drawn.iter().find(|drawn| drawn.session == *session && drawn.region == region.id)?;
            Some(Shown::Own(Own::Drawn(session.clone(), Box::new(drawn.view.clone()))))
        }
        (Source::Desk, Subject::Agent(session)) => {
            data.agents.iter().any(|agent| agent.session == *session && agent.worktree).then(|| Shown::View(View::Desk(Desk { session: session.clone() })))
        }
        (Source::Chat, Subject::Home) => {
            let tendy = data.home_tendy.as_ref().filter(|tendy| data.agents.iter().any(|agent| agent.session == **tendy))?;
            Some(Shown::Own(Own::HomeTendy(tendy.clone())))
        }
        _ => view(subject, region, data).map(Shown::View),
    }
}

fn view(subject: &Subject, region: &Region, data: &Data) -> Option<View> {
    let agent = match subject {
        Subject::Agent(session) => Some(session),
        Subject::Home | Subject::Garden(_) | Subject::CodeTendy(_) | Subject::Settings => None,
    };
    match &region.source {
        Source::Roster => roster(garden(subject, data)?, data),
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
        | Source::Log
        | Source::Buttons
        | Source::State
        | Source::Scarf
        | Source::Section(_)
        | Source::Health
        | Source::SettingsBand
        | Source::Refusals
        | Source::Logs => None,
    }
}

fn garden<'a>(subject: &Subject, data: &'a Data) -> Option<&'a Garden> {
    let Subject::Garden(id) = subject else { return None };
    data.gardens.iter().find(|garden| garden.id == *id)
}

fn tendy<'a>(subject: &Subject, data: &'a Data) -> Option<&'a CodeTendy> {
    let Subject::CodeTendy(id) = subject else { return None };
    data.code_tendies.iter().find(|tendy| tendy.id == *id)
}

/// The faces of `garden`'s agents, grouped by scarf in the order the garden lists its scarves.
fn roster(garden: &Garden, data: &Data) -> Option<View> {
    let mut agents: Vec<_> = data.agents.iter().filter(|agent| agent.garden.as_ref() == Some(&garden.id)).collect();
    agents.sort_by_key(|agent| garden.scarves.iter().position(|scarf| *scarf == agent.scarf).unwrap_or(usize::MAX));
    let faces: Vec<View> = agents.into_iter().map(|agent| View::Face(Face { session: agent.session.clone() })).collect();
    (!faces.is_empty()).then_some(View::Row(Row { items: faces }))
}
