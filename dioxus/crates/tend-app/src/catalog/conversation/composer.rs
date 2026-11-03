//! The composer: the person's words go out as their turn (`sessions.prompt`), Stop asks the turn to
//! stop (`sessions.recall`), and a half-typed draft is kept in a file so a dropped connection or a
//! restart never loses it (KI-26). The daemon owns the stop; the composer never latches one (KI-1).

use std::future::Future;
use std::io;
use std::path::PathBuf;
use std::pin::Pin;
use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use base64::Engine;
use dioxus::html::HasFileData;
use dioxus::prelude::*;
use futures::{Stream, StreamExt};
use tend_view::{BoardPath, Data, ScarfInfo, Subject, resolve};
use tend_wire::next::{GardenId, ScarfId, SessionId, WorkState};
use tend_world::{Bytes, Clock, Files, Timers};

use super::attaching::{Attachments, Picked, Ready, Standing, Uploads, upload};
use super::drafting::{
    Browsing, Mention, Slash, Walk, byte_of_caret, caret_of_byte, complete_mention, history_step, mention_query_of, mention_rows, slash_rows, stash_restore,
    stash_toggle,
};
use crate::catalog::garden_card::Glyph;
use crate::catalog::header::HAND;
use crate::catalog::header::{SessionVerbs, Verb};
use crate::catalog::terminal::TakenOver;

/// How long a turn may outlive an answered Stop before the composer says "Still stopping…".
pub const STOP_GRACE: Duration = Duration::from_secs(5);

/// A daemon call in flight; it fails with the words to show the person.
pub type Call<'a, T> = Pin<Box<dyn Future<Output = Result<T, String>> + 'a>>;

/// The daemon calls the composer makes.
pub trait Turns {
    /// The person's turn, queued behind a running one.
    fn prompt<'a>(&'a self, session: &'a SessionId, words: &'a str) -> Call<'a, ()>;
    /// The person's words spoken into the running turn, once; never resent as a turn.
    fn steer<'a>(&'a self, session: &'a SessionId, words: &'a str) -> Call<'a, ()>;
    /// Asks the running turn to stop; answers once the stop is sent, with any words it took back.
    fn stop<'a>(&'a self, session: &'a SessionId) -> Call<'a, Vec<String>>;
}

/// Starts a new agent with its first message, on this machine or one it links to.
pub trait Starts {
    /// Answers once the first message is delivered, with the new agent's session, which wears `scarf`
    /// in `garden`, on the linked machine `on` names, or on this one for none.
    fn start<'a>(&'a self, starting: Starting<'a>, words: &'a str) -> Call<'a, SessionId>;
    /// The models a start may name, each as its program and id.
    fn models(&self) -> Call<'_, Vec<OfferedModel>>;
    /// The machines this one links to, which a new agent may start on instead.
    fn machines(&self) -> Call<'_, Vec<String>>;
}

/// Who a new agent will be: the scarf it wears, its garden, and the linked machine it runs on, or
/// this one for none.
#[derive(Clone, Copy)]
pub struct Starting<'a> {
    pub scarf: &'a ScarfId,
    pub garden: &'a GardenId,
    pub on: Option<&'a str>,
    /// None starts on what its ladder says.
    pub model: Option<&'a OfferedModel>,
}

/// A model on offer: the program it runs under, and its id.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct OfferedModel {
    pub program: String,
    pub model: String,
}

impl OfferedModel {
    /// Reads Settings › Models' "program: model".
    pub fn parse(offered: &str) -> Option<OfferedModel> {
        let (program, model) = offered.split_once(": ")?;
        Some(OfferedModel { program: program.to_owned(), model: model.to_owned() })
    }
}

/// What the composer needs from the app, provided once as Dioxus context by the app root.
#[derive(Clone)]
pub struct ComposerPorts {
    pub turns: Rc<dyn Turns>,
    pub drafts: Drafts,
    pub clock: Arc<dyn Clock>,
    pub timers: Arc<dyn Timers>,
}

/// Whose unsent words a draft holds: a session's, or those of the agent the person is about to start.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DraftOf {
    Session(SessionId),
    NewAgent,
}

/// Each session's unsent words, one file per session in a folder of the app's own.
#[derive(Clone)]
pub struct Drafts {
    files: Arc<dyn Files>,
    folder: PathBuf,
}

pub fn draft_store(files: Arc<dyn Files>, folder: PathBuf) -> Drafts {
    Drafts { files, folder }
}

impl Drafts {
    /// The kept words; none kept reads as empty.
    pub async fn read(&self, of: &DraftOf) -> io::Result<String> {
        match self.files.read(&self.path(of)).await {
            Ok(bytes) => Ok(String::from_utf8_lossy(&bytes).into_owned()),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(String::new()),
            Err(error) => Err(error),
        }
    }

    /// Keeps the words; empty words remove the draft.
    pub async fn keep(&self, of: &DraftOf, words: &str) -> io::Result<()> {
        let path = self.path(of);
        match words {
            "" => self.files.remove(&path).await,
            words => self.files.write_atomic(&path, Bytes::from(words.to_owned())).await,
        }
    }

