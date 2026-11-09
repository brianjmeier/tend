//! R1's live adapters: every port a region reads, served through tend-client by the daemon of this
//! build, and the `Data` the boards are filled from. One `Link` holds the client the root has now;
//! while it holds none, every call is refused in words.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::rc::Rc;
use std::time::Duration;

use futures::StreamExt;
use futures::stream::LocalBoxStream;
use serde_json::Value;
use tend_client::{Client, ClientError};
use tend_view::{Agent, Ask, Asker, At, Away, AwayHow, Data, Drawn, DrawnPage, GardenId, ScarfId, SessionId, Subject, TendyDrawn, ThreadId, WorkState};
use tend_wire::Procedure;
use tend_wire::board::{Session, Snapshot};
use tend_wire::r#gen::stations;
use tend_wire::r#gen::types::LogsGroupsAnswer;
use tend_wire::r#gen::types::{
    AccountRow, AccountsAddInput, AccountsRemoveInput, AccountsScheduleInput, AccountsSignInBeginInput, AccountsSignInCompleteInput, ConversationTranscriptRow,
    GatewayConfigureInput, GatewayStatus, NoInput, SessionFileReading, SessionFolderEntryKind, SessionFolderListing, SessionsAbortInput,
    SessionsFilesListInput, SessionsFilesReadInput, SessionsMoveInput, SessionsPinInput, SessionsPromptInput, SessionsPromptInputDelivery, SessionsRenameInput,
    SessionsRestInput, SessionsReviveInput, SessionsReviveInputThen, SessionsSpawnInput, SessionsSpawnInputConversation, SessionsTranscriptInput,
    SessionsTranscriptInputRead, SignInStarted, SignInStatus, StationsConfigureInput,
};
use tend_wire::r#gen::{accounts, devices, gateway, logs, memory, sessions};
use tend_wire::next::{self as next, ActionId, HomeTendyOf, TendiesDrawn, TendiesPress, TendiesStart, TendyPress, TendyStart, Wait};
use tend_wire::next::{
    Answering, AskId, AsksAnswer, AsksList, AsksUndo, BoardOf, BoardsDrawn, BoardsPages, CodeHeld, CommentsReply, CommentsResolve, CommentsSend,
    CommentsThreads, Control, FileWrite, FilesWrite, GardenEnding, GardenOf, GardensAccept, GardensDismiss, GardensEnd, GardensKeepOpen, GardensList,
    GardensSuggestions, Letter, LinkState, MachinesLinks, NewComment, ReplyOn, ScarvesList, Sending, SessionHosting, SessionOf, SessionsHosting,
    SessionsRevealed, SessionsSpawnOn, SessionsState, SessionsStorage, SettingId, SettingsList, SettingsSection, SpawnOn, TemplatesList, TendiesList, ThreadOf,
    UndoOf,
};
use tend_wire::next::{CheckId, CheckOf, MachineReports, RefusalRecord, RefusalsDismiss, RefusalsList, ReportsKept};
use tend_world::{Clock, Timers};

use crate::catalog::ask::{Answer, Answers};
use crate::catalog::comments::outbox::{self, Outbox};
use crate::catalog::conversation::Transcripts;
use crate::catalog::settings::machines::MachinePresses;
use tend_wire::r#gen::machines as machine_files;
use tend_wire::r#gen::types::{
    MachinesDiscardInput, MachinesUploadAppendInput, MachinesUploadBeginInput, MachinesUploadCompleteInput, SessionsLandingInputModel,
    SessionsPromptInputAttachmentsItem, SessionsPromptInputAttachmentsItemType, UploadedFile,
};
use tend_wire::next::{MachinePress, MemoryFloor};

use crate::catalog::conversation::attaching::Uploads;
use crate::catalog::conversation::composer::{Call, OfferedModel, Starting, Starts, Turns};
use crate::catalog::desk::{DeskFiles, Entry};
use crate::catalog::header::{SessionVerbs, Verb};
use crate::catalog::logs::Logs;
use crate::catalog::new_garden::{GardenVerb, GardenVerbs};
use crate::catalog::press::Actions;
use crate::catalog::refusals::Refusals;
use crate::catalog::reports::KeptReports;
use crate::catalog::setting::SettingWrites;
use crate::catalog::settings::accounts::AccountWrites;
use crate::catalog::settings::machines::{self, MachineView};
use crate::catalog::settings::storage::StorageView;
use crate::catalog::settings::{SectionView, SettingsReads};
use crate::pairing::PhoneDoor;
use crate::palette::TendyStarts;

/// The setting that holds when the person works.
const HOURS: &str = "hours.week";

/// How often an open desk asks which file its agent revealed last, and what code it saved.
pub const REVEALS_EVERY: Duration = Duration::from_secs(1);

const NO_DAEMON: &str = "Tend is not connected to its local service yet.";

