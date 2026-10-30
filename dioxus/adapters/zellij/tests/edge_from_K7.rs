//! K7's edge into P5 (zellij), from D11 (sessions): a session's pane is opened, kept by its id in the
//! session's record, and closed when the session ends, possibly by a daemon started after the one
//! that opened it. What a pane's program is given in its environment (a credential's name among
//! it) never shows in an argument list and never outlives the pane.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::path::{Path, PathBuf};

use tend_terminal::{Command, PaneFault, PaneId, PaneSpec, Terminal};
use tend_world::{Bytes, Exit, FakeWorld, Files, Output, Script};

const SECRET: &str = "edge-secret-tag-7";

fn world() -> FakeWorld {
    let w = FakeWorld::new();
    w.env.set("PATH", "/usr/local/bin:/usr/bin:/bin");
    w.env.set("HOME", "/home/person");
    w
}

fn spec() -> PaneSpec {
    PaneSpec { name: "s-edge".to_owned(), command: Command::new("/usr/bin/agent", "/work/tree").args(["--resume", "abc"]).env("LITELLM_KEY_TAG", SECRET) }
}

fn ok(stdout: &str) -> Output {
    Output { exit: Exit::Code(0), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::new() }
}

/// The program the adapter runs as zellij, found by letting it try once on a world with nothing
/// scripted.
async fn zellij_program() -> PathBuf {
    let w = world();
    let t = tend_zellij::terminal(w.world.clone());
    let _ = t.open(spec()).await;
    w.processes.ran().first().map(|cmd| cmd.program.clone()).expect("opening a pane runs zellij")
}

async fn scripted(answer: Output) -> FakeWorld {
    let program = zellij_program().await;
    let w = world();
    w.processes.script(program, Script::Ends(answer));
    w
}

/// Every file under `dir` whose bytes hold `text`.
fn holding<'a>(files: &'a dyn Files, dir: &'a Path, text: &'a str) -> futures::future::BoxFuture<'a, Vec<PathBuf>> {
    Box::pin(async move {
        let mut found = Vec::new();
        for entry in files.list(dir).await.unwrap_or_default() {
            match files.read(&entry).await {
                Ok(bytes) if String::from_utf8_lossy(&bytes).contains(text) => found.push(entry),
                Ok(_) => {}
                Err(_) => found.extend(holding(files, &entry, text).await),
            }
        }
        found
    })
}

#[tokio::test]
async fn a_panes_environment_never_shows_in_an_argument_list() {
    let w = scripted(ok("")).await;
    let t = tend_zellij::terminal(w.world.clone());

    t.open(spec()).await.unwrap();

    for cmd in w.processes.ran() {
        assert!(!cmd.args.iter().any(|arg| arg.contains(SECRET)), "the pane's environment was in an argument list: {:?}", cmd.args);
    }
}

#[tokio::test]
async fn two_panes_get_two_ids_and_an_id_kept_as_text_reads_back_as_the_same_pane() {
    let w = scripted(ok("")).await;
    let t = tend_zellij::terminal(w.world.clone());

    let first = t.open(spec()).await.unwrap();
    let second = t.open(spec()).await.unwrap();

    assert_ne!(first, second);
    assert_eq!(PaneId::parse(first.as_str()).unwrap(), first);
}

#[tokio::test]
async fn a_pane_opened_before_a_restart_is_closed_by_the_next_daemon_and_leaves_no_secret_behind() {
    let w = scripted(ok("")).await;
    let pane = tend_zellij::terminal(w.world.clone()).open(spec()).await.unwrap();
    let ran_before_close = w.processes.ran().len();
    assert!(!holding(w.files.as_ref(), Path::new("/"), SECRET).await.is_empty(), "an open pane's program must be given its environment somewhere");

    let restarted = tend_zellij::terminal(w.world.clone());
    restarted.close(&pane).await.unwrap();

    let after_close = &w.processes.ran()[ran_before_close..];
    assert!(after_close.iter().any(|cmd| cmd.args.iter().any(|arg| arg == pane.as_str())), "closing never named the pane to zellij: {after_close:?}");
    let left = holding(w.files.as_ref(), Path::new("/"), SECRET).await;
    assert!(left.is_empty(), "a closed pane left its environment behind in {left:?}");
}

#[tokio::test]
async fn a_pane_zellij_will_not_open_is_unavailable_in_zellijs_words_and_leaves_no_secret_behind() {
    let w = scripted(Output { exit: Exit::Code(1), stdout: Bytes::new(), stderr: Bytes::from("edge: no session for you") }).await;
    let t = tend_zellij::terminal(w.world.clone());

    let opened = t.open(spec()).await;

    assert!(matches!(&opened, Err(PaneFault::Unavailable(words)) if words.contains("no session for you")), "{opened:?}");
    let left = holding(w.files.as_ref(), Path::new("/"), SECRET).await;
    assert!(left.is_empty(), "a pane that never opened left its environment behind in {left:?}");
}

#[tokio::test]
async fn a_closed_pane_is_gone_and_closing_it_again_still_resolves() {
    let w = scripted(ok("")).await;
    let t = tend_zellij::terminal(w.world.clone());
    let pane = t.open(spec()).await.unwrap();

    t.close(&pane).await.unwrap();
    t.close(&pane).await.unwrap();

    assert!(matches!(t.attach(&pane).await, Err(PaneFault::Gone(_))));
}

// Added after reading P5: what D11 shows the person when a session's pane cannot open.

#[tokio::test]
async fn a_pane_zellij_cannot_start_for_is_unavailable_naming_why() {
    let w = world();
    let t = tend_zellij::terminal(w.world.clone());

    let opened = t.open(spec()).await;

    let Err(PaneFault::Unavailable(words)) = opened else { panic!("{opened:?}") };
    let why = words.rsplit_once(':').map_or(words.as_str(), |(_, why)| why);
    assert!(!why.trim().is_empty(), "the fault names no reason: {words:?}");
}

// Round two, from D11's card: `end` closes a session's pane through C6's `Terminal`, and keeps
// holding it while the host cannot be reached (CS-08).

async fn opened() -> PaneId {
    let w = scripted(ok("")).await;
    tend_zellij::terminal(w.world.clone()).open(spec()).await.unwrap()
}

#[tokio::test]
async fn a_pane_closed_while_zellij_cannot_start_is_unavailable_so_the_session_keeps_holding_it() {
    let pane = opened().await;
    let restarted = world();

    let closed = tend_zellij::terminal(restarted.world.clone()).close(&pane).await;

    assert!(matches!(&closed, Err(PaneFault::Unavailable(_))), "a close that never reached zellij must not read as gone: {closed:?}");
}

#[tokio::test]
async fn a_pane_zellij_still_lists_after_its_close_is_unavailable() {
    let pane = opened().await;
    let restarted = scripted(ok(&format!("{}\n", pane.as_str()))).await;

    let closed = tend_zellij::terminal(restarted.world.clone()).close(&pane).await;

    assert!(matches!(&closed, Err(PaneFault::Unavailable(_))), "a pane still running after its close must stay held: {closed:?}");
}

#[tokio::test]
async fn a_pane_already_gone_closes_after_a_restart() {
    let pane = opened().await;
    let restarted = scripted(ok("")).await;

    let closed = tend_zellij::terminal(restarted.world.clone()).close(&pane).await;

    assert_eq!(closed, Ok(()));
}
