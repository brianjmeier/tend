//! The desk region: a session's files as a tree that opens a folder at a time, one file open, and
//! the reveal chip an agent raises to show the person a file.

use std::collections::{BTreeMap, BTreeSet};
use std::rc::Rc;

use dioxus::prelude::*;
use futures::StreamExt;
use futures::stream::LocalBoxStream;
use tend_view::SessionId;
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
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Listed { folder: String, entries: Vec<Entry> },
    Closed(String),
    Opened { path: String, text: String },
    Revealed(String),
    Refused(String),
}

/// The desk as the person sees it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Desking {
    pub listed: BTreeMap<String, Vec<Entry>>,
    pub open_folders: BTreeSet<String>,
    pub file: Option<(String, String)>,
    pub revealed: Option<String>,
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
            if let Some(why) = shown.refused {
                p { role: "alert", "data-refused": "", "{why}" }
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