impl PhoneDoor for Link {
    fn invite(&self) -> Call<'_, GatewayStatus> {
        Box::pin(async move {
            if !self.call::<gateway::Status>(&NoInput {}).await?.enabled {
                self.call::<gateway::Configure>(&GatewayConfigureInput { enabled: true }).await?;
            }
            self.call::<devices::Pair>(&NoInput {}).await
        })
    }

    fn status(&self) -> Call<'_, GatewayStatus> {
        Box::pin(async move { self.call::<gateway::Status>(&NoInput {}).await })
    }
}

/// The client the root holds now, shared by every adapter.
#[derive(Clone, Default)]
pub struct Link(Rc<RefCell<Option<Rc<Client>>>>);

impl Link {
    /// A link holding `client`.
    pub fn to(client: Client) -> Link {
        let link = Link::default();
        link.hold(Some(client));
        link
    }

    /// Holds `client` from now on; none while the daemon is unreached.
    pub fn hold(&self, client: Option<Client>) {
        *self.0.borrow_mut() = client.map(Rc::new);
    }

    /// Calls `P` on the daemon held now, its refusal in the daemon's words.
    pub async fn call<P: Procedure>(&self, input: &P::Input) -> Result<P::Output, String> {
        let client = self.0.borrow().clone().ok_or_else(|| NO_DAEMON.to_owned())?;
        client.call::<P>(input).await.map_err(words)
    }
}

/// A client error as the person reads it: a refusal in the daemon's own words.
fn words(error: ClientError) -> String {
    match error {
        ClientError::Refused { message, .. } => message,
        other => other.to_string(),
    }
}

fn prompt(session: &SessionId, words: &str, delivery: SessionsPromptInputDelivery) -> SessionsPromptInput {
    SessionsPromptInput {
        id: session.to_string(),
        message: words.to_owned(),
        attachments: None,
        delivery,
        recall: None,
        request_id: None,
        expected_input_revision: None,
    }
}

/// Where this app's files go: its own daemon, which names its machine `local`.
const HERE: &str = "local";

impl Uploads for Link {
    fn begin<'a>(&'a self, name: &'a str, mime_type: &'a str, size_bytes: u64) -> Call<'a, String> {
        Box::pin(async move {
            let input = MachinesUploadBeginInput {
                machine: HERE.to_owned(),
                name: name.to_owned(),
                mime_type: mime_type.to_owned(),
                size_bytes: size_bytes.into(),
                note: None,
            };
            Ok(self.call::<machine_files::UploadBegin>(&input).await?.upload)
        })
    }

    fn append<'a>(&'a self, token: &'a str, offset: u64, data: String) -> Call<'a, ()> {
        Box::pin(async move {
            let input = MachinesUploadAppendInput { data, machine: HERE.to_owned(), upload: token.to_owned(), offset: offset.into() };
            self.call::<machine_files::UploadAppend>(&input).await.map(drop)
        })
    }

    fn complete<'a>(&'a self, token: &'a str) -> Call<'a, UploadedFile> {
        Box::pin(async move {
            self.call::<machine_files::UploadComplete>(&MachinesUploadCompleteInput { machine: HERE.to_owned(), upload: token.to_owned() }).await
        })
    }

    fn discard<'a>(&'a self, file: &'a UploadedFile) -> Call<'a, ()> {
        Box::pin(async move {
            let input = MachinesDiscardInput {
                r#type: tend_wire::r#gen::types::MachinesDiscardInputType::File,
                machine: file.machine.clone(),
                id: file.id.clone(),
                name: file.name.clone(),
                mime_type: file.mime_type.clone(),
                size_bytes: file.size_bytes.clone(),
            };
            self.call::<machine_files::Discard>(&input).await.map(drop)
        })
    }

    fn say<'a>(&'a self, session: &'a SessionId, words: &'a str, files: &'a [UploadedFile]) -> Call<'a, ()> {
        Box::pin(async move {
            let attachments = files
                .iter()
                .map(|file| SessionsPromptInputAttachmentsItem {
                    r#type: SessionsPromptInputAttachmentsItemType::File,
                    machine: file.machine.clone(),
                    id: file.id.clone(),
                    name: file.name.clone(),
                    mime_type: file.mime_type.clone(),
                    size_bytes: file.size_bytes.clone(),
                })
                .collect();
            let input = SessionsPromptInput { attachments: Some(attachments), ..prompt(session, words, SessionsPromptInputDelivery::Queue) };
            self.call::<sessions::Prompt>(&input).await.map(drop)
        })
    }
}

impl Turns for Link {
    fn prompt<'a>(&'a self, session: &'a SessionId, words: &'a str) -> Call<'a, ()> {
        Box::pin(async move { self.call::<sessions::Prompt>(&prompt(session, words, SessionsPromptInputDelivery::Queue)).await.map(drop) })
    }

    fn steer<'a>(&'a self, session: &'a SessionId, words: &'a str) -> Call<'a, ()> {
        Box::pin(async move { self.call::<sessions::Prompt>(&prompt(session, words, SessionsPromptInputDelivery::Steer)).await.map(drop) })
    }

    fn stop<'a>(&'a self, session: &'a SessionId) -> Call<'a, Vec<String>> {
        Box::pin(async move {
            let answer = self.call::<sessions::Recall>(&SessionsAbortInput { id: session.to_string() }).await?;
            Ok(answer.withdrawn.into_iter().map(|withdrawn| withdrawn.message).collect())
        })
    }
}

