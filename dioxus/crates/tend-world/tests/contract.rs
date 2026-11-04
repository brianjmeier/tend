#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};

use futures::AsyncWriteExt;
use http_body_util::BodyExt;
use tend_world::contract::{self, Programs};
use tend_world::{
    BoxFuture, Bytes, Env, Exit, FakeEnv, FakeProcesses, FileKind, Files, HttpResponse, Lock, LockFault, MemFiles, Method, Output, Random, Script,
    SeededRandom, World,
};

fn printed(text: &'static str) -> Script {
    Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from_static(text.as_bytes()), stderr: Bytes::new() })
}

/// Plays the fake's `cat`: prints what it reads until its input closes, then ends.
async fn cat(processes: &FakeProcesses) {
    let mut program = processes.piped().await;
    futures::io::copy(&mut program.sent, &mut program.says).await.unwrap();
    program.says.close().await.unwrap();
    processes.end(program.group, Exit::Code(0));
}

fn ok(body: &'static str) -> Result<HttpResponse, tend_world::HttpFault> {
    Ok(HttpResponse { status: 200, headers: Vec::new(), body: Bytes::from_static(body.as_bytes()) })
}

// traces: C3 keep "A process group's id carries the boot it was minted in"
#[tokio::test]
async fn the_fake_world_keeps_the_contract() {
    let fake = World::fake();
    let clock = fake.clock.clone();
    contract::time(&*fake.world.clock, &*fake.world.timers, async |by| clock.advance(by)).await;
    contract::ids(&*fake.world.ids);
    contract::random(&*fake.world.random);
    fake.env.set("TEND_ONLY", "this");
    contract::env(&*fake.world.env, ("TEND_ONLY", "this"), "TEND_NEVER_SET");

    fake.processes.script("/bin/echo", printed("hello\n"));
    fake.processes.script("/usr/bin/env", printed("TEND_ONLY=this\n"));
    fake.processes.script("/bin/sleep", Script::Runs);
    fake.processes.script("/bin/cat", Script::Runs);
    let programs = Programs {
        echo: Path::new("/bin/echo"),
        env: Path::new("/usr/bin/env"),
        sleep: Path::new("/bin/sleep"),
        cat: Path::new("/bin/cat"),
        missing: Path::new("/nope"),
    };
    futures::join!(contract::processes(&*fake.world.processes, Path::new("/work"), programs), cat(&fake.processes));

    contract::files(&*fake.world.files, Path::new("/root")).await;

    fake.http.respond(Method::Get, "http://fake/ping", ok("pong"));
    fake.http.respond(Method::Post, "http://fake/echo", ok("hi"));
    contract::http(&*fake.world.http, "http://fake", "http://nowhere").await;
}

/// Draws the same bytes every time.
struct Stuck;

impl Random for Stuck {
    fn fill(&self, buf: &mut [u8]) {
        buf.fill(7);
    }
}

/// Writes only whole words, so the last bytes of a draw no word divides stay as they were.
struct WholeWords(SeededRandom);

impl Random for WholeWords {
    fn fill(&self, buf: &mut [u8]) {
        let whole = buf.len() - buf.len() % 8;
        self.0.fill(&mut buf[..whole]);
    }
}

#[test]
#[should_panic(expected = "a draw came out twice")]
fn the_contract_fails_a_random_that_repeats_a_draw() {
    contract::random(&Stuck);
}

#[test]
#[should_panic(expected = "a draw left a byte it was given unwritten")]
fn the_contract_fails_a_random_that_leaves_a_byte_unwritten() {
    contract::random(&WholeWords(SeededRandom::new(0)));
}

/// Reads every variable as set, though its whole environment holds `TEND_ONLY` alone.
struct Everywhere;

impl Env for Everywhere {
    fn vars(&self) -> BTreeMap<String, String> {
        BTreeMap::from([("TEND_ONLY".to_owned(), "this".to_owned())])
    }

    fn var(&self, _: &str) -> Option<String> {
        Some("this".to_owned())
    }
}

