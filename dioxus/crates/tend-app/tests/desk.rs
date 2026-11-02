//! The desk region (A13) over fixture desk answers.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::rc::Rc;

use common::{render, render_in};
use futures::channel::mpsc;
use futures::executor::{LocalPool, block_on};
use futures::stream::{LocalBoxStream, StreamExt};
use futures::task::LocalSpawnExt;
use serde_json::json;
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::desk::{
    Change, Desk, DeskFiles, DeskProps, Desking, Draft, Entry, Saved, SavedProps, TreeRow, last_run, list, open, save, watch_reveals, watch_saved,
};
use tend_view::{BoardPath, Data, SessionId};
use tend_wire::r#gen::types::SavedCode;

fn session() -> SessionId {
    "s-bold-finch".parse().unwrap()
}

fn entry(name: &str, folder: bool) -> Entry {
    Entry { name: name.to_owned(), folder }
}

/// A desk's answers: folders, files, and the reveals the test sends.
struct Answers {
    folders: BTreeMap<&'static str, Vec<Entry>>,
    files: BTreeMap<&'static str, &'static str>,
    reveals: RefCell<Option<mpsc::UnboundedReceiver<String>>>,
    saves: RefCell<Option<mpsc::UnboundedReceiver<Vec<SavedCode>>>>,
    written: RefCell<Vec<(String, String)>>,
    refuse_writes: Option<String>,
}

impl Answers {
    fn new() -> (Answers, mpsc::UnboundedSender<String>) {
        let (tx, rx) = mpsc::unbounded();
        let folders = BTreeMap::from([
            ("", vec![entry("README.md", false), entry("src", true), entry("Cargo.toml", false)]),
            ("src", vec![entry("main.rs", false), entry("refund", true)]),
            ("src/refund", vec![entry("webhook.rs", false)]),
        ]);
        let files = BTreeMap::from([("src/main.rs", "fn main() {}\n// refunds"), ("README.md", "# Payments")]);
        let first = vec![saved("todo-page", "program", Some(json!({ "count": 3, "recent": [{ "at": "2026-01-05T09:00:00Z", "ms": 12, "ok": true }] })))];
        let (saves, read) = mpsc::unbounded();
        saves.unbounded_send(first).unwrap();
        (Answers { folders, files, reveals: RefCell::new(Some(rx)), saves: RefCell::new(Some(read)), written: RefCell::default(), refuse_writes: None }, tx)
    }
}

impl DeskFiles for Answers {
    fn list<'a>(&'a self, _session: &'a SessionId, folder: &'a str) -> Call<'a, Vec<Entry>> {
        Box::pin(async move { self.folders.get(folder).cloned().ok_or_else(|| format!("no folder {folder} on this desk")) })
    }

    fn read<'a>(&'a self, _session: &'a SessionId, path: &'a str) -> Call<'a, String> {
        Box::pin(async move { self.files.get(path).map(|text| (*text).to_owned()).ok_or_else(|| format!("{path} is gone")) })
    }

    fn reveals(&self, _session: &SessionId) -> LocalBoxStream<'static, String> {
        self.reveals.borrow_mut().take().map_or_else(|| futures::stream::empty().boxed_local(), StreamExt::boxed_local)
    }

    fn saved(&self, _session: &SessionId) -> LocalBoxStream<'static, Result<Vec<SavedCode>, String>> {
        self.saves.borrow_mut().take().map_or_else(|| futures::stream::empty().boxed_local(), |saves| saves.map(Ok).boxed_local())
    }

    fn write<'a>(&'a self, _session: &'a SessionId, path: &'a str, text: &'a str) -> Call<'a, ()> {
        Box::pin(async move {
            self.written.borrow_mut().push((path.to_owned(), text.to_owned()));
            self.refuse_writes.clone().map_or(Ok(()), Err)
        })
    }
}

fn saved(name: &str, kind: &str, runs: Option<serde_json::Value>) -> SavedCode {
    serde_json::from_value(json!({
        "name": name, "kind": kind, "sha256": "ab", "revision": 2, "savedBy": { "session": "s-bold-finch", "callsign": "bold-finch" },
        "savedAt": "2026-01-05T09:00:00Z", "runs": runs, "source": "async (tools) => {\n  return 1\n}",
    }))
    .unwrap()
}