impl Transcripts for Link {
    fn recent<'a>(&'a self, session: &'a SessionId) -> Call<'a, Vec<ConversationTranscriptRow>> {
        Box::pin(async move {
            let input = SessionsTranscriptInput {
                id: session.to_string(),
                read: Some(SessionsTranscriptInputRead::Recent),
                cursor: None,
                content_id: None,
                offset: None,
            };
            Ok(self.call::<sessions::Transcript>(&input).await?.items.unwrap_or_default())
        })
    }
}

impl GardenVerbs for Link {
    fn create<'a>(&'a self, start: &'a next::GardenStart) -> Call<'a, ()> {
        Box::pin(async move { self.call::<next::GardensStart>(start).await.map(drop) })
    }

    fn act<'a>(&'a self, verb: &'a GardenVerb) -> Call<'a, ()> {
        Box::pin(async move {
            match verb {
                GardenVerb::Close(garden) => self.call::<GardensEnd>(&GardenEnding { garden: garden.clone(), why: "Its end was met".to_owned() }).await,
                GardenVerb::Delete(garden) => self.call::<GardensEnd>(&GardenEnding { garden: garden.clone(), why: "You deleted it".to_owned() }).await,
                GardenVerb::KeepOpen(garden) => self.call::<GardensKeepOpen>(&GardenOf { garden: garden.clone() }).await,
                GardenVerb::Accept(garden) => self.call::<GardensAccept>(&GardenOf { garden: garden.clone() }).await,
                GardenVerb::Dismiss(garden) => self.call::<GardensDismiss>(&GardenOf { garden: garden.clone() }).await,
            }
            .map(drop)
        })
    }

    fn set<'a>(&'a self, garden: &'a GardenId, id: &'a SettingId, path: &'a [String], value: &'a Value) -> Call<'a, ()> {
        Box::pin(async move {
            let choice = next::SettingChoice { garden: garden.clone(), id: id.clone(), path: path.to_vec(), value: value.clone() };
            self.call::<next::SettingsWrite>(&choice).await.map(drop)
        })
    }

    fn switch_safety<'a>(&'a self, switch: &'a next::GardenSafety) -> Call<'a, ()> {
        Box::pin(async move { self.call::<next::GardensSafety>(switch).await.map(drop) })
    }
}

impl Link {
    /// The name the daemon this link reaches knows its own machine by.
    async fn here(&self) -> Result<String, String> {
        let hosts = self.call::<memory::Machines>(&NoInput {}).await?.hosts;
        hosts.into_iter().find(|host| host.local).map(|host| host.machine).ok_or_else(|| "Tend's local service names no machine of its own.".to_owned())
    }
}

impl Starts for Link {
    fn models(&self) -> Call<'_, Vec<OfferedModel>> {
        Box::pin(
            async move { Ok(self.call::<next::ModelsShow>(&NoInput {}).await?.offered.iter().filter_map(|offered| OfferedModel::parse(offered)).collect()) },
        )
    }

    fn start<'a>(&'a self, starting: Starting<'a>, words: &'a str) -> Call<'a, SessionId> {
        let Starting { scarf, garden, on, model } = starting;
        Box::pin(async move {
            let input = SessionsSpawnInput {
                station_id: scarf.to_string(),
                display_name: named(words),
                subtitle: None,
                refs: None,
                launch: None,
                conversation: Some(SessionsSpawnInputConversation {
                    prompt: Some(words.to_owned()),
                    program: model.map(|model| model.program.clone()),
                    cwd: None,
                    env: None,
                    skills: None,
                    model: model.map(|model| SessionsLandingInputModel { provider: None, model_id: model.model.clone() }),
                    thinking_level: None,
                    seat: None,
                    account: None,
                    keep_alive: false,
                }),
                resting: None,
                link: None,
                parent: None,
                unlisted: None,
            };
            let machine = match on {
                Some(machine) => machine.to_owned(),
                None => self.here().await?,
            };
            let spawned = self.call::<SessionsSpawnOn>(&SpawnOn { machine, garden: garden.clone(), spawn: input }).await?;
            SessionId::parse(spawned.id).map_err(|error| error.to_string())
        })
    }

    fn machines(&self) -> Call<'_, Vec<String>> {
        Box::pin(async move { Ok(self.call::<MachinesLinks>(&NoInput {}).await?.into_iter().map(|link| link.machine).collect()) })
    }
}

/// A new agent's name: the first words of its first message.
fn named(words: &str) -> String {
    let name: Vec<&str> = words.split_whitespace().take(4).collect();
    name.join(" ")
}

