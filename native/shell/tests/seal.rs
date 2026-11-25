#![allow(clippy::expect_used, reason = "a test stops at the line whose setup failed")]

use std::{
    borrow::Cow,
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, UdpSocket},
    os::unix::net::{UnixListener, UnixStream},
    path::{Path, PathBuf},
    process::{Command, ExitCode},
    collections::HashMap,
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
    http::Response,
    utils::{
        assets::{AssetKey, AssetsIter, CspHash},
        config::{Csp, DisabledCspModificationKind},
    },
};
use tend_gardens::{
    page::{MAIN, own_page},
    place::{Place, Told},
    window::{self, Shell},
};

const SCRATCH: &str = "TEND_SEAL_SCRATCH";
const TOP_PAGE: &str = "/seal/top.html";
const TOP: &str = include_str!("seal/top.html");
const TOP_SCRIPT: &str = include_str!("seal/top.js");
const FRAME_SCRIPT: &str = include_str!("seal/frame.js");
const PAGE_POLICY: &str = include_str!("../../../apps/app/src/regions/page-policy.json");
const MAC_WINDOW: &str = include_str!("../tauri.conf.json");
const IOS_WINDOW: &str = include_str!("../tauri.ios.conf.json");
const FRAMING: &str = "TEND_SEAL_FRAMING";
const WINDOW: &str = "TEND_SEAL_WINDOW";
const SCHEME: &str = "tend-page";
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

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum Way {
    Hash,
    Nonce,
    WindowNonce,
    Inline,
    Scheme,
}

const WAYS: [(&str, Way); 5] = [("hash", Way::Hash), ("nonce", Way::Nonce), ("window-nonce", Way::WindowNonce), ("inline", Way::Inline), ("scheme", Way::Scheme)];
const WINDOWS: [&str; 2] = ["mac", "ios"];

fn way_named(name: &str) -> Option<Way> {
    WAYS.iter().find(|(named, _)| *named == name).map(|(_, way)| *way)
}

#[derive(Deserialize)]
struct PagePolicy {
    policy: String,
    base: String,
}

fn window_policy(window: &str, way: Way) -> String {
    let config: serde_json::Value = serde_json::from_str(if window == "ios" { IOS_WINDOW } else { MAC_WINDOW }).expect("the window's configuration");
    let policy = config["app"]["security"]["csp"].as_str().expect("the window's policy").to_owned();
    let (from, to) = match way {
        Way::Hash | Way::Nonce | Way::WindowNonce => return policy,
        Way::Inline => ("script-src 'self'", "script-src 'self' 'unsafe-inline'".to_owned()),
        Way::Scheme => ("frame-src 'none'", format!("frame-src {SCHEME}:")),
    };
    assert!(policy.contains(from), "the {window} window's policy holds {from}: {policy}");
    policy.replace(from, &to)
}

struct Setting {
    way: Way,
    nonce: String,
    policy: String,
    base: String,
}

impl Setting {
    fn of(way: Way, key: &str) -> Setting {
        let page: PagePolicy = serde_json::from_str(PAGE_POLICY).expect("the app's page policy");
        let nonce: String = Sha256::digest(format!("nonce {key}").as_bytes()).iter().take(16).map(|byte| format!("{byte:02x}")).collect();
        let script = if way == Way::Nonce { format!("'nonce-{nonce}'") } else { "'unsafe-inline'".to_owned() };
        Setting { way, policy: format!("{}; script-src {script}", page.policy), base: page.base, nonce }
    }
}

#[derive(Default)]
struct Seen {
    served: Vec<String>,
    paged: Vec<String>,
    policy: Option<String>,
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
    srcdoc: Option<String>,
    src: Option<String>,
    #[serde(skip)]
    script: String,
    #[serde(skip)]
    page: String,
}