    /// The words the person set aside for `session`, oldest first; none kept reads as empty.
    pub async fn stash(&self, session: &SessionId) -> io::Result<Vec<String>> {
        match self.files.read(&self.stash_path(session)).await {
            Ok(bytes) => serde_json::from_slice(&bytes).map_err(io::Error::other),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
            Err(error) => Err(error),
        }
    }

    /// Keeps the words set aside for `session`.
    pub async fn keep_stash(&self, session: &SessionId, stash: &[String]) -> io::Result<()> {
        let bytes = serde_json::to_vec(stash).map_err(io::Error::other)?;
        self.files.write_atomic(&self.stash_path(session), Bytes::from(bytes)).await
    }

    fn stash_path(&self, session: &SessionId) -> PathBuf {
        self.folder.join(format!("{session}.stash.json"))
    }

    fn path(&self, of: &DraftOf) -> PathBuf {
        match of {
            DraftOf::Session(session) => self.folder.join(format!("{session}.txt")),
            // No session id starts with `_`.
            DraftOf::NewAgent => self.folder.join("_new-agent.txt"),
        }
    }
}

/// Where a Stop the person pressed stands.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    Asked,
    Answered,
    OutlivedGrace,
}

/// What happened, applied to the composer's state by [`Composing::apply`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Restored(String),
    Edited(String),
    Sent(String),
    Stopping,
    Stopped(Vec<String>),
    OutlivedGrace,
    TurnEnded,
    Refused(String),
}

/// The composer as the person sees it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Composing {
    pub text: String,
    pub stop: Option<Stop>,
    pub refused: Option<String>,
}

impl Composing {
    pub fn apply(&mut self, change: Change) {
        match change {
            Change::Restored(words) if self.text.is_empty() => self.text = words,
            Change::Restored(_) => {}
            Change::Edited(words) => {
                self.text = words;
                self.refused = None;
            }
            Change::Sent(words) => {
                if self.text == words {
                    self.text.clear();
                }
                self.refused = None;
            }
            Change::Stopping => self.stop = Some(Stop::Asked),
            Change::Stopped(withdrawn) => {
                if self.stop == Some(Stop::Asked) {
                    self.stop = Some(Stop::Answered);
                }
                let typed = std::mem::take(&mut self.text);
                self.text = std::iter::once(typed).chain(withdrawn).filter(|words| !words.is_empty()).collect::<Vec<_>>().join("\n\n");
            }
            Change::OutlivedGrace if self.stop == Some(Stop::Answered) => self.stop = Some(Stop::OutlivedGrace),
            Change::OutlivedGrace => {}
            Change::TurnEnded => self.stop = None,
            Change::Refused(why) => {
                if self.stop == Some(Stop::Asked) {
                    self.stop = None;
                }
                self.refused = Some(why);
            }
        }
    }

    /// The status line under the composer, if any.
    pub fn status(&self, running: bool) -> Option<&'static str> {
        match self.stop {
            Some(Stop::Asked) => Some("Stopping…"),
            Some(Stop::OutlivedGrace) if running => Some("Still stopping…"),
            _ => None,
        }
    }
}

/// Applies a change to the composer and answers the words it now holds.
pub type Apply<'a> = &'a mut dyn FnMut(Change) -> String;

/// Shows the kept draft, unless the person has already typed.
pub async fn restore(drafts: &Drafts, of: &DraftOf, apply: Apply<'_>) {
    match drafts.read(of).await {
        Ok(words) => apply(Change::Restored(words)),
        Err(error) => apply(Change::Refused(format!("Your draft could not be read: {error}"))),
    };
}

/// The person typed: show it, and hand it to [`keep_drafts`].
pub fn edit(words: String, apply: Apply<'_>, keep: &dyn Fn(String)) {
    apply(Change::Edited(words.clone()));
    keep(words);
}

/// Keeps each draft handed to it, one at a time and in order, so the words kept last are the
/// words typed last.
pub async fn keep_drafts(drafts: &Drafts, of: &DraftOf, mut edits: impl Stream<Item = String> + Unpin, apply: Apply<'_>) {
    while let Some(words) = edits.next().await {
        if let Err(error) = drafts.keep(of, &words).await {
            apply(Change::Refused(format!("Your draft could not be kept: {error}")));
        }
    }
}

/// Sends the words as the person's turn. Refused, they stay in the composer and in the draft.
pub async fn send(ports: &ComposerPorts, session: &SessionId, words: String, apply: Apply<'_>, keep: &dyn Fn(String)) {
    if !words.trim().is_empty() {
        delivered(ports.turns.prompt(session, &words).await, &words, apply, keep);
    }
}

/// Speaks the words into the running turn, once. Sent, they leave the composer as a send's do;
/// refused, they stay.
pub async fn steer(ports: &ComposerPorts, session: &SessionId, words: String, apply: Apply<'_>, keep: &dyn Fn(String)) {
    if !words.trim().is_empty() {
        delivered(ports.turns.steer(session, &words).await, &words, apply, keep);
    }
}

fn delivered(answer: Result<(), String>, words: &str, apply: Apply<'_>, keep: &dyn Fn(String)) {
    match answer {
        Ok(()) => keep(apply(Change::Sent(words.to_owned()))),
        Err(why) => {
            apply(Change::Refused(why));
        }
    }
}

