//! The person's verbs on one session from its board's header, and on the gate's refusals: rename
//! (D11's display name under its identity revision), pin and unpin (D6's ladders), what the header
//! reads of a session, and dismissing a refused call (D28).

use tend_models::LadderName;
use tend_serve::Server;
use tend_sessions::SessionView;
use tend_wire::r#gen::sessions as wire;
use tend_wire::r#gen::types::{Empty, SessionsAbortInput, SessionsPinInput, SessionsRenameInput};
use tend_wire::next::{self as next, Answer, Hand, Refusal, SessionHosting, SessionId};

use crate::sessions::invalid;
use crate::{Composed, Served};

/// Serves the person's session and refusal verbs.
pub(crate) fn serve(server: &mut Server, served: &Served) {
    served.handle_on_host::<wire::Rename, _, _>(server, |input| input.id.clone(), |c, input| async move { rename(&c, input).await });
    served.handle_on_host::<wire::Pin, _, _>(server, |input| input.id.clone(), |c, input| async move { pin(&c, input).await });
    served.handle_on_host::<wire::Unpin, _, _>(server, |input| input.id.clone(), |c, input| async move { unpin(&c, input).await });
    served.handle_on_host::<next::SessionsHosting, _, _>(server, |input| input.session.to_string(), |c, input| async move { hosting(&c, &input.session) });
    served.handle::<next::RefusalsDismiss, _, _>(server, |c, input| async move { crate::reads::done(c.gate.dismiss(&input.check, Hand::Person)) });
}

fn parsed(id: &str) -> Result<SessionId, Refusal> {
    SessionId::parse(id).map_err(|error| invalid(error.to_string()))
}

fn view(c: &Composed, id: &SessionId) -> Result<SessionView, Refusal> {
    c.records.get(&id.into()).ok_or_else(|| tend_sessions::Refused::NoSession(id.into()).into())
}

fn done(answer: Answer) -> Result<Empty, Refusal> {
    match answer {
        Answer::Refused(refusal) => Err(refusal),
        Answer::Done(_) | Answer::Queued(_) => Ok(Empty {}),
    }
}

/// The person's rename: D11's display name, from the revision the person read.
/// shortcut: a subtitle or refs are refused, until D11 keeps them.
async fn rename(c: &Composed, input: SessionsRenameInput) -> Result<Empty, Refusal> {
    if input.subtitle.is_some() || input.refs.is_some() {
        return Err(invalid("a session keeps no subtitle or refs yet: rename its displayName alone"));
    }
    let expected = input.expected_identity_revision.as_u64().ok_or_else(|| invalid("expectedIdentityRevision is a whole number"))?;
    c.records.rename_identity(&parsed(&input.id)?, expected, &input.display_name).await?;
    c.sessions.publish();
    Ok(Empty {})
}

async fn pin(c: &Composed, input: SessionsPinInput) -> Result<Empty, Refusal> {
    let id = parsed(&input.id)?;
    let ladder = LadderName::parse(input.ladder).map_err(|error| invalid(error.to_string()))?;
    let pinned = c.models.pin(&id, &view(c, &id)?.scarf, &ladder, Hand::Person).await;
    done(pinned.map_err(|error| invalid(format!("the pin was not kept: {error}")))?)
}

async fn unpin(c: &Composed, input: SessionsAbortInput) -> Result<Empty, Refusal> {
    let id = parsed(&input.id)?;
    view(c, &id)?;
    done(c.models.unpin(&id, Hand::Person).await.map_err(|error| invalid(format!("the unpin was not kept: {error}")))?)
}

fn hosting(c: &Composed, id: &SessionId) -> Result<SessionHosting, Refusal> {
    let view = view(c, id)?;
    Ok(SessionHosting {
        worktree: view.worktree().is_some(),
        gated: c.sessions.judges_every_command(&view.route.program),
        display_name: view.display_name,
        identity_revision: view.identity_revision,
        alive: c.sessions.alive(id),
        ladders: c.models.pinnable(&view.scarf).into_iter().map(|ladder| ladder.as_str().to_owned()).collect(),
        pinned: view.pinned.map(|pinned| pinned.ladder.as_str().to_owned()),
        scarf: view.scarf,
    })
}
