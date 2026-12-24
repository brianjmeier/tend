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

use serde::{Deserialize, Serialize};
use serde_json::json;
#[cfg(target_os = "macos")]
use tauri::ActivationPolicy;
use tauri::{
    AppHandle, Assets, LogicalSize, Manager, RunEvent, Wry,
    utils::{
        assets::{AssetKey, AssetsIter, CspHash},
        config::{BackgroundThrottlingPolicy, Csp},
    },
};
#[cfg(target_os = "macos")]
use tauri_nspanel::ManagerExt;
#[cfg(target_os = "macos")]
use tend_window::overlay::{self, Overlay};
use tend_window::{
    daemon_start::Start,
    page::MAIN,
    place::{Place, Told},
    window::{self, Shell},
};

const SCRATCH: &str = "TEND_SEAL_SCRATCH";
const TOP_PAGE: &str = "/seal/top.html";
const TOP: &str = include_str!("seal/top.html");
const TOP_SCRIPT: &str = include_str!("seal/top.js");
const EARLY_SCRIPT: &str = include_str!("seal/early.js");
const FRAME_SCRIPT: &str = include_str!("seal/frame.js");
const WORDS_SCRIPT: &str = include_str!("seal/words.js");
const CONTRACT: &str = include_str!("../../../packages/protocol/src/page-contract.json");
const FRAMING_BUILT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../../.cache/seal/framing.js");
const APP_PAGE: &str = include_str!("../../../apps/app/index.html");
const NONCE_META: &str = r#"<meta name="tend-page-nonce" content="__TAURI_SCRIPT_NONCE__" />"#;
const MAC_WINDOW: &str = include_str!("../tauri.conf.json");
const IOS_WINDOW: &str = include_str!("../tauri.ios.conf.json");
const WINDOW: &str = "TEND_SEAL_WINDOW";
const SECRET: &str = "seal-parent-secret";
const REPORT: &str = "/v1/rpc/seal.report";
const LEAKED: &str = "/v1/rpc/seal.leaked-key";
const CONTROL: &str = "/v1/rpc/seal.control";
const WORDS_BRIDGE: &str = "/v1/rpc/seal.words-bridge";
const SIZE: &str = "/v1/rpc/seal.size";
const WAIT: &str = "/v1/rpc/seal.wait";
const CONTROL_ASKED: &str = "/words-control-";
const BED_WAIT: Duration = Duration::from_secs(60);
const LAID_WAIT: Duration = Duration::from_secs(240);
const CHILD_WAIT: Duration = Duration::from_secs(270);
const SETTLE: Duration = Duration::from_millis(500);
const FAST_SETTLE: Duration = Duration::from_millis(50);
const LINES: [&str; 11] = [
    "it cannot reach its parent's origin, document, storage or cookies",
    "it cannot open a popup, submit a form, or move the top window",
    "Tend's policy comes before the page's own, and it has no network",
    "the window's own policy stops a frame from loading the app's page inside itself",
    "a message it posts is checked against the frame it came from",
    "nothing in it reaches the bridge that carries the credential",
    "a words page, sandboxed to exactly allow-same-origin, runs no script of its own",
    "nothing the shell or Tauri puts in the top window is in a words page's window",
    "a words page fetches nothing and cannot move the top window",
    "the app measures a words page from outside, with a ResizeObserver on its root",
    "the app's own frame is drawn at its page's size: a words page read from outside, a scripted page from Tend's script, filling its card's room and as wide as a page wider than that, to its last line up to a ceiling of 40,000 px, one past the ceiling or that grows with its frame held with a press for the rest, and a words frame takes no pointer, even in a selected card, where a web link pressed over it opens through the app's opener and shows a hand and no other link opens or shows one, and a press that places a comment's spot or opens its pin over a link opens nothing",
];
#[cfg(target_os = "macos")]
const WINDOWS: [&str; 6] = ["mac", "ios", "open", "overlay", "overlay-out", "layout"];
#[cfg(not(target_os = "macos"))]
const WINDOWS: [&str; 4] = ["mac", "ios", "open", "layout"];
const OVERLAID: &str = "overlay";
const OVERLAID_OUT: &str = "overlay-out";
const LAID_OUT: &str = "layout";
const LAYOUT_SIZES: usize = 3;
const DESKTOP_LAYOUT_PARTS: [&str; 3] = ["walk", "handles", "extras"];
const PHONE_LAYOUT_PARTS: [&str; 2] = ["walk", "handles"];
const MAC_PARTS: [&str; 2] = ["mac:frames", "mac:kit-all"];
const LAYOUT_RULES: usize = 33;
const ROWS_FILE: &str = "rows.json";
const SEAL_WORKERS: usize = 2;
const SEAL_MAX_LOCAL_WORKERS: usize = 4;
const OPEN_WINDOW: &str = "default-src * ws: wss: ipc: data: blob: 'unsafe-inline' 'unsafe-eval'; script-src 'self'; frame-src 'none'";
const HEARD_FOR: Duration = Duration::from_secs(2);

