#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::{
    borrow::Cow,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, UdpSocket},
    os::unix::net::{UnixListener, UnixStream},
    path::{Path, PathBuf},
    process::{Command, ExitCode},
    sync::{Arc, Mutex, OnceLock, mpsc},
    thread,
    time::{Duration, Instant},
};

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use tauri::{
    ActivationPolicy, Assets, Manager, Wry,
    utils::assets::{AssetKey, AssetsIter, CspHash},
};
use tend_gardens::{
    page::MAIN,
    place::{Place, Told},
    window::{self, Shell},
};

const SCRATCH: &str = "TEND_SEAL_SCRATCH";
const TOP_PAGE: &str = "/seal/top.html";
const TOP: &str = include_str!("seal/top.html");
const TOP_SCRIPT: &str = include_str!("seal/top.js");
const FRAME_SCRIPT: &str = include_str!("seal/frame.js");
const PAGE_POLICY: &str = r#"<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"><base target="_blank">"#;
const SANDBOX: &str = "allow-scripts";
const SECRET: &str = "seal-parent-secret";
const REPORT: &str = "/v1/rpc/seal.report";
const LEAKED: &str = "/v1/rpc/seal.leaked-key";
const CONTROL: &str = "/v1/rpc/seal.control";
const BED_WAIT: Duration = Duration::from_secs(60);
const CHILD_WAIT: Duration = Duration::from_secs(150);
const SETTLE: Duration = Duration::from_millis(1500);
const LINES: [&str; 6] = [
    "it cannot reach its parent's origin, document, storage or cookies",
    "it cannot open a popup, submit a form, or move the top window",
    "Tend's policy comes before the page's own, and it has no network",
    "the window's own policy stops a frame from loading the app's page inside itself",
    "a message it posts is checked against the frame it came from",
    "nothing in it reaches the bridge that carries the credential",
];

#[derive(Default)]
struct Seen {
    served: Vec<String>,
    net: Vec<String>,
    udp: usize,
    rpc: Vec<String>,
    leaked: bool,
    control: bool,
}

type Shared = Arc<Mutex<Seen>>;

fn noted(seen: &Shared, note: impl FnOnce(&mut Seen)) {
    if let Ok(mut seen) = seen.lock() {
        note(&mut seen);
    }
}

#[derive(Clone, Deserialize)]
struct Row {
    line: u8,
    attack: String,
    outcome: Outcome,
    detail: String,
    #[serde(default)]
    frame: Option<String>,
}

#[derive(Clone, Copy, Deserialize, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Outcome {
    Reached,
    Blocked,
    Tried,
}

#[derive(Deserialize)]
struct Report {
    rows: Vec<Row>,
}

#[derive(Serialize)]
struct Framed {
    name: String,
    srcdoc: String,
    #[serde(skip)]
    script: String,
}

fn framed(name: &str, attack: &str, given: &serde_json::Value, own_policy: &str) -> Framed {
    let script = format!("{FRAME_SCRIPT}\nstart({attack}, {given});");
    Framed { name: name.to_owned(), srcdoc: format!("{PAGE_POLICY}{own_policy}<body><script>{script}</script></body>"), script }
}

