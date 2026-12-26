#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::{
    borrow::Cow,
    io::{Read, Write},
    os::unix::net::{UnixListener, UnixStream},
    path::{Path, PathBuf},
    process::{Child, Command, ExitCode},
    sync::{
        Arc, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

use serde::Deserialize;
#[cfg(target_os = "macos")]
use tauri::ActivationPolicy;
use tauri::{
    AppHandle, Assets, Manager, Wry,
    utils::{
        assets::{AssetKey, AssetsIter, CspHash},
        config::Csp,
    },
};
use tend_window::{
    daemon_start::Start,
    page::MAIN,
    place::{Place, Told},
    window::{self, Shell},
};

const SCRATCH: &str = "TEND_KEPT_SCRATCH";
const STEP: &str = "TEND_KEPT_STEP";
const PROBE: &str = "TEND_KEPT_PROBE";
const PAGE: &str = include_str!("kept/page.html");
const PAGE_SCRIPT: &str = include_str!("kept/page.js");
const STARTS_BUILT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../.cache/seal/kept.js");
const MAC_WINDOW: &str = include_str!("../tauri.conf.json");
const REPORT: &str = "/v1/rpc/kept.report";
const ALIVE: &str = "/v1/rpc/kept.alive";
const FROZEN: &str = "frozen";
const READ: &str = "read";
const PROBED_AFTER: Duration = Duration::from_millis(1000);
const ALIVE_WITHIN: Duration = Duration::from_secs(2);
const STEP_WAIT: Duration = Duration::from_secs(60);
const POLL: Duration = Duration::from_millis(5);
const NOTE_KEY: &str = "tend.page.starting.";
const ALIVE_PROBE: &str = r#"window.__TAURI_INTERNALS__.invoke("daemon_call", { name: "kept.alive", body: "{}" })"#;

#[derive(Deserialize)]
struct Report {
    phase: String,
    stopped: Option<bool>,
    keys: Option<Vec<String>>,
    why: Option<String>,
}

fn window_policy() -> String {
    let config: serde_json::Value = serde_json::from_str(MAC_WINDOW).expect("the window's configuration");
    config["app"]["security"]["csp"].as_str().expect("the window's policy").to_owned()
}

struct Bed {
    built: Box<dyn Assets<Wry>>,
    step: String,
    starts: String,
}

impl Assets<Wry> for Bed {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        match key.as_ref() {
            "/kept/page.html" => Some(Cow::Borrowed(PAGE.as_bytes())),
            "/kept/page.js" => Some(Cow::Borrowed(PAGE_SCRIPT.as_bytes())),
            "/kept/step.js" => Some(Cow::Owned(format!("const STEP = {};\n", serde_json::json!(self.step)).into_bytes())),
            "/kept/starts.js" => Some(Cow::Borrowed(self.starts.as_bytes())),
            _ => self.built.get(key),
        }
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.built.iter()
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.built.csp_hashes(html_path)
    }
}

struct Nothing;

impl Assets<Wry> for Nothing {
    fn get(&self, _key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        None
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(std::iter::empty())
    }

    fn csp_hashes(&self, _html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}

fn read_request(stream: &mut UnixStream) -> Option<(String, String)> {
    let mut held = Vec::new();
    let mut buffer = [0_u8; 4096];
    loop {
        if let Some(end) = held.windows(4).position(|window| window == b"\r\n\r\n") {
            let head = String::from_utf8_lossy(&held[..end]).into_owned();
            let length = head
                .lines()
                .find_map(|line| line.to_ascii_lowercase().strip_prefix("content-length:").map(|value| value.trim().parse::<usize>().unwrap_or(0)))
                .unwrap_or(0);
            if held.len() >= end + 4 + length {
                let path = head.lines().next().and_then(|line| line.split(' ').nth(1)).unwrap_or("").to_owned();
                let body = String::from_utf8_lossy(&held[end + 4..end + 4 + length]).into_owned();
                return Some((path, body));
            }
        }
        let read = stream.read(&mut buffer).ok()?;
        if read == 0 {
            return None;
        }
        held.extend_from_slice(&buffer[..read]);
    }
}

fn probed(scratch: &Path, handle: &AppHandle, alive: &AtomicBool, probe: bool) {
    if !probe {
        std::fs::write(scratch.join(FROZEN), "unprobed").expect("the frozen marker");
        return;
    }
    thread::sleep(PROBED_AFTER);
    if let Some(webview) = handle.get_webview_window(MAIN) {
        drop(webview.eval(ALIVE_PROBE));
    }
    let ends = Instant::now() + ALIVE_WITHIN;
    while Instant::now() < ends && !alive.load(Ordering::SeqCst) {
        thread::sleep(POLL);
    }
    std::fs::write(scratch.join(FROZEN), if alive.load(Ordering::SeqCst) { "alive" } else { "frozen" }).expect("the frozen marker");
}

fn heard(scratch: &Path, handle: &AppHandle, alive: &'static AtomicBool, probe: bool, path: &str, body: &str) {
    if path == ALIVE {
        alive.store(true, Ordering::SeqCst);
        return;
    }
    if path != REPORT {
        return;
    }
    let phase = serde_json::from_str::<Report>(body).map(|report| report.phase).unwrap_or_default();
    match phase.as_str() {
        "written" => {
            let (scratch, handle) = (scratch.to_owned(), handle.clone());
            thread::spawn(move || probed(&scratch, &handle, alive, probe));
        }
        _ => {
            std::fs::write(scratch.join(READ), body).expect("the read marker");
            handle.exit(0);
        }
    }
}

static ALIVE_SEEN: AtomicBool = AtomicBool::new(false);

fn daemon(socket: &Path, scratch: PathBuf, app: Arc<OnceLock<AppHandle>>, probe: bool) {
    drop(std::fs::remove_file(socket));
    let listener = UnixListener::bind(socket).expect("the stand-in daemon listens in the scratch folder");
    thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let (scratch, app) = (scratch.clone(), Arc::clone(&app));
            thread::spawn(move || {
                let Some((path, body)) = read_request(&mut stream) else {
                    return;
                };
                drop(stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}"));
                if let Some(handle) = app.get() {
                    heard(&scratch, handle, &ALIVE_SEEN, probe, &path, &body);
                }
            });
        }
    });
}

