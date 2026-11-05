//! What the person's app reads and presses beyond a session's own verbs: Home's settings (D13),
//! the links (D16), the storage line (D11), the templates (D14), the gardens (D20), the scarves
//! compiled in, the code Tendies and their presses (D24), a session's state (D11) and landing
//! (D6), a board's fills, presence and filter (D21), the open asks and an answer (D27), the gate's
//! refusals (D28), and a session's desk (D29).

use std::collections::BTreeMap;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use tend_asks::{AnswerBody, Asks, OpenAsk};
use tend_files::{Desk, RelPath, Uploads};
use tend_gate::Gate;
use tend_link::Links;
use tend_models::Models;
use tend_registry::Registry;
use tend_runtime::Runtime;
use tend_sdk::{Answer, CallKind, Caller, Done, Gated, Hand, ScarfBook, SessionId, SessionLookup, SessionRef, ToolId, Verdict};
use tend_settings::{Scope, Settings};
use tend_tendies::Tendies;
use tend_wire::r#gen::types::{
    Empty, MachinesDiscardInputType, MachinesUploadAppendInput, MachinesUploadBeginAnswer, MachinesUploadBeginInput, MachinesUploadCompleteInput,
    SessionFileReading, SessionFileStamp, SessionFolderEntry, SessionFolderEntryKind, SessionFolderListing, SessionsFilesListInput, SessionsFilesReadInput,
    SessionsRevealInput, UploadedFile,
};
use tend_wire::next::{self as next, AsksAnswer, BoardOf, PageBody, PageId, Press, Refusal, RegionId, Subject, View};
use tend_wire::next::{
    Answered, Answering, Control, FileWrite, GardenId, Landing, ListedSetting, MachineLink, RefusalKind, RefusalRecord, RefusedKind, ScarfInfo, StorageLine,
    TendyStart, WorkState,
};
use tend_wire::next::{CodeTendy, ScarfId, ScarfWords, TendyLogKind, TendyLogLine};
use tend_world::MachineId;

use tend_diagnostics::{Filed, Report};
use tend_wire::r#gen::types::ReportReceipt;
use tend_wire::next::{KeptReport, MachineReports};

use crate::disk::Disk;

