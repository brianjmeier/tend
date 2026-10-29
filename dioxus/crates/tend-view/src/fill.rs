//! `fill`: the one place that knows what each region's source reads. A source the daemon serves no
//! data for yet, or one the board's subject has none of, leaves its region empty.

use std::time::Duration;

use tend_wire::next::{AskEntry, AskScope, Card, Conversation, Desk, Face, Opens, Prose, Region, Row, Source, Stack, TendyState};

use crate::state::span;
use crate::{Ask, At, CodeTendy, Data, Filled, Garden, Subject, Template, View};

/// The board `subject` opens: `template`, with a view for each region `data` fills at `now`, the
/// wall time its asks' `answer_by` and its outages' `since` are read against.
pub fn fill(subject: &Subject, template: &Template, data: &Data, now: At) -> Filled {
    let views = template.regions.iter().filter_map(|region| Some((region.id.clone(), view(subject, region, data, now)?))).collect();
    Filled { template: template.clone(), views }
}

fn view(subject: &Subject, region: &Region, data: &Data, now: At) -> Option<View> {
    let agent = match subject {
        Subject::Agent(session) => Some(session),
        Subject::Home | Subject::Garden(_) | Subject::CodeTendy(_) | Subject::Settings => None,
    };
    match &region.source {
        Source::Gardens => stack(data.gardens.iter().map(|garden| garden_card(garden, data)).collect()),
        Source::CodeTendies => stack(data.code_tendies.iter().map(|tendy| tendy_row(tendy, now)).collect()),
        Source::Asks(AskScope::Everyone) => stack(data.asks.iter().map(entry).collect()),
        Source::Asks(AskScope::ThisAgent) => {
            let session = agent?;
            stack(data.asks.iter().filter(|ask| ask.session == *session).map(entry).collect())
        }
        Source::SettingsBand => Some(opens("Settings", Subject::Settings)),
        Source::Roster => roster(garden(subject, data)?, data),
        Source::Header => Some(View::Face(Face { session: agent?.clone() })),
        Source::Chat => Some(View::Conversation(Conversation { session: agent?.clone() })),
        Source::Desk => Some(View::Desk(Desk { session: agent?.clone() })),
        Source::Drawn => {
            let session = agent?;
            data.drawn.iter().find(|drawn| drawn.session == *session && drawn.region == region.id).map(|drawn| drawn.view.clone())
        }
        Source::State => Some(state(tendy(subject, data)?, now)),
        Source::Standup | Source::PlanGrid | Source::Notes | Source::Log | Source::Buttons | Source::Section(_) => None,
    }
}

fn stack(items: Vec<View>) -> Option<View> {
    (!items.is_empty()).then_some(View::Stack(Stack { items }))
}

fn entry(ask: &Ask) -> View {
    View::Ask(AskEntry { session: ask.session.clone(), ask: ask.id.clone() })
}

fn opens(label: &str, subject: Subject) -> View {
    View::Opens(Opens { label: label.to_owned(), subject })
}

fn tendy_row(tendy: &CodeTendy, now: At) -> View {
    View::Row(Row { items: vec![opens(&tendy.name, Subject::CodeTendy(tendy.id.clone())), state(tendy, now)] })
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

/// Plain text as a prose paragraph, escaped so the data's words never become markup.
fn prose(text: &str) -> View {
    let mut html = String::with_capacity(text.len() + 7);
    html.push_str("<p>");
    for c in text.chars() {
        match c {
            '&' => html.push_str("&amp;"),
            '<' => html.push_str("&lt;"),
            '>' => html.push_str("&gt;"),
            '"' => html.push_str("&quot;"),
            '\'' => html.push_str("&#39;"),
            c => html.push(c),
        }
    }
    html.push_str("</p>");
    View::Prose(Prose { html })
}