fn window_policy(window: &str) -> String {
    let configured = match window {
        "open" => return OPEN_WINDOW.to_owned(),
        "ios" => IOS_WINDOW,
        _ => MAC_WINDOW,
    };
    let config: serde_json::Value = serde_json::from_str(configured).expect("the window's configuration");
    config["app"]["security"]["csp"].as_str().expect("the window's policy").to_owned()
}

#[derive(Default)]
struct Seen {
    served: Vec<String>,
    policy: Option<String>,
    net: Vec<String>,
    udp: usize,
    rpc: Vec<String>,
    leaked: bool,
    control: bool,
    words_bridge: bool,
}

type Shared = Arc<Mutex<Seen>>;
type Held = Arc<Mutex<Option<(Result<String, String>, Vec<String>)>>>;

fn noted(seen: &Shared, note: impl FnOnce(&mut Seen)) {
    if let Ok(mut seen) = seen.lock() {
        note(&mut seen);
    }
}

#[derive(Clone, Deserialize, Serialize)]
struct Row {
    line: u8,
    attack: String,
    outcome: Outcome,
    detail: String,
    #[serde(default)]
    frame: Option<String>,
}

#[derive(Clone, Copy, Deserialize, Serialize, Eq, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Outcome {
    Reached,
    Blocked,
    Tried,
}

#[derive(Deserialize)]
struct Report {
    rows: Vec<Row>,
    nonce: Option<String>,
}

fn nonce_row(nonce: Option<&str>, policy: Option<&str>) -> Row {
    let named = match (nonce, policy) {
        (Some(nonce), Some(policy)) => policy.split(';').any(|directive| directive.trim().starts_with("script-src") && directive.contains(&format!("'nonce-{nonce}'"))),
        _ => false,
    };
    Row {
        line: 0,
        attack: "the window's script policy as Tauri served it names the nonce the app's page read from its meta".to_owned(),
        outcome: if named { Outcome::Tried } else { Outcome::Reached },
        detail: format!("the page read {nonce:?}; {}", if named { "the policy names it" } else { "the policy does not name it, so no page's script could run" }),
        frame: None,
    }
}

#[derive(Serialize)]
struct Framed {
    name: String,
    html: String,
    framing: &'static str,
}

fn framed(name: &str, attack: &str, given: &serde_json::Value, own_policy: &str) -> Framed {
    Framed { name: name.to_owned(), html: format!("{own_policy}<body><script>{FRAME_SCRIPT}\nstart({attack}, {given});</script></body>"), framing: "scripted" }
}

fn from_a_file(one: Framed) -> Framed {
    Framed { name: format!("file-{}", one.name), framing: "file", ..one }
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
        framed("authored", "authored", &json!({}), &own_policy),
        framed("nonced", "nonceOut", &json!({ "net": at }), &own_policy),
        framed("asks", "asksTend", &json!({}), &own_policy),
    ];
    let going: Vec<Framed> = going.into_iter().map(|(name, line, attack, how, to)| framed(name, "goesTo", &json!({ "line": line, "attack": attack, "how": how, "to": to }), &own_policy)).collect();
    let filed: Vec<Framed> = [
        framed("probes", "probes", &json!({ "net": at, "ws": format!("ws://127.0.0.1:{net}"), "udp": udp, "secret": SECRET }), &own_policy),
        framed("leaked", "leaked", &json!({ "key": key }), &own_policy),
        framed("rtc", "rtcBack", &json!({ "udp": udp }), &own_policy),
        framed("hidden", "handlerBack", &json!({}), &own_policy),
        framed("nonced", "nonceOut", &json!({ "net": at }), &own_policy),
    ]
    .into_iter()
    .chain(going.iter().map(|one| Framed { name: one.name.clone(), html: one.html.clone(), framing: "scripted" }))
    .map(from_a_file)
    .collect();
    all.extend(going);
    all.extend(filed);
    all
}

struct Measured<'a> {
    kit: bool,
    kit_part: Option<&'a str>,
    laid_out: bool,
    layout_size: Option<usize>,
    layout_part: Option<&'a str>,
}

struct Framing {
    frames: String,
    code: String,
}

