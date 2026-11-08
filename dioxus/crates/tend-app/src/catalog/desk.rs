//! The desk region: a session's files as a tree that opens a folder at a time, one file open in an
//! editor the person saves whole (`files.write`), the reveal chip an agent raises to show the person
//! a file, and the code its agent saved (D30), read again as it changes.

use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

use dioxus::prelude::*;
use futures::StreamExt;
use futures::stream::LocalBoxStream;
use tend_view::SessionId;
use tend_wire::r#gen::types::{SavedCode, SavedCodeKind};
use tend_wire::next::Desk as DeskEntry;

use super::conversation::composer::{CROSS, Call};
use super::garden_card::Glyph;
use crate::kit::tip::{Shows, Tip};

/// One name in a folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Entry {
    pub name: String,
    pub folder: bool,
}

/// The daemon's desk reads for one session's files, paths relative to its desk.
pub trait DeskFiles {
    /// The entries of `folder` (`""` is the desk itself).
    fn list<'a>(&'a self, session: &'a SessionId, folder: &'a str) -> Call<'a, Vec<Entry>>;
    fn read<'a>(&'a self, session: &'a SessionId, path: &'a str) -> Call<'a, String>;
    /// Each file the session's agent reveals to the person, as it does.
    fn reveals(&self, session: &SessionId) -> LocalBoxStream<'static, String>;
    /// What the session's agent saved with `code.save`, sources and all: once as the desk opens,
    /// then again each time it changes, or why it could not be read.
    fn saved(&self, session: &SessionId) -> LocalBoxStream<'static, Result<Vec<SavedCode>, String>>;
    /// Writes `path` whole with `text`, making its folders.
    fn write<'a>(&'a self, session: &'a SessionId, path: &'a str, text: &'a str) -> Call<'a, ()>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Listed {
        folder: String,
        entries: Vec<Entry>,
    },
    Closed(String),
    Opened {
        path: String,
        text: String,
    },
    Revealed(String),
    Saved(Vec<SavedCode>),
    /// The person's draft of the open file.
    Edited(String),
    /// The person dropped the draft, back to the saved text.
    Discarded,
    Saving,
    /// The daemon wrote `path` with `text`.
    Written {
        path: String,
        text: String,
    },
    Refused(String),
}

/// Where the open file's draft stands, as its chip says it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Draft {
    Saved,
    Unsaved,
    Saving,
}

impl Draft {
    pub fn word(self) -> &'static str {
        match self {
            Draft::Saved => "Saved",
            Draft::Unsaved => "Unsaved changes",
            Draft::Saving => "Saving…",
        }
    }
}

/// The desk as the person sees it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Desking {
    pub listed: BTreeMap<String, Vec<Entry>>,
    pub open_folders: BTreeSet<String>,
    pub file: Option<(String, String)>,
    pub revealed: Option<String>,
    pub saved: Vec<SavedCode>,
    /// The person's draft of the open file, while it differs from what was read or saved.
    pub draft: Option<String>,
    pub saving: bool,
    pub refused: Option<String>,
}

/// A row of the tree as drawn: its path, how deep it sits, and whether it is an open folder.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TreeRow {
    pub path: String,
    pub name: String,
    pub depth: usize,
    pub folder: bool,
    pub open: bool,
}

fn joined(folder: &str, name: &str) -> String {
    if folder.is_empty() { name.to_owned() } else { format!("{folder}/{name}") }
}

