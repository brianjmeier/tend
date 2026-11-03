#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D29 -> A13: what the desk region needs of a session's desk. A13 lists one folder at a time,
//! joins each entry's name onto its folder with `/` to get the path it lists or opens next, opens
//! one file as text, and raises "Shown to you: <path>" for a reveal until the person opens that
//! same path. These run D29 on D11 over files in a temporary folder, the rest of the world fake.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use futures::FutureExt;
use tempfile::TempDir;
use tend_files::{Desk, RelPath};
use tend_models::{Catalog, Catalogs, Models, Setup};
use tend_programs::{Credential, FakeTurnEvents, ProgramName};
use tend_repo::{Branch, FakeRepo, Remote};
use tend_sessions::{Holding, Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_terminal::FakeTerminal;
use tend_wire::next::{Answer, GardenId, Hand, RefusalKind, ScarfId, SessionId};
use tend_worktrees::{Root, Worktree, Worktrees};
use tend_world::{BoxFuture, FakeWorld, MachineId, World};

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

struct Bench {
    dir: TempDir,
    sessions: Arc<Sessions>,
    desk: Desk,
}

impl Bench {
    async fn new() -> Bench {
        let dir = tempfile::Builder::new().prefix("tend-desk-edge-").tempdir().unwrap();
        let fake = FakeWorld::new();
        let world = World { files: World::real().files, ..fake.world.clone() };
        let (writer, _) = Writer::open(&dir.path().join("state"), &world).await.unwrap();
        let setup = Setup { credentials: Vec::new(), ladders: Vec::new(), fences: BTreeMap::new() };
        let models = Arc::new(Models::open(world.clone(), dir.path().join("models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        let worktrees = Arc::new(Worktrees::new(Arc::new(FakeRepo::default()), Root::parse(&dir.path().join("worktrees")).unwrap()));
        let sessions = Arc::new(Sessions::new(Parts {
            world: world.clone(),
            writer: Arc::new(writer),
            machine: MachineId::parse("mac").unwrap(),
            worktrees,
            models,
            terminal: Arc::new(FakeTerminal::default()),
            turns: Arc::new(FakeTurnEvents::default()),
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }));
        let desk = Desk::new(sessions.clone(), world, dir.path().join("given"));
        Bench { dir, sessions, desk }
    }

    /// A live session whose worktree holds `files` (each a path on the desk and its text).
    async fn session(&self, files: &[(&str, &str)]) -> (SessionId, PathBuf) {
        let spec = SpawnSpec {
            scarf: ScarfId::parse("coder").unwrap(),
            garden: GardenId::parse("home").unwrap(),
            by: Hand::Tend,
            program: Some(ProgramName::parse("claude-code").unwrap()),
            credential: Some(Credential::Own),
            model: None,
            brief: None,
            skills: Vec::new(),
        };
        let id = self.sessions.spawn(spec).await.unwrap();
        let at = self.dir.path().join("worktrees").join(id.as_str());
        std::fs::create_dir_all(&at).unwrap();
        for (path, text) in files {
            let file = at.join(path);
            std::fs::create_dir_all(file.parent().unwrap()).unwrap();
            std::fs::write(file, text).unwrap();
        }
        let wt = Worktree {
            owner: id.clone(),
            remote: Remote::parse("ssh://git.example/hours.git").unwrap(),
            branch: Branch::parse("feature").unwrap(),
            path: at.clone(),
        };
        self.sessions.hold(&id, Holding::Worktree(wt)).await.unwrap();
        (id, at)
    }
}

fn rel(text: &str) -> RelPath {
    RelPath::parse(text).unwrap()
}

/// A13's `joined`: the path of `name` in `folder`.
fn joined(folder: &str, name: &str) -> String {
    if folder.is_empty() { name.to_owned() } else { format!("{folder}/{name}") }
}

#[tokio::test]
async fn each_entry_joined_onto_its_folder_is_a_path_the_desk_lists_or_opens() {
    let bench = Bench::new().await;
    let (id, _) = bench.session(&[("src/ui/app.rs", "fn main() {}\n"), ("README.md", "# hours\n")]).await;

    let mut opened = BTreeMap::new();
    let mut folders = vec![String::new()];
    while let Some(folder) = folders.pop() {
        for entry in bench.desk.tree(&id, &rel(&folder)).await.unwrap() {
            assert!(!entry.name.contains('/'), "an entry's name is a path: {entry:?}");
            let path = joined(&folder, &entry.name);
            match entry.folder {
                true => folders.push(path),
                false => _ = opened.insert(path.clone(), bench.desk.read(&id, &rel(&path)).await.unwrap()),
            }
        }
    }

    let expected: BTreeMap<String, String> =
        [("README.md", "# hours\n"), ("src/ui/app.rs", "fn main() {}\n")].into_iter().map(|(path, text)| (path.to_owned(), text.to_owned())).collect();
    assert_eq!(opened, expected);
}

#[tokio::test]
async fn a_reveal_names_the_session_and_the_same_path_the_tree_opens_so_opening_it_clears_the_chip() {
    let bench = Bench::new().await;
    let (id, _) = bench.session(&[("src/app.rs", "a")]).await;
    let (other, _) = bench.session(&[("src/app.rs", "b")]).await;
    let reveals = bench.desk.reveals(&id);

    let shown = bench.desk.reveal(&id, &rel("./src//app.rs")).await;

    assert!(matches!(shown, Answer::Done(_)), "{shown:?}");
    assert_eq!(*bench.desk.reveals(&other).borrow(), None, "the chip would rise on {other}'s desk too");
    assert_eq!(reveals.borrow().as_ref().map(RelPath::as_str), Some(joined("src", "app.rs").as_str()));
}

#[tokio::test]
async fn revealing_a_folder_or_the_desk_itself_is_refused_and_raises_no_chip() {
    let bench = Bench::new().await;
    let (id, _) = bench.session(&[("src/app.rs", "a")]).await;
    let reveals = bench.desk.reveals(&id);

    for path in ["src", ""] {
        let shown = bench.desk.reveal(&id, &rel(path)).await;

        assert!(matches!(&shown, Answer::Refused(refusal) if refusal.kind == RefusalKind::Invalid), "{path:?}: {shown:?}");
    }
    assert_eq!(*reveals.borrow(), None, "A13 would open a folder as the one open file");
}

#[tokio::test]
async fn a_desk_opened_after_its_agent_revealed_a_file_still_shows_that_reveal() {
    let bench = Bench::new().await;
    let (id, _) = bench.session(&[("src/app.rs", "a")]).await;

    let shown = bench.desk.reveal(&id, &rel("src/app.rs")).await;
    let opened_later = bench.desk.reveals(&id);

    assert!(matches!(shown, Answer::Done(_)), "{shown:?}");
    assert_eq!(*opened_later.borrow(), Some(rel("src/app.rs")), "a person who opens the agent's board after the reveal never sees the chip");
}

#[tokio::test]
async fn a_file_the_desk_no_longer_holds_is_refused_gone_naming_it() {
    let bench = Bench::new().await;
    let (id, at) = bench.session(&[("notes.md", "n")]).await;
    std::fs::remove_file(at.join("notes.md")).unwrap();

    let read = bench.desk.read(&id, &rel("notes.md")).await;

    assert!(matches!(&read, Err(refusal) if refusal.kind == RefusalKind::Gone && refusal.why.contains("notes.md")), "{read:?}");
}
