//! The desk region: a session's files as a tree that opens a folder at a time, one file open, the
//! reveal chip an agent raises to show the person a file, and the code its agent saved (D30).

use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

use dioxus::prelude::*;
use futures::StreamExt;
use futures::stream::LocalBoxStream;
use tend_view::SessionId;
use tend_wire::r#gen::types::{SavedCode, SavedCodeKind};
use tend_wire::next::Desk as DeskEntry;

use super::conversation::composer::Call;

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
    /// What the session's agent saved with `code.save`, sources and all.
    fn saved<'a>(&'a self, session: &'a SessionId) -> Call<'a, Vec<SavedCode>>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Listed { folder: String, entries: Vec<Entry> },
    Closed(String),
    Opened { path: String, text: String },
    Revealed(String),
    Saved(Vec<SavedCode>),
    Refused(String),
}

/// The desk as the person sees it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Desking {
    pub listed: BTreeMap<String, Vec<Entry>>,
    pub open_folders: BTreeSet<String>,
    pub file: Option<(String, String)>,
    pub revealed: Option<String>,
    pub saved: Vec<SavedCode>,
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
                self.refused = None;
            }
            Change::Revealed(path) => self.revealed = Some(path),
            Change::Saved(saved) => self.saved = saved,
            Change::Refused(why) => self.refused = Some(why),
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

/// Reads the code the session's agent saved.
/// shortcut: read once as the desk opens, until saved code reaches the app as a stream.
pub async fn read_saved(files: &dyn DeskFiles, session: &SessionId, apply: Apply<'_>) {
    match files.saved(session).await {
        Ok(saved) => apply(Change::Saved(saved)),
        Err(why) => apply(Change::Refused(why)),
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
                read_saved(files.as_ref(), &session, &mut |change| desk.write().apply(change)).await;
                watch_reveals(files.as_ref(), &session, &mut |change| desk.write().apply(change)).await;
            }
        }
    });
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
            if let Some((path, text)) = shown.file {
                section { "data-open-file": "{path}", aria_label: "{path}",
                    h2 { "{path}" }
                    // shortcut: a read-only listing, not CodeMirror, until the editor lands in a
                    // later step.
                    ol { "data-lines": "",
                        for (at, line) in text.lines().enumerate() {
                            li { key: "{at}", "{line}" }
                        }
                    }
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
                    ol { "data-lines": "",
                        for (at, line) in record.source.lines().enumerate() {
                            li { key: "{at}", "{line}" }
                        }
                    }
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