impl Actions for Link {
    /// A code Tendy's press reaches its rules, and a garden's runs what it names there, input and all.
    /// An agent's board has no daemon verb for a press yet, so it says so.
    fn invoke<'a>(&'a self, board: &'a Subject, action: &'a ActionId, input: &'a Value) -> Call<'a, ()> {
        Box::pin(async move {
            match board {
                Subject::CodeTendy(tendy) => {
                    let press = TendyPress { tendy: tendy.clone(), action: action.clone(), input: input.clone() };
                    answered(self.call::<TendiesPress>(&press).await?)
                }
                Subject::Garden(garden) => {
                    let press = next::GardenPress { garden: garden.clone(), action: action.clone(), input: input.clone() };
                    answered(self.call::<next::GardensPress>(&press).await?)
                }
                Subject::Home | Subject::Agent(_) | Subject::Settings => Err(format!("{action} is drawn where the daemon has no press to run it")),
            }
        })
    }
}

impl crate::capture::CaptureAsks for Link {
    fn listen<'a>(&'a self, board: &'a Subject) -> Call<'a, Option<next::CaptureAsk>> {
        Box::pin(async move { self.call::<next::BoardsCaptureListen>(&BoardOf { board: board.clone() }).await })
    }

    fn answer<'a>(&'a self, ask: &'a str, shot: Result<Vec<u8>, String>) -> Call<'a, ()> {
        use base64::Engine as _;
        let shot = match shot {
            Ok(png) => next::Shot::Png(base64::engine::general_purpose::STANDARD.encode(png)),
            Err(why) => next::Shot::Refused(why),
        };
        let capture = next::Capture { ask: ask.to_owned(), shot };
        Box::pin(async move { self.call::<next::BoardsCaptureAnswer>(&capture).await.map(drop) })
    }
}

impl crate::presence::Presence for Link {
    fn look<'a>(&'a self, board: &'a Subject) -> Call<'a, ()> {
        Box::pin(async move { self.call::<next::BoardsLook>(&BoardOf { board: board.clone() }).await.map(drop) })
    }
}

impl crate::palette::FilterStore for Link {
    fn save<'a>(&'a self, board: &'a Subject, filter: &'a crate::palette::Filter) -> Call<'a, ()> {
        Box::pin(async move { self.call::<next::BoardsSaveFilter>(&next::BoardFilter { board: board.clone(), filter: filter.to_wire() }).await.map(drop) })
    }

    fn read<'a>(&'a self, board: &'a Subject) -> Call<'a, Option<crate::palette::Filter>> {
        Box::pin(async move {
            let kept = self.call::<next::BoardsFilter>(&next::FilterOf { board: board.clone() }).await?;
            Ok(kept.as_ref().map(crate::palette::Filter::of_wire))
        })
    }
}

impl crate::palette::Reports for Link {
    /// The person's words in the palette are the report's title and what happened; nothing else is asked.
    fn file<'a>(&'a self, words: &'a str) -> Call<'a, ()> {
        Box::pin(async move {
            let input = tend_wire::r#gen::types::ReportsFileInput {
                title: words.to_owned(),
                tried: String::new(),
                happened: words.to_owned(),
                expected: String::new(),
                evidence: Vec::new(),
            };
            self.call::<tend_wire::r#gen::reports::File>(&input).await.map(drop)
        })
    }
}

impl TendyStarts for Link {
    fn start_tendy<'a>(&'a self, scarf: &'a ScarfId, garden: &'a GardenId) -> Call<'a, ()> {
        Box::pin(async move {
            let here = self.call::<memory::Machines>(&NoInput {}).await?.hosts.into_iter().find(|host| host.local);
            let machine = here.ok_or("the daemon names no machine of its own")?.machine;
            answered(self.call::<TendiesStart>(&TendyStart { scarf: scarf.clone(), garden: garden.clone(), machine }).await?)
        })
    }
}

/// What the daemon's answer means for a press: done or waiting is fine, a refusal is its words.
pub(super) fn answered(answer: next::Answer) -> Result<(), String> {
    match answer {
        next::Answer::Done(_) | next::Answer::Queued(_) => Ok(()),
        next::Answer::Refused(refusal) => Err(refusal.why),
    }
}

impl Answers for Link {
    fn answer<'a>(&'a self, answer: &'a Answer) -> Call<'a, At> {
        Box::pin(async move {
            let answered = self.call::<AsksAnswer>(&Answering { ask: answer.ask.clone(), values: answer.values.clone() }).await?;
            Ok(answered.undo_until)
        })
    }

    fn undo<'a>(&'a self, ask: &'a AskId) -> Call<'a, ()> {
        Box::pin(async move { self.call::<AsksUndo>(&UndoOf { ask: ask.clone() }).await.map(drop) })
    }
}

/// The person's comments go to D31: a Send as one letter per recipient, a reply or a resolve by
/// its thread.
impl Outbox for Link {
    fn deliver<'a>(&'a self, letter: &'a outbox::Letter) -> Call<'a, ()> {
        Box::pin(async move {
            let comments = letter
                .comments
                .iter()
                .map(|draft| NewComment {
                    page: draft.page.clone(),
                    element: draft.element.clone(),
                    quote: draft.quote.clone(),
                    body: draft.body.clone(),
                    mark: draft.mark.clone(),
                })
                .collect();
            let sending = Sending { letter: Letter::Comments { to: letter.to.clone(), comments } };
            self.call::<CommentsSend>(&sending).await.map(drop)
        })
    }