impl Desking {
    pub fn apply(&mut self, change: Change) {
        match change {
            Change::Listed { folder, entries } => {
                self.open_folders.insert(folder.clone());
                self.listed.insert(folder, entries);
            }
            Change::Closed(folder) => {
                self.open_folders.remove(&folder);
            }
            Change::Opened { path, text } => {
                if self.revealed.as_deref() == Some(path.as_str()) {
                    self.revealed = None;
                }
                self.file = Some((path, text));
                self.draft = None;
                self.refused = None;
            }
            Change::Revealed(path) => self.revealed = Some(path),
            Change::Saved(saved) => self.saved = saved,
            Change::Edited(text) => {
                self.draft = self.file.as_ref().filter(|(_, read)| *read != text).map(|_| text);
            }
            Change::Discarded => self.draft = None,
            Change::Saving => self.saving = true,
            Change::Written { path, text } => {
                self.saving = false;
                if let Some((_, read)) = self.file.as_mut().filter(|(open, _)| *open == path) {
                    *read = text;
                    self.draft = self.draft.take().filter(|draft| draft != read);
                }
            }
            Change::Refused(why) => {
                self.saving = false;
                self.refused = Some(why);
            }
        }
    }

    /// Where the open file's draft stands.
    pub fn draft(&self) -> Draft {
        match (self.saving, &self.draft) {
            (true, _) => Draft::Saving,
            (false, Some(_)) => Draft::Unsaved,
            (false, None) => Draft::Saved,
        }
    }

    /// The tree's rows, each open folder's entries under it, folders first then by name.
    pub fn rows(&self) -> Vec<TreeRow> {
        let mut rows = Vec::new();
        self.walk("", 0, &mut rows);
        rows
    }

    fn walk(&self, folder: &str, depth: usize, rows: &mut Vec<TreeRow>) {
        let Some(entries) = self.listed.get(folder).filter(|_| self.open_folders.contains(folder)) else { return };
        let mut entries: Vec<_> = entries.iter().collect();
        entries.sort_by(|a, b| b.folder.cmp(&a.folder).then_with(|| a.name.cmp(&b.name)));
        for entry in entries {
            let path = joined(folder, &entry.name);
            let open = entry.folder && self.open_folders.contains(&path);
            rows.push(TreeRow { path: path.clone(), name: entry.name.clone(), depth, folder: entry.folder, open });
            if open {
                self.walk(&path, depth + 1, rows);
            }
        }
    }
}

/// Applies a change to the desk.
pub type Apply<'a> = &'a mut dyn FnMut(Change);

/// Opens `folder`, listing it.
pub async fn list(files: &dyn DeskFiles, session: &SessionId, folder: String, apply: Apply<'_>) {
    match files.list(session, &folder).await {
        Ok(entries) => apply(Change::Listed { folder, entries }),
        Err(why) => apply(Change::Refused(why)),
    }
}

/// Opens `path` as the desk's one open file.
pub async fn open(files: &dyn DeskFiles, session: &SessionId, path: String, apply: Apply<'_>) {
    match files.read(session, &path).await {
        Ok(text) => apply(Change::Opened { path, text }),
        Err(why) => apply(Change::Refused(why)),
    }
}

/// Writes the open file's draft whole; the desk keeps the draft until the daemon has written it.
pub async fn save(files: &dyn DeskFiles, session: &SessionId, path: String, text: String, apply: Apply<'_>) {
    apply(Change::Saving);
    match files.write(session, &path, &text).await {
        Ok(()) => apply(Change::Written { path, text }),
        Err(why) => apply(Change::Refused(why)),
    }
}

/// Shows the code the session's agent saved, read again as it changes.
pub async fn watch_saved(files: &dyn DeskFiles, session: &SessionId, apply: Apply<'_>) {
    let mut saved = files.saved(session);
    while let Some(read) = saved.next().await {
        apply(read.map_or_else(Change::Refused, Change::Saved));
    }
}

/// Shows each file the agent reveals as a chip, until the person opens it.
pub async fn watch_reveals(files: &dyn DeskFiles, session: &SessionId, apply: Apply<'_>) {
    let mut reveals = files.reveals(session);
    while let Some(path) = reveals.next().await {
        apply(Change::Revealed(path));
    }
}