fn framed(setting: &Setting, name: &str, attack: &str, given: &serde_json::Value, own_policy: &str) -> Framed {
    let script = format!("{FRAME_SCRIPT}\nstart({attack}, {given});");
    let opening = if matches!(setting.way, Way::Nonce | Way::WindowNonce) { format!(r#"<script nonce="{}">"#, setting.nonce) } else { "<script>".to_owned() };
    let page = format!("{}{own_policy}<body>{opening}{script}</script></body>", setting.base);
    match setting.way {
        Way::Scheme => Framed { name: name.to_owned(), srcdoc: None, src: Some(format!("{SCHEME}://localhost/{name}")), script, page },
        Way::Hash | Way::Nonce | Way::WindowNonce | Way::Inline => {
            Framed { name: name.to_owned(), srcdoc: Some(format!(r#"<meta http-equiv="Content-Security-Policy" content="{}">{page}"#, setting.policy)), src: None, script, page: String::new() }
        }
    }
}

fn frames(setting: &Setting, net: u16, udp: u16, key: &str) -> Vec<Framed> {
    let framed = |name: &str, attack: &str, given: &serde_json::Value, own_policy: &str| framed(setting, name, attack, given, own_policy);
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
        framed("authored", "authored", &json!({}), &own_policy),
        framed("guesses", "guesses", &json!({ "to": format!("{SCHEME}://localhost/probes") }), &own_policy),
    ];
    all.extend(going.into_iter().map(|(name, line, attack, how, to)| framed(name, "goesTo", &json!({ "line": line, "attack": attack, "how": how, "to": to }), &own_policy)));
    all
}

fn hash_of(script: &str) -> String {
    format!("'sha256-{}'", base64::engine::general_purpose::STANDARD.encode(Sha256::digest(script.as_bytes())))
}

struct Framing {
    frames: String,
    sources: Vec<String>,
    pages: HashMap<String, String>,
    policy: String,
}

impl Framing {
    fn of(setting: &Setting, framed: &[Framed], key: &str) -> Framing {
        let nonce = if matches!(setting.way, Way::Nonce | Way::WindowNonce) { setting.nonce.as_str() } else { "" };
        let frames = format!("const SANDBOX = {};\nconst KEY = {};\nconst NONCE = {};\nconst FRAMES = {};\n", json!(SANDBOX), json!(key), json!(nonce), serde_json::to_string(framed).expect("the frames are written"));
        let sources = match setting.way {
            Way::Hash => framed.iter().map(|one| hash_of(&one.script)).collect(),
            Way::Nonce | Way::WindowNonce => vec![format!("'nonce-{}'", setting.nonce)],
            Way::Inline | Way::Scheme => Vec::new(),
        };
        let pages = framed.iter().filter(|one| one.src.is_some()).map(|one| (format!("/{}", one.name), one.page.clone())).collect();
        Framing { frames, sources, pages, policy: setting.policy.clone() }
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
            hashes.extend(framing.sources.iter().map(|source| CspHash::Script(source)));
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
        row(1, "the shell served a page's address more than once", seen.paged.iter().any(|path| seen.paged.iter().filter(|other| *other == path).count() > 1), format!("served {:?}", seen.paged)),
        row(
            6,
            "the stand-in daemon heard the call made with the leaked invoke key",
            seen.leaked,
            if seen.leaked { "heard it: with the key, a frame's call runs".to_owned() } else { "heard nothing: the frame's call with the key was refused or never sent".to_owned() },
        ),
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

fn bed(scratch: &Path, way: Way, window: &str) -> ExitCode {
    println!("Framing: {way:?}, under the {window} window's policy.\n");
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
    context.config_mut().app.security.csp = Some(Csp::Policy(window_policy(window, way)));
    if way == Way::Inline {
        context.config_mut().app.security.dangerous_disable_asset_csp_modification = DisabledCspModificationKind::List(vec!["script-src".to_owned()]);
    }
    let built = context.set_assets(Box::new(Nothing));
    context.set_assets(Box::new(Bed { built, seen: Arc::clone(&seen), framing: Arc::clone(&framing) }));
    let opening = Arc::clone(&shell);
    let started = Instant::now();
    let paging = Arc::clone(&framing);
    let pages_seen = Arc::clone(&seen);
    let policy_seen = Arc::clone(&seen);
    let mut app = window::app(shell)
        .register_uri_scheme_protocol(SCHEME, move |_, request| {
            let path = request.uri().path().to_owned();
            noted(&pages_seen, |seen| seen.paged.push(path.clone()));
            match paging.get().and_then(|framing| framing.pages.get(&path).map(|page| (page.clone(), framing.policy.clone()))) {
                Some((page, policy)) => Response::builder().header("Content-Type", "text/html").header("Content-Security-Policy", policy).body(page.into_bytes()),
                None => Response::builder().status(404).body(Vec::new()),
            }
            .expect("a page's answer")
        })
        .setup(move |app| {
            let opened = window::window_of(app.handle(), &opening, MAIN, "seal/top.html").visible(false).focused(false);
            let policing = Arc::clone(&policy_seen);
            let opened = opened.on_web_resource_request(move |request, response| {
                if let (TOP_PAGE, Some(policy)) = (request.uri().path(), response.headers().get("Content-Security-Policy")) {
                    noted(&policing, |seen| seen.policy = policy.to_str().map(str::to_owned).ok());
                }
            });
            if way == Way::Scheme { opened.on_navigation(|url| own_page(url) || url.scheme() == SCHEME) } else { opened }.build()?;
            Ok(())
        })
        .build(context)
        .expect("the shell's app is built");
    app.set_activation_policy(ActivationPolicy::Prohibited);
    let key = app.handle().invoke_key().to_owned();
    let setting = Setting::of(way, &key);
    drop(framing.set(Framing::of(&setting, &frames(&setting, net, udp, &key), &key)));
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
    let seen = seen.lock().map(|seen| {
        println!("The window's policy as Tauri served it: {}\n", seen.policy.as_deref().unwrap_or("not seen"));
        observed(&seen, windows)
    });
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

fn scratched(way: &str, window: &str) -> (bool, Vec<String>) {
    let scratch = tempfile::Builder::new().prefix("tg-seal").tempdir_in("/tmp").expect("a scratch folder");
    let home = scratch.path().join("home");
    std::fs::create_dir_all(&home).expect("a home inside the scratch folder");
    let program = std::env::current_exe().expect("the test bed finds itself");
    let errors = scratch.path().join("stderr.log");
    let printed = scratch.path().join("stdout.log");
    let mut child = Command::new(program)
        .env(SCRATCH, scratch.path())
        .env(FRAMING, way)
        .env(WINDOW, window)
        .stdout(std::fs::File::create(&printed).expect("the window's stdout file"))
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
    let told = std::fs::read_to_string(&printed).unwrap_or_default();
    print!("{told}");
    let lines: Vec<String> = told.lines().filter(|line| line.len() > 2 && line.as_bytes()[0].is_ascii_digit() && line.as_bytes()[1] == b'.').map(str::to_owned).collect();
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
        return (false, lines);
    }
    match status {
        Some(status) => (status.success(), lines),
        None => {
            eprintln!("the test bed's window did not end within {} seconds and was stopped", CHILD_WAIT.as_secs());
            (false, lines)
        }
    }
}

fn runs() -> Result<Vec<(String, String)>, String> {
    let asked: Vec<String> = std::env::args().skip(1).collect();
    let unknown: Vec<&String> = asked.iter().filter(|arg| way_named(arg).is_none() && !WINDOWS.contains(&arg.as_str())).collect();
    if !unknown.is_empty() {
        return Err(format!("the bed knows the framings {:?} and the windows {WINDOWS:?}, not {unknown:?}", WAYS.map(|(name, _)| name)));
    }
    let mut ways: Vec<String> = asked.iter().filter(|arg| way_named(arg).is_some()).cloned().collect();
    let mut windows: Vec<String> = asked.iter().filter(|arg| WINDOWS.contains(&arg.as_str())).cloned().collect();
    if ways.is_empty() {
        ways = WAYS.iter().filter(|(_, way)| !matches!(way, Way::Hash | Way::Nonce)).map(|(name, _)| (*name).to_owned()).collect();
    }
    if windows.is_empty() {
        windows = WINDOWS.map(str::to_owned).to_vec();
    }
    Ok(ways.iter().flat_map(|way| windows.iter().map(move |window| (way.clone(), window.clone()))).collect())
}

fn main() -> ExitCode {
    if let Some(folder) = std::env::var_os(SCRATCH) {
        let way = std::env::var(FRAMING).ok().and_then(|name| way_named(&name)).expect("the framing to try");
        let window = std::env::var(WINDOW).expect("the window's policy to try");
        return bed(&PathBuf::from(folder), way, &window);
    }
    let runs = match runs() {
        Ok(runs) => runs,
        Err(why) => {
            eprintln!("{why}");
            return ExitCode::from(2);
        }
    };
    let mut sealed = true;
    let mut summary = Vec::new();
    for (way, window) in &runs {
        println!("\n## {way} framing, {window} window policy\n");
        let (passed, lines) = scratched(way, window);
        sealed &= passed;
        summary.push(format!("{way} / {window}: {}\n  {}", if passed { "sealed" } else { "NOT sealed" }, lines.join("\n  ")));
    }
    println!("\n## Summary\n\n{}", summary.join("\n"));
    if sealed { ExitCode::SUCCESS } else { ExitCode::FAILURE }
}