    fn reply<'a>(&'a self, thread: &'a ThreadId, body: &'a str) -> Call<'a, ()> {
        Box::pin(async move { self.call::<CommentsReply>(&ReplyOn { thread: thread.clone(), body: body.to_owned() }).await.map(drop) })
    }

    fn resolve<'a>(&'a self, thread: &'a ThreadId) -> Call<'a, ()> {
        Box::pin(async move { self.call::<CommentsResolve>(&ThreadOf { thread: thread.clone() }).await.map(drop) })
    }
}

impl SessionVerbs for Link {
    fn press<'a>(&'a self, session: &'a SessionId, verb: &'a Verb) -> Call<'a, ()> {
        Box::pin(async move {
            let id = session.to_string();
            let revive = |then| SessionsReviveInput { id: id.clone(), then, expected_input_revision: None, refresh: None };
            match verb {
                Verb::Rest => self.call::<sessions::Rest>(&SessionsRestInput { id: id.clone() }).await.map(drop),
                Verb::Revive => self.call::<sessions::Revive>(&revive(SessionsReviveInputThen::Words)).await.map(drop),
                Verb::Restart | Verb::Reload => {
                    let then = if *verb == Verb::Reload { SessionsReviveInputThen::Words } else { SessionsReviveInputThen::Continue };
                    self.call::<sessions::Rest>(&SessionsRestInput { id: id.clone() }).await?;
                    self.call::<sessions::Revive>(&revive(then)).await.map(drop)
                }
                Verb::End => self.call::<sessions::Delete>(&SessionsAbortInput { id }).await.map(drop),
                Verb::Rename { name, revision } => {
                    let input =
                        SessionsRenameInput { id, expected_identity_revision: (*revision).into(), display_name: name.clone(), subtitle: None, refs: None };
                    self.call::<sessions::Rename>(&input).await.map(drop)
                }
                Verb::ChangeScarf(scarf) => self.call::<sessions::Move>(&SessionsMoveInput { id, station_id: scarf.to_string() }).await.map(drop),
                Verb::Pin(ladder) => self.call::<sessions::Pin>(&SessionsPinInput { id, ladder: ladder.clone() }).await.map(drop),
                Verb::Unpin => self.call::<sessions::Unpin>(&SessionsAbortInput { id }).await.map(drop),
            }
        })
    }

    fn hosting<'a>(&'a self, session: &'a SessionId) -> Call<'a, SessionHosting> {
        Box::pin(async move { self.call::<SessionsHosting>(&SessionOf { session: session.clone() }).await })
    }
}

/// The desk's reveals, read from `sessions.revealed` every [`REVEALS_EVERY`]: each file it names
/// that differs from the last one read.
/// shortcut: a file revealed twice in a row shows once, until a reveal reaches the app as a stream.
pub struct Desk {
    pub link: Link,
    pub clock: std::sync::Arc<dyn Clock>,
    pub timers: std::sync::Arc<dyn Timers>,
}

impl DeskFiles for Desk {
    fn list<'a>(&'a self, session: &'a SessionId, folder: &'a str) -> Call<'a, Vec<Entry>> {
        Box::pin(async move {
            match self.link.call::<sessions::FilesList>(&SessionsFilesListInput { id: session.to_string(), path: folder.to_owned() }).await? {
                SessionFolderListing::Folder { entries, .. } => {
                    Ok(entries.into_iter().map(|entry| Entry { name: entry.name, folder: entry.kind == SessionFolderEntryKind::Folder }).collect())
                }
                SessionFolderListing::Missing { path, .. } => Err(format!("{path} is not on this desk")),
            }
        })
    }

    fn read<'a>(&'a self, session: &'a SessionId, path: &'a str) -> Call<'a, String> {
        Box::pin(async move {
            match self.link.call::<sessions::FilesRead>(&SessionsFilesReadInput { id: session.to_string(), path: path.to_owned(), known: None }).await? {
                SessionFileReading::Text { text, .. } => Ok(text),
                SessionFileReading::Binary { path, .. } => Err(format!("{path} is not text")),
                SessionFileReading::Large { path, .. } => Err(format!("{path} is too large to show")),
                SessionFileReading::Missing { path, .. } | SessionFileReading::Unchanged { path, .. } => Err(format!("{path} is not on this desk")),
            }
        })
    }

    fn reveals(&self, session: &SessionId) -> LocalBoxStream<'static, String> {
        let (link, clock, timers, of) = (self.link.clone(), self.clock.clone(), self.timers.clone(), SessionOf { session: session.clone() });
        futures::stream::unfold(None::<String>, move |said| {
            let (link, clock, timers, of) = (link.clone(), clock.clone(), timers.clone(), of.clone());
            async move {
                loop {
                    let latest = link.call::<SessionsRevealed>(&of).await.ok().flatten();
                    if latest.is_some() && latest != said {
                        return Some((latest.clone().unwrap_or_default(), latest));
                    }
                    timers.sleep_until(clock.now() + REVEALS_EVERY).await;
                }
            }
        })
        .boxed_local()
    }
    fn write<'a>(&'a self, session: &'a SessionId, path: &'a str, text: &'a str) -> Call<'a, ()> {
        Box::pin(async move {
            let write = FileWrite { session: session.clone(), path: path.to_owned(), text: text.to_owned() };
            self.link.call::<FilesWrite>(&write).await.map(drop)
        })
    }

    /// `code.held`, read every [`REVEALS_EVERY`]: each read that differs from the last.
    fn saved(&self, session: &SessionId) -> LocalBoxStream<'static, Result<Vec<tend_wire::r#gen::types::SavedCode>, String>> {
        let (link, clock, timers, of) = (self.link.clone(), self.clock.clone(), self.timers.clone(), SessionOf { session: session.clone() });
        futures::stream::unfold(None, move |said| {
            let (link, clock, timers, of) = (link.clone(), clock.clone(), timers.clone(), of.clone());
            async move {
                loop {
                    let read = Some(link.call::<CodeHeld>(&of).await);
                    if read != said {
                        return Some((read.clone().unwrap_or_else(|| Ok(Vec::new())), read));
                    }
                    timers.sleep_until(clock.now() + REVEALS_EVERY).await;
                }
            }
        })
        .boxed_local()
    }
}