fn step(scratch: &Path, step: &str, probe: bool) -> ExitCode {
    let starts = match std::fs::read_to_string(STARTS_BUILT) {
        Ok(code) => code,
        Err(error) => {
            eprintln!("the app's start notes are not built at {STARTS_BUILT}: {error}; bun run test seal builds them first");
            return ExitCode::FAILURE;
        }
    };
    std::fs::create_dir_all(scratch.join("credentials")).expect("the credential's folder");
    std::fs::write(scratch.join("credentials/app"), "kept-credential").expect("the credential");
    let place = Place { data: "data".into(), socket: "daemon.sock".into(), credential: "credentials/app".into(), worktrees: "worktrees".into(), log: "daemon.log".into() };
    let told = Told::Under { folder: scratch.to_owned() };
    let app_handle: Arc<OnceLock<AppHandle>> = Arc::default();
    daemon(&scratch.join(&place.socket), scratch.to_owned(), Arc::clone(&app_handle), probe);
    let shell = Arc::new(Shell::placed(&place, &told, Some(scratch.join("home")), Start::default()));
    let mut context = tauri::generate_context!();
    context.config_mut().app.security.csp = Some(Csp::Policy(window_policy()));
    let built = context.set_assets(Box::new(Nothing));
    context.set_assets(Box::new(Bed { built, step: step.to_owned(), starts }));
    let opening = Arc::clone(&shell);
    #[cfg_attr(not(target_os = "macos"), allow(unused_mut, reason = "only a Mac sets the activation policy, which changes the app"))]
    let mut app = window::app(shell)
        .setup(move |app| {
            window::titled(app.handle(), &opening, MAIN, "kept/page.html")?.visible(false).focused(false).build()?;
            Ok(())
        })
        .build(context)
        .expect("the shell's app is built");
    #[cfg(target_os = "macos")]
    app.set_activation_policy(ActivationPolicy::Prohibited);
    drop(app_handle.set(app.handle().clone()));
    app.run_return(|_, _| {});
    ExitCode::SUCCESS
}

fn started(scratch: &Path, step: &str, probe: bool) -> Child {
    let home = scratch.join("home");
    Command::new(std::env::current_exe().expect("the test bed finds itself"))
        .env(SCRATCH, scratch)
        .env(STEP, step)
        .env(PROBE, if probe { "yes" } else { "no" })
        .env("HOME", &home)
        .env("CFFIXED_USER_HOME", &home)
        .stdout(std::fs::File::create(scratch.join(format!("{step}.stdout.log"))).expect("the window's stdout file"))
        .stderr(std::fs::File::create(scratch.join(format!("{step}.stderr.log"))).expect("the window's stderr file"))
        .spawn()
        .expect("the test bed starts its window")
}

fn waited_for(path: &Path) -> Option<String> {
    let ends = Instant::now() + STEP_WAIT;
    while Instant::now() < ends {
        if let Ok(text) = std::fs::read_to_string(path)
            && !text.is_empty()
        {
            return Some(text);
        }
        thread::sleep(POLL);
    }
    None
}

fn walked(folder: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(folder)
        .map(|entries| {
            entries
                .flatten()
                .flat_map(|entry| {
                    let path = entry.path();
                    if path.is_dir() { walked(&path) } else { vec![path] }
                })
                .collect()
        })
        .unwrap_or_default()
}

fn note_keys() -> [Vec<u8>; 2] {
    [NOTE_KEY.as_bytes().to_vec(), NOTE_KEY.encode_utf16().flat_map(u16::to_le_bytes).collect()]
}