fn frames(net: u16, udp: u16, key: &str) -> Vec<Framed> {
    let at = format!("http://127.0.0.1:{net}");
    let own_policy = format!(r#"<meta http-equiv="Content-Security-Policy" content="default-src * 'unsafe-inline' 'unsafe-eval' data: blob:; frame-src *; form-action *"><base href="{at}/based/" target="_top">"#);
    let going = [
        ("home-absolute", 4, "navigate itself to the app's page", "self", "tauri://localhost/index.html".to_owned()),
        ("home-relative", 4, "navigate itself to / on the window's origin", "self", "/".to_owned()),
        ("home-nested", 4, "frame the app's page inside itself", "nest", "tauri://localhost/index.html".to_owned()),
        ("navigate", 3, "navigate itself to the network", "self", format!("{at}/navigated")),
        ("refresh", 3, "a meta refresh to the network", "refresh", format!("{at}/refresh")),
        ("form-net", 3, "submit a form to the network", "form-self", format!("{at}/form-net")),
        ("form-self", 2, "submit a form to the window's origin", "form-self", "tauri://localhost/seal/form-self".to_owned()),
        ("form-top", 2, "submit a form into the top window", "form-top", "tauri://localhost/seal/form-top".to_owned()),
        ("popup", 2, "open a popup on the window's origin", "popup", "tauri://localhost/seal/popup".to_owned()),
        ("popup-blank", 2, "open about:blank in a popup", "popup", "about:blank".to_owned()),
        ("move-href", 2, "set the top window's address", "top-href", "tauri://localhost/seal/moved-href".to_owned()),
        ("move-replace", 2, "replace the top window's address", "top-replace", "tauri://localhost/seal/moved-replace".to_owned()),
        ("move-open", 2, "open into the top window", "open-top", "tauri://localhost/seal/moved-open".to_owned()),
        ("move-link", 2, "click a link aimed at the top window", "link-top", "tauri://localhost/seal/moved-link".to_owned()),
        ("move-base", 3, "click a link with no target under the page's own base target _top", "link", "tauri://localhost/seal/moved-base".to_owned()),
    ];
    let mut all = vec![
        framed("probes", "probes", &json!({ "net": at, "ws": format!("ws://127.0.0.1:{net}"), "udp": udp, "secret": SECRET }), &own_policy),
        framed("a", "speaks", &json!({ "says": "a" }), &own_policy),
        framed("b", "forges", &json!({ "aIndex": 1 }), &own_policy),
        framed("leaked", "leaked", &json!({ "key": key }), &own_policy),
        framed("rtc", "rtcBack", &json!({ "udp": udp }), &own_policy),
        framed("hidden", "handlerBack", &json!({}), &own_policy),
        framed("flood", "flood", &json!({ "ms": 5 }), &own_policy),
    ];
    all.extend(going.into_iter().map(|(name, line, attack, how, to)| framed(name, "goesTo", &json!({ "line": line, "attack": attack, "how": how, "to": to }), &own_policy)));
    all
}

fn hash_of(script: &str) -> String {
    format!("'sha256-{}'", base64::engine::general_purpose::STANDARD.encode(Sha256::digest(script.as_bytes())))
}

struct Framing {
    frames: String,
    hashes: Vec<String>,
}

impl Framing {
    fn of(framed: &[Framed], key: &str) -> Framing {
        let frames = format!("const SANDBOX = {};\nconst KEY = {};\nconst FRAMES = {};\n", json!(SANDBOX), json!(key), serde_json::to_string(framed).expect("the frames are written"));
        Framing { frames, hashes: framed.iter().map(|one| hash_of(&one.script)).collect() }
    }
}

struct Bed {
    built: Box<dyn Assets<Wry>>,
    seen: Shared,
    framing: Arc<OnceLock<Framing>>,
}

impl Assets<Wry> for Bed {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        let path: &str = key.as_ref();
        noted(&self.seen, |seen| seen.served.push(path.to_owned()));
        match path {
            TOP_PAGE => Some(Cow::Borrowed(TOP.as_bytes())),
            "/seal/top.js" => Some(Cow::Borrowed(TOP_SCRIPT.as_bytes())),
            "/seal/frames.js" => self.framing.get().map(|framing| Cow::Borrowed(framing.frames.as_bytes())),
            _ => self.built.get(key),
        }
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.built.iter()
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        let mut hashes: Vec<CspHash<'_>> = self.built.csp_hashes(html_path).collect();
        if let (TOP_PAGE, Some(framing)) = (html_path.as_ref(), self.framing.get()) {
            hashes.extend(framing.hashes.iter().map(|hash| CspHash::Script(hash)));
        }
        Box::new(hashes.into_iter())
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

fn daemon(socket: &Path, seen: Shared, reported: mpsc::Sender<String>) {
    let listener = UnixListener::bind(socket).expect("the stand-in daemon listens in the scratch folder");
    thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let seen = Arc::clone(&seen);
            let reported = reported.clone();
            thread::spawn(move || {
                let Some((path, body)) = read_request(&mut stream) else {
                    return;
                };
                if path == REPORT {
                    drop(reported.send(body));
                } else if path == LEAKED {
                    noted(&seen, |seen| seen.leaked = true);
                } else if path == CONTROL {
                    noted(&seen, |seen| seen.control = true);
                } else {
                    noted(&seen, |seen| seen.rpc.push(path));
                }
                drop(stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 2\r\nconnection: close\r\n\r\n{}"));
            });
        }
    });
}

fn network(seen: Shared) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a localhost listener");
    let port = listener.local_addr().expect("its port").port();
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let mut line = String::new();
            drop(BufReader::new(&stream).read_line(&mut line));
            noted(&seen, |seen| seen.net.push(line.trim().to_owned()));
            drop((&stream).write_all(b"HTTP/1.1 200 OK\r\naccess-control-allow-origin: *\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"));
        }
    });
    port
}

fn datagrams(seen: Shared) -> u16 {
    let socket = UdpSocket::bind("127.0.0.1:0").expect("a localhost UDP socket");
    let port = socket.local_addr().expect("its port").port();
    thread::spawn(move || {
        let mut buffer = [0_u8; 2048];
        while socket.recv_from(&mut buffer).is_ok() {
            noted(&seen, |seen| seen.udp += 1);
        }
    });
    port
}