impl Refusals for Link {
    fn list(&self) -> Call<'_, Vec<RefusalRecord>> {
        Box::pin(async move { self.call::<RefusalsList>(&NoInput {}).await })
    }

    fn dismiss<'a>(&'a self, check: &'a CheckId) -> Call<'a, ()> {
        Box::pin(async move { self.call::<RefusalsDismiss>(&CheckOf { check: check.clone() }).await.map(drop) })
    }
}

impl KeptReports for Link {
    fn kept(&self) -> Call<'_, Vec<MachineReports>> {
        Box::pin(async move { self.call::<ReportsKept>(&NoInput {}).await })
    }
}

impl Logs for Link {
    fn groups(&self) -> Call<'_, LogsGroupsAnswer> {
        Box::pin(async move { self.call::<logs::Groups>(&NoInput {}).await })
    }
}

impl SettingsReads for Link {
    fn section(&self, section: SettingsSection) -> Call<'_, SectionView> {
        Box::pin(async move {
            let secret = |listed: &tend_wire::next::ListedSetting| listed.setting.control == Control::Secret;
            let appearance = |listed: &tend_wire::next::ListedSetting| listed.setting.id.as_str() == super::standing::APPEARANCE;
            let hours = |listed: &tend_wire::next::ListedSetting| listed.setting.id.as_str() == HOURS;
            match section {
                SettingsSection::Agents | SettingsSection::Owned { .. } => Ok(SectionView::Agents(
                    self.call::<SettingsList>(&NoInput {}).await?.into_iter().filter(|s| !secret(s) && !appearance(s) && !hours(s)).collect(),
                )),
                SettingsSection::Appearance => {
                    Ok(SectionView::Appearance(self.call::<SettingsList>(&NoInput {}).await?.into_iter().filter(appearance).collect()))
                }
                SettingsSection::Hours => Ok(SectionView::Hours(self.call::<SettingsList>(&NoInput {}).await?.into_iter().filter(hours).collect())),
                SettingsSection::NewGardens => {
                    let held = [next::NEW_SCARVES, next::NEW_SAFETY, next::NEW_TEMPLATE];
                    Ok(SectionView::NewGardens(self.call::<SettingsList>(&NoInput {}).await?.into_iter().filter(|s| held.contains(&s.setting.id)).collect()))
                }
                SettingsSection::ThisMac | SettingsSection::HomeScarves | SettingsSection::BaseScarves | SettingsSection::Phone | SettingsSection::Updates => {
                    Err("The app draws this section itself.".to_owned())
                }
                SettingsSection::Models => Ok(SectionView::Models(self.call::<tend_wire::next::ModelsShow>(&NoInput {}).await?)),
                SettingsSection::Secrets => Ok(SectionView::Settings(self.call::<SettingsList>(&NoInput {}).await?.into_iter().filter(secret).collect())),
                SettingsSection::Machines => {
                    let (links, memory) = futures::future::join(self.call::<MachinesLinks>(&NoInput {}), self.call::<memory::Machines>(&NoInput {})).await;
                    let here = memory?.hosts.into_iter().filter(|host| host.local);
                    // The app reads this machine's daemon over its own link, so this machine is connected.
                    let here = here.map(|host| MachineView { name: host.machine, link: LinkState::Connected, memory: Some(host.memory) });
                    let linked = links?.into_iter().map(|link| MachineView { name: link.machine, link: link.link, memory: None });
                    let hosts = self.call::<SettingsList>(&NoInput {}).await?.into_iter().find(|s| s.setting.id.as_str() == machines::LINKED);
                    let hosts = hosts.map(|s| serde_json::from_value(s.setting.value)).transpose();
                    let hosts = hosts.map_err(|error| format!("{} names no machines and hosts: {error}", machines::LINKED))?;
                    Ok(SectionView::Machines(here.chain(linked).collect(), hosts.unwrap_or_default()))
                }
                SettingsSection::Storage => {
                    Ok(SectionView::Storage(StorageView { lines: self.call::<SessionsStorage>(&NoInput {}).await?, timings: Vec::new() }))
                }
                SettingsSection::Accounts => Ok(SectionView::Accounts(self.call::<accounts::List>(&NoInput {}).await?)),
            }
        })
    }
}

