//! The person's asks over the wire: `sessions.openAsks` lists D27's open asks here and on every
//! linked machine, each under its host and the session that raised it, and `sessions.answerAsk`
//! answers one on the machine that raised it, over that machine's link when it is not this one, and
//! `asks.undo` takes that answer back there while its Undo lasts.

use std::collections::BTreeMap;

use tend_asks::{AnswerBody, Asks, OpenAsk};
use tend_link::{Links, Request};
use tend_sdk::wire::Wait;
use tend_sdk::{Answer, Ask, AskId, Asker, Done, Hand, Refusal, RefusalKind, SessionId, SessionLookup};
use tend_wire::Procedure;
use tend_wire::r#gen::sessions as wire;
use tend_wire::r#gen::types::{
    AskOption, AskQuestion, AskQuestionAnswer, AskRaiser, AskWait, ConversationPromptAnswer, Empty, OpenAskSession, SessionAsk, SessionsAnswerAskInput,
    SessionsOpenAsksAnswer, SessionsOpenAsksAnswerHostsItem, SessionsPromptInput,
};
use tend_wire::next::{AsksUndo, UndoOf};
use tend_world::MachineId;

use crate::sessions::{Sessions, invalid};

/// The open asks `open` reads, by host and asking session; `here` is this machine, whose sessions
/// `sessions` names. A machine that could not be read is listed with its fault.
/// shortcut: a code Tendy's asks are left out, and a far session shows its id for its name and no
/// station, until D24 raises asks and a far machine's open asks carry their sessions' names.
pub(crate) fn open(here: &MachineId, open: Vec<OpenAsk>, sessions: &dyn SessionLookup) -> SessionsOpenAsksAnswer {
    let mut hosts: BTreeMap<MachineId, BTreeMap<SessionId, Vec<SessionAsk>>> = BTreeMap::from([(here.clone(), BTreeMap::new())]);
    let mut unreachable = Vec::new();
    for open in open {
        let (host, ask) = match open {
            OpenAsk::Here(ask) => (here.clone(), ask),
            OpenAsk::Far { machine, ask } => (machine, ask),
            OpenAsk::Unreachable(fault) => {
                unreachable.push(serde_json::to_value(fault).unwrap_or_default());
                continue;
            }
        };
        if let Asker::Session(s) = &ask.from {
            hosts.entry(host).or_default().entry(s.clone()).or_default().push(shown(ask));
        }
    }
    let hosts = hosts
        .into_iter()
        .map(|(machine, by_session)| SessionsOpenAsksAnswerHostsItem {
            local: machine == *here,
            machine: machine.to_string(),
            sessions: by_session.into_iter().map(|(s, asks)| session(&s, asks, (machine == *here).then_some(sessions))).collect(),
        })
        .collect();
    SessionsOpenAsksAnswer { hosts, unreachable }
}

/// The session `s` with its asks, named from `sessions` when it is hosted here.
fn session(s: &SessionId, asks: Vec<SessionAsk>, sessions: Option<&dyn SessionLookup>) -> OpenAskSession {
    let (display_name, station) =
        sessions.and_then(|sessions| sessions.get(s)).map_or_else(|| (s.to_string(), String::new()), |entry| (entry.callsign, entry.scarf.to_string()));
    OpenAskSession { id: s.to_string(), display_name, station_id: station.clone(), station_title: station, asks }
}

fn shown(ask: Ask) -> SessionAsk {
    let questions = ask
        .questions
        .into_iter()
        .map(|q| AskQuestion {
            question: q.question,
            options: q.options.into_iter().map(|option| AskOption { label: option.label, consequence: option.consequence }).collect(),
            answer: AskQuestionAnswer::Words {},
        })
        .collect();
    let wait = match ask.wait {
        Wait::Blocks => AskWait { waits: true, assumption: None },
        Wait::Assumption(assumed) => AskWait { waits: false, assumption: Some(assumed) },
    };
    SessionAsk {
        id: ask.id.to_string(),
        asked_at: ask.raised_at.to_string(),
        raised_by: AskRaiser::Agent {},
        context: ask.context,
        questions,
        wait,
        relies_on: None,
        answer: None,
        files: None,
        about: None,
    }
}