fn refusal(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

pub(crate) fn done(answer: Answer) -> Result<Done, Refusal> {
    answer.into_done().map_err(|answer| match answer {
        Answer::Refused(refused) => refused,
        other => refusal(RefusalKind::Invalid, format!("it did not answer done: {other:?}")),
    })
}

/// Home's settings, each with whether the person chose it (a secret: gave it), as `garden` reads them.
pub(crate) fn settings(settings: &Settings, garden: &GardenId) -> Vec<ListedSetting> {
    let needed = settings.signins_needed();
    let listed = settings.list(&Scope::Home).into_iter().map(|setting| {
        let chosen = match setting.control {
            Control::Secret => !needed.contains(&setting.id),
            _ => settings.value(garden, &setting.id).is_some_and(|value| value.chosen.is_some()),
        };
        ListedSetting { setting, chosen }
    });
    listed.collect()
}

/// Each machine this daemon links to, with its link's state now and when it last answered.
pub(crate) fn links(links: &Links, joined: &crate::lookup::Joined) -> Vec<MachineLink> {
    let links = links.borrow().clone();
    links.iter().map(|(machine, link)| MachineLink { machine: machine.to_string(), link: link.state().borrow().clone(), seen: joined.seen(machine) }).collect()
}

/// This machine's storage line, its sizes measured now.
pub(crate) async fn own_storage(records: &tend_sessions::Sessions, disk: &Disk) -> StorageLine {
    let line = records.storage();
    let count = |n: usize| u32::try_from(n).unwrap_or(u32::MAX);
    StorageLine::Read {
        machine: line.machine.to_string(),
        live: count(line.live),
        archived: count(line.archived),
        worktrees: count(line.worktrees),
        sizes: disk.sizes().await,
    }
}

/// This machine's storage line, then each linked machine's under the name this machine calls it;
/// one that does not answer is named with why.
pub(crate) async fn storage(records: &tend_sessions::Sessions, disk: &Disk, links: &Links) -> Vec<StorageLine> {
    per_machine::<next::SessionsStorage, _>(
        own_storage(records, disk),
        links,
        |machine, line| match line {
            Some(StorageLine::Read { live, archived, worktrees, sizes, .. }) => StorageLine::Read { machine, live, archived, worktrees, sizes },
            Some(StorageLine::Unread { why, .. }) => StorageLine::Unread { machine, why },
            None => StorageLine::Unread { machine, why: "it answered no storage line".to_owned() },
        },
        |machine, why| StorageLine::Unread { machine, why },
    )
    .await
}

/// `own`, then what each linked machine answered `P` of its own, under the name this machine calls
/// it (`named`); one that does not answer is `unread` with why.
async fn per_machine<P, T>(own: impl Future<Output = T>, links: &Links, named: impl Fn(String, Option<T>) -> T, unread: impl Fn(String, String) -> T) -> Vec<T>
where
    P: tend_wire::Procedure<Input = tend_wire::r#gen::types::NoInput, Output = Vec<T>>,
{
    let links = links.borrow().clone();
    let far = links.iter().map(|(machine, link)| async move {
        let name = machine.to_string();
        (crate::lookup::forward::<P>(link, &Hand::Person, &name, tend_wire::r#gen::types::NoInput {}).await, name)
    });
    let (own, far) = futures::future::join(own, futures::future::join_all(far)).await;
    let far = far.into_iter().map(|(read, name)| match read {
        Ok(answered) => named(name, answered.into_iter().next()),
        Err(refusal) => unread(name, refusal.why),
    });
    std::iter::once(own).chain(far).collect()
}

/// Files `report` with D7 on `here`, answering its receipt: `joined` counts the earlier filings it
/// joined.
pub(crate) async fn filed(diagnostics: &tend_diagnostics::Diagnostics, here: &MachineId, report: Report) -> Result<ReportReceipt, Refusal> {
    let title = report.title.clone();
    let filed = diagnostics.file(report).await.map_err(|error| refusal(RefusalKind::Unreachable, format!("the report was not kept: {error}")))?;
    let (number, joined) = match filed {
        Filed::Opened { number } => (number, 0),
        Filed::Joined { number, count } => (number, count.saturating_sub(1)),
    };
    Ok(ReportReceipt { machine: here.to_string(), number: number.into(), title, joined: joined.into() })
}

/// The reports D7 keeps here, under this machine's name.
pub(crate) fn own_reports(diagnostics: &tend_diagnostics::Diagnostics, here: &MachineId) -> MachineReports {
    let reports = diagnostics
        .reports()
        .into_iter()
        .map(|kept| KeptReport { number: kept.number, title: kept.title, build: kept.build, fold: kept.fold, count: kept.count })
        .collect();
    MachineReports::Read { machine: here.to_string(), reports }
}

/// The reports this machine keeps, then each linked machine's under the name this machine calls
/// it; one that does not answer is named with why.
pub(crate) async fn reports(diagnostics: &tend_diagnostics::Diagnostics, here: &MachineId, links: &Links) -> Vec<MachineReports> {
    per_machine::<next::ReportsKept, _>(
        async { own_reports(diagnostics, here) },
        links,
        |machine, kept| match kept {
            Some(MachineReports::Read { reports, .. }) => MachineReports::Read { machine, reports },
            Some(MachineReports::Unread { why, .. }) => MachineReports::Unread { machine, why },
            None => MachineReports::Unread { machine, why: "it answered no reports".to_owned() },
        },
        |machine, why| MachineReports::Unread { machine, why },
    )
    .await
}

pub(crate) fn scarf_name(scarf: &ScarfId) -> String {
    // shortcut: read off the id, as no scarf declares a display name; take the scarf's own once C5's `Scarf` carries one.
    match scarf.as_str() {
        "github" => "GitHub".to_owned(),
        id => {
            let spaced = id.replace('-', " ");
            let mut chars = spaced.chars();
            chars.next().map_or_else(String::new, |first| first.to_uppercase().chain(chars).collect())
        }
    }
}

/// D24's Tendies, each named for its scarf as the person reads it.
pub(crate) fn named_tendies(tendies: Vec<CodeTendy>) -> Vec<CodeTendy> {
    tendies.into_iter().map(|tendy| CodeTendy { name: scarf_name(&tendy.scarf), ..tendy }).collect()
}

pub(crate) fn tendy_log(rows: Vec<tend_tendies::LogRow>) -> Vec<TendyLogLine> {
    let line = |row: tend_tendies::LogRow| TendyLogLine {
        at: row.at,
        kind: match row.kind {
            tend_tendies::LogKind::Did => TendyLogKind::Did,
            tend_tendies::LogKind::Warning => TendyLogKind::Warning,
            tend_tendies::LogKind::Fault => TendyLogKind::Fault,
        },
        words: row.words,
    };
    rows.into_iter().map(line).collect()
}

/// `scarf`'s tools, each by its description's first sentence, and its rules as they say themselves.
pub(crate) fn scarf_words(book: &Registry, scarf: &ScarfId) -> Result<ScarfWords, Refusal> {
    let Some(worn) = book.scarf(scarf) else { return Err(refusal(RefusalKind::Invalid, format!("no scarf {scarf} is compiled in"))) };
    let tool = |id: &tend_sdk::ToolId| {
        let schema = book.input(id);
        let said = schema.as_ref().and_then(|schema| schema.0.get("description")).and_then(|said| said.as_str());
        said.and_then(|said| said.split(". ").next()).map_or_else(|| id.to_string(), |first| first.trim_end_matches('.').to_owned())
    };
    Ok(ScarfWords { tools: worn.tools.iter().map(tool).collect(), rules: worn.rules.iter().map(|rule| rule.says()).collect() })
}

/// Every scarf compiled in, each in the colour `slots` keeps for it; one with none, Home's or a
/// code-only scarf, takes 0.
/// shortcut: a scarf is named by its id and every one is a base scarf, until C5's `Scarf` carries
/// a display name and the person adds scarves of their own.
pub(crate) fn scarves(book: &Registry, slots: &BTreeMap<ScarfId, u8>) -> Vec<ScarfInfo> {
    let compiled: Vec<_> = book.scarves().into_iter().filter_map(|id| book.scarf(id)).collect();
    let info = compiled.iter().map(|scarf| ScarfInfo {
        id: scarf.id.clone(),
        name: scarf_name(&scarf.id),
        slot: slots.get(&scarf.id).copied().unwrap_or(0),
        code_only: scarf.code_only,
        base: true,
        pickable: crate::catalog::pickable(&scarf.id),
    });
    info.collect()
}

/// D24's start of a code Tendy on the machine the person names, answered whole; only the person starts one.
pub(crate) async fn start_tendy(tendies: &Tendies, input: TendyStart, by: &Hand) -> Answer {
    if *by != Hand::Person {
        return Answer::Refused(refusal(RefusalKind::Denied, "only the person starts a code Tendy".to_owned()));
    }
    let machine = match MachineId::parse(&input.machine) {
        Ok(machine) => machine,
        Err(error) => return Answer::Refused(refusal(RefusalKind::Invalid, error.to_string())),
    };
    match tendies.start(&input.scarf, &input.garden, &machine).await {
        Ok(tendy) => Answer::Done(Done::new("tendy", tendy.as_str())),
        Err(refused) => Answer::Refused(refused),
    }
}

/// What the live session `s` is doing now; one no roster row holds is refused.
pub(crate) fn state(records: &tend_sessions::Sessions, s: &SessionId) -> Result<WorkState, Refusal> {
    let roster = records.watch().borrow().clone();
    match roster.get(s) {
        Some(entry) => Ok(entry.state.clone()),
        None => Err(unheld(records, s)),
    }
}

/// The live session `s`'s one landing record, on the route its record names.
pub(crate) fn landed(records: &tend_sessions::Sessions, models: &Models, s: &SessionId) -> Result<Landing, Refusal> {
    match records.get(&SessionRef::from(s)).filter(|view| view.ended.is_none()) {
        Some(view) => Ok(models.land(s, &view.route)),
        None => Err(unheld(records, s)),
    }
}

fn unheld(records: &tend_sessions::Sessions, s: &SessionId) -> Refusal {
    match records.ended(&SessionRef::from(s)) {
        true => refusal(RefusalKind::Gone, format!("{s} has ended")),
        false => refusal(RefusalKind::Unknown { closest: Vec::new() }, format!("no session {s} is live")),
    }
}

/// What fills each region of `board`, by its region.
/// The session a board read is about, when it is an agent's board; none for any other board.
pub(crate) fn agent_of(input: &BoardOf) -> String {
    match &input.board {
        Subject::Agent(session) => session.to_string(),
        _ => String::new(),
    }
}

pub(crate) fn drawn(boards: &tend_boards::Boards, board: &Subject) -> BTreeMap<RegionId, View> {
    boards.read(board).drawn.into_iter().map(|drawn| (drawn.region, drawn.view)).collect()
}

/// The body of each page `board`'s session drew, by its page.
pub(crate) fn pages(boards: &tend_boards::Boards, board: &Subject) -> BTreeMap<PageId, PageBody> {
    boards.read(board).pages.into_iter().map(|drawn| (drawn.page, drawn.body)).collect()
}

/// The person's answer to an open ask, on the machine that raised it, held for its Undo there, as
/// D27 stamped it.
pub(crate) async fn answer(asks: &Asks, links: &Links, input: Answering) -> Result<Answered, Refusal> {
    if !asks.here().iter().any(|open| open.id == input.ask) {
        let far = asks.open().await.into_iter().find_map(|open| match open {
            OpenAsk::Far { machine, ask } if ask.id == input.ask => Some(machine),
            _ => None,
        });
        if let Some(machine) = far {
            let link = links.borrow().get(&machine).cloned();
            let link =
                link.ok_or_else(|| refusal(RefusalKind::Unreachable, format!("{} is open on {machine}, which this machine no longer links to", input.ask)))?;
            return crate::lookup::forward::<AsksAnswer>(&link, &Hand::Person, machine.as_str(), input).await;
        }
    }
    answer_here(asks, input).await
}

/// The person's answer to an open ask on this machine.
pub(crate) async fn answer_here(asks: &Asks, input: Answering) -> Result<Answered, Refusal> {
    let answered = done(asks.answer(&input.ask, AnswerBody { values: input.values }, Hand::Person).await)?;
    let stamped = answered.fields().get("answered").cloned().unwrap_or_default();
    serde_json::from_value(stamped).map_err(|error| refusal(RefusalKind::Unreachable, format!("the answer was stamped unreadably: {error}")))
}

/// Each session's command or call the gate refused, newest first.
/// shortcut: none reads as dismissed, until the person can dismiss a refusal.
pub(crate) fn refusals(gate: &Gate) -> Vec<RefusalRecord> {
    let refused = gate.journal().into_iter().filter_map(|check| {
        let reason = match check.verdict {
            Verdict::Refuse { reason, .. } => reason,
            Verdict::Unavailable { why } => why,
            Verdict::Allow { .. } => return None,
        };
        let Hand::Session(session) = check.caller.who else { return None };
        let (kind, subject) = match check.gated {
            Gated::Command { line, .. } => (RefusedKind::Command, line),
            Gated::Tool { tool, .. } => (RefusedKind::Tool, tool.to_string()),
            Gated::Program { tool, subject: Some(subject), kind: CallKind::Edit | CallKind::Read | CallKind::Web, .. } => {
                (RefusedKind::Tool, format!("{tool} {subject}"))
            }
            Gated::Program { tool, .. } => (RefusedKind::Tool, tool),
        };
        Some(RefusalRecord {
            check: check.id,
            session,
            garden: check.caller.garden,
            scarf: check.caller.scarf,
            kind,
            subject,
            reason,
            at: check.at,
            dismissed: check.dismissed,
        })
    });
    refused.collect()
}

/// The folder a live session's desk is: the worktree its record holds.
fn root(records: &tend_sessions::Sessions, s: &SessionId) -> String {
    let view = records.get(&SessionRef::from(s));
    view.and_then(|view| view.worktree().map(|wt| wt.path.clone())).unwrap_or_default().display().to_string()
}

fn session(id: &str) -> Result<SessionId, Refusal> {
    SessionId::parse(id).map_err(|error| refusal(RefusalKind::Invalid, error.to_string()))
}

/// Whether D29 refused `p` because the desk holds nothing there, while the session is live.
fn missing(records: &tend_sessions::Sessions, s: &SessionId, refused: &Refusal) -> bool {
    refused.kind == RefusalKind::Gone && records.find(&SessionRef::from(s)).is_some()
}

/// The entries of a folder on a session's desk, folders first.
pub(crate) async fn tree(desk: &Desk, records: &tend_sessions::Sessions, input: SessionsFilesListInput) -> Result<SessionFolderListing, Refusal> {
    let s = session(&input.id)?;
    let (root, path) = (root(records, &s), input.path.clone());
    match desk.tree(&s, &RelPath::parse(&input.path)?).await {
        Ok(entries) => {
            let kind = |folder| if folder { SessionFolderEntryKind::Folder } else { SessionFolderEntryKind::File };
            let entries = entries.into_iter().map(|entry| SessionFolderEntry { name: entry.name, kind: kind(entry.folder) }).collect();
            Ok(SessionFolderListing::Folder { root, path, entries, omitted: 0.into() })
        }
        Err(refused) if missing(records, &s, &refused) => Ok(SessionFolderListing::Missing { root, path }),
        Err(refused) => Err(refused),
    }
}

/// The text of a file on a session's desk.
/// shortcut: its stamp is its length and no time, so `known` is not read, until D29 reads a file's
/// modified time.
pub(crate) async fn read(desk: &Desk, records: &tend_sessions::Sessions, input: SessionsFilesReadInput) -> Result<SessionFileReading, Refusal> {
    let s = session(&input.id)?;
    let (root, path) = (root(records, &s), input.path.clone());
    match desk.read(&s, &RelPath::parse(&input.path)?).await {
        Ok(text) => {
            let stamp = SessionFileStamp { size: text.len().into(), modified_ms: 0.into() };
            Ok(SessionFileReading::Text { root, path, text, stamp })
        }
        Err(refused) if missing(records, &s, &refused) => Ok(SessionFileReading::Missing { root, path }),
        Err(refused) => Err(refused),
    }
}

/// The person writes a file whole on a session's desk.
pub(crate) async fn write(desk: &Desk, input: FileWrite) -> Result<Done, Refusal> {
    desk.write(&input.session, &RelPath::parse(&input.path)?, input.text.into()).await?;
    Ok(Done::new("written", input.path))
}

/// A session shows the person a file on its own desk.
/// shortcut: a board, shape or element is refused, until D21 reveals a board's part.
pub(crate) async fn reveal(desk: &Desk, caller: &SessionId, input: SessionsRevealInput) -> Result<Empty, Refusal> {
    if session(&input.id)? != *caller {
        return Err(refusal(RefusalKind::Denied, format!("{caller} reveals only on its own desk")));
    }
    let Some(file) = input.file else { return Err(crate::unwired("revealing a board waits on D21")) };
    done(desk.reveal(caller, &RelPath::parse(&file)?).await).map(|_| Empty {})
}

/// The latest file `s`'s agent revealed to the person, none before its first.
pub(crate) fn revealed(desk: &Desk, s: &SessionId) -> Option<String> {
    desk.reveals(s).borrow().as_ref().map(|path| path.as_str().to_owned())
}

/// `machines.upload.begin`: this machine's own files only; a far session's take none yet.
pub(crate) fn upload_begin(uploads: &Uploads, input: &MachinesUploadBeginInput) -> Result<MachinesUploadBeginAnswer, Refusal> {
    let size = input.size_bytes.as_u64().ok_or_else(|| refusal(RefusalKind::Invalid, "an uploaded file's size is a whole number"))?;
    uploads.begin(&input.name, &input.mime_type, size).map(|upload| MachinesUploadBeginAnswer { upload })
}

pub(crate) fn upload_append(uploads: &Uploads, input: &MachinesUploadAppendInput) -> Result<Empty, Refusal> {
    let offset = input.offset.as_u64().ok_or_else(|| refusal(RefusalKind::Invalid, "an upload's offset is a whole number"))?;
    let piece = STANDARD.decode(&input.data).map_err(|error| refusal(RefusalKind::Invalid, format!("an upload's piece is not base64: {error}")))?;
    uploads.append(&input.upload, offset, &piece).map(|()| Empty {})
}

pub(crate) async fn upload_complete(uploads: &Uploads, input: &MachinesUploadCompleteInput) -> Result<UploadedFile, Refusal> {
    let stored = uploads.complete(&input.upload).await?;
    Ok(UploadedFile {
        r#type: MachinesDiscardInputType::File,
        machine: input.machine.clone(),
        id: stored.id,
        name: stored.name,
        mime_type: stored.mime_type,
        size_bytes: stored.size_bytes.into(),
    })
}

/// Every press `view` draws.
fn presses_in(view: &View) -> Vec<&Press> {
    match view {
        View::Press(press) => vec![press],
        View::Stack(next::Stack { items }) | View::Row(next::Row { items }) | View::Card(next::Card { items }) | View::List(next::List { items }) => {
            items.iter().flat_map(presses_in).collect()
        }
        View::Grid(grid) => grid.rows.iter().flat_map(|row| row.press.iter().chain(&row.menu).chain(row.cells.iter().flat_map(presses_in))).collect(),
        _ => Vec::new(),
    }
}

/// The press that may run on a garden showing `shown`: one it drew, that action with that input.
/// Anything else is refused.
fn bound(shown: Option<&View>, press: &next::GardenPress) -> Result<Press, Refusal> {
    let drawn = drawn_press(shown, &press.action, &press.input);
    drawn.cloned().ok_or_else(|| refusal(RefusalKind::Denied, format!("{}'s board draws no such {} press", press.garden, press.action)))
}

/// The press `shown` drew as `action` with `input`, if it drew one.
fn drawn_press<'a>(shown: impl IntoIterator<Item = &'a View>, action: &next::ActionId, input: &serde_json::Value) -> Option<&'a Press> {
    shown.into_iter().flat_map(presses_in).find(|drawn| drawn.action == *action && drawn.input == *input)
}

/// The person's press on a code Tendy's board, as its rules drew it on `boards`: its rules hear the
/// action with the input drawn for it. A press its board does not draw is refused.
pub(crate) async fn tendy_press(boards: &tend_boards::Boards, tendies: &tend_tendies::Tendies, press: next::TendyPress) -> Answer {
    let shown = boards.tendy_fills(&press.tendy);
    if drawn_press(shown.values(), &press.action, &press.input).is_none() {
        return Answer::Refused(refusal(RefusalKind::Denied, format!("{}'s board draws no such {} press", press.tendy, press.action)));
    }
    tendies.press(&press.tendy, &press.action, press.input).await
}

/// The person's press on a garden's board, as `shown` drew it: the tool it names with the input it
/// was drawn with, as the person in that garden, under what Home's scarf picks, through the one call
/// path and its gate. The only tool call in the person's hand: served to the person's app alone, for
/// a garden on this machine, so the gate may take that hand at its word.
pub(crate) async fn garden_press(runtime: &Runtime, shown: Option<&View>, press: next::GardenPress) -> Answer {
    let drawn = match bound(shown, &press) {
        Ok(drawn) => drawn,
        Err(refused) => return Answer::Refused(refused),
    };
    let tool = match ToolId::parse(drawn.action.as_str()) {
        Ok(tool) => tool,
        Err(error) => return Answer::Refused(refusal(RefusalKind::Invalid, error.to_string())),
    };
    runtime.call(Caller { who: Hand::Person, scarf: ScarfId::from_static("home"), garden: press.garden }, &tool, drawn.input).await
}

#[cfg(test)]
mod tests {

    mod garden_presses {
        use serde_json::json;
        use tend_wire::next::{ActionId, Card, Chip, GardenId, GardenPress, Grid, GridRow, View, WorkState};

        use super::super::{Press, View as Shown, bound};

        fn drawn(action: &str, input: serde_json::Value) -> Press {
            Press { label: "Press".to_owned(), action: ActionId::parse(action).unwrap(), input, glyph: None }
        }

        fn plan() -> Shown {
            let row = |menu, cells| GridRow { header: String::new(), beside: Vec::new(), cells, press: None, menu };
            let on = drawn("pr.auto_merge", json!({ "pr": 1, "on": true }));
            let start = View::Press(drawn("plan.start", json!({ "cell": "a" })));
            View::Grid(Grid { columns: Vec::new(), rows: vec![row(vec![on], vec![View::Chip(Chip { state: WorkState::Idle }), start])] })
        }

        fn pressed(action: &str, input: serde_json::Value) -> GardenPress {
            GardenPress { garden: GardenId::parse("billing").unwrap(), action: ActionId::parse(action).unwrap(), input }
        }

        #[test]
        fn a_press_the_plan_drew_runs_with_the_input_it_was_drawn_with() {
            let shown = plan();
            let menu = bound(Some(&shown), &pressed("pr.auto_merge", json!({ "pr": 1, "on": true }))).unwrap();
            let cell = bound(Some(&shown), &pressed("plan.start", json!({ "cell": "a" }))).unwrap();
            assert_eq!(menu.action.as_str(), "pr.auto_merge");
            assert_eq!(cell.input, json!({ "cell": "a" }));
            let empty = View::Card(Card { items: vec![View::Press(drawn("plan.draft", json!({})))] });
            assert!(bound(Some(&empty), &pressed("plan.draft", json!({}))).is_ok());
        }

        #[test]
        fn a_tool_or_an_input_the_plan_did_not_draw_is_refused_and_so_is_a_garden_with_no_plan() {
            let shown = plan();
            assert!(bound(Some(&shown), &pressed("overseer.note", json!({ "kind": "steppedIn" }))).is_err(), "a tool it never drew");
            assert!(bound(Some(&shown), &pressed("pr.auto_merge", json!({ "pr": 2, "on": true }))).is_err(), "another row's input");
            assert!(bound(None, &pressed("plan.start", json!({ "cell": "a" }))).is_err());
        }
    }
}