impl AccountWrites for Link {
    fn schedule<'a>(&'a self, input: &'a AccountsScheduleInput) -> Call<'a, ()> {
        Box::pin(async move { self.call::<accounts::Schedule>(input).await.map(drop) })
    }

    fn add<'a>(&'a self, input: &'a AccountsAddInput) -> Call<'a, AccountRow> {
        Box::pin(self.call::<accounts::Add>(input))
    }

    fn remove<'a>(&'a self, input: &'a AccountsRemoveInput) -> Call<'a, ()> {
        Box::pin(async move { self.call::<accounts::Remove>(input).await.map(drop) })
    }

    fn begin<'a>(&'a self, input: &'a AccountsSignInBeginInput) -> Call<'a, SignInStarted> {
        Box::pin(self.call::<accounts::SignInBegin>(input))
    }

    fn complete<'a>(&'a self, input: &'a AccountsSignInCompleteInput) -> Call<'a, SignInStatus> {
        Box::pin(self.call::<accounts::SignInComplete>(input))
    }
}

impl MachinePresses for Link {
    fn set_floor<'a>(&'a self, floor: &'a MemoryFloor) -> Call<'a, ()> {
        Box::pin(async move { self.call::<next::MemoryConfigure>(floor).await.map(drop) })
    }

    fn press<'a>(&'a self, press: &'a MachinePress) -> Call<'a, ()> {
        Box::pin(async move { answered(self.call::<next::MachinesPress>(press).await?) })
    }
}

/// A setting is written as its owner's: `<owner>.<name>` through `stations.configure`.
impl SettingWrites for Link {
    fn write<'a>(&'a self, id: &'a SettingId, path: &'a [String], value: &'a Value) -> Call<'a, ()> {
        Box::pin(async move {
            let Some((owner, name)) = id.as_str().split_once('.').filter(|_| path.is_empty()) else {
                return Err(format!("{id} is not written from here yet"));
            };
            let input = StationsConfigureInput { name: owner.to_owned(), values: BTreeMap::from([(name.to_owned(), value.clone())]) };
            self.call::<stations::Configure>(&input).await.map(drop)
        })
    }
}

/// The templates boards open on, as the daemon serves them.
pub async fn templates(link: &Link) -> Result<tend_view::Templates, String> {
    let served = link.call::<TemplatesList>(&NoInput {}).await?;
    tend_view::Templates::new(served).map_err(|missing| format!("The daemon serves no {missing}"))
}

/// What the boards are filled from: the agents on the board stream with each one's state, drawings,
/// pages and the comment threads on them, and the gardens, scarves, code Tendies and asks the daemon serves. A read that fails
/// leaves its part empty and says why among the problems.
pub async fn data(link: &Link, board: &Snapshot) -> (Data, Vec<String>) {
    let standing = futures::future::join(link.call::<HomeTendyOf>(&NoInput {}), link.call::<TendiesDrawn>(&NoInput {}));
    let lists = futures::future::join4(
        link.call::<GardensList>(&NoInput {}),
        link.call::<ScarvesList>(&NoInput {}),
        link.call::<TendiesList>(&NoInput {}),
        link.call::<AsksList>(&NoInput {}),
    );
    let links = link.call::<MachinesLinks>(&NoInput {}).await;
    let on_board = board.stations.iter().flat_map(|station| station.sessions.iter().map(move |session| (station, session)));
    let each = on_board.filter_map(|(station, session)| Some((station, session, SessionId::parse(session.id.as_str()).ok()?))).map(
        |(station, session, id)| async move {
            let board = BoardOf { board: Subject::Agent(id.clone()) };
            let of = SessionOf { session: id.clone() };
            let ((state, hosting), (shown, pages, threads)) = futures::future::join(
                futures::future::join(link.call::<SessionsState>(&of), link.call::<SessionsHosting>(&of)),
                futures::future::join3(link.call::<BoardsDrawn>(&board), link.call::<BoardsPages>(&board), link.call::<CommentsThreads>(&board)),
            )
            .await;
            let drawn: Vec<Drawn> = shown.unwrap_or_default().into_iter().map(|(region, view)| Drawn { session: id.clone(), region, view }).collect();
            let pages: Vec<DrawnPage> = pages.unwrap_or_default().into_iter().map(|(page, body)| DrawnPage { session: id.clone(), page, body }).collect();
            let agent = agent(id, session, hosting.ok(), GardenId::parse(station.id.as_str()).ok(), state.unwrap_or_else(|_| streamed_state(session)));
            (agent, (drawn, (pages, threads.unwrap_or_default())))
        },
    );
    let suggested = link.call::<GardensSuggestions>(&NoInput {});
    let ((home_tendy, tendies_drew), ((gardens, scarves, code_tendies, asks), suggestions), read) =
        futures::future::join3(standing, futures::future::join(lists, suggested), futures::future::join_all(each)).await;
    let mut problems = Vec::new();
    let links = part(links, &mut problems);
    let home_tendy = home_tendy.unwrap_or_else(|why| {
        problems.push(why);
        None
    });
    let tendies_drew = tendies_drew.unwrap_or_else(|why| {
        problems.push(why);
        BTreeMap::new()
    });
    let tendy_drawn: Vec<TendyDrawn> = tendies_drew
        .into_iter()
        .flat_map(|(tendy, shown)| shown.into_iter().map(move |(region, view)| TendyDrawn { tendy: tendy.clone(), region, view }))
        .collect();
    let (gardens, suggestions, scarves) = (part(gardens, &mut problems), part(suggestions, &mut problems), part(scarves, &mut problems));
    let (code_tendies, asks) = (part(code_tendies, &mut problems), part(asks, &mut problems));
    let (agents, (drawn, (pages, threads))): (Vec<_>, (Vec<_>, (Vec<_>, Vec<_>))) = read.into_iter().unzip();
    let machine_of: BTreeMap<SessionId, String> = board
        .stations
        .iter()
        .flat_map(|station| station.sessions.iter())
        .filter_map(|session| Some((SessionId::parse(session.id.as_str()).ok()?, session.machine.clone())))
        .collect();
    let agents: Vec<Agent> = agents
        .into_iter()
        .flatten()
        .map(|agent: Agent| Agent { away: machine_of.get(&agent.session).and_then(|machine| away(&links, machine)), state: waiting(&agent, &asks), ..agent })
        .collect();
    let drawn = drawn.into_iter().flatten().collect();
    let (pages, threads) = (pages.into_iter().flatten().collect(), threads.into_iter().flatten().collect());
    let data = Data { gardens, suggestions, scarves, agents, home_tendy, code_tendies, asks, drawn, tendy_drawn, pages, threads };
    (data, problems)
}