/// Starts a new agent with the draft's words. Delivered, the agent's board opens and the draft
/// clears in the same step, so the next New press starts another agent; refused, the words stay.
pub async fn start(starts: &dyn Starts, starting: Starting<'_>, words: String, apply: Apply<'_>, keep: &dyn Fn(String), open: &dyn Fn(SessionId)) {
    if words.trim().is_empty() {
        return;
    }
    match starts.start(starting, &words).await {
        Ok(session) => {
            keep(apply(Change::Sent(words)));
            open(session);
        }
        Err(why) => {
            apply(Change::Refused(why));
        }
    }
}

/// Asks the turn to stop. "Stopping…" lasts until the stop is answered; a turn still running a
/// grace later reads "Still stopping…".
pub async fn stop(ports: &ComposerPorts, session: &SessionId, apply: Apply<'_>) {
    apply(Change::Stopping);
    match ports.turns.stop(session).await {
        Ok(withdrawn) => {
            apply(Change::Stopped(withdrawn));
            ports.timers.sleep_until(ports.clock.now() + STOP_GRACE).await;
            apply(Change::OutlivedGrace);
        }
        Err(why) => {
            apply(Change::Refused(why));
        }
    }
}

/// Why the composer's Send is off: `session` has stalled, in the word its board says it in.
fn stalled(data: &Data, session: &SessionId) -> Option<String> {
    data.agents.iter().find(|agent| &agent.session == session && matches!(agent.state, WorkState::Stalled { .. })).map(|agent| resolve(&agent.state).word)
}

fn running(data: &Data, session: &SessionId) -> bool {
    data.agents.iter().any(|agent| &agent.session == session && matches!(agent.state, WorkState::Working { .. } | WorkState::Stalled { .. }))
}

/// Reports the caret, and takes an arrow at the very start or end of the words as a walk through
/// what was said, while no menu is open. Answers a caret sent back by placing it.
const CARET_JS: &str = r#"
const of = await dioxus.recv();
let box = null;
for (let tries = 0; !box && tries < 200; tries += 1) {
  box = document.querySelector(`[data-composer-of="${of}"] textarea`);
  if (!box) await new Promise(next => setTimeout(next, 16));
}
if (!box) return;
const report = () => dioxus.send({ caret: box.selectionStart });
for (const event of ['input', 'keyup', 'click', 'select']) box.addEventListener(event, report);
const take = async file => {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const key = crypto.randomUUID();
  const each = 768 * 1024;
  for (let at = 0; at === 0 || at < bytes.length; at += each) {
    const part = bytes.subarray(at, at + each);
    let text = '';
    for (let i = 0; i < part.length; i += 4096) text += String.fromCharCode(...part.subarray(i, i + 4096));
    dioxus.send({ piece: { key, name: file.name || 'file', mime: file.type || 'application/octet-stream', data: btoa(text), last: at + each >= bytes.length } });
  }
};
box.addEventListener('paste', event => {
  const found = [...event.clipboardData.items].filter(item => item.kind === 'file').map(item => item.getAsFile()).filter(Boolean);
  if (found.length) {
    event.preventDefault();
    found.forEach(take);
  }
});
box.addEventListener('keydown', event => {
  if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || box.dataset.menu === 'open') return;
  const collapsed = box.selectionStart === box.selectionEnd;
  if (event.key === 'ArrowUp' && collapsed && box.selectionStart === 0) {
    event.preventDefault();
    dioxus.send({ walk: 'older' });
  } else if (event.key === 'ArrowDown' && collapsed && box.selectionStart === box.value.length) {
    event.preventDefault();
    dioxus.send({ walk: 'newer' });
  }
});
while (true) {
  const at = await dioxus.recv();
  setTimeout(() => {
    box.focus();
    const place = at === 'end' ? box.value.length : at;
    box.setSelectionRange(place, place);
    report();
  }, 16);
}
"#;

/// What the textarea's script reports.
#[derive(serde::Deserialize)]
#[serde(rename_all = "lowercase")]
enum Heard {
    Caret(usize),
    Walk(Walk),
    Piece(Piece),
}

/// A piece of a file pasted into the textarea.
#[derive(serde::Deserialize)]
struct Piece {
    key: String,
    name: String,
    mime: String,
    data: String,
    last: bool,
}

const SEND: &str = "M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11zM21.854 2.147l-10.94 10.939";
const STOP: &str = "M7 5h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z";
pub(super) const CLIP: &str = "m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48";
const CROSS: &str = "M18 6 6 18M6 6l12 12";
const WARN: &str = "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3M12 9v4M12 17h.01";
const SPROUT: &str =
    "M12 22c-.5-3 .1-5.4 1.4-7.4C8 15.4 3.6 12.8 3 6c6.8-.6 10.2 2.2 11.2 7.2C15.3 11 17.3 9.5 21 9c-.3 5.7-3.2 8.1-6.5 8.2-.8 1.3-1.2 2.9-1 4.8z";
const BACK: &str = "M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3";