#[component]
pub fn Desk(session: SessionId) -> Element {
    // shortcut: until C8 names `Rc<dyn DeskFiles>` as a root context, a desk without one says so.
    let Some(files) = try_use_context::<Rc<dyn DeskFiles>>() else {
        return rsx! { p { "data-desk": "{session}", "This desk's files are not reachable from here" } };
    };
    let mut desk = use_signal(Desking::default);
    use_future({
        let (files, session) = (files.clone(), session.clone());
        move || {
            let (files, session) = (files.clone(), session.clone());
            async move {
                list(files.as_ref(), &session, String::new(), &mut |change| desk.write().apply(change)).await;
                let (mut saved, mut revealed) = (move |change| desk.write().apply(change), move |change| desk.write().apply(change));
                futures::join!(watch_saved(files.as_ref(), &session, &mut saved), watch_reveals(files.as_ref(), &session, &mut revealed));
            }
        }
    });
    let (writes, writing) = (files.clone(), session.clone());
    let act = use_callback(move |(path, folder, opened): (String, bool, bool)| {
        let (files, session) = (files.clone(), session.clone());
        match (folder, opened) {
            (true, true) => desk.write().apply(Change::Closed(path)),
            (true, false) => {
                spawn(async move { list(files.as_ref(), &session, path, &mut |change| desk.write().apply(change)).await });
            }
            (false, _) => {
                spawn(async move { open(files.as_ref(), &session, path, &mut |change| desk.write().apply(change)).await });
            }
        }
    });
    let saving = use_callback(move |(path, text): (String, String)| {
        let (files, session) = (writes.clone(), writing.clone());
        spawn(async move { save(files.as_ref(), &session, path, text, &mut |change| desk.write().apply(change)).await });
    });
    let shown = desk.read().clone();
    rsx! {
        div { "data-desk": "",
            if let Some(path) = shown.revealed.clone() {
                button { r#type: "button", "data-reveal": "{path}", onclick: move |_| act((path.clone(), false, false)), "Shown to you: {path}" }
            }
            ul { role: "tree", aria_label: "Files",
                for row in shown.rows() {
                    li { key: "{row.path}", role: "treeitem", aria_level: "{row.depth + 1}", aria_expanded: row.folder.then_some(row.open),
                        button { r#type: "button", onclick: move |_| act((row.path.clone(), row.folder, row.open)), "{row.name}" }
                    }
                }
            }
            if let Some((path, text)) = shown.file.clone() {
                Editor {
                    key: "{path}",
                    path,
                    text: shown.draft.clone().unwrap_or(text),
                    state: shown.draft(),
                    on_edit: move |text| desk.write().apply(Change::Edited(text)),
                    on_discard: move |()| desk.write().apply(Change::Discarded),
                    on_save: saving,
                }
            }
            if !shown.saved.is_empty() {
                Saved { records: shown.saved.clone() }
            }
            if let Some(why) = shown.refused {
                p { role: "alert", "data-refused": "", "{why}" }
            }
        }
    }
}

const TICK: &str = "M20 6 9 17l-5-5";

/// CodeMirror, built from `editor/editor.js`.
const CODEMIRROR: &str = include_str!("editor.bundle.js");

/// Puts CodeMirror over the open file's textarea, and takes the text and whether it is saved.
const MOUNT: &str = r#"
const path = await dioxus.recv();
let box = null;
for (let tries = 0; !box && tries < 200; tries += 1) {
  box = [...document.querySelectorAll('[data-open-file] textarea')].find(area => area.closest('[data-open-file]').dataset.openFile === path);
  if (!box) await new Promise(next => setTimeout(next, 16));
}
if (!box) return;
const editor = window.TendEditor.mount(box, path);
while (true) {
  const { text, saved } = await dioxus.recv();
  editor.sync(text, saved);
}
"#;

/// The open file: its draft state, the text the person edits in CodeMirror over the textarea this
/// keeps as the source of truth, and Save (also ⌘S) and Discard while it holds a draft.
#[component]
fn Editor(
    path: String,
    text: String,
    state: Draft,
    on_edit: EventHandler<String>,
    on_discard: EventHandler<()>,
    on_save: EventHandler<(String, String)>,
) -> Element {
    let drafted = state != Draft::Saved;
    let busy = state == Draft::Saving;
    let save = {
        let (path, text) = (path.clone(), text.clone());
        move || {
            if drafted && !busy {
                on_save((path.clone(), text.clone()));
            }
        }
    };
    let keyed = save.clone();
    let codemirror = use_hook(|| {
        let script = document::eval(&format!("if (!window.TendEditor) {{ {CODEMIRROR} }}\n{MOUNT}"));
        // A desk outside a webview keeps its textarea.
        let _ = script.send(path.clone());
        script
    });
    let current = text.clone();
    use_effect(use_reactive!(|(current, state)| {
        let _ = codemirror.send(serde_json::json!({ "text": current, "saved": state == Draft::Saved }));
    }));
    rsx! {
        section { "data-open-file": "{path}", aria_label: "{path}",
            header { "data-open-file-head": "",
                h2 { "{path}" }
                span { "data-draft": "{state.word()}", "{state.word()}" }
                span { "data-grow": "" }
                if drafted {
                    button { r#type: "button", "data-btn": "ghost", disabled: busy, onclick: move |_| on_discard(()), Glyph { d: CROSS } "Discard" }
                    Tip { words: "Save", keys: Some("⌘S"), shows: Shows::Always,
                        press: move |tipped: Vec<Attribute>| rsx! {
                            button { r#type: "button", "data-btn": "sm", "data-save": "", disabled: busy, onclick: { let save = save.clone(); move |_| save() }, ..tipped, Glyph { d: TICK } "Save" }
                        },
                    }
                }
            }
            textarea {
                aria_label: "{path}",
                spellcheck: false,
                value: "{text}",
                oninput: move |event| on_edit(event.value()),
                onkeydown: move |event: KeyboardEvent| {
                    if event.modifiers().meta() && event.key() == Key::Character("s".to_owned()) {
                        event.prevent_default();
                        keyed();
                    }
                },
            }
        }
    }
}

/// How a saved record last ran and how often, as one line; none for a record that is no program.
pub fn last_run(record: &SavedCode) -> Option<String> {
    if record.kind != SavedCodeKind::Program {
        return None;
    }
    let Some(runs) = &record.runs else { return Some("never run".to_owned()) };
    let count = match runs.count.as_u64() {
        Some(1) => "1 run".to_owned(),
        count => format!("{} runs", count.unwrap_or(0)),
    };
    Some(match runs.recent.last() {
        Some(run) if run.ok => format!("last ran ok in {} ms · {count}", run.ms),
        Some(run) => format!("last run failed: {} · {count}", run.error.as_deref().unwrap_or_default()),
        None => count,
    })
}

/// The code a session's agent saved, each record with its source.
#[component]
pub fn Saved(records: Vec<SavedCode>) -> Element {
    let kind = |kind: &SavedCodeKind| match kind {
        SavedCodeKind::Program => "program",
        SavedCodeKind::Render => "render",
        SavedCodeKind::Check => "check",
    };
    rsx! {
        section { "data-saved-code": "", aria_label: "Saved code",
            h2 { "Saved code" }
            for record in records {
                article { key: "{record.name}", aria_label: "{record.name}",
                    p { "data-saved-head": "",
                        code { "{record.name}" }
                        span { {kind(&record.kind)} }
                        span { "revision {record.revision}" }
                    }
                    if let Some(ran) = last_run(&record) {
                        p { "data-last-run": "", "{ran}" }
                    }
                    Lines { text: record.source.clone() }
                }
            }
        }
    }
}

#[component]
pub fn ShowDesk(entry: DeskEntry) -> Element {
    rsx! {
        div { "data-view": "desk",
            Desk { session: entry.session }
        }
    }
}

/// A text as numbered read-only lines.
#[component]
fn Lines(text: String) -> Element {
    rsx! {
        ol { "data-lines": "",
            for (at, line) in text.lines().enumerate() {
                li { key: "{at}", "{line}" }
            }
        }
    }
}
