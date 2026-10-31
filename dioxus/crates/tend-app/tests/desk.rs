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
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::desk::{Change, Desk, DeskFiles, DeskProps, Desking, Entry, TreeRow, list, open, watch_reveals};
use tend_view::{BoardPath, Data, SessionId};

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
        (Answers { folders, files, reveals: RefCell::new(Some(rx)) }, tx)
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
