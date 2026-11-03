#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D29 on D11 over files in a temporary folder, the rest of the world fake: a session's worktree
//! is a folder the test makes and hands D11 as the session's holding, as D15's checkout would.

use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use tempfile::TempDir;
use tend_files::{Desk, Entry, RelPath};
use tend_models::{Catalog, Catalogs, Models, Setup};
use tend_programs::{Credential, FakeTurnEvents, ProgramName};
use tend_repo::{Branch, FakeRepo, Remote};
use tend_sdk::SessionRef;
use tend_sessions::{EndReason, GivenFile, Holding, Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_terminal::FakeTerminal;
use tend_wire::next::{Answer, GardenId, Hand, RefusalKind, ScarfId, SessionId};
use tend_worktrees::{Root, Worktree, Worktrees};
use tend_world::{BoxFuture, Bytes, FakeWorld, MachineId, World};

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
        let dir = tempfile::Builder::new().prefix("tend-desk-").tempdir().unwrap();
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

    fn path(&self, name: &str) -> PathBuf {
        self.dir.path().join(name)
    }

    /// A live session with no worktree.
    async fn bare(&self) -> SessionId {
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
        self.sessions.spawn(spec).await.unwrap()
    }

    /// A live session whose worktree holds `files` (each a path on the desk and its text).
    async fn session(&self, files: &[(&str, &str)]) -> (SessionId, PathBuf) {
        let id = self.bare().await;
        let at = self.path("worktrees").join(id.as_str());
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

    /// Ends `id` with its worktree left where it is, as a session whose worktree is kept.
    async fn end(&self, id: &SessionId) {
        self.sessions.end(id, EndReason::Reported("done".to_owned())).await;
    }

    fn given(&self, id: &SessionId) -> Vec<GivenFile> {
        let view = self.sessions.get(&SessionRef::from(id)).unwrap();
        view.holdings
            .into_iter()
            .filter_map(|holding| match holding {
                Holding::File(given) => Some(given),
                _ => None,
            })
            .collect()
    }
}

fn rel(text: &str) -> RelPath {
    RelPath::parse(text).unwrap()
}

fn entry(name: &str, folder: bool) -> Entry {
    Entry { name: name.to_owned(), folder }
}

fn kind<T: std::fmt::Debug>(answer: &Result<T, tend_wire::next::Refusal>) -> Option<RefusalKind> {
    answer.as_ref().err().map(|refusal| refusal.kind.clone())
}

#[tokio::test]
async fn the_tree_lists_a_desk_folder_folders_first_then_by_name_and_hides_git() {
    let bench = Bench::new().await;
    let (id, at) = bench.session(&[("notes.md", "n"), ("src/app.rs", "fn main() {}"), ("Cargo.toml", "[package]"), ("docs/a.md", "a")]).await;
    std::fs::write(at.join(".git"), "gitdir: /elsewhere\n").unwrap();

    let root = bench.desk.tree(&id, &rel("")).await;
    let src = bench.desk.tree(&id, &rel("src")).await;

    assert_eq!(root, Ok(vec![entry("docs", true), entry("src", true), entry("Cargo.toml", false), entry("notes.md", false)]));
    assert_eq!(src, Ok(vec![entry("app.rs", false)]));
}

#[tokio::test]
async fn a_path_that_is_absolute_or_climbs_out_is_refused_before_it_reaches_the_desk() {
    for text in ["/etc/passwd", "../secret", "src/../../secret"] {
        let parsed = RelPath::parse(text);

        assert_eq!(kind(&parsed), Some(RefusalKind::Invalid), "{text}");
        assert!(parsed.unwrap_err().why.contains(text));
    }
    assert_eq!(rel("./src//app.rs").as_str(), "src/app.rs");
}

#[tokio::test]
async fn a_link_leading_out_of_the_desk_is_refused_naming_it_and_nothing_outside_is_read_listed_or_shown() {
    let bench = Bench::new().await;
    let (id, at) = bench.session(&[("notes.md", "n")]).await;
    let outside = bench.path("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::fs::write(outside.join("secret"), "the person's key").unwrap();
    std::os::unix::fs::symlink(&outside, at.join("out")).unwrap();
    std::os::unix::fs::symlink(outside.join("secret"), at.join("key")).unwrap();
    let reveals = bench.desk.reveals(&id);

    let listed = bench.desk.tree(&id, &rel("out")).await;
    let read = bench.desk.read(&id, &rel("out/secret")).await;
    let linked = bench.desk.read(&id, &rel("key")).await;
    let shown = bench.desk.reveal(&id, &rel("key")).await;

    for (answer, path) in [(kind(&listed), "out"), (kind(&read), "out/secret"), (kind(&linked), "key")] {
        assert_eq!(answer, Some(RefusalKind::Denied), "{path}");
    }
    assert!(read.unwrap_err().why.contains("out/secret"));
    assert!(matches!(&shown, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied && refusal.why.contains("key")), "{shown:?}");
    assert_eq!(*reveals.borrow(), None, "a file outside the desk was shown");
}

#[tokio::test]
async fn a_file_on_the_desk_reads_back_as_its_text_and_one_that_is_not_text_is_refused() {
    let bench = Bench::new().await;
    let (id, at) = bench.session(&[("src/app.rs", "fn main() {}\n")]).await;
    std::fs::write(at.join("logo.png"), [0x89, b'P', b'N', b'G', 0, 0, 1]).unwrap();

    let text = bench.desk.read(&id, &rel("src/app.rs")).await;
    let binary = bench.desk.read(&id, &rel("logo.png")).await;
    let folder = bench.desk.read(&id, &rel("src")).await;
    let missing = bench.desk.read(&id, &rel("gone.md")).await;

    assert_eq!(text, Ok("fn main() {}\n".to_owned()));
    assert_eq!(kind(&binary), Some(RefusalKind::Invalid));
    assert_eq!(kind(&folder), Some(RefusalKind::Invalid));
    assert_eq!(kind(&missing), Some(RefusalKind::Gone));
}

#[tokio::test]
async fn a_write_lands_on_the_desk_and_one_through_a_link_leading_out_is_refused_writing_nothing_outside() {
    let bench = Bench::new().await;
    let (id, at) = bench.session(&[("notes.md", "old")]).await;
    let outside = bench.path("outside");
    std::fs::create_dir_all(&outside).unwrap();
    std::os::unix::fs::symlink(&outside, at.join("out")).unwrap();
    std::os::unix::fs::symlink(outside.join("planted"), at.join("dangling")).unwrap();

    let written = bench.desk.write(&id, &rel("notes.md"), Bytes::from("new")).await;
    let made = bench.desk.write(&id, &rel("drafts/plan.md"), Bytes::from("plan")).await;
    let through = bench.desk.write(&id, &rel("out/planted"), Bytes::from("x")).await;
    let dangling = bench.desk.write(&id, &rel("dangling"), Bytes::from("x")).await;
    let desk = bench.desk.write(&id, &rel(""), Bytes::from("x")).await;

    assert_eq!((written, made), (Ok(()), Ok(())));
    assert_eq!(bench.desk.read(&id, &rel("notes.md")).await, Ok("new".to_owned()));
    assert_eq!(std::fs::read_to_string(at.join("drafts/plan.md")).unwrap(), "plan");
    assert_eq!((kind(&through), kind(&dangling), kind(&desk)), (Some(RefusalKind::Denied), Some(RefusalKind::Denied), Some(RefusalKind::Invalid)));
    assert!(through.unwrap_err().why.contains("out/planted"));
    assert_eq!(std::fs::read_dir(&outside).unwrap().count(), 0, "something was written outside the desk");
}

#[tokio::test]
async fn a_reveal_is_the_latest_file_on_its_sessions_desk_until_it_ends_and_a_file_the_desk_lacks_is_refused_showing_nothing() {
    let bench = Bench::new().await;
    let (id, _) = bench.session(&[("src/app.rs", "fn main() {}"), ("notes.md", "n")]).await;
    let (other, _) = bench.session(&[("src/app.rs", "b")]).await;
    let reveals = bench.desk.reveals(&id);

    let shown = bench.desk.reveal(&id, &rel("src/app.rs")).await;
    let missing = bench.desk.reveal(&id, &rel("gone.md")).await;
    let after_missing = reveals.borrow().clone();
    bench.desk.reveal(&id, &rel("notes.md")).await;
    let latest = reveals.borrow().clone();
    bench.end(&id).await;

    assert!(matches!(shown, Answer::Done(_)), "{shown:?}");
    assert!(matches!(&missing, Answer::Refused(refusal) if refusal.kind == RefusalKind::Gone && refusal.why.contains("gone.md")), "{missing:?}");
    assert_eq!(after_missing, Some(rel("src/app.rs")), "a file the desk lacks was shown");
    assert_eq!(latest, Some(rel("notes.md")));
    assert_eq!(*bench.desk.reveals(&other).borrow(), None, "another session's desk shows the reveal");
    assert_eq!(*bench.desk.reveals(&id).borrow(), None, "an ended session's reveal is still kept");
}

#[tokio::test]
async fn a_given_file_is_copied_held_in_the_sessions_record_and_freed_when_it_ends() {
    let bench = Bench::new().await;
    let (id, _) = bench.session(&[]).await;
    let made = bench.path("out/sheet.csv");
    std::fs::create_dir_all(made.parent().unwrap()).unwrap();
    std::fs::write(&made, "hours,9\n").unwrap();

    let given = bench.desk.give(&id, &made).await;

    let held = bench.given(&id);
    assert_eq!(held.iter().map(|g| (g.name.as_str(), g.bytes)).collect::<Vec<_>>(), vec![("sheet.csv", 8)]);
    assert_eq!(given.as_ref(), Ok(&held[0]), "the answer is not the copy its record holds");
    assert!(held[0].path.starts_with(bench.path("given")), "{:?}", held[0].path);
    std::fs::write(&made, "changed after it was given").unwrap();
    assert_eq!(std::fs::read_to_string(&held[0].path).unwrap(), "hours,9\n");

    bench.end(&id).await;

    assert!(!held[0].path.exists(), "the given copy outlived its session");
    assert!(made.exists(), "ending the session removed the agent's own file");
}

#[tokio::test]
async fn only_a_live_session_gives_a_file_and_never_a_folder_or_a_relative_path() {
    let bench = Bench::new().await;
    let (live, at) = bench.session(&[("notes.md", "n")]).await;
    let (ended, _) = bench.session(&[]).await;
    let made = bench.path("sheet.csv");
    std::fs::write(&made, "hours,9\n").unwrap();
    bench.end(&ended).await;

    let answers = [
        bench.desk.give(&live, &at).await,
        bench.desk.give(&live, Path::new("notes.md")).await,
        bench.desk.give(&live, &bench.path("missing.csv")).await,
        bench.desk.give(&ended, &made).await,
    ];

    let kinds: Vec<Option<RefusalKind>> = answers.iter().map(|answer| answer.as_ref().err().map(|refusal| refusal.kind.clone())).collect();
    assert_eq!(kinds, vec![Some(RefusalKind::Invalid), Some(RefusalKind::Invalid), Some(RefusalKind::Invalid), Some(RefusalKind::Gone)]);
    assert_eq!(bench.given(&live), Vec::new());
    assert!(!bench.path("given").exists() || std::fs::read_dir(bench.path("given")).unwrap().count() == 0, "a refused file was staged");
}

#[tokio::test]
async fn a_desk_no_live_session_holds_is_refused_unknown_with_the_closest_ended_gone_and_one_with_no_worktree_invalid() {
    let bench = Bench::new().await;
    let (live, _) = bench.session(&[]).await;
    let (ended, _) = bench.session(&[]).await;
    let bare = bench.bare().await;
    bench.end(&ended).await;
    let unknown = SessionId::parse(format!("{}x", live.as_str())).unwrap();

    let answers = [bench.desk.tree(&unknown, &rel("")).await, bench.desk.tree(&ended, &rel("")).await, bench.desk.tree(&bare, &rel("")).await];

    assert!(
        matches!(&answers[0], Err(refusal) if matches!(&refusal.kind, RefusalKind::Unknown { closest } if closest.contains(&live.to_string()))),
        "{:?}",
        answers[0]
    );
    assert_eq!(kind(&answers[1]), Some(RefusalKind::Gone));
    assert_eq!(kind(&answers[2]), Some(RefusalKind::Invalid));
}

#[tokio::test]
async fn the_tree_tells_a_folder_it_cannot_list_from_a_file_and_follows_a_link_to_a_folder_on_the_desk() {
    let bench = Bench::new().await;
    let (id, at) = bench.session(&[("docs/a.md", "a"), ("notes.md", "n")]).await;
    std::fs::create_dir(at.join("locked")).unwrap();
    std::fs::set_permissions(at.join("locked"), std::fs::Permissions::from_mode(0o000)).unwrap();
    std::os::unix::fs::symlink(at.join("docs"), at.join("manual")).unwrap();
    std::os::unix::fs::symlink(at.join("notes.md"), at.join("readme")).unwrap();
    std::os::unix::fs::symlink(at.join("gone"), at.join("dangling")).unwrap();

    let root = bench.desk.tree(&id, &rel("")).await;
    std::fs::set_permissions(at.join("locked"), std::fs::Permissions::from_mode(0o755)).unwrap();

    let folders = vec![entry("docs", true), entry("locked", true), entry("manual", true)];
    let files = vec![entry("dangling", false), entry("notes.md", false), entry("readme", false)];
    assert_eq!(root, Ok([folders, files].concat()));
}

#[tokio::test]
async fn a_socket_on_the_desk_is_never_read_as_a_file() {
    let bench = Bench::new().await;
    let (id, at) = bench.session(&[]).await;
    let _listening = std::os::unix::net::UnixListener::bind(at.join("s")).unwrap();

    let read = bench.desk.read(&id, &rel("s")).await;

    assert_eq!(kind(&read), Some(RefusalKind::Invalid));
    assert!(read.unwrap_err().why.contains("is no file"), "a socket was opened as a file");
}

#[tokio::test]
async fn a_folder_tend_cannot_list_is_still_refused_as_a_folder_when_given() {
    let bench = Bench::new().await;
    let (id, _) = bench.session(&[]).await;
    let locked = bench.path("locked");
    std::fs::create_dir(&locked).unwrap();
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o000)).unwrap();

    let given = bench.desk.give(&id, &locked).await;
    std::fs::set_permissions(&locked, std::fs::Permissions::from_mode(0o755)).unwrap();

    assert!(matches!(&given, Err(refusal) if refusal.kind == RefusalKind::Invalid && refusal.why.contains("zip it first")), "{given:?}");
}