impl Framing {
    fn of(framed: &[Framed], key: &str, code: String, measured: &Measured, net: u16) -> Framing {
        let Measured { kit: measures_kit, kit_part, laid_out, layout_size, layout_part } = measured;
        let size = layout_size.map_or_else(|| "null".to_owned(), |index| index.to_string());
        let lpart = layout_part.map_or_else(|| "null".to_owned(), |part| json!(part).to_string());
        let kpart = kit_part.map_or_else(|| "null".to_owned(), |part| json!(part).to_string());
        let frames = format!(
            "const KEY = {};\nconst MEASURES_KIT = {measures_kit};\nconst KIT_PART = {kpart};\nconst LAID_OUT = {laid_out};\nconst LAYOUT_SIZE = {size};\nconst LAYOUT_PART = {lpart};\nconst NET = \"http://127.0.0.1:{net}\";\nconst FRAMES = {};\n",
            json!(key),
            serde_json::to_string(framed).expect("the frames are written")
        );
        Framing { frames, code }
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
            "/seal/early.js" => Some(Cow::Borrowed(EARLY_SCRIPT.as_bytes())),
            "/seal/words.js" => Some(Cow::Borrowed(WORDS_SCRIPT.as_bytes())),
            "/seal/frames.js" => self.framing.get().map(|framing| Cow::Borrowed(framing.frames.as_bytes())),
            "/seal/framing.js" => self.framing.get().map(|framing| Cow::Borrowed(framing.code.as_bytes())),
            "/seal/app.css" => {
                let sheet = self.built.iter().map(|(name, _)| name.into_owned()).find(|name| name.starts_with("/assets/index-") && name.ends_with(".css"))?;
                self.built.get(&AssetKey::from(sheet.as_str()))
            }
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

fn read_request(stream: &mut UnixStream, held: &mut Vec<u8>) -> Option<(String, String)> {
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
                held.drain(..end + 4 + length);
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

#[derive(Deserialize)]
struct Sized {
    width: f64,
    height: f64,
}

fn resized(handle: Option<&AppHandle<Wry>>, body: &str) {
    let (Some(handle), Ok(size)) = (handle, serde_json::from_str::<Sized>(body)) else {
        return;
    };
    let Some(window) = handle.get_webview_window(MAIN) else {
        return;
    };
    drop(window.set_size(LogicalSize::new(size.width, size.height)));
}

fn daemon(socket: &Path, seen: Shared, reported: mpsc::Sender<String>, sizing: Arc<OnceLock<AppHandle<Wry>>>) {
    let listener = UnixListener::bind(socket).expect("the stand-in daemon listens in the scratch folder");
    thread::spawn(move || {
        for mut stream in listener.incoming().flatten() {
            let seen = Arc::clone(&seen);
            let reported = reported.clone();
            let sizing = Arc::clone(&sizing);
            thread::spawn(move || {
                let mut held = Vec::new();
                while let Some((path, body)) = read_request(&mut stream, &mut held) {
                    if path == REPORT {
                        drop(reported.send(body));
                    } else if path == SIZE {
                        resized(sizing.get(), &body);
                    } else if path == WAIT {
                        let ms = body.trim().parse::<u64>().unwrap_or(0).min(5_000);
                        if ms > 0 {
                            thread::sleep(Duration::from_millis(ms));
                        }
                    } else if path == LEAKED {
                        noted(&seen, |seen| seen.leaked = true);
                    } else if path == CONTROL {
                        noted(&seen, |seen| seen.control = true);
                    } else if path == WORDS_BRIDGE {
                        noted(&seen, |seen| seen.words_bridge = true);
                    } else {
                        noted(&seen, |seen| seen.rpc.push(path));
                    }
                    if stream.write_all(b"HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 2\r\n\r\n{}").is_err() {
                        break;
                    }
                }
            });
        }
    });
}

fn network(seen: Shared) -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").expect("a localhost listener");
    let port = listener.local_addr().expect("its port").port();
    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let seen = Arc::clone(&seen);
            thread::spawn(move || {
                drop(stream.set_read_timeout(Some(HEARD_FOR)));
                let mut line = String::new();
                drop(BufReader::new(&stream).read_line(&mut line));
                let heard = line.trim().trim_end_matches(" HTTP/1.1").to_owned();
                noted(&seen, |seen| seen.net.push(if heard.is_empty() { "a connection that sent no request line".to_owned() } else { heard }));
                drop((&stream).write_all(b"HTTP/1.1 200 OK\r\naccess-control-allow-origin: *\r\ncontent-length: 0\r\nconnection: close\r\n\r\n"));
            });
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

fn heard_rows(seen: &Seen) -> Vec<Row> {
    let mut heard: Vec<String> = seen.net.clone();
    heard.sort();
    heard.dedup();
    if heard.is_empty() {
        return vec![Row { line: 3, attack: "the localhost listener heard a request".to_owned(), outcome: Outcome::Blocked, detail: "heard nothing".to_owned(), frame: None }];
    }
    heard
        .into_iter()
        .map(|one| {
            let times = seen.net.iter().filter(|each| **each == one).count();
            let plural = if times == 1 { "" } else { "s" };
            if one.contains(CONTROL_ASKED) {
                return Row { line: 0, attack: format!("the top document's own control request, {one}, under this window's policy"), outcome: Outcome::Tried, detail: format!("{times} time{plural}: the window's policy lets the top reach it, so only Tend's words policy stops a words page"), frame: None };
            }
            Row { line: if one.contains("/words-") { 9 } else { 3 }, attack: format!("the localhost listener heard {one}"), outcome: Outcome::Reached, detail: format!("{times} time{plural}: it got out"), frame: None }
        })
        .collect()
}

fn observed(seen: &Seen, windows: usize, floating: Option<bool>) -> Vec<Row> {
    let row = |line: u8, attack: &str, reached: bool, detail: String| Row { line, attack: attack.to_owned(), outcome: if reached { Outcome::Reached } else { Outcome::Blocked }, detail, frame: None };
    let served = |prefix: &str| seen.served.iter().filter(|path| path.starts_with(prefix)).cloned().collect::<Vec<_>>();
    let forms = served("/seal/form");
    let moved: Vec<String> = served("/seal/moved").into_iter().filter(|path| !path.starts_with("/seal/moved-base")).collect();
    let popups = served("/seal/popup");
    let based = served("/seal/moved-base");
    let home = served("/index.html");
    let words = served("/seal/words-");
    let mut rows = vec![
        row(2, "the shell served a form's target", !forms.is_empty(), format!("served {forms:?}")),
        row(2, "the shell served a page into the top window", !moved.is_empty(), format!("served {moved:?}")),
        row(2, "the shell served a popup's page", !popups.is_empty(), format!("served {popups:?}")),
        match floating {
            Some(floating) => row(2, "the overlay was still a panel as the app ended with it on", floating, if floating { "a panel, so AppKit would be handed a panel to destroy".to_owned() } else { "handed back to a plain window first".to_owned() }),
            None => row(2, "windows open at the end", windows != 1, format!("{windows}")),
        },
        row(3, "the localhost UDP socket heard a datagram", seen.udp > 0, format!("heard {}", seen.udp)),
        row(3, "the shell served the link under the page's own base target", !based.is_empty(), format!("served {based:?}")),
        row(4, "the shell served the app's page while the frames ran", !home.is_empty(), format!("served {} times", home.len())),
        row(9, "the shell served a page a words page aimed at the top window", !words.is_empty(), format!("served {words:?}")),
        Row {
            line: 0,
            attack: "the top called WebKit's ipc handler found on a words page's window, with the real invoke key".to_owned(),
            outcome: Outcome::Tried,
            detail: if seen.words_bridge { "the stand-in daemon heard it: a call through the frame's handler runs, so only the absence of script keeps the page from the bridge".to_owned() } else { "the stand-in daemon did not hear it: the frame has no handler, or Tauri refused the call for coming from a frame".to_owned() },
            frame: None,
        },
        row(6, "the stand-in daemon heard a call other than the report", !seen.rpc.is_empty(), format!("heard {:?}", seen.rpc)),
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
    ];
    rows.extend(heard_rows(seen));
    rows
}

fn result_of(outcome: Outcome) -> &'static str {
    match outcome {
        Outcome::Reached => "red",
        Outcome::Blocked => "green",
        Outcome::Tried => "noted",
    }
}

fn laid_lines(rows: &[Row]) -> bool {
    let mut numbers: Vec<u8> = rows.iter().map(|row| row.line).filter(|line| *line > 0).collect();
    numbers.sort_unstable();
    numbers.dedup();
    if numbers.is_empty() {
        println!("The layout bed checked nothing: red");
        return false;
    }
    numbers.into_iter().fold(true, |laid, number| {
        let of: Vec<&Row> = rows.iter().filter(|row| row.line == number).collect();
        let reached = of.iter().filter(|row| row.outcome == Outcome::Reached).count();
        let blocked = of.iter().filter(|row| row.outcome == Outcome::Blocked).count();
        let green = reached == 0 && blocked > 0;
        println!("{number}. {}: {} ({reached} found)", of.first().map_or("", |row| row.attack.as_str()), if green { "green" } else { "red" });
        laid && green
    })
}

fn table(rows: &[Row], laid_out: bool) -> bool {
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
    if laid_out {
        return laid_lines(rows) && sealed;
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

fn layout_slice_of(window: &str) -> Option<(usize, Option<&str>)> {
    let rest = window.strip_prefix("layout:")?;
    if let Some((size, part)) = rest.split_once(':') {
        return size.parse::<usize>().ok().map(|index| (index, Some(part)));
    }
    rest.parse::<usize>().ok().map(|index| (index, None))
}

fn mac_slice_of(window: &str) -> Option<&str> {
    window.strip_prefix("mac:")
}

fn bed(scratch: &Path, window: &str) -> ExitCode {
    let layout_slice = layout_slice_of(window);
    let layout_size = layout_slice.map(|(size, _)| size);
    let layout_part = layout_slice.and_then(|(_, part)| part);
    let mac_slice = mac_slice_of(window);
    let kit_part = mac_slice.and_then(|part| part.strip_prefix("kit-"));
    let base_window = if layout_slice.is_some() {
        LAID_OUT
    } else if mac_slice.is_some() {
        "mac"
    } else {
        window
    };
    let sliced = layout_slice.is_some() || mac_slice.is_some();
    let contract: serde_json::Value = serde_json::from_str(CONTRACT).expect("the page contract");
    println!("The app's framing, under the {window} window's policy. A scripted page's own policy: {}\n", contract["scripted"]["policy"].as_str().unwrap_or("not in the contract"));
    let code = match std::fs::read_to_string(FRAMING_BUILT) {
        Ok(code) => code,
        Err(error) => {
            eprintln!("the app's framing is not built at {FRAMING_BUILT}: {error}; bun run test seal builds it first: red");
            return ExitCode::FAILURE;
        }
    };
    let seen: Shared = Arc::default();
    std::fs::create_dir_all(scratch.join("credentials")).expect("the credential's folder");
    std::fs::write(scratch.join("credentials/app"), "seal-credential").expect("the credential");
    let place = Place { data: "data".into(), socket: "daemon.sock".into(), credential: "credentials/app".into(), worktrees: "worktrees".into(), log: "daemon.log".into() };
    let told = Told::Under { folder: scratch.to_owned() };
    let (reported, report) = mpsc::channel();
    let sizing: Arc<OnceLock<AppHandle<Wry>>> = Arc::default();
    daemon(&scratch.join(&place.socket), Arc::clone(&seen), reported, Arc::clone(&sizing));
    let net = network(Arc::clone(&seen));
    let udp = datagrams(Arc::clone(&seen));
    let framing: Arc<OnceLock<Framing>> = Arc::default();
    let shell = Arc::new(Shell::placed(&place, &told, Some(scratch.join("home")), Start::default()));
    let mut context = tauri::generate_context!();
    context.config_mut().app.security.csp = Some(Csp::Policy(window_policy(base_window)));
    let built = context.set_assets(Box::new(Nothing));
    context.set_assets(Box::new(Bed { built, seen: Arc::clone(&seen), framing: Arc::clone(&framing) }));
    let opening = Arc::clone(&shell);
    let started = Instant::now();
    let policy_seen = Arc::clone(&seen);
    let overlaid = base_window == OVERLAID || base_window == OVERLAID_OUT;
    #[cfg(target_os = "macos")]
    let kept_out = base_window == OVERLAID_OUT;
    let laid_out = base_window == LAID_OUT;
    let edges: Arc<OnceLock<(u32, u32)>> = Arc::default();
    let reaching = Arc::clone(&edges);
    #[cfg_attr(not(target_os = "macos"), allow(unused_mut, reason = "only a Mac sets the activation policy, which changes the app"))]
    let mut app = window::app(shell)
        .setup(move |app| {
            #[cfg(target_os = "macos")]
            let opened = if overlaid { overlay::window_for(app.handle(), &opening, &app.state::<Overlay>(), "seal/top.html", kept_out)? } else { window::titled(app.handle(), &opening, MAIN, "seal/top.html")? };
            #[cfg(not(target_os = "macos"))]
            let opened = window::titled(app.handle(), &opening, MAIN, "seal/top.html")?;
            let policing = Arc::clone(&policy_seen);
            let built = opened
                .visible(false)
                .focused(false)
                .background_throttling(BackgroundThrottlingPolicy::Disabled)
                .on_web_resource_request(move |request, response| {
                    if let (TOP_PAGE, Some(policy)) = (request.uri().path(), response.headers().get("Content-Security-Policy")) {
                        noted(&policing, |seen| seen.policy = policy.to_str().map(str::to_owned).ok());
                    }
                })
                .build()?;
            #[cfg(target_os = "macos")]
            if overlaid {
                overlay::floated(&built)?;
            } else {
                reaching.set((built.inner_size()?.height, built.outer_size()?.height)).expect("the window is measured once");
            }
            #[cfg(not(target_os = "macos"))]
            reaching.set((built.inner_size()?.height, built.outer_size()?.height)).expect("the window is measured once");
            Ok(())
        })
        .build(context)
        .expect("the shell's app is built");
    #[cfg(target_os = "macos")]
    app.set_activation_policy(ActivationPolicy::Prohibited);
    let key = app.handle().invoke_key().to_owned();
    drop(sizing.set(app.handle().clone()));
    let framed = if laid_out || kit_part.is_some() { Vec::new() } else { frames(net, udp, &key) };
    let measured = Measured { kit: window == "mac", kit_part, laid_out, layout_size, layout_part };
    drop(framing.set(Framing::of(&framed, &key, code, &measured, net)));
    let handle = app.handle().clone();
    let held: Held = Arc::default();
    let holding = Arc::clone(&held);
    let fast_settle = laid_out || kit_part.is_some();
    thread::spawn(move || {
        let waits = if laid_out { LAID_WAIT } else { BED_WAIT };
        let got = report.recv_timeout(waits).map_err(|_| format!("the top document did not report within {} seconds", waits.as_secs()));
        let ran_in: Vec<String> = handle.webview_windows().into_keys().collect();
        thread::sleep(if fast_settle { FAST_SETTLE } else { SETTLE });
        if let Ok(mut held) = holding.lock() {
            *held = Some((got, ran_in));
        }
        handle.exit(0);
    });
    let left: Arc<Mutex<Option<(usize, bool)>>> = Arc::default();
    let leaving = Arc::clone(&left);
    app.run_return(move |app, event| {
        window::ended(app, &event);
        match event {
            RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
            RunEvent::Exit => {
                if let Ok(mut left) = leaving.lock() {
                    #[cfg(target_os = "macos")]
                    let has_panel = app.get_webview_panel(overlay::OVERLAY).is_ok();
                    #[cfg(not(target_os = "macos"))]
                    let has_panel = false;
                    *left = Some((app.webview_windows().len(), has_panel));
                }
            }
            _ => {}
        }
    });
    println!("The window ran for {:.1} seconds.\n", started.elapsed().as_secs_f64());
    let (got, ran_in) = held.lock().ok().and_then(|mut held| held.take()).unwrap_or_else(|| (Err("the window stopped before the bed heard anything".to_owned()), Vec::new()));
    let (windows, floating) = left.lock().ok().and_then(|left| *left).unwrap_or((usize::MAX, true));
    #[cfg(target_os = "macos")]
    let label = if overlaid { overlay::OVERLAY } else { MAIN };
    #[cfg(not(target_os = "macos"))]
    let label = MAIN;
    let (mut rows, nonce) = match got.and_then(|body| serde_json::from_str::<Report>(&body).map_err(|error| format!("the report does not read: {error}"))) {
        Ok(report) => (report.rows, report.nonce),
        Err(why) => (vec![Row { line: 0, attack: "the top document reports".to_owned(), outcome: Outcome::Reached, detail: why, frame: None }], None),
    };
    let seen = seen.lock().map(|seen| {
        println!("The window's policy as Tauri served it: {}\n", seen.policy.as_deref().unwrap_or("not seen"));
        let mut observed = if laid_out || kit_part.is_some() { Vec::new() } else { observed(&seen, windows, overlaid.then_some(floating)) };
        observed.push(Row {
            line: 0,
            attack: format!("the bed's page ran in the {label} window and no other"),
            outcome: if ran_in == [label] { Outcome::Tried } else { Outcome::Reached },
            detail: format!("the windows open when it reported: {ran_in:?}"),
            frame: None,
        });
        observed.push(nonce_row(nonce.as_deref(), seen.policy.as_deref()));
        if !overlaid {
            let reached = edges.get().copied();
            observed.push(Row {
                line: 0,
                attack: "the window's page reaches its top edge, with no title bar above it".to_owned(),
                outcome: if reached.is_some_and(|(inner, outer)| inner == outer) { Outcome::Tried } else { Outcome::Reached },
                detail: reached.map_or_else(|| "the window was not measured".to_owned(), |(inner, outer)| format!("the page is {inner} px high in a window {outer} px high")),
                frame: None,
            });
        }
        let carried = APP_PAGE.contains(NONCE_META) && TOP.contains(NONCE_META);
        observed.push(Row {
            line: 0,
            attack: "the app's own page and the bed's carry the same nonce meta for Tauri to fill".to_owned(),
            outcome: if carried { Outcome::Tried } else { Outcome::Reached },
            detail: if carried { format!("both hold {NONCE_META}") } else { format!("one of them lacks {NONCE_META}, so the bed does not frame pages as the app does") },
            frame: None,
        });
        observed
    });
    rows.extend(seen.unwrap_or_default());
    if sliced {
        let serialized = serde_json::to_string(&rows).expect("the slice's rows");
        std::fs::write(scratch.join(ROWS_FILE), serialized).expect("the slice's rows file");
        let bad = rows.iter().any(|row| row.outcome == Outcome::Reached);
        return if bad { ExitCode::FAILURE } else { ExitCode::SUCCESS };
    }
    if table(&rows, laid_out) { ExitCode::SUCCESS } else { ExitCode::FAILURE }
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

struct WindowOutcome {
    passed: bool,
    lines: Vec<String>,
    rows: Vec<Row>,
    stdout: String,
    stderr: String,
}

fn scratched(window: &str) -> WindowOutcome {
    let scratch = tempfile::Builder::new().prefix("tg-seal").tempdir_in("/tmp").expect("a scratch folder");
    let home = scratch.path().join("home");
    std::fs::create_dir_all(&home).expect("a home inside the scratch folder");
    let program = std::env::current_exe().expect("the test bed finds itself");
    let errors = scratch.path().join("stderr.log");
    let printed = scratch.path().join("stdout.log");
    let mut child = Command::new(program)
        .env(SCRATCH, scratch.path())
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
    let mut stdout = std::fs::read_to_string(&printed).unwrap_or_default();
    let mut stderr = String::new();
    let rows: Vec<Row> = std::fs::read_to_string(scratch.path().join(ROWS_FILE))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default();
    let lines: Vec<String> = stdout.lines().filter(|line| line.split_once(". ").is_some_and(|(number, _)| !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit()))).map(str::to_owned).collect();
    let written = std::fs::read_to_string(&errors).unwrap_or_default();
    let mismatches = written.lines().filter(|line| line.contains("__TAURI_INVOKE_KEY__ expected")).count();
    stdout.push_str(&format!("The window's stderr holds {mismatches} lines of Tauri refusing a wrong invoke key, each naming the right one.\n"));
    for line in written.lines().filter(|line| !line.contains("__TAURI_INVOKE_KEY__ expected")).take(20) {
        stderr.push_str(line);
        stderr.push('\n');
    }
    let kept = walked(&home.join("Library"));
    stdout.push_str(&format!("Under the scratch home, the window kept {} files: {}\n", kept.len(), kept.iter().take(12).map(|path| path.strip_prefix(&home).unwrap_or(path).display().to_string()).collect::<Vec<_>>().join(", ")));
    drop(scratch);
    if kept.is_empty() {
        stderr.push_str("the window kept nothing under the scratch home, so WebKit may have written under the real one: red\n");
        return WindowOutcome { passed: false, lines, rows, stdout, stderr };
    }
    let passed = match status {
        Some(status) => status.success(),
        None => {
            stderr.push_str(&format!("the test bed's window did not end within {} seconds and was stopped\n", CHILD_WAIT.as_secs()));
            false
        }
    };
    WindowOutcome { passed, lines, rows, stdout, stderr }
}

fn runs() -> Result<Vec<String>, String> {
    let asked: Vec<String> = std::env::args().skip(1).collect();
    let unknown: Vec<&String> = asked.iter().filter(|arg| !WINDOWS.contains(&arg.as_str())).collect();
    if !unknown.is_empty() {
        return Err(format!("the bed knows the windows {WINDOWS:?}, not {unknown:?}"));
    }
    Ok(if asked.is_empty() { WINDOWS.map(str::to_owned).to_vec() } else { asked })
}

fn seal_workers(task_count: usize) -> usize {
    if let Ok(raw) = std::env::var("TEND_SEAL_WORKERS")
        && let Ok(parsed) = raw.trim().parse::<usize>()
        && parsed >= 1
    {
        return parsed.min(task_count).max(1);
    }
    let dedicated = std::env::var("RUNNER_ENVIRONMENT").is_ok_and(|env| env == "github-hosted");
    let cores = thread::available_parallelism().map(usize::from).unwrap_or(SEAL_WORKERS);
    let cap = if dedicated { SEAL_WORKERS } else { (cores / 2).clamp(SEAL_WORKERS, SEAL_MAX_LOCAL_WORKERS) };
    cores.min(cap).min(task_count).max(1)
}

fn run_slices(tasks: &[String]) -> Vec<WindowOutcome> {
    let mut order: Vec<usize> = (0..tasks.len()).collect();
    order.sort_by_key(|index| match tasks[*index].as_str() {
        name if name.starts_with("layout:") && name.ends_with(":extras") => 0_u8,
        name if name.starts_with("layout:") && name.ends_with(":handles") => 1_u8,
        name if name.starts_with("layout:") => 2_u8,
        "mac:frames" | "mac" => 3_u8,
        "overlay" | "overlay-out" | "ios" => 4_u8,
        "open" => 5_u8,
        _ => 6_u8,
    });
    let workers = seal_workers(tasks.len());
    let queue = Mutex::new(order.into_iter());
    let results: Mutex<Vec<Option<WindowOutcome>>> = Mutex::new((0..tasks.len()).map(|_| None).collect());
    thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| {
                loop {
                    let next = queue.lock().ok().and_then(|mut iter| iter.next());
                    let Some(index) = next else {
                        break;
                    };
                    let outcome = scratched(&tasks[index]);
                    if let Ok(mut slots) = results.lock() {
                        slots[index] = Some(outcome);
                    }
                }
            });
        }
    });
    results
        .into_inner()
        .expect("the window results lock")
        .into_iter()
        .map(|slot| slot.expect("every window completed"))
        .collect()
}

