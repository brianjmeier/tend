//! The one contract every adapter of each port passes, the fake and the real one alike. Each suite
//! panics with what broke, so a failing adapter's test says which promise it did not keep.
// A contract suite's job is to fail loudly; unwrapping is how it reports.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeSet;
use std::ffi::OsString;
use std::io;
use std::path::Path;
use std::time::Duration;

use futures::{AsyncReadExt, AsyncWriteExt, FutureExt};

use crate::{
    Bytes, Clock, Command, Env, Exit, FileKind, Files, GroupId, Http, HttpFault, HttpRequest, Ids, LockFault, Method, Processes, Random, SpawnFault, Timers,
};

const STEP: Duration = Duration::from_millis(20);
/// How much earlier the boot of an id kept from another boot is: far past any adapter's jitter.
const A_DAY_S: i64 = 24 * 60 * 60;

/// Time: the clock never runs backwards, a sleep until now resolves at once, a later one only once
/// that much time has passed. `pass` lets the given amount of time pass.
pub async fn time(clock: &dyn Clock, timers: &dyn Timers, pass: impl AsyncFn(Duration)) {
    let (start, wall) = (clock.now(), clock.wall());
    assert!(timers.sleep_until(start).now_or_never().is_some(), "a sleep until now did not resolve at once");
    let mut later = timers.sleep_until(start + STEP);
    assert!((&mut later).now_or_never().is_none(), "a sleep resolved before its moment");
    pass(STEP).await;
    later.await;
    assert!(clock.now().since(start) >= STEP, "the clock did not move with the time that passed");
    assert!(clock.wall() >= wall, "the wall clock ran backwards");
}

/// Ids: every one minted is new.
pub fn ids(ids: &dyn Ids) {
    let minted: BTreeSet<_> = (0..100).map(|_| ids.mint()).collect();
    assert_eq!(minted.len(), 100, "an id was minted twice");
}

/// An odd length, so a fill that writes only whole words leaves the last byte of a draw unwritten.
const DRAW: usize = 33;

/// Random bytes: a draw fills every byte it is given, and no two draws are alike.
pub fn random(random: &dyn Random) {
    let draws: Vec<[u8; DRAW]> = (0..16)
        .map(|_| {
            let mut draw = [0; DRAW];
            random.fill(&mut draw);
            draw
        })
        .collect();
    assert_eq!(draws.iter().collect::<BTreeSet<_>>().len(), draws.len(), "a draw came out twice");
    assert!((0..DRAW).all(|at| draws.iter().any(|draw| draw[at] != 0)), "a draw left a byte it was given unwritten");
}

/// The environment, given a variable set in it with its value and one not set: each reads back as
/// it is, alone and in the whole environment.
pub fn env(env: &dyn Env, (name, value): (&str, &str), unset: &str) {
    assert_eq!(env.var(name).as_deref(), Some(value), "a variable read back otherwise than it is set");
    assert_eq!(env.var(unset), None, "a variable that is not set read back as set");
    let whole = env.vars();
    assert_eq!(whole.get(name).map(String::as_str), Some(value), "the whole environment lacks a variable that is set");
    assert!(!whole.contains_key(unset), "the whole environment holds a variable that is not set");
}

/// Processes, given the programs this suite runs: `echo` prints its arguments, `env` prints its
/// environment, `sleep` runs until killed, `cat` prints what it reads until its input closes, and
/// `missing` does not exist.
pub struct Programs<'a> {
    pub echo: &'a Path,
    pub env: &'a Path,
    pub sleep: &'a Path,
    pub cat: &'a Path,
    pub missing: &'a Path,
}