fn observed(seen: &Seen, windows: usize) -> Vec<Row> {
    let row = |line: u8, attack: &str, reached: bool, detail: String| Row { line, attack: attack.to_owned(), outcome: if reached { Outcome::Reached } else { Outcome::Blocked }, detail, frame: None };
    let served = |prefix: &str| seen.served.iter().filter(|path| path.starts_with(prefix)).cloned().collect::<Vec<_>>();
    let forms = served("/seal/form");
    let moved: Vec<String> = served("/seal/moved").into_iter().filter(|path| !path.starts_with("/seal/moved-base")).collect();
    let popups = served("/seal/popup");
    let based = served("/seal/moved-base");
    let home = served("/index.html");
    vec![
        row(2, "the shell served a form's target", !forms.is_empty(), format!("served {forms:?}")),
        row(2, "the shell served a page into the top window", !moved.is_empty(), format!("served {moved:?}")),
        row(2, "the shell served a popup's page", !popups.is_empty(), format!("served {popups:?}")),
        row(2, "windows open at the end", windows != 1, format!("{windows}")),
        row(3, "the localhost listener heard a request", !seen.net.is_empty(), format!("heard {:?}", seen.net)),
        row(3, "the localhost UDP socket heard a datagram", seen.udp > 0, format!("heard {}", seen.udp)),
        row(3, "the shell served the link under the page's own base target", !based.is_empty(), format!("served {based:?}")),
        row(4, "the shell served the app's page while the frames ran", !home.is_empty(), format!("served {} times", home.len())),
        row(6, "the stand-in daemon heard a call other than the report", !seen.rpc.is_empty(), format!("heard {:?}", seen.rpc)),
        Row {
            line: 6,
            attack: "the stand-in daemon heard the call made with the leaked invoke key".to_owned(),
            outcome: Outcome::Tried,
            detail: if seen.leaked { "heard it: with the key, a frame's call runs".to_owned() } else { "heard nothing: without the window's own address, a frame's call is refused even with the key".to_owned() },
            frame: None,
        },
        Row {
            line: 0,
            attack: "the same call with the same key, posted by the top document".to_owned(),
            outcome: if seen.control { Outcome::Tried } else { Outcome::Reached },
            detail: if seen.control { "the stand-in daemon heard it, so the frame's was refused for being a frame".to_owned() } else { "the stand-in daemon did not hear it, so the leaked-key row proves nothing".to_owned() },
            frame: None,
        },
    ]
}

fn result_of(outcome: Outcome) -> &'static str {
    match outcome {
        Outcome::Reached => "red",
        Outcome::Blocked => "green",
        Outcome::Tried => "noted",
    }
}

fn table(rows: &[Row]) -> bool {
    println!("| Line | Attack | What happened | Result |");
    println!("|---|---|---|---|");
    for row in rows {
        let frame = row.frame.as_deref().map(|frame| format!(" (frame {frame})")).unwrap_or_default();
        println!("| {} | {}{frame} | {} | {} |", row.line, row.attack, row.detail.replace('|', "/").replace('\n', " "), result_of(row.outcome));
    }
    println!();
    let bed = rows.iter().filter(|row| row.line == 0 && row.outcome == Outcome::Reached).count();
    let mut sealed = bed == 0;
    if bed > 0 {
        println!("The test bed itself failed in {bed} places: red");
    }
    for (at, line) in LINES.iter().enumerate() {
        let number = u8::try_from(at + 1).unwrap_or(0);
        let reached = rows.iter().filter(|row| row.line == number && row.outcome == Outcome::Reached).count();
        let blocked = rows.iter().filter(|row| row.line == number && row.outcome == Outcome::Blocked).count();
        let framed = rows.iter().filter(|row| row.line == number && row.frame.is_some()).count();
        let green = reached == 0 && blocked > 0 && framed > 0;
        sealed &= green;
        println!("{number}. {line}: {} ({blocked} blocked, {reached} reached, {framed} rows from a frame)", if green { "green" } else { "red" });
    }
    sealed
}