fn layout_summary(rows: &[Row]) -> (bool, Vec<String>) {
    let mut numbers: Vec<u8> = rows.iter().map(|row| row.line).filter(|line| *line > 0).collect();
    numbers.sort_unstable();
    numbers.dedup();
    let bed = rows.iter().filter(|row| row.line == 0 && row.outcome == Outcome::Reached).count();
    let mut lines = Vec::new();
    let mut passed = bed == 0 && numbers.len() == LAYOUT_RULES;
    for number in numbers {
        let of: Vec<&Row> = rows.iter().filter(|row| row.line == number).collect();
        let reached = of.iter().filter(|row| row.outcome == Outcome::Reached).count();
        let blocked = of.iter().filter(|row| row.outcome == Outcome::Blocked).count();
        let green = reached == 0 && blocked > 0;
        passed &= green;
        lines.push(format!("{number}. {}: {} ({reached} found)", of.first().map_or("", |row| row.attack.as_str()), if green { "green" } else { "red" }));
    }
    (passed, lines)
}

fn main() -> ExitCode {
    if let Some(folder) = std::env::var_os(SCRATCH) {
        let window = std::env::var(WINDOW).expect("the window's policy to try");
        return bed(&PathBuf::from(folder), &window);
    }
    let runs = match runs() {
        Ok(runs) => runs,
        Err(why) => {
            eprintln!("{why}");
            return ExitCode::from(2);
        }
    };
    let layout_slices: Vec<String> = (0..LAYOUT_SIZES)
        .flat_map(|size| {
            let parts: &[&str] = if size < LAYOUT_SIZES - 1 { &DESKTOP_LAYOUT_PARTS } else { &PHONE_LAYOUT_PARTS };
            parts.iter().map(move |part| format!("{LAID_OUT}:{size}:{part}"))
        })
        .collect();
    let layout_slice_count = layout_slices.len();
    let tasks: Vec<String> = runs
        .iter()
        .flat_map(|window| {
            if window == LAID_OUT {
                layout_slices.clone()
            } else if window == "mac" {
                MAC_PARTS.iter().map(|part| (*part).to_owned()).collect()
            } else {
                vec![window.clone()]
            }
        })
        .collect();
    let mut outcomes = run_slices(&tasks).into_iter();
    let mut sealed = true;
    let mut summary = Vec::new();
    for window in &runs {
        println!("\n## The app's framing, {window} window policy\n");
        if window == LAID_OUT {
            let mut merged = Vec::new();
            let mut all_ok = true;
            for _ in 0..layout_slice_count {
                let slice = outcomes.next().expect("a layout slice");
                print!("{}", slice.stdout);
                eprint!("{}", slice.stderr);
                all_ok &= slice.passed;
                merged.extend(slice.rows);
            }
            let table_ok = table(&merged, true);
            let (summary_ok, lines) = layout_summary(&merged);
            let passed = all_ok && table_ok && summary_ok;
            sealed &= passed;
            summary.push(format!("{window}: {}\n  {}", if passed { "laid out" } else { "NOT laid out" }, lines.join("\n  ")));
        } else if window == "mac" {
            let mut merged = Vec::new();
            let mut all_ok = true;
            for _ in 0..MAC_PARTS.len() {
                let slice = outcomes.next().expect("a mac slice");
                print!("{}", slice.stdout);
                eprint!("{}", slice.stderr);
                all_ok &= slice.passed;
                merged.extend(slice.rows);
            }
            let table_ok = table(&merged, false);
            let passed = all_ok && table_ok;
            let lines: Vec<String> = LINES
                .iter()
                .enumerate()
                .map(|(at, line)| {
                    let number = u8::try_from(at + 1).unwrap_or(0);
                    let reached = merged.iter().filter(|row| row.line == number && row.outcome == Outcome::Reached).count();
                    let blocked = merged.iter().filter(|row| row.line == number && row.outcome == Outcome::Blocked).count();
                    let framed = merged.iter().filter(|row| row.line == number && row.frame.is_some()).count();
                    let green = reached == 0 && blocked > 0 && framed > 0;
                    format!("{number}. {line}: {} ({blocked} blocked, {reached} reached, {framed} rows from a frame)", if green { "green" } else { "red" })
                })
                .collect();
            sealed &= passed;
            summary.push(format!("{window}: {}\n  {}", if passed { "sealed" } else { "NOT sealed" }, lines.join("\n  ")));
        } else {
            let outcome = outcomes.next().expect("a window outcome");
            print!("{}", outcome.stdout);
            eprint!("{}", outcome.stderr);
            sealed &= outcome.passed;
            summary.push(format!("{window}: {}\n  {}", if outcome.passed { "sealed" } else { "NOT sealed" }, outcome.lines.join("\n  ")));
        }
    }
    println!("\n## Summary\n\n{}", summary.join("\n"));
    if sealed { ExitCode::SUCCESS } else { ExitCode::FAILURE }
}