/// Reads `TEND_ONLY` alone as set, but answers `whole` as its whole environment.
struct Whole(&'static [(&'static str, &'static str)]);

impl Env for Whole {
    fn vars(&self) -> BTreeMap<String, String> {
        self.0.iter().map(|(name, value)| ((*name).to_owned(), (*value).to_owned())).collect()
    }

    fn var(&self, name: &str) -> Option<String> {
        (name == "TEND_ONLY").then(|| "this".to_owned())
    }
}

#[test]
#[should_panic(expected = "a variable read back otherwise than it is set")]
fn the_contract_fails_an_environment_that_reads_no_variable() {
    contract::env(&FakeEnv::default(), ("TEND_ONLY", "this"), "TEND_NEVER_SET");
}

#[test]
#[should_panic(expected = "a variable that is not set read back as set")]
fn the_contract_fails_an_environment_that_reads_every_variable_as_set() {
    contract::env(&Everywhere, ("TEND_ONLY", "this"), "TEND_NEVER_SET");
}

#[test]
#[should_panic(expected = "the whole environment lacks a variable that is set")]
fn the_contract_fails_an_environment_whose_whole_lacks_a_variable_it_reads() {
    contract::env(&Whole(&[]), ("TEND_ONLY", "this"), "TEND_NEVER_SET");
}

#[test]
#[should_panic(expected = "the whole environment holds a variable that is not set")]
fn the_contract_fails_an_environment_whose_whole_holds_a_variable_that_is_not_set() {
    contract::env(&Whole(&[("TEND_ONLY", "this"), ("TEND_NEVER_SET", "this")]), ("TEND_ONLY", "this"), "TEND_NEVER_SET");
}

/// In-memory files that break one promise of the port.
struct Bent {
    files: MemFiles,
    bend: Bend,
}

enum Bend {
    /// Each lock takes a file of its own, counted here, so a held file is taken again.
    SecondHolder(AtomicUsize),
    /// A path resolves with each `..` taken before the symlinks in it are followed.
    DotDotFirst,
}

impl Files for Bent {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        self.files.read(p)
    }
    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.files.write_atomic(p, b)
    }
    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.files.write_private(p, b)
    }
    fn write_program(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.files.write_program(p, b)
    }
    fn is_program(&self, p: &Path) -> BoxFuture<'_, io::Result<bool>> {
        self.files.is_program(p)
    }
    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.files.create_dir_all(p)
    }
    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>> {
        Files::symlink(&self.files, original, link)
    }
    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        self.files.list(p)
    }
    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.files.rename(from, to)
    }
    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.files.remove(p)
    }
    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>> {
        self.files.kind(p)
    }
    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>> {
        let Bend::DotDotFirst = self.bend else { return self.files.canonicalize(p) };
        let taken = p.components().fold(PathBuf::new(), |mut at, part| {
            match part {
                Component::ParentDir => {
                    at.pop();
                }
                part => at.push(part),
            }
            at
        });
        self.files.canonicalize(&taken)
    }
    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        let Bend::SecondHolder(locks) = &self.bend else { return self.files.lock(p, holder) };
        let own = locks.fetch_add(1, Ordering::Relaxed);
        self.files.lock(&p.with_extension(own.to_string()), holder)
    }
}

async fn files_bent(bend: Bend) {
    let bent = Bent { files: MemFiles::default(), bend };
    contract::files(&bent, Path::new("/root")).await;
}

#[tokio::test]
#[should_panic(expected = "a held file was not refused as held")]
async fn the_contract_fails_files_whose_lock_lets_a_second_holder_in() {
    files_bent(Bend::SecondHolder(AtomicUsize::new(0))).await;
}

#[tokio::test]
#[should_panic(expected = "a `..` after a symlink was not taken from where it points")]
async fn the_contract_fails_files_that_take_a_dot_dot_before_the_symlink_before_it() {
    files_bent(Bend::DotDotFirst).await;
}

/// A loopback server: `GET /ping` answers `pong`, anything else echoes its body.
async fn serve() -> String {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async move {
        while let Ok((stream, _)) = listener.accept().await {
            tokio::spawn(async move {
                let service = hyper::service::service_fn(|req: hyper::Request<hyper::body::Incoming>| async move {
                    let body = if req.uri().path() == "/ping" { Bytes::from_static(b"pong") } else { req.into_body().collect().await?.to_bytes() };
                    Ok::<_, hyper::Error>(hyper::Response::new(http_body_util::Full::new(body)))
                });
                let _ = hyper::server::conn::http1::Builder::new().serve_connection(hyper_util::rt::TokioIo::new(stream), service).await;
            });
        }
    });
    format!("http://{address}")
}

// traces: C3 keep "A process group's id carries the boot it was minted in"
#[tokio::test(flavor = "multi_thread")]
async fn the_real_world_keeps_the_contract() {
    let world = World::real();
    contract::time(&*world.clock, &*world.timers, async |by| tokio::time::sleep(by).await).await;
    contract::ids(&*world.ids);
    contract::random(&*world.random);
    // Cargo sets the package's folder in the environment of every test it runs.
    contract::env(&*world.env, ("CARGO_MANIFEST_DIR", env!("CARGO_MANIFEST_DIR")), "TEND_NEVER_SET");

    let dir = tempfile::tempdir().unwrap();
    let missing = dir.path().join("missing");
    let programs = Programs {
        echo: Path::new("/bin/echo"),
        env: Path::new("/usr/bin/env"),
        sleep: Path::new("/bin/sleep"),
        cat: Path::new("/bin/cat"),
        missing: &missing,
    };
    contract::processes(&*world.processes, dir.path(), programs).await;

    contract::files(&*world.files, &dir.path().join("files")).await;

    contract::http(&*world.http, &serve().await, "http://127.0.0.1:9").await;
}

#[tokio::test]
async fn a_socket_is_neither_a_file_nor_a_folder_nor_a_symlink() {
    let world = World::real();
    let dir = tempfile::tempdir().unwrap();
    let socket = dir.path().join("socket");
    let _listening = std::os::unix::net::UnixListener::bind(&socket).unwrap();

    assert_eq!(world.files.kind(&socket).await.unwrap(), FileKind::Other);
}

#[tokio::test]
async fn a_private_write_is_readable_by_its_owner_alone_even_in_a_folder_that_was_open() {
    let world = World::real();
    let dir = tempfile::tempdir().unwrap();
    let folder = dir.path().join("app");
    std::fs::create_dir(&folder).unwrap();
    std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o755)).unwrap();

    world.files.write_private(&folder.join("credential"), Bytes::from_static(b"secret")).await.unwrap();

    let mode = |p: &Path| std::fs::metadata(p).unwrap().permissions().mode() & 0o777;
    assert_eq!((mode(&folder), mode(&folder.join("credential"))), (0o700, 0o600));
}