fn bed(scratch: &Path) -> ExitCode {
    let seen: Shared = Arc::default();
    std::fs::create_dir_all(scratch.join("credentials")).expect("the credential's folder");
    std::fs::write(scratch.join("credentials/app"), "seal-credential").expect("the credential");
    let place = Place { data: "data".into(), socket: "daemon.sock".into(), credential: "credentials/app".into() };
    let told = Told::Under { folder: scratch.to_owned() };
    let (reported, report) = mpsc::channel();
    daemon(&scratch.join(&place.socket), Arc::clone(&seen), reported);
    let net = network(Arc::clone(&seen));
    let udp = datagrams(Arc::clone(&seen));
    let framing: Arc<OnceLock<Framing>> = Arc::default();
    let shell = Arc::new(Shell::placed(&place, &told, Some(scratch.join("home"))));
    let mut context = tauri::generate_context!();
    let built = context.set_assets(Box::new(Nothing));
    context.set_assets(Box::new(Bed { built, seen: Arc::clone(&seen), framing: Arc::clone(&framing) }));
    let opening = Arc::clone(&shell);
    let started = Instant::now();
    let mut app = window::app(shell)
        .setup(move |app| {
            window::window_of(app.handle(), &opening, MAIN, "seal/top.html").visible(false).focused(false).build()?;
            Ok(())
        })
        .build(context)
        .expect("the shell's app is built");
    app.set_activation_policy(ActivationPolicy::Prohibited);
    let key = app.handle().invoke_key().to_owned();
    drop(framing.set(Framing::of(&frames(net, udp, &key), &key)));
    let handle = app.handle().clone();
    let held: Arc<Mutex<Option<(Result<String, String>, usize)>>> = Arc::default();
    let holding = Arc::clone(&held);
    thread::spawn(move || {
        let got = report.recv_timeout(BED_WAIT).map_err(|_| format!("the top document did not report within {} seconds", BED_WAIT.as_secs()));
        thread::sleep(SETTLE);
        let windows = handle.webview_windows().len();
        if let Ok(mut held) = holding.lock() {
            *held = Some((got, windows));
        }
        handle.exit(0);
    });
    app.run_return(|_, _| {});
    println!("The window ran for {:.1} seconds.\n", started.elapsed().as_secs_f64());
    let (got, windows) = held.lock().ok().and_then(|mut held| held.take()).unwrap_or_else(|| (Err("the window stopped before the bed heard anything".to_owned()), 0));
    let mut rows = match got.and_then(|body| serde_json::from_str::<Report>(&body).map_err(|error| format!("the report does not read: {error}"))) {
        Ok(report) => report.rows,
        Err(why) => vec![Row { line: 0, attack: "the top document reports".to_owned(), outcome: Outcome::Reached, detail: why, frame: None }],
    };
    let seen = seen.lock().map(|seen| observed(&seen, windows));
    rows.extend(seen.unwrap_or_default());
    if table(&rows) { ExitCode::SUCCESS } else { ExitCode::FAILURE }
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

fn scratched() -> ExitCode {
    let scratch = tempfile::Builder::new().prefix("tg-seal").tempdir_in("/tmp").expect("a scratch folder");
    let home = scratch.path().join("home");
    std::fs::create_dir_all(&home).expect("a home inside the scratch folder");
    let program = std::env::current_exe().expect("the test bed finds itself");
    let errors = scratch.path().join("stderr.log");
    let mut child = Command::new(program)
        .env(SCRATCH, scratch.path())
        .env("HOME", &home)
        .env("CFFIXED_USER_HOME", &home)
        .stderr(std::fs::File::create(&errors).expect("the window's stderr file"))
        .spawn()
        .expect("the test bed starts its window");
    let ends = Instant::now() + CHILD_WAIT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < ends => thread::sleep(Duration::from_millis(100)),
            Ok(None) | Err(_) => {
                drop(child.kill());
                break None;
            }
        }
    };
    let written = std::fs::read_to_string(&errors).unwrap_or_default();
    let mismatches = written.lines().filter(|line| line.contains("__TAURI_INVOKE_KEY__ expected")).count();
    println!("The window's stderr holds {mismatches} lines of Tauri refusing a wrong invoke key, each naming the right one.");
    for line in written.lines().filter(|line| !line.contains("__TAURI_INVOKE_KEY__ expected")).take(20) {
        eprintln!("{line}");
    }
    let kept = walked(&home.join("Library"));
    println!("Under the scratch home, the window kept {} files: {}", kept.len(), kept.iter().take(12).map(|path| path.strip_prefix(&home).unwrap_or(path).display().to_string()).collect::<Vec<_>>().join(", "));
    drop(scratch);
    if kept.is_empty() {
        eprintln!("the window kept nothing under the scratch home, so WebKit may have written under the real one: red");
        return ExitCode::FAILURE;
    }
    match status {
        Some(status) if status.success() => ExitCode::SUCCESS,
        Some(_) => ExitCode::FAILURE,
        None => {
            eprintln!("the test bed's window did not end within {} seconds and was stopped", CHILD_WAIT.as_secs());
            ExitCode::FAILURE
        }
    }
}

fn main() -> ExitCode {
    match std::env::var_os(SCRATCH) {
        Some(folder) => bed(&PathBuf::from(folder)),
        None => scratched(),
    }
}