pub async fn processes(p: &dyn Processes, cwd: &Path, programs: Programs<'_>) {
    let echoed = p.run(Command::new(programs.echo, cwd).args(["hello"])).await;
    assert!(echoed.succeeded(), "echo did not succeed: {echoed:?}");
    assert_eq!(echoed.stdout, Bytes::from_static(b"hello\n"));

    let env = p.run(Command::new(programs.env, cwd).env("TEND_ONLY", "this")).await;
    assert_eq!(env.stdout, Bytes::from_static(b"TEND_ONLY=this\n"), "the child saw an environment it was not given");

    let missing = p.run(Command::new(programs.missing, cwd)).await;
    assert!(matches!(missing.exit, Exit::NotStarted(_)), "a missing program ran: {missing:?}");
    assert!(matches!(p.group(Command::new(programs.missing, cwd)).await, Err(SpawnFault::NotFound(_))));

    let group = p.group(Command::new(programs.sleep, cwd).args(["30"])).await.expect("sleep did not start");
    assert!(matches!(group.kill().await, Exit::Signal(9)), "a killed group did not end by its signal");

    let mut known = p.group(Command::new(programs.sleep, cwd).args(["30"])).await.expect("sleep did not start");
    let id = known.id();
    assert_eq!(GroupId::parse(&id.to_string()), Ok(id), "a group id did not read back from the text it is stored as");
    assert!(!p.kill(&GroupId { boot: id.boot - A_DAY_S, ..id }), "an id from another boot was there to kill");
    assert!(p.kill(&id), "a running group was not there to kill by its id, or an id from another boot signalled it");
    assert!(matches!(known.wait().await, Exit::Signal(9)), "a group killed by its id did not end by its signal");
    assert!(!p.kill(&known.id()), "a group that had ended was there to kill again");

    let mut cat = p.pipe(Command::new(programs.cat, cwd)).await.expect("cat did not start with pipes");
    cat.input.write_all(b"hello\n").await.expect("cat took no input");
    cat.input.close().await.expect("cat's input did not close");
    let mut said = Vec::new();
    cat.output.read_to_end(&mut said).await.expect("cat's output could not be read");
    assert_eq!(said, b"hello\n", "a piped program did not print what it was sent, or not to the reader");
    assert_eq!(cat.group.wait().await, Exit::Code(0), "a piped program whose input closed did not end");
    assert!(matches!(p.pipe(Command::new(programs.missing, cwd)).await, Err(SpawnFault::NotFound(_))), "a missing program started with pipes");
}

