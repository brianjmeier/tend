//! `fill`: the one place that knows what each region's source reads. A source the daemon serves no
//! data for yet, or one the board's subject has none of, leaves its region empty.

use std::time::Duration;

use tend_wire::next::{AskEntry, AskScope, Asker, Card, Conversation, Desk, Face, Opens, Prose, Region, Row, Source, Stack, TendyState};

use crate::state::span;
use crate::{Ask, At, CodeTendy, Data, Filled, Garden, Own, SessionId, Shown, Subject, Template, View};

/// The board `subject` opens: `template`, with what each region `data` fills shows at `now`, the
/// wall time its asks' `answer_by` and its outages' `since` are read against.
pub fn fill(subject: &Subject, template: &Template, data: &Data, now: At) -> Filled {
    let views = template.regions.iter().filter_map(|region| Some((region.id.clone(), shown(subject, region, data, now)?))).collect();
    Filled { template: template.clone(), views }
}

/// What `region` shows: an agent's header and each Settings section are the app's own regions, the
/// rest a catalog entry.
fn shown(subject: &Subject, region: &Region, data: &Data, now: At) -> Option<Shown> {
    match (&region.source, subject) {
        (Source::Header, Subject::Agent(session)) => Some(Shown::Own(Own::Header(session.clone()))),
        (Source::Goal, _) => Some(Shown::Own(Own::Goal(garden(subject, data)?.id.clone()))),
        (Source::Section(section), _) => Some(Shown::Own(Own::Section(*section))),
        (Source::Standup, _) => Some(Shown::Own(Own::Standup)),
        (Source::CodeTendies, _) => Some(Shown::Own(Own::CodeTendies)),
        (Source::Health, _) => Some(Shown::Own(Own::Health)),
        (Source::Refusals, _) => Some(Shown::Own(Own::Refusals)),
        (Source::Logs, _) => Some(Shown::Own(Own::Logs)),
        _ => view(subject, region, data, now).map(Shown::View),
    }
}

fn view(subject: &Subject, region: &Region, data: &Data, now: At) -> Option<View> {
    let agent = match subject {
        Subject::Agent(session) => Some(session),
        Subject::Home | Subject::Garden(_) | Subject::CodeTendy(_) | Subject::Settings => None,
    };
    match &region.source {
        Source::Gardens => stack(data.gardens.iter().map(|garden| garden_card(garden, data)).collect()),
        Source::Asks(AskScope::Everyone) => stack(data.asks.iter().map(entry).collect()),
        Source::Asks(AskScope::ThisAgent) => {
            let session = agent?;
            stack(data.asks.iter().filter(|ask| matches!(&ask.from, Asker::Session(from) if from == session)).map(entry).collect())
        }
        Source::SettingsBand => Some(opens("Settings", Subject::Settings)),
        Source::Roster => roster(garden(subject, data)?, data),
        Source::Chat => Some(View::Conversation(Conversation { session: chat(subject, agent, data)?.clone() })),
        Source::Desk => Some(View::Desk(Desk { session: agent?.clone() })),
        Source::Drawn | Source::Buttons if matches!(subject, Subject::CodeTendy(_)) => {
            let Subject::CodeTendy(tendy) = subject else { return None };
            data.tendy_drawn.iter().find(|drawn| drawn.tendy == *tendy && drawn.region == region.id).map(|drawn| drawn.view.clone())
        }
        Source::Drawn => {
            let session = agent?;
            data.drawn.iter().find(|drawn| drawn.session == *session && drawn.region == region.id).map(|drawn| drawn.view.clone())
        }
        Source::State => Some(state(tendy(subject, data)?, now)),
        Source::Goal
        | Source::CodeTendies
        | Source::Header
        | Source::Standup
        | Source::PlanGrid
        | Source::Notes
        | Source::Log
        | Source::Buttons
        | Source::Section(_)
        | Source::Health
        | Source::Refusals
        | Source::Logs => None,
    }
}

/// Whose conversation a chat region shows: the agent's own on its board, the Home Tendy's on Home
/// once the data holds that agent.
fn chat<'a>(subject: &Subject, agent: Option<&'a SessionId>, data: &'a Data) -> Option<&'a SessionId> {
    match subject {
        Subject::Home => data.home_tendy.as_ref().filter(|tendy| data.agents.iter().any(|agent| agent.session == **tendy)),
        Subject::Agent(_) | Subject::Garden(_) | Subject::CodeTendy(_) | Subject::Settings => agent,
    }
}

fn stack(items: Vec<View>) -> Option<View> {
    (!items.is_empty()).then_some(View::Stack(Stack { items }))
}

fn entry(ask: &Ask) -> View {
    View::Ask(AskEntry { from: ask.from.clone(), ask: ask.id.clone() })
}

fn opens(label: &str, subject: Subject) -> View {
    View::Opens(Opens { label: label.to_owned(), subject })
}

fn garden<'a>(subject: &Subject, data: &'a Data) -> Option<&'a Garden> {
    let Subject::Garden(id) = subject else { return None };
    data.gardens.iter().find(|garden| garden.id == *id)
}

fn tendy<'a>(subject: &Subject, data: &'a Data) -> Option<&'a CodeTendy> {
    let Subject::CodeTendy(id) = subject else { return None };
    data.code_tendies.iter().find(|tendy| tendy.id == *id)
}

fn garden_card(garden: &Garden, data: &Data) -> View {
    let heading = [opens(&garden.name, Subject::Garden(garden.id.clone())), prose(&garden.goal)];
    View::Card(Card { items: heading.into_iter().chain(roster(garden, data)).collect() })
}

/// The faces of `garden`'s agents, grouped by scarf in the order the garden lists its scarves.
fn roster(garden: &Garden, data: &Data) -> Option<View> {
    let mut agents: Vec<_> = data.agents.iter().filter(|agent| agent.garden.as_ref() == Some(&garden.id)).collect();
    agents.sort_by_key(|agent| garden.scarves.iter().position(|scarf| *scarf == agent.scarf).unwrap_or(usize::MAX));
    let faces: Vec<View> = agents.into_iter().map(|agent| View::Face(Face { session: agent.session.clone() })).collect();
    (!faces.is_empty()).then_some(View::Row(Row { items: faces }))
}

/// A code Tendy's state in one line, its times read against `now`.
fn state(tendy: &CodeTendy, now: At) -> View {
    let since = |at: At| span(Duration::try_from(now.duration_since(at)).unwrap_or_default());
    prose(&match &tendy.state {
        TendyState::Working { word } => word.clone(),
        TendyState::Restarting { since: at } => format!("restarting for {}", since(*at)),
        TendyState::Outage { cause, since: at, .. } => format!("{cause} for {}", since(*at)),
        TendyState::Stopped { since: at } => format!("stopped for {}", since(*at)),
        TendyState::WaitingOnYou { .. } => "waiting on you".to_owned(),
    })
}

/// Plain text as prose, each ASCII punctuation mark backslash-escaped so the data's words never
/// become markdown.
fn prose(text: &str) -> View {
    let mut markdown = String::with_capacity(text.len() * 2);
    for c in text.chars() {
        if c.is_ascii_punctuation() {
            markdown.push('\\');
        }
        markdown.push(c);
    }
    View::Prose(Prose { markdown })
}