/// Answers the ask `input` names as `by`: here when it is open here, otherwise on the linked
/// machine whose open asks hold it, once across a redial.
pub(crate) async fn answer(asks: &Asks, links: &Links, input: SessionsAnswerAskInput, by: Hand) -> Result<Empty, Refusal> {
    let ask = AskId::parse(&input.ask).map_err(|error| invalid(error.to_string()))?;
    let far = if asks.here().iter().any(|open| open.id == ask) {
        None
    } else {
        asks.open().await.into_iter().find_map(|open| match open {
            OpenAsk::Far { machine, ask: far } if far.id == ask => Some(machine),
            _ => None,
        })
    };
    let Some(machine) = far else { return answer_here(asks, input, by).await };
    let link = links.borrow().get(&machine).cloned();
    let Some(link) = link else {
        return Err(Refusal { kind: RefusalKind::Unreachable, why: format!("{ask} is open on {machine}, which this machine no longer links to") });
    };
    let input = serde_json::to_value(&input).map_err(|error| invalid(error.to_string()))?;
    match link.request(&by, Request { procedure: wire::AnswerAsk::NAME.to_owned(), input }).await {
        Ok(_) => Ok(Empty {}),
        Err(fault) => Err(Refusal { kind: RefusalKind::Machine(fault.clone()), why: fault.to_string() }),
    }
}

/// The person's words to a session here, then, in Tend's own words, the open asks it raised.
pub(crate) async fn prompt(sessions: &Sessions, asks: &Asks, input: SessionsPromptInput) -> Result<ConversationPromptAnswer, Refusal> {
    let line = SessionId::parse(&input.id).ok().and_then(|s| asks.open_asks_line(&s));
    let id = input.id.clone();
    let answer = sessions.prompt(input).await?;
    if let Some(line) = line
        && let Err(refusal) = sessions.tell(&id, line).await
    {
        tracing::warn!(session = id, why = refusal.why, "the asker's open asks were not named to it");
    }
    Ok(answer)
}

/// Answers the ask `input` names on this machine, as `by`: D27 holds the answer for its Undo, then
/// hands it to its session.
pub(crate) async fn answer_here(asks: &Asks, input: SessionsAnswerAskInput, by: Hand) -> Result<Empty, Refusal> {
    let ask = AskId::parse(&input.ask).map_err(|error| invalid(error.to_string()))?;
    let to = Asker::Session(SessionId::parse(&input.id).map_err(|error| invalid(error.to_string()))?);
    if asks.here().iter().any(|open| open.id == ask && open.from != to) {
        return Err(Refusal { kind: RefusalKind::Gone, why: format!("{ask} is not an open ask of {}; no answer was sent", input.id) });
    }
    match asks.answer(&ask, AnswerBody { values: input.values }, by).await {
        Answer::Refused(refusal) => Err(refusal),
        Answer::Done(_) | Answer::Queued(_) => Ok(Empty {}),
    }
}

/// Takes `by`'s answer to the ask `input` names back while its Undo lasts: here, or on the first
/// linked machine that raised it. D27 refuses any hand but the one that answered.
pub(crate) async fn undo(asks: &Asks, links: &Links, input: UndoOf, by: Hand) -> Result<Done, Refusal> {
    let mut undone = asks.undo(&input.ask, &by).await;
    let input = serde_json::to_value(&input).map_err(|error| invalid(error.to_string()))?;
    let links: Vec<_> = links.borrow().values().cloned().collect();
    for link in links {
        if !matches!(&undone, Answer::Refused(Refusal { kind: RefusalKind::Unknown { .. }, .. })) {
            break;
        }
        let far = link.request(&by, Request { procedure: AsksUndo::NAME.to_owned(), input: input.clone() }).await;
        if let Ok(Ok(far)) = far.map(serde_json::from_value::<Answer>) {
            undone = far;
        }
    }
    match undone {
        Answer::Done(done) => Ok(done),
        Answer::Refused(refusal) => Err(refusal),
        Answer::Queued(queued) => Err(invalid(format!("an undo waits on nothing, yet it answered {}", queued.waits_for))),
    }
}