/// One row of the menu over the composer, and what picking it does.
#[derive(Debug, Clone, PartialEq, Eq)]
struct MenuRow {
    label: String,
    side: String,
    pick: Pick,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Pick {
    Mention(Mention, String),
    Slash(Slash),
}

/// The rows the draft opens, if any: what a `/` word can do, or who an @ at the caret can name.
fn menu_of(data: &Data, session: &SessionId, draft: &str, caret: usize) -> Vec<MenuRow> {
    let slashes = slash_rows(draft);
    if !slashes.is_empty() {
        return slashes.into_iter().map(|slash| MenuRow { label: slash.typed().to_owned(), side: slash.does().to_owned(), pick: Pick::Slash(slash) }).collect();
    }
    let Some(mention) = mention_query_of(draft, caret) else { return Vec::new() };
    let scarf_name = |agent: &tend_view::Agent| {
        data.scarves.iter().find(|scarf| scarf.id == agent.scarf).map_or_else(|| agent.scarf.to_string(), |scarf| scarf.name.clone())
    };
    let row = |agent: &&tend_view::Agent| MenuRow {
        label: agent.callsign.clone(),
        side: scarf_name(agent),
        pick: Pick::Mention(mention.clone(), agent.callsign.clone()),
    };
    mention_rows(&data.agents, &mention.query, session).iter().map(row).collect()
}

/// The composer for one session, naming who it sends to in `to`; `said` is what the person said
/// into it, oldest first, which Up walks back through. It takes files where the root gives
/// `Rc<dyn Uploads>`, except the Home Tendy's. Key it by session where one place shows several in turn.
#[component]
pub fn Composer(session: SessionId, to: String, said: Vec<String>) -> Element {
    let ports = use_context::<ComposerPorts>();
    let data = use_context::<Signal<Data>>();
    let mut state = use_signal(Composing::default);
    let changer = move || {
        move |change: Change| {
            state.with_mut(|composing| {
                composing.apply(change);
                composing.text.clone()
            })
        }
    };

    let saver = use_coroutine({
        let (ports, session) = (ports.clone(), session.clone());
        move |drafts: UnboundedReceiver<String>| {
            let (ports, session) = (ports.clone(), session.clone());
            async move { keep_drafts(&ports.drafts, &DraftOf::Session(session), drafts, &mut changer()).await }
        }
    });
    let keep = move |words: String| saver.send(words);
    use_future({
        let (ports, session) = (ports.clone(), session.clone());
        move || {
            let (ports, session) = (ports.clone(), session.clone());
            async move { restore(&ports.drafts, &DraftOf::Session(session), &mut changer()).await }
        }
    });
    use_effect({
        let session = session.clone();
        move || {
            if !running(&data.read(), &session) {
                state.with_mut(|composing| composing.apply(Change::TurnEnded));
            }
        }
    });

    let mut stash = use_signal(Vec::<String>::new);
    let mut browsing = use_signal(|| None::<Browsing>);
    // In the webview's count, as it reports it: the words it counts may reach here later.
    let mut caret = use_signal(|| 0usize);
    let mut picked = use_signal(|| 0usize);
    let mut dismissed = use_signal(|| None::<String>);
    let caret_port = use_hook({
        let session = session.clone();
        move || {
            let script = document::eval(CARET_JS);
            // A composer outside a webview has no script to tell; nothing is lost.
            let _ = script.send(session.to_string());
            script
        }
    });
    use_future({
        let (ports, session) = (ports.clone(), session.clone());
        move || {
            let (ports, session) = (ports.clone(), session.clone());
            async move {
                match ports.drafts.stash(&session).await {
                    Ok(kept) => stash.set(kept),
                    Err(error) => {
                        changer()(Change::Refused(format!("What you set aside could not be read: {error}")));
                    }
                }
            }
        }
    });
    let keep_stash = {
        let (ports, session) = (ports.clone(), session.clone());
        move |kept: Vec<String>| {
            stash.set(kept.clone());
            let (ports, session) = (ports.clone(), session.clone());
            spawn(async move {
                if let Err(error) = ports.drafts.keep_stash(&session, &kept).await {
                    changer()(Change::Refused(format!("What you set aside could not be kept: {error}")));
                }
            });
        }
    };
    let walk = use_callback({
        let said = said.clone();
        move |walk: Walk| {
            let draft = state.peek().text.clone();
            let Some((words, walking)) = history_step(&said, browsing.peek().as_ref(), &draft, walk) else { return };
            browsing.set(walking);
            edit(words, &mut changer(), &keep);
            // A composer outside a webview has no caret to place.
            let _ = match walk {
                Walk::Older => caret_port.send(0),
                Walk::Newer => caret_port.send("end"),
            };
        }
    });
    let attaches = data.peek().home_tendy.as_ref() != Some(&session);
    let uploads = try_use_context::<Rc<dyn Uploads>>().filter(|_| attaches);
    let mut files = use_signal(Attachments::default);
    let flush = use_callback({
        let (ports, session, uploads) = (ports.clone(), session.clone(), uploads.clone());
        move |()| {
            while let Some(ready) = files.with_mut(Attachments::next_ready) {
                say(&ports, &session, uploads.clone(), ready, changer(), keep);
            }
        }
    });
    let start_upload = use_callback({
        let uploads = uploads.clone();
        move |(key, file): (u64, Picked)| {
            let Some(uploads) = uploads.clone() else { return };
            spawn(async move {
                let answer = upload(uploads.as_ref(), &file).await;
                if let Some(late) = files.with_mut(|held| held.settled(key, answer))
                    && let Err(why) = uploads.discard(&late).await
                {
                    changer()(Change::Refused(why));
                }
                flush(());
            });
        }
    });
    let mut take_file = move |file: Picked| match files.with_mut(|held| held.add(file.clone())) {
        Ok(key) => start_upload((key, file)),
        Err(why) => {
            changer()(Change::Refused(why));
        }
    };
    use_future(move || {
        let mut script = caret_port;
        async move {
            let mut pieces = std::collections::BTreeMap::<String, Vec<u8>>::new();
            while let Ok(heard) = script.recv::<Heard>().await {
                match heard {
                    Heard::Caret(units) => caret.set(units),
                    Heard::Walk(to) => walk(to),
                    Heard::Piece(piece) if attaches => {
                        let bytes = pieces.entry(piece.key.clone()).or_default();
                        match base64::engine::general_purpose::STANDARD.decode(&piece.data) {
                            Ok(decoded) => bytes.extend(decoded),
                            Err(error) => {
                                changer()(Change::Refused(format!("“{}” could not be read: {error}", piece.name)));
                            }
                        }
                        if piece.last {
                            let bytes = pieces.remove(&piece.key).unwrap_or_default();
                            take_file(Picked { name: piece.name, mime_type: piece.mime, bytes: Rc::from(bytes) });
                        }
                    }
                    Heard::Piece(_) => {}
                }
            }
        }
    });

    let is_running = running(&data.read(), &session);
    let silent = stalled(&data.read(), &session);
    let is_home_tendy = data.read().home_tendy.as_ref() == Some(&session);
    let taken_over = try_use_context::<Signal<TakenOver>>().filter(|_| !is_home_tendy);
    let composing = state.read().clone();
    let rows = match dismissed.read().as_ref() == Some(&composing.text) {
        true => Vec::new(),
        false => menu_of(&data.read(), &session, &composing.text, byte_of_caret(&composing.text, caret())),
    };
    let menu_open = !rows.is_empty();
    let run_slash = {
        let (ports, session) = (ports.clone(), session.clone());
        let verbs = try_use_context::<Rc<dyn SessionVerbs>>();
        move |slash: Slash| {
            let (ports, session, verbs) = (ports.clone(), session.clone(), verbs.clone());
            let draft = state.peek().text.clone();
            spawn(async move {
                let answer = slash_answer(slash, &ports, &session, verbs.as_deref(), running(&data.peek(), &session)).await;
                match answer {
                    Ok(()) => keep(changer()(Change::Sent(draft))),
                    Err(why) => {
                        changer()(Change::Refused(why));
                    }
                }
            });
        }
    };
    let choose = {
        let run_slash = run_slash.clone();
        let draft = composing.text.clone();
        move |pick: Pick| match pick {
            Pick::Mention(mention, callsign) => {
                let (words, at) = complete_mention(&draft, &mention, &callsign);
                let units = caret_of_byte(&words, at);
                edit(words, &mut changer(), &keep);
                caret.set(units);
                picked.set(0);
                let _ = caret_port.send(units);
            }
            Pick::Slash(slash) => run_slash(slash),
        }
    };
    let on_input = move |event: FormEvent| {
        picked.set(0);
        edit(event.value(), &mut changer(), &keep)
    };
    let send_it = use_callback({
        let (ports, session, uploads) = (ports.clone(), session.clone(), uploads.clone());
        move |()| {
            if stalled(&data.peek(), &session).is_some() {
                return;
            }
            let words = state.peek().text.clone();
            if words.trim().is_empty() && files.peek().draft.is_empty() && files.peek().waiting.is_empty() {
                return;
            }
            let answer = files.with_mut(|held| held.send(words.clone()));
            match answer {
                Some(ready) => say(&ports, &session, uploads.clone(), ready, changer(), keep),
                None => keep(changer()(Change::Sent(words))),
            }
        }
    });
    let stop_it = use_callback({
        let (ports, session) = (ports.clone(), session.clone());
        move |()| {
            let (ports, session) = (ports.clone(), session.clone());
            spawn(async move { stop(&ports, &session, &mut changer()).await });
        }
    });
    let on_key = {
        let (rows, draft) = (rows.clone(), composing.text.clone());
        let (mut choose, mut keep_stash) = (choose.clone(), keep_stash.clone());
        move |event: KeyboardEvent| {
            let key = event.key();
            let command = event.modifiers().meta() || event.modifiers().ctrl();
            if !rows.is_empty() {
                let at = (*picked.peek()).min(rows.len() - 1);
                match key {
                    Key::ArrowUp => picked.set(at.checked_sub(1).unwrap_or(rows.len() - 1)),
                    Key::ArrowDown => picked.set((at + 1) % rows.len()),
                    Key::Enter | Key::Tab => choose(rows[at].pick.clone()),
                    Key::Escape => dismissed.set(Some(draft.clone())),
                    _ => return,
                }
                event.prevent_default();
                return;
            }
            match key {
                Key::Enter if !event.modifiers().shift() => {
                    event.prevent_default();
                    send_it(());
                }
                Key::Character(letter) if command && letter.eq_ignore_ascii_case("s") => {
                    event.prevent_default();
                    let (words, kept) = stash_toggle(&draft, &stash.peek());
                    edit(words, &mut changer(), &keep);
                    keep_stash(kept);
                }
                Key::Escape if is_running => stop_it(()),
                _ => {}
            }
        }
    };
    let on_steer = {
        let (ports, session) = (ports.clone(), session.clone());
        move |_| {
            let (ports, session) = (ports.clone(), session.clone());
            let words = state.peek().text.clone();
            spawn(async move { steer(&ports, &session, words, &mut changer(), &keep).await });
        }
    };
    let held = session.clone();
    let shown_pick = (*picked.read()).min(rows.len().saturating_sub(1));
    let start_retry = use_callback(move |key: u64| {
        if let Some(file) = files.with_mut(|held| held.retry(key)) {
            start_upload((key, file));
        }
    });
    let remove_file = use_callback({
        let uploads = uploads.clone();
        move |key: u64| {
            let (Some(held), Some(uploads)) = (files.with_mut(|held| held.remove(key)), uploads.clone()) else { return };
            spawn(async move {
                if let Err(why) = uploads.discard(&held).await {
                    changer()(Change::Refused(why));
                }
            });
        }
    });

    rsx! {
        div { "data-composer": "", "data-stalled": silent.is_some(), "data-composer-of": "{session}",
            ondragover: move |event: DragEvent| event.prevent_default(),
            ondrop: move |event: DragEvent| {
                event.prevent_default();
                if !attaches {
                    return;
                }
                for file in event.files() {
                    spawn(async move {
                        match file.read_bytes().await {
                            Ok(bytes) => take_file(Picked { name: file.name(), mime_type: file.content_type().unwrap_or_else(|| "application/octet-stream".to_owned()), bytes: Rc::from(bytes.to_vec()) }),
                            Err(error) => {
                                changer()(Change::Refused(format!("“{}” could not be read: {error}", file.name())));
                            }
                        }
                    });
                }
            },
            if menu_open {
                div { role: "listbox", aria_label: "Pick one", "data-composer-menu": "",
                    for (at, row) in rows.into_iter().enumerate() {
                        button {
                            key: "{row.label}",
                            r#type: "button",
                            role: "option",
                            aria_selected: at == shown_pick,
                            onclick: {
                                let (mut choose, pick) = (choose.clone(), row.pick.clone());
                                move |_| choose(pick.clone())
                            },
                            span { "data-mono": matches!(row.pick, Pick::Slash(_)), "{row.label}" }
                            small { "{row.side}" }
                        }
                    }
                }
            }
            for waiting in files.read().waiting.clone() {
                div { key: "{waiting.key}", "data-waiting": "",
                    small { "Sending…" }
                    if !waiting.words.is_empty() {
                        p { "{waiting.words}" }
                    }
                    div { "data-attachs": "",
                        for slot in waiting.slots.iter().cloned() {
                            Chip { key: "{slot.key}", slot, on_retry: start_retry, on_remove: None }
                        }
                    }
                    if waiting.slots.iter().any(|slot| matches!(slot.standing, Standing::Failed(_))) {
                        div { "data-waiting-acts": "",
                            button { r#type: "button", "data-btn": "sm-quiet",
                                onclick: {
                                    let key = waiting.key;
                                    move |_| {
                                        files.with_mut(|held| held.without_failed(key));
                                        flush(());
                                    }
                                },
                                "Send without it"
                            }
                            button { r#type: "button", "data-btn": "sm-quiet",
                                onclick: {
                                    let key = waiting.key;
                                    move |_| {
                                        let Some(words) = files.with_mut(|held| held.take_back(key)) else { return };
                                        let typed = state.peek().text.clone();
                                        let back = [words, typed].into_iter().filter(|words| !words.is_empty()).collect::<Vec<_>>().join("\n\n");
                                        edit(back, &mut changer(), &keep);
                                    }
                                },
                                "Take it back"
                            }
                        }
                    }
                }
            }
            if !files.read().draft.is_empty() {
                div { "data-attachs": "",
                    for slot in files.read().draft.iter().cloned() {
                        Chip { key: "{slot.key}", slot, on_retry: start_retry, on_remove: Some(remove_file) }
                    }
                }
            }
            if !stash.read().is_empty() {
                div { "data-attachs": "",
                    for (at, words) in stash.read().iter().enumerate() {
                        button {
                            key: "{at}-{words}",
                            r#type: "button",
                            "data-stashed": "",
                            title: "{words}",
                            onclick: {
                                let mut keep_stash = keep_stash.clone();
                                move |_| {
                                    let (words, kept) = stash_restore(&state.peek().text, &stash.peek(), at);
                                    edit(words, &mut changer(), &keep);
                                    let _ = caret_port.send("end");
                                    keep_stash(kept);
                                }
                            },
                            Glyph { d: BACK }
                            span { "{words}" }
                        }
                    }
                }
            }
            textarea { "aria-label": "Message", "data-menu": if menu_open { "open" }, placeholder: if is_running && silent.is_none() { "Add to the queue…" } else { "{to}" }, value: composing.text, oninput: on_input, onkeydown: on_key }
            div { "data-composer-foot": "",
                if uploads.is_some() {
                    label { "data-clip": "", aria_label: "Attach a file", title: "Attach a file",
                        input {
                            r#type: "file",
                            multiple: true,
                            onchange: move |event: FormEvent| {
                                for file in event.files() {
                                    spawn(async move {
                                        match file.read_bytes().await {
                                            Ok(bytes) => take_file(Picked { name: file.name(), mime_type: file.content_type().unwrap_or_else(|| "application/octet-stream".to_owned()), bytes: Rc::from(bytes.to_vec()) }),
                                            Err(error) => {
                                                changer()(Change::Refused(format!("“{}” could not be read: {error}", file.name())));
                                            }
                                        }
                                    });
                                }
                            },
                        }
                        Glyph { d: CLIP }
                    }
                }
                match &silent {
                    Some(word) => rsx! { span { "data-st": "stall", "{word}" } },
                    None if is_running => rsx! { span { "data-st": "work", "working" } },
                    None => match data.read().agents.iter().find(|agent| agent.session == session).and_then(|agent| agent.runs.clone()).filter(|_| attaches) {
                        Some(runs) => rsx! { span { "data-composer-chip": "", "{runs}" } },
                        None => rsx! {},
                    },
                }
                span { "data-grow": "" }
                match (&silent, taken_over) {
                    (Some(_), Some(mut taken_over)) => {
                        let held = held.clone();
                        rsx! { button { r#type: "button", "data-btn": "sm-quiet", onclick: move |_| taken_over.write().toggle(&held), Glyph { d: HAND } "Take over" } }
                    }
                    (Some(_), None) => rsx! {},
                    (None, _) if is_running => rsx! {
                        button { r#type: "button", "data-btn": "sm-quiet", onclick: on_steer, "Steer now" }
                        button { r#type: "button", "data-btn": "sm-quiet", onclick: move |_| stop_it(()), Glyph { d: STOP } "Stop" }
                    },
                    (None, _) => rsx! {},
                }
                button { r#type: "button", "data-btn": "sm", "data-send": "", disabled: silent.is_some(), onclick: move |_| send_it(()), Glyph { d: SEND } "Send" }
            }
            if let Some(status) = composing.status(is_running) {
                p { role: "status", {status} }
            }
            if let Some(why) = composing.refused {
                p { role: "alert", {why} }
            }
        }
    }
}

/// What a `/` word does. `/compact` and `/continue` are words the program takes; `/reload` starts its
/// program again on this chat and tells it nothing.
async fn slash_answer(slash: Slash, ports: &ComposerPorts, session: &SessionId, verbs: Option<&dyn SessionVerbs>, running: bool) -> Result<(), String> {
    match slash {
        Slash::Compact if running => Err("Compact after the current run settles.".to_owned()),
        Slash::Compact => ports.turns.prompt(session, "/compact").await,
        Slash::Continue if running => Err("It is still running.".to_owned()),
        Slash::Continue => ports.turns.prompt(session, "Continue").await,
        Slash::Reload => match verbs {
            Some(verbs) => verbs.press(session, &Verb::Reload).await,
            None => Err("This window cannot restart a program.".to_owned()),
        },
    }
}

/// One file on a composer: going, or why it did not, with Retry; `on_remove` takes it out.
#[component]
fn Chip(slot: super::attaching::Slot, on_retry: Callback<u64>, on_remove: Option<Callback<u64>>) -> Element {
    let key = slot.key;
    let (name, failed) = (slot.file.name.clone(), matches!(slot.standing, Standing::Failed(_)));
    let why = match &slot.standing {
        Standing::Failed(why) => why.clone(),
        Standing::Attaching | Standing::Attached(_) => String::new(),
    };
    rsx! {
        span { "data-attach": "", "data-bad": failed, title: "{why}",
            match slot.standing {
                Standing::Attaching => rsx! { span { "data-attaching": "", Glyph { d: SPROUT } } },
                Standing::Attached(_) => rsx! { Glyph { d: CLIP } },
                Standing::Failed(_) => rsx! { Glyph { d: WARN } },
            }
            if failed { "{name} didn't attach" } else { "{name}" }
            if failed {
                button { r#type: "button", "data-link": "", onclick: move |_| on_retry.call(key), "Retry" }
            }
            if let Some(on_remove) = on_remove {
                button { r#type: "button", aria_label: "Remove {name}", onclick: move |_| on_remove.call(key), Glyph { d: CROSS } }
            }
        }
    }
}

/// Sends words ready to go. Refused, they stay in the draft and their files are let go of.
fn say(
    ports: &ComposerPorts,
    session: &SessionId,
    uploads: Option<Rc<dyn Uploads>>,
    ready: Ready,
    mut apply: impl FnMut(Change) -> String + 'static,
    keep: impl Fn(String) + Copy + 'static,
) {
    let (ports, session) = (ports.clone(), session.clone());
    spawn(async move {
        let Ready { words, files } = ready;
        let answer = match (&uploads, files.is_empty()) {
            (Some(uploads), false) => uploads.say(&session, &words, &files).await,
            _ => ports.turns.prompt(&session, &words).await,
        };
        match answer {
            Ok(()) => keep(apply(Change::Sent(words))),
            Err(why) => {
                apply(Change::Restored(words));
                apply(Change::Refused(why));
            }
        }
    });
}

/// New agent: the person picks a scarf an agent can wear in `garden` and writes its first message;
/// started, its board opens in this pane. Drawn only where the root gives `Rc<dyn Starts>`.
#[component]
pub fn NewAgent(garden: GardenId) -> Element {
    let (Some(starts), Some(ports)) = (try_use_context::<Rc<dyn Starts>>(), try_use_context::<ComposerPorts>()) else { return rsx! {} };
    let data = use_context::<Signal<Data>>();
    let path = use_context::<Signal<BoardPath>>();
    let mut state = use_signal(Composing::default);
    let mut picked = use_signal(|| None::<ScarfId>);
    let changer = move || {
        move |change: Change| {
            state.with_mut(|composing| {
                composing.apply(change);
                composing.text.clone()
            })
        }
    };
    let drafts = ports.drafts.clone();
    let saver = use_coroutine({
        let ports = ports.clone();
        move |drafts: UnboundedReceiver<String>| {
            let ports = ports.clone();
            async move { keep_drafts(&ports.drafts, &DraftOf::NewAgent, drafts, &mut changer()).await }
        }
    });
    let keep = move |words: String| saver.send(words);
    use_future(move || {
        let ports = ports.clone();
        async move { restore(&ports.drafts, &DraftOf::NewAgent, &mut changer()).await }
    });
    let mut on = use_signal(|| None::<String>);
    let mut model = use_signal(|| None::<OfferedModel>);
    let offered = use_resource({
        let starts = starts.clone();
        move || {
            let starts = starts.clone();
            async move { starts.models().await.unwrap_or_default() }
        }
    });
    let offered = offered.read().clone().unwrap_or_default();
    let linked = use_resource({
        let starts = starts.clone();
        move || {
            let starts = starts.clone();
            async move { starts.machines().await.unwrap_or_default() }
        }
    });
    let linked = linked.read().clone().unwrap_or_default();
    let wearable: Vec<ScarfInfo> = data.read().wearable_in(&garden).cloned().collect();
    let scarf = picked.read().clone().or_else(|| wearable.first().map(|scarf| scarf.id.clone()));
    let composing = state.read().clone();
    let on_start = move |event: FormEvent| {
        event.prevent_default();
        let (starts, garden, words, scarf, machine, chosen) =
            (starts.clone(), garden.clone(), state.peek().text.clone(), scarf.clone(), on.peek().clone(), model.peek().clone());
        if let Some(scarf) = scarf {
            let drafts = drafts.clone();
            spawn(async move {
                let open = move |session| path.clone().write().open(Subject::Agent(session));
                // Opening the agent's board leaves this one, so the cleared draft cannot wait on this form's saver.
                let settled = move |words: String| {
                    let drafts = drafts.clone();
                    dioxus::dioxus_core::spawn_forever(async move {
                        if let Err(error) = drafts.keep(&DraftOf::NewAgent, &words).await {
                            tracing::warn!(%error, "a new agent's draft was not cleared");
                        }
                    });
                };
                start(
                    starts.as_ref(),
                    Starting { scarf: &scarf, garden: &garden, on: machine.as_deref(), model: chosen.as_ref() },
                    words,
                    &mut changer(),
                    &settled,
                    &open,
                )
                .await
            });
        }
    };
    rsx! {
        details { "data-new-agent": "",
            summary { "data-action": "", aria_label: "New agent",
                svg { "data-glyph": "", "aria-hidden": "true", view_box: "0 0 24 24",
                    path { d: "M5 12h14M12 5v14" }
                }
                "New agent"
            }
            form { onsubmit: on_start,
                select { aria_label: "Scarf", onchange: move |event| picked.set(ScarfId::parse(event.value()).ok()),
                    for info in wearable {
                        option { key: "{info.id}", value: "{info.id}", "{info.name}" }
                    }
                }
                if !linked.is_empty() {
                    select { aria_label: "Machine", onchange: move |event| on.set(Some(event.value()).filter(|machine| !machine.is_empty())),
                        option { value: "", "This machine" }
                        for machine in linked {
                            option { key: "{machine}", value: "{machine}", "{machine}" }
                        }
                    }
                }
                if !offered.is_empty() {
                    select { aria_label: "Model", onchange: move |event| model.set(OfferedModel::parse(&event.value())),
                        option { value: "", "The model its ladder starts on" }
                        for choice in offered {
                            option { key: "{choice.program}: {choice.model}", value: "{choice.program}: {choice.model}", "{choice.model}" }
                        }
                    }
                }
                textarea { aria_label: "First message", placeholder: "First message", value: composing.text, oninput: move |event: FormEvent| edit(event.value(), &mut changer(), &keep) }
                button { r#type: "submit", "▶ Start" }
            }
            if let Some(why) = composing.refused {
                p { role: "alert", {why} }
            }
        }
    }
}