fn stored(home: &Path) -> bool {
    let keys = note_keys();
    walked(&home.join("Library"))
        .iter()
        .any(|path| std::fs::read(path).is_ok_and(|bytes| keys.iter().any(|key| bytes.windows(key.len()).any(|window| window == key.as_slice()))))
}

fn landed(home: &Path) -> Option<Duration> {
    let began = Instant::now();
    while began.elapsed() < STEP_WAIT {
        if stored(home) {
            return Some(began.elapsed());
        }
        thread::sleep(POLL);
    }
    None
}

fn stopped(child: &mut Child) {
    drop(child.kill());
    drop(child.wait());
}

struct CaseOutcome {
    passed: bool,
    stdout: String,
    stderr: String,
}

fn case(name: &str, probe: bool) -> CaseOutcome {
    let scratch = tempfile::Builder::new().prefix("tg-kept").tempdir_in("/tmp").expect("a scratch folder");
    std::fs::create_dir_all(scratch.path().join("home")).expect("a home inside the scratch folder");
    let mut stdout = format!("\n## {name}\n\n");
    let mut stderr = String::new();
    let mut freezing = started(scratch.path(), "freeze", probe);
    let frozen = waited_for(&scratch.path().join(FROZEN));
    let marked = Instant::now();
    stopped(&mut freezing);
    let killed = marked.elapsed();
    let on_disk = landed(&scratch.path().join("home"));
    let mut reading = started(scratch.path(), "read", probe);
    let read = waited_for(&scratch.path().join(READ));
    stopped(&mut reading);
    for log in ["freeze.stderr.log", "read.stderr.log"] {
        let written = std::fs::read_to_string(scratch.path().join(log)).unwrap_or_default();
        for line in written.lines().take(10) {
            stderr.push_str(&format!("{log}: {line}\n"));
        }
    }
    let report = read.as_deref().map(serde_json::from_str::<Report>);
    let froze_row = match (probe, frozen.as_deref()) {
        (true, Some("frozen")) => ("the busy loop froze the page: a script sent in a second after the note was written never ran", true),
        (true, Some(_)) => ("the busy loop did not freeze the page: a script sent in after the note ran, so this run proves nothing", false),
        (false, Some(_)) => ("the window was killed as soon as the page said it had written the note", true),
        (_, None) => ("the page never said it had written the note", false),
    };
    stdout.push_str(&format!("1. {}: {}\n", froze_row.0, if froze_row.1 { "green" } else { "red" }));
    stdout.push_str(&format!("   the window was killed {} ms after the marker was seen\n", killed.as_millis()));
    let landed_row = match on_disk {
        Some(after) => (format!("WebKit's storage under the home holds the note {} ms after the kill, before a new window reads it", after.as_millis()), true),
        None => (format!("WebKit's storage under the home never held the note in the {} seconds after the kill, so the force quit lost it", STEP_WAIT.as_secs()), false),
    };
    stdout.push_str(&format!("2. {}: {}\n", landed_row.0, if landed_row.1 { "green" } else { "red" }));
    let kept_row = match report {
        Some(Ok(Report { phase, stopped: Some(true), keys, .. })) if phase == "read" => (format!("a new window on the same home reads the note back, so the page is shown without running (kept: {:?})", keys.unwrap_or_default()), true),
        Some(Ok(Report { phase, stopped: Some(false), keys, .. })) if phase == "read" => (format!("a new window on the same home does not find the note, so the page would run again (kept: {:?})", keys.unwrap_or_default()), false),
        Some(Ok(Report { why, .. })) => (format!("the reading window failed: {}", why.unwrap_or_default()), false),
        Some(Err(error)) => (format!("the reading window's report does not read: {error}"), false),
        None => ("the reading window never reported".to_owned(), false),
    };
    stdout.push_str(&format!("3. {}: {}\n", kept_row.0, if kept_row.1 { "green" } else { "red" }));
    CaseOutcome { passed: froze_row.1 && landed_row.1 && kept_row.1, stdout, stderr }
}

fn main() -> ExitCode {
    if let Some(folder) = std::env::var_os(SCRATCH) {
        let asked = std::env::var(STEP).expect("the step to run");
        let probe = std::env::var(PROBE).is_ok_and(|probe| probe == "yes");
        return step(&PathBuf::from(folder), &asked, probe);
    }
    let (probed, at_once) = thread::scope(|scope| {
        let first = scope.spawn(|| case("A note written just before a busy loop, the window force quit while frozen", true));
        let second = scope.spawn(|| case("A note written just before a busy loop, the window force quit at once", false));
        (first.join().expect("the frozen case completed"), second.join().expect("the immediate case completed"))
    });
    print!("{}{}", probed.stdout, at_once.stdout);
    eprint!("{}{}", probed.stderr, at_once.stderr);
    println!("\n## Summary\n\nforce quit while frozen: {}\nforce quit at once: {}", if probed.passed { "kept" } else { "NOT kept" }, if at_once.passed { "kept" } else { "NOT kept" });
    if probed.passed && at_once.passed { ExitCode::SUCCESS } else { ExitCode::FAILURE }
}