/// A desk watching what `answers` says its agent saved, and the pool that runs the watch.
fn watching_saved(answers: Answers) -> (Rc<RefCell<Desking>>, LocalPool) {
    let desk = Rc::new(RefCell::new(Desking::default()));
    let mut pool = LocalPool::new();
    let watched = desk.clone();
    pool.spawner().spawn_local(async move { watch_saved(&answers, &session(), &mut |change| watched.borrow_mut().apply(change)).await }).unwrap();
    pool.run_until_stalled();
    (desk, pool)
}

// traces: A13 keep "The desk reads what its agent saved again as it changes"
#[test]
fn the_desk_reads_what_its_agent_saved_again_as_it_changes() {
    let (answers, _reveals) = Answers::new();
    let saves = answers.saves.borrow_mut().take().unwrap();
    let (more, read) = mpsc::unbounded();
    answers.saves.replace(Some(read));
    let (desk, mut pool) = watching_saved(answers);
    assert!(desk.borrow().saved.is_empty());
    drop(saves);

    more.unbounded_send(vec![saved("todo-page", "program", None)]).unwrap();
    pool.run_until_stalled();
    more.unbounded_send(vec![saved("todo-page", "program", None), saved("checks", "check", None)]).unwrap();
    pool.run_until_stalled();

    assert_eq!(desk.borrow().saved.iter().map(|code| code.name.as_str()).collect::<Vec<_>>(), ["todo-page", "checks"]);
}

fn listed(answers: &Answers, desk: &mut Desking, folder: &str) {
    block_on(list(answers, &session(), folder.to_owned(), &mut |change| desk.apply(change)));
}

fn names(desk: &Desking) -> Vec<(String, usize, bool)> {
    desk.rows().into_iter().map(|TreeRow { path, depth, open, .. }| (path, depth, open)).collect()
}

#[test]
fn the_tree_shows_the_desks_folders_first_then_files_by_name() {
    let (answers, _reveals) = Answers::new();
    let mut desk = Desking::default();

    listed(&answers, &mut desk, "");

    assert_eq!(names(&desk), [("src".to_owned(), 0, false), ("Cargo.toml".to_owned(), 0, false), ("README.md".to_owned(), 0, false)]);
}

#[test]
fn a_folder_opens_its_entries_under_it_and_closes_again() {
    let (answers, _reveals) = Answers::new();
    let mut desk = Desking::default();
    listed(&answers, &mut desk, "");

    listed(&answers, &mut desk, "src");
    listed(&answers, &mut desk, "src/refund");
    assert_eq!(
        names(&desk),
        [
            ("src".to_owned(), 0, true),
            ("src/refund".to_owned(), 1, true),
            ("src/refund/webhook.rs".to_owned(), 2, false),
            ("src/main.rs".to_owned(), 1, false),
            ("Cargo.toml".to_owned(), 0, false),
            ("README.md".to_owned(), 0, false),
        ]
    );

    desk.apply(Change::Closed("src".to_owned()));
    assert_eq!(names(&desk).len(), 3);
}

#[test]
fn one_file_is_open_at_a_time() {
    let (answers, _reveals) = Answers::new();
    let mut desk = Desking::default();

    block_on(open(&answers, &session(), "README.md".to_owned(), &mut |change| desk.apply(change)));
    block_on(open(&answers, &session(), "src/main.rs".to_owned(), &mut |change| desk.apply(change)));

    assert_eq!(desk.file, Some(("src/main.rs".to_owned(), "fn main() {}\n// refunds".to_owned())));
}

#[test]
fn a_file_or_folder_the_desk_no_longer_holds_says_why_and_keeps_what_was_open() {
    let (answers, _reveals) = Answers::new();
    let mut desk = Desking::default();
    block_on(open(&answers, &session(), "README.md".to_owned(), &mut |change| desk.apply(change)));

    block_on(open(&answers, &session(), "gone.rs".to_owned(), &mut |change| desk.apply(change)));

    assert_eq!(desk.refused.as_deref(), Some("gone.rs is gone"));
    assert_eq!(desk.file.as_ref().map(|(path, _)| path.as_str()), Some("README.md"));
}

