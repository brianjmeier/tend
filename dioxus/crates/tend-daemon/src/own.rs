//! What a session asks for itself (`SessionCall`), each handed to the module that owns it: its desk
//! to D29, its workflows to D33, and reads of a session beside it to D5 and D21. A read reaches only
//! a session in the caller's garden.

use std::path::Path;

use tend_diagnostics::{Filer, Report};
use tend_files::RelPath;
use tend_sdk::wire::closest;
use tend_sdk::{Answer, Caller, Done, Hand, Roster, SessionCall, SessionId, SessionLookup, SessionRef, TranscriptPage};
use tend_wire::r#gen::types::{SessionsTranscriptInput, SessionsTranscriptInputRead};
use tend_wire::next::{Refusal, RefusalKind, Subject, WorkflowRun};

use crate::ComposedVerbs;

fn answered(done: Result<Done, Refusal>) -> Answer {
    done.map_or_else(Answer::Refused, Answer::Done)
}

impl ComposedVerbs {
    pub(crate) async fn session_call(&self, caller: &Caller, call: SessionCall) -> Answer {
        let Hand::Session(session) = &caller.who else {
            return Answer::Refused(Refusal { kind: RefusalKind::Denied, why: "only a session asks this, as itself".to_owned() });
        };
        match call {
            SessionCall::Give { path } => answered(self.given(session, &path).await),
            SessionCall::Reveal { file } => match RelPath::parse(&file) {
                Ok(file) => self.desk.reveal(session, &file).await,
                Err(refused) => Answer::Refused(refused),
            },
            SessionCall::RunWorkflow { source, args } => self.start_workflow(caller, session, WorkflowRun { source, args }).await,
            SessionCall::Transcript { session: of, page } => answered(self.page(caller, session, &of, page).await),
            SessionCall::Board { session: of } => answered(self.beside(caller, session, &of).map(|of| self.board_read(of))),
            SessionCall::BoardImage { session: of } => answered(match self.beside(caller, session, &of) {
                Ok(of) => self.board_image(of).await,
                Err(refused) => Err(refused),
            }),
            SessionCall::Compact { keep } => match self.sessions.compact(session, keep).await {
                Ok(()) => Answer::Done(
                    Done::new("compacts", "once you rest")
                        .with("next", "End your turn now: Tend compacts your conversation, then tells you to carry on from your note."),
                ),
                Err(refused) => Answer::Refused(refused),
            },
            SessionCall::Report { title, tried, happened, expected, evidence } => {
                let report = Report { by: Filer::Session(session.clone()), title, tried, happened, expected, evidence, calls: Vec::new() };
                answered(
                    crate::reads::filed(&self.diagnostics, &self.here, report)
                        .await
                        .map(|receipt| Done::new("filed", receipt.number).with("title", receipt.title).with("joined", receipt.joined)),
                )
            }
        }
    }

    /// A board in words, and who is looking at it now.
    fn board_read(&self, of: SessionId) -> Done {
        let board = Subject::Agent(of);
        let looking: Vec<String> = self.boards.presence(&board, self.w.clock.wall()).iter().map(|viewer| tend_runtime::who(&viewer.hand).to_owned()).collect();
        Done::new("board", self.boards.read(&board).text()).with("looking", looking)
    }

    /// A board as the app showing it draws it, kept as a PNG under `board_images`, one file per
    /// board, so the agent reads it as an image from the path the answer names.
    async fn board_image(&self, of: SessionId) -> Result<Done, Refusal> {
        let png = self.boards.image(&Subject::Agent(of.clone())).await?;
        let path = self.board_images.join(format!("{of}.png"));
        let unkept = |error: std::io::Error| Refusal { kind: RefusalKind::Unreachable, why: format!("the board's image was not kept: {error}") };
        self.w.files.create_dir_all(&self.board_images).await.map_err(unkept)?;
        self.w.files.write_atomic(&path, png.0.into()).await.map_err(unkept)?;
        Ok(Done::new("image", path.display().to_string()).with("next", "Read the file at this path to see the board."))
    }

    async fn given(&self, session: &SessionId, path: &Path) -> Result<Done, Refusal> {
        let receipt = crate::give(&self.desk, session, path).await?;
        Ok(Done::new("given", receipt.id).with("name", receipt.name).with("bytes", serde_json::json!(receipt.bytes)))
    }

    async fn start_workflow(&self, caller: &Caller, session: &SessionId, input: WorkflowRun) -> Answer {
        match self.workflows.get().and_then(std::sync::Weak::upgrade) {
            Some(workflows) => workflows.start(caller, session, input).await,
            None => Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: "workflows are not up yet".to_owned() }),
        }
    }

    async fn page(&self, caller: &Caller, session: &SessionId, of: &SessionRef, page: TranscriptPage) -> Result<Done, Refusal> {
        let of = self.beside(caller, session, of)?;
        let (read, cursor) = match page {
            TranscriptPage::Recent => (None, None),
            TranscriptPage::Older(cursor) => (Some(SessionsTranscriptInputRead::Older), Some(cursor)),
            TranscriptPage::Newer(cursor) => (Some(SessionsTranscriptInputRead::Newer), Some(cursor)),
        };
        let input = SessionsTranscriptInput { id: of.to_string(), read, cursor, content_id: None, offset: None };
        let page = self.sessions.transcript(&input).await?;
        let page =
            serde_json::to_value(page).map_err(|error| Refusal { kind: RefusalKind::Unreachable, why: format!("the page could not be written: {error}") })?;
        Ok(Done::new("page", page))
    }

    /// The session `r` names, when the caller may read it (`Roster::reads`): itself or one
    /// `Roster::peers` lists.
    fn beside(&self, caller: &Caller, session: &SessionId, r: &SessionRef) -> Result<SessionId, Refusal> {
        let Some(entry) = self.joined.find(r) else {
            return Err(self.no_peer(session, r));
        };
        let helps = || self.joined.local().tree(session).iter().any(|below| below.id == entry.id);
        match Roster::reads(&caller.scarf, &caller.garden, &entry.garden) || helps() {
            true => Ok(entry.id),
            false => Err(Refusal {
                kind: RefusalKind::Denied,
                why: format!("{} works in {}: a session reads only those in its own garden, {}, and its helpers", entry.callsign, entry.garden, caller.garden),
            }),
        }
    }

    fn no_peer(&self, session: &SessionId, r: &SessionRef) -> Refusal {
        if let Some(why) = self.joined.ambiguous(r) {
            return Refusal { kind: RefusalKind::Invalid, why };
        }
        if self.joined.ended(r) {
            return Refusal { kind: RefusalKind::Gone, why: format!("{} has ended", r.as_str()) };
        }
        let roster = self.joined.watch().borrow().clone();
        let peers = roster.peers(session);
        let closest = closest(r.as_str(), peers.iter().map(|peer| peer.callsign.as_str()));
        Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no session {}", r.as_str()) }
    }
}