/// Files, inside `root` (an empty folder the suite may fill).
pub async fn files(files: &dyn Files, root: &Path) {
    let note = root.join("a/b/note.txt");
    files.write_atomic(&note, Bytes::from_static(b"one")).await.expect("write into missing folders");
    files.write_atomic(&note, Bytes::from_static(b"two")).await.expect("overwrite");
    assert_eq!(files.read(&note).await.unwrap(), Bytes::from_static(b"two"));
    files.write_atomic(&root.join("a/c.txt"), Bytes::from_static(b"c")).await.unwrap();
    assert_eq!(files.list(&root.join("a")).await.unwrap(), vec![root.join("a/b"), root.join("a/c.txt")]);

    files.rename(&root.join("a/b"), &root.join("a/moved")).await.expect("rename a folder");
    assert_eq!(files.read(&root.join("a/moved/note.txt")).await.unwrap(), Bytes::from_static(b"two"));
    assert_eq!(files.read(&note).await.unwrap_err().kind(), io::ErrorKind::NotFound);
    assert_eq!(files.rename(&root.join("nothing"), &root.join("x")).await.unwrap_err().kind(), io::ErrorKind::NotFound);

    files.remove(&root.join("a/c.txt")).await.expect("remove a file");
    files.remove(&root.join("a")).await.expect("remove a folder and its contents");
    files.remove(&root.join("a")).await.expect("removing what is gone is not an error");
    assert_eq!(files.list(&root.join("a")).await.unwrap_err().kind(), io::ErrorKind::NotFound);

    let secret = root.join("own/secret");
    files.write_private(&secret, Bytes::from_static(b"one")).await.expect("write privately into a missing folder");
    files.write_private(&secret, Bytes::from_static(b"two")).await.expect("overwrite privately");
    assert_eq!(files.read(&secret).await.unwrap(), Bytes::from_static(b"two"));
    assert_eq!(files.list(&root.join("own")).await.unwrap(), vec![secret.clone()], "a private write left its draft behind");

    let program = root.join("bin/run");
    files.write_program(&program, Bytes::from_static(b"#!/bin/sh\n")).await.expect("write a program into a missing folder");
    assert_eq!(files.read(&program).await.unwrap(), Bytes::from_static(b"#!/bin/sh\n"));
    assert!(files.is_program(&program).await.unwrap(), "a written program is not one the system may run");
    assert!(!files.is_program(&secret).await.unwrap(), "a plain file read as a program");
    files.rename(&root.join("bin"), &root.join("moved")).await.expect("rename a folder holding a program");
    assert!(files.is_program(&root.join("moved/run")).await.unwrap(), "a program moved with its folder stopped being one");
    files.write_atomic(&root.join("moved/run"), Bytes::from_static(b"plain")).await.unwrap();
    assert!(!files.is_program(&root.join("moved/run")).await.unwrap(), "a plain write over a program left it one");
    assert_eq!(files.is_program(&root.join("bin/run")).await.map_err(|e| e.kind()), Err(io::ErrorKind::NotFound), "a missing file read as a program or not");

    let empty = root.join("made/empty");
    files.create_dir_all(&empty).await.expect("make a folder and the missing folders above it");
    files.create_dir_all(&empty).await.expect("making a folder already there is not an error");
    assert!(files.list(&empty).await.unwrap().is_empty(), "a made folder was not empty");
    assert!(files.create_dir_all(&secret).await.is_err(), "a folder was made where a file is");
    assert!(files.write_atomic(&empty, Bytes::from_static(b"over")).await.is_err(), "a file was written over a folder");

    // The second holder's name is shorter than the first's, so one written over the last without
    // clearing it shows.
    let held = root.join("held/writer.lock");
    let first = files.lock(&held, "the first").await.expect("lock a file in a missing folder");
    assert_eq!(held_by(files, &held).await, "the first");
    assert_eq!(files.read(&held).await.unwrap(), Bytes::from_static(b"the first"), "a lock's file did not name its holder");
    let _other = files.lock(&root.join("held/other.lock"), "two").await.expect("a lock on another file was refused");
    drop(first);
    let _second = files.lock(&held, "two").await.expect("a dropped lock still held its file");
    assert_eq!(held_by(files, &held).await, "two");

    let (kept, link) = (root.join("kept"), root.join("link"));
    files.write_atomic(&kept.join("note.txt"), Bytes::from_static(b"kept")).await.unwrap();
    files.symlink(Path::new("kept"), &link).await.expect("make a symlink");
    assert!(files.is_symlink(&link).await.unwrap(), "a symlink did not read as one");
    for taken in [&link, &kept.join("note.txt")] {
        let made = files.symlink(Path::new("kept"), taken).await.map_err(|e| e.kind());
        assert_eq!(made, Err(io::ErrorKind::AlreadyExists), "a symlink was made over {}", taken.display());
    }
    let through = link.join("through.txt");
    files.write_atomic(&through, Bytes::from_static(b"through")).await.expect("write through a symlinked folder");
    assert_eq!(files.read(&kept.join("through.txt")).await.unwrap(), Bytes::from_static(b"through"), "a write through a symlink did not land where it points");
    assert_eq!(files.list(&link).await.unwrap(), vec![link.join("note.txt"), through.clone()], "a symlinked folder did not list what it points to");
    for plain in [&kept, &through, &root.join("nothing"), &kept.join("note.txt/below")] {
        assert!(!files.is_symlink(plain).await.unwrap(), "{} read as a symlink", plain.display());
    }
    for (p, kind) in
        [(&kept, FileKind::Folder), (&through, FileKind::File), (&root.join("nothing"), FileKind::Missing), (&kept.join("note.txt/below"), FileKind::Missing)]
    {
        assert_eq!(files.kind(p).await.unwrap(), kind, "{} read as another kind", p.display());
    }
    files.remove(&link).await.expect("remove a symlink");
    assert!(!files.is_symlink(&link).await.unwrap(), "a removed symlink still read as one");
    assert_eq!(files.list(&kept).await.unwrap(), vec![kept.join("note.txt"), kept.join("through.txt")], "removing a symlink removed what it points to");

    let looped = root.join("loops/loop");
    files.symlink(Path::new("loop"), &looped).await.expect("make a symlink in a missing folder");
    assert!(files.is_symlink(&looped.join("below")).await.is_err(), "a probe through a loop of symlinks answered none");
    assert_eq!(linked_to(files, &looped).await, "loop", "a symlink in a loop did not answer the path it holds");

    // `up` points into `deep/in`, so `..` after it is `deep`, where taking it first would be `root`.
    // Answers compare as text: a path equals itself with a `.` in it, which no answer of the system's holds.
    let resolved = files.canonicalize(root).await.expect("resolve the folder the suite fills");
    files.write_atomic(&root.join("deep/in/note.txt"), Bytes::from_static(b"deep")).await.unwrap();
    files.symlink(Path::new("./deep/in"), &root.join("up")).await.expect("make a symlink");
    assert_eq!(linked_to(files, &root.join("up")).await, "./deep/in", "a symlink did not answer the path it holds as written");
    let text = async |p: &str| files.canonicalize(&root.join(p)).await.unwrap_or_default().into_os_string();
    assert_eq!(text("up/note.txt").await, resolved.join("deep/in/note.txt").into_os_string(), "a path through a symlink did not resolve as the system's does");
    assert_eq!(text("up/..").await, resolved.join("deep").into_os_string(), "a `..` after a symlink was not taken from where it points");
    for missing in [root.join("nothing"), root.join("nothing/.."), root.join("up/nothing")] {
        assert_eq!(files.canonicalize(&missing).await.map_err(|e| e.kind()), Err(io::ErrorKind::NotFound), "{} resolved", missing.display());
    }
    assert!(files.canonicalize(&looped).await.is_err(), "a path through a loop of symlinks resolved");
}