/// `machine`, when its link is down or signed out, with when it last answered.
fn away(links: &[next::MachineLink], machine: &str) -> Option<Away> {
    let at = links.iter().find(|link| link.machine == machine)?;
    let how = match at.link {
        LinkState::Down { since } => AwayHow::Down { since },
        LinkState::SignedOut => AwayHow::SignedOut,
        LinkState::Connected | LinkState::Slow | LinkState::DevboxBusy | LinkState::Updating => return None,
    };
    Some(Away { machine: machine.to_owned(), seen: at.seen, how })
}

/// What a read served, or nothing and why among `problems`.
fn part<T>(read: Result<Vec<T>, String>, problems: &mut Vec<String>) -> Vec<T> {
    read.unwrap_or_else(|why| {
        problems.push(why);
        Vec::new()
    })
}

/// What `agent` is doing, given the open `asks`: one that blocks on an ask of its own waits on the
/// person, until it is done.
pub fn waiting(agent: &Agent, asks: &[Ask]) -> WorkState {
    let asker = Asker::Session(agent.session.clone());
    match (&agent.state, asks.iter().find(|ask| ask.from == asker && ask.wait == Wait::Blocks)) {
        (WorkState::Done { .. }, _) | (_, None) => agent.state.clone(),
        (_, Some(ask)) => WorkState::WaitingOnYou { ask: ask.id.clone(), since: ask.raised_at },
    }
}

/// What a session on the stream is doing when the daemon cannot say: working while its conversation
/// runs, else idle.
fn streamed_state(session: &Session) -> WorkState {
    match session.conversation.as_ref().map(|conversation| conversation.status.as_str()) {
        Some("running") => WorkState::Working { verb: "working".to_owned() },
        _ => WorkState::Idle,
    }
}

/// An agent as the stream lists it, wearing the scarf its session's `hosting` read named. One whose
/// hosting did not read wears its program's name, which no scarf has, so it wears grey until the
/// next read, and shows no desk, and reads as gated.
fn agent(session: SessionId, streamed: &Session, hosting: Option<SessionHosting>, garden: Option<GardenId>, state: WorkState) -> Option<Agent> {
    let program = streamed.conversation.as_ref().map(|conversation| conversation.program.clone());
    let worktree = hosting.as_ref().is_some_and(|hosting| hosting.worktree);
    let gated = hosting.as_ref().is_none_or(|hosting| hosting.gated);
    let scarf = match hosting {
        Some(hosting) => hosting.scarf,
        None => ScarfId::parse(program.as_deref()?).ok()?,
    };
    let machine = Some(streamed.machine.clone()).filter(|machine| machine != HERE);
    let runs = program.clone();
    let facts = streamed.subtitle.iter().cloned().chain(machine).chain(program).collect();
    Some(Agent {
        session,
        callsign: streamed.callsign.clone(),
        scarf,
        garden,
        state,
        facts,
        runs,
        worktree,
        gated,
        away: None,
        last_line: streamed.last_line.clone(),
    })
}