#[test]
fn a_reveal_raises_a_chip_until_the_person_opens_that_file() {
    let (answers, reveals) = Answers::new();
    let desk = Rc::new(RefCell::new(Desking::default()));
    let answers = Rc::new(answers);
    let mut pool = LocalPool::new();
    let (watching, watched) = (answers.clone(), desk.clone());
    pool.spawner().spawn_local(async move { watch_reveals(watching.as_ref(), &session(), &mut |change| watched.borrow_mut().apply(change)).await }).unwrap();

    reveals.unbounded_send("src/main.rs".to_owned()).unwrap();
    pool.run_until_stalled();
    assert_eq!(desk.borrow().revealed.as_deref(), Some("src/main.rs"));

    pool.run_until(open(answers.as_ref(), &session(), "src/main.rs".to_owned(), &mut |change| desk.borrow_mut().apply(change)));
    assert_eq!(desk.borrow().revealed, None);
}

// traces: A13 keep "The open file is edited as a draft the person saves whole"
#[test]
fn the_open_file_is_edited_as_a_draft_saved_whole_and_a_refused_save_keeps_the_draft() {
    let (answers, _reveals) = Answers::new();
    let mut desk = Desking::default();
    block_on(open(&answers, &session(), "README.md".to_owned(), &mut |change| desk.apply(change)));
    assert_eq!(desk.draft(), Draft::Saved);

    desk.apply(Change::Edited("# Payments\nrefunds".to_owned()));
    assert_eq!((desk.draft(), desk.draft.as_deref()), (Draft::Unsaved, Some("# Payments\nrefunds")));
    desk.apply(Change::Edited("# Payments".to_owned()));
    assert_eq!(desk.draft(), Draft::Saved, "a draft back to the saved text is no change");

    desk.apply(Change::Edited("# Refunds".to_owned()));
    block_on(save(&answers, &session(), "README.md".to_owned(), "# Refunds".to_owned(), &mut |change| desk.apply(change)));
    assert_eq!(*answers.written.borrow(), [("README.md".to_owned(), "# Refunds".to_owned())]);
    assert_eq!((desk.draft(), desk.file.clone()), (Draft::Saved, Some(("README.md".to_owned(), "# Refunds".to_owned()))));

    let refusing = Answers { refuse_writes: Some("the desk is read-only".to_owned()), ..Answers::new().0 };
    desk.apply(Change::Edited("# Late".to_owned()));
    block_on(save(&refusing, &session(), "README.md".to_owned(), "# Late".to_owned(), &mut |change| desk.apply(change)));
    assert_eq!((desk.draft(), desk.refused.as_deref()), (Draft::Unsaved, Some("the desk is read-only")), "a refused save lost the draft");
    desk.apply(Change::Discarded);
    assert_eq!(desk.draft(), Draft::Saved);
}

#[test]
fn opening_another_file_leaves_the_reveal_chip_up() {
    let mut desk = Desking::default();
    desk.apply(Change::Revealed("src/main.rs".to_owned()));

    desk.apply(Change::Opened { path: "README.md".to_owned(), text: String::new() });

    assert_eq!(desk.revealed.as_deref(), Some("src/main.rs"));
}

#[test]
fn a_desk_out_of_reach_says_so_and_one_in_reach_draws_its_tree() {
    let page = render(Desk, DeskProps { session: session() }, BoardPath::home());
    assert_eq!(page.words(), "This desk's files are not reachable from here");

    let files: Rc<dyn DeskFiles> = Rc::new(Answers::new().0);
    let page = render_in(Desk, DeskProps { session: session() }, Data::fixture(), BoardPath::home(), |dom| dom.provide_root_context(files.clone()));
    assert_eq!(page.with("role").iter().map(|el| el.attr("role").unwrap()).collect::<Vec<_>>(), ["tree"]);
}

#[test]
fn the_desk_shows_what_its_agent_saved_with_each_programs_last_run_and_source() {
    let (answers, _reveals) = Answers::new();
    let desk = watching_saved(answers).0;
    let desk = desk.borrow();

    let page = render(Saved, SavedProps { records: desk.saved.clone() }, BoardPath::home());

    assert_eq!(page.words(), "Saved code todo-page program revision 2 last ran ok in 12 ms · 3 runs async (tools) => { return 1 }");
}

#[test]
fn a_program_never_run_says_so_a_failed_run_names_its_error_and_a_render_has_no_run_line() {
    let failed = json!({ "count": 1, "recent": [{ "at": "2026-01-05T09:00:00Z", "ms": 5, "ok": false, "error": "the saved program \"x\" threw: no page" }] });

    let lines = [saved("a", "program", None), saved("b", "program", Some(failed)), saved("c", "render", None)].map(|record| last_run(&record));

    assert_eq!(lines, [Some("never run".to_owned()), Some("last run failed: the saved program \"x\" threw: no page · 1 run".to_owned()), None]);
}