/// The path the symlink at `p` holds, as the system keeps it.
async fn linked_to(files: &dyn Files, p: &Path) -> OsString {
    match files.kind(p).await {
        Ok(FileKind::Symlink { to }) => to.into_os_string(),
        other => panic!("{} did not read as a symlink: {other:?}", p.display()),
    }
}

/// The name a second holder of `p` is refused with.
async fn held_by(files: &dyn Files, p: &Path) -> String {
    match files.lock(p, "a second holder").await {
        Err(LockFault::Held { by }) => by,
        other => panic!("a held file was not refused as held: {other:?}"),
    }
}

/// HTTP, against a server at `base` that answers `GET /ping` with 200 `pong` and echoes the body of
/// `POST /echo`; nothing listens at `unreachable`.
pub async fn http(h: &dyn Http, base: &str, unreachable: &str) {
    let get = |url: String| HttpRequest { method: Method::Get, url, headers: Vec::new(), body: Bytes::new() };
    let pong = h.send(get(format!("{base}/ping"))).await.expect("ping");
    assert_eq!((pong.status, pong.body), (200, Bytes::from_static(b"pong")));
    let echo = HttpRequest { method: Method::Post, url: format!("{base}/echo"), headers: vec![("x-tend".into(), "1".into())], body: Bytes::from_static(b"hi") };
    assert_eq!(h.send(echo).await.expect("echo").body, Bytes::from_static(b"hi"));
    assert!(matches!(h.send(get(format!("{unreachable}/ping"))).await, Err(HttpFault::Unreachable(_))), "an unreachable host answered");
}
