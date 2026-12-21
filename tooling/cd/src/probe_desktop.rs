//! Native Rust async desktop upgrade probe (`tend-cd probe desktop`).
//!
//! Full parity replacement for `tooling/release/desktop-upgrade.py`, `home_requests.py`,
//! and `personal_upgrade.py`:
//! - APFS `clonefile(2)` fixture setup (<2ms instead of `shutil.copytree`)
//! - Native Tokio Unix-domain socket HTTP/1.1 client + event-driven stream proxy
//! - In-process Hyper HTTP/1.1 feed server on `127.0.0.1:0`
//! - Async restart supervisor & early-crash detection

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, anyhow, bail};
use bytes::Bytes;
use http_body_util::{BodyExt, Full};
use hyper::body::Incoming;
use hyper::server::conn::http1 as server_http1;
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, UnixListener, UnixStream};
use tokio::process::{Child, Command};
use tokio::sync::{Notify, oneshot};

use crate::apfs::{CloneMethod, ScratchDir, clone_path, random_hex};
use crate::plan::SemVer;

#[cfg(target_os = "macos")]
const APP_DIR: &str = "Tend.app";
#[cfg(not(target_os = "macos"))]
const APP_DIR: &str = "Tend";

#[cfg(target_os = "macos")]
const BIN_REL: &str = "Contents/MacOS";
#[cfg(not(target_os = "macos"))]
const BIN_REL: &str = "bin";

#[cfg(target_os = "macos")]
const SHARE_REL: &str = "Contents/Resources";
#[cfg(not(target_os = "macos"))]
const SHARE_REL: &str = "share/tend";

const PERSONAL_TOOLKIT: &str = r#"import { defineToolkit, done } from "tend"
import { label } from "../label"

export default defineToolkit({
  id: "lantern", name: label, needs: "Uses the local label.",
  settings: [{
    shownOn: "page", job: "machines", id: "lantern.wick", label: "The lantern's wick", default: "wick",
    control: { kind: "text", trims: true }, refuses: () => null, critical: { why: "it names the wick" },
  }],
  secrets: [], listens: [], words: {}, publishes: {},
  tools: { read: { says: "Reads the label.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("label", label) } },
  base: false, supervises: null, skills: [], components: {},
  ...{ results: [] }, ended: async () => {},
})
"#;

const TOOLKIT_OPENS: &str = "export default defineToolkit({\n";

const TOOLKIT_JOBS: &str = "  jobs: [],\n";

const TOOLKIT_WHY: &str = r#"critical: { why: "it names the wick" }"#;

const TOOLKIT_RUNS: &str = r#"critical: { why: "it names the wick", runs: "later" }"#;

const JOBS_FROM: SemVer = SemVer { major: 0, minor: 0, patch: 21 };

fn personal_toolkit(previous: SemVer) -> String {
    if previous < JOBS_FROM {
        PERSONAL_TOOLKIT.to_string()
    } else {
        PERSONAL_TOOLKIT
            .replacen(TOOLKIT_OPENS, &format!("{TOOLKIT_OPENS}{TOOLKIT_JOBS}"), 1)
            .replacen(TOOLKIT_WHY, TOOLKIT_RUNS, 1)
    }
}

const REQUIRED_PARAMS: &[(&str, &[&str])] = &[
    ("tendies", &[]),
    ("startHome", &["machine"]),
    ("programs", &["tendy", "executable"]),
    ("ladders", &["tendy"]),
    ("links", &[]),
    ("write", &["tendy", "id", "value"]),
    ("writeHere", &["id", "value"]),
    ("yours", &["machine"]),
    ("start", &["parent", "machine"]),
    ("say", &["tendy", "words", "id"]),
    ("transcript", &["tendy"]),
    ("keep", &["key", "value"]),
    ("kept", &["key"]),
];

#[derive(Debug, Clone, Deserialize)]
struct RenderedRequest {
    params: Vec<String>,
    procedure: String,
    input: Value,
}

#[derive(Debug, Clone, Deserialize)]
struct RenderedFile {
    version: String,
    requests: HashMap<String, RenderedRequest>,
}

#[derive(Debug, Clone)]
pub struct RequestCatalog {
    requests: HashMap<String, RenderedRequest>,
}

impl RequestCatalog {
    pub fn load_from_build(build_dir: &Path) -> Result<Self> {
        let path = build_dir.join("requests.json");
        if !path.is_file() {
            bail!(
                "{} carries no requests.json, the requests its Home reads",
                build_dir.display()
            );
        }
        let raw = fs::read_to_string(&path)
            .with_context(|| format!("read {}", path.display()))?;
        let parsed: RenderedFile = serde_json::from_str(&raw)
            .with_context(|| format!("{} is no rendering of the requests a Home reads", path.display()))?;
        let mut selected = HashMap::new();
        let mut missing = Vec::new();
        for &(name, expected_params) in REQUIRED_PARAMS {
            let Some(req) = parsed.requests.get(name) else {
                missing.push(name);
                continue;
            };
            let mut got: Vec<&str> = req.params.iter().map(String::as_str).collect();
            got.sort_unstable();
            let mut want: Vec<&str> = expected_params.to_vec();
            want.sort_unstable();
            if got != want {
                missing.push(name);
                continue;
            }
            selected.insert(name.to_string(), req.clone());
        }
        if !missing.is_empty() {
            bail!(
                "{} (Tend {}) offers no {} in the words a gate asks",
                path.display(),
                parsed.version,
                missing.join(", ")
            );
        }
        Ok(Self { requests: selected })
    }

    pub fn fill(&self, name: &str, values: &BTreeMap<String, Value>) -> Result<(String, Value)> {
        let req = self
            .requests
            .get(name)
            .with_context(|| format!("unknown Home request '{name}'"))?;
        let mut expected: Vec<&str> = req.params.iter().map(String::as_str).collect();
        expected.sort_unstable();
        let mut provided: Vec<&str> = values.keys().map(String::as_str).collect();
        provided.sort_unstable();
        if expected != provided {
            bail!(
                "{name} takes {}, and was given {}",
                expected.join(", "),
                provided.join(", ")
            );
        }
        let body = fill_value(&req.input, values)?;
        Ok((req.procedure.clone(), body))
    }
}

fn fill_value(value: &Value, values: &BTreeMap<String, Value>) -> Result<Value> {
    match value {
        Value::String(s) => {
            if let Some(param) = exact_placeholder(s) {
                let found = values
                    .get(param)
                    .with_context(|| format!("no value for {{{{{param}}}}}"))?;
                return Ok(found.clone());
            }
            if !s.contains("{{") {
                return Ok(Value::String(s.clone()));
            }
            let mut out = String::with_capacity(s.len());
            let mut rest = s.as_str();
            while let Some(open) = rest.find("{{") {
                out.push_str(&rest[..open]);
                let after = &rest[open + 2..];
                if let Some(close) = after.find("}}") {
                    let key = &after[..close];
                    if !key.is_empty() && key.bytes().all(|b| b.is_ascii_alphabetic()) {
                        let found = values
                            .get(key)
                            .with_context(|| format!("no value for {{{{{key}}}}}"))?;
                        let Some(text) = found.as_str() else {
                            bail!(
                                "{{{{{key}}}}} sits inside text, and its value {} is no text",
                                found
                            );
                        };
                        out.push_str(text);
                        rest = &after[close + 2..];
                        continue;
                    }
                }
                out.push_str("{{");
                rest = after;
            }
            out.push_str(rest);
            Ok(Value::String(out))
        }
        Value::Array(items) => {
            let mut out = Vec::with_capacity(items.len());
            for item in items {
                out.push(fill_value(item, values)?);
            }
            Ok(Value::Array(out))
        }
        Value::Object(map) => {
            let mut out = serde_json::Map::with_capacity(map.len());
            for (k, v) in map {
                out.insert(k.clone(), fill_value(v, values)?);
            }
            Ok(Value::Object(out))
        }
        other => Ok(other.clone()),
    }
}

fn exact_placeholder(s: &str) -> Option<&str> {
    let inner = s.strip_prefix("{{")?.strip_suffix("}}")?;
    if !inner.is_empty() && inner.bytes().all(|b| b.is_ascii_alphabetic()) {
        Some(inner)
    } else {
        None
    }
}

#[derive(Debug, Clone)]
pub struct DesktopProbeArgs {
    pub old_dir: PathBuf,
    pub new_dir: PathBuf,
    pub previous: SemVer,
    pub version: SemVer,
    pub driver: PathBuf,
    pub keep_scratch: bool,
    pub quiet: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct DesktopProbeReport {
    pub before_build: String,
    pub after_build: String,
    pub target: String,
    pub clone_method: String,
    pub elapsed_ms: u64,
}

fn host_manifest_target() -> String {
    if cfg!(target_os = "macos") {
        "darwin-aarch64".to_string()
    } else if cfg!(target_arch = "aarch64") {
        "linux-aarch64".to_string()
    } else {
        "linux-x86_64".to_string()
    }
}

/// Run the full isolated desktop in-place upgrade probe natively in Rust.
pub async fn run_desktop_probe(args: DesktopProbeArgs) -> Result<DesktopProbeReport> {
    let started = Instant::now();
    if args.previous >= args.version {
        bail!(
            "the proposed version {} must advance past {}",
            args.version,
            args.previous
        );
    }

    let old_dir = fs::canonicalize(&args.old_dir)
        .with_context(|| format!("missing old fixture {}", args.old_dir.display()))?;
    let new_dir = fs::canonicalize(&args.new_dir)
        .with_context(|| format!("missing new fixture {}", args.new_dir.display()))?;
    let driver = fs::canonicalize(&args.driver)
        .with_context(|| format!("missing driver {}", args.driver.display()))?;

    for required in [
        old_dir.join(APP_DIR),
        new_dir.join(APP_DIR),
        new_dir.join("update.tar.gz"),
    ] {
        if !required.exists() {
            bail!("missing fixture: {}", required.display());
        }
    }

    let old_requests = RequestCatalog::load_from_build(&old_dir)?;
    let new_requests = RequestCatalog::load_from_build(&new_dir)?;

    // Must live directly under /tmp with prefix "tend-upgrade-" (required by examples/upgrade.rs).
    let tmp_root = fs::canonicalize("/tmp").unwrap_or_else(|_| PathBuf::from("/tmp"));
    let scratch = ScratchDir::new_in(&tmp_root, "tend-upgrade-", args.keep_scratch)?;
    let root = fs::canonicalize(scratch.path())?;
    fs::write(root.join("disposable"), b"")?;

    let profile = build_isolated_env(&root);
    let target = host_manifest_target();

    let clone_method = clone_path(&old_dir.join(APP_DIR), &root.join(APP_DIR))?;
    let before = read_build_id(&root.join(APP_DIR), args.previous).await?;
    let after = read_build_id(&new_dir.join(APP_DIR), args.version).await?;

    let archive = new_dir.join("update.tar.gz");
    let signed = new_dir.join("signature").is_file();
    let (key, manifest) = if signed {
        let key = fs::read_to_string(old_dir.join("pubkey"))
            .context("read old/pubkey")?
            .trim()
            .to_string();
        let sig = fs::read_to_string(new_dir.join("signature"))
            .context("read new/signature")?
            .trim()
            .to_string();
        let manifest: Value = serde_json::from_str(
            &fs::read_to_string(new_dir.join("latest.json")).context("read new/latest.json")?,
        )?;
        let offered_sig = manifest
            .pointer(&format!("/platforms/{target}/signature"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if offered_sig != sig {
            bail!("the feed differs from the detached signature");
        }
        if manifest.get("version").and_then(|v| v.as_str()) != Some(&args.version.to_string())
            || manifest.get("notes").and_then(|v| v.as_str()) != Some(&after)
        {
            bail!("the release manifest does not match the installed candidate");
        }
        (key, manifest)
    } else {
        let out = Command::new(&driver)
            .arg("sign-fixture")
            .arg(&archive)
            .stdin(Stdio::null())
            .output()
            .await
            .context("run driver sign-fixture")?;
        if !out.status.success() {
            bail!(
                "driver sign-fixture failed: {}",
                String::from_utf8_lossy(&out.stderr).trim()
            );
        }
        let stdout = String::from_utf8_lossy(&out.stdout);
        let mut lines = stdout.lines();
        let key = lines
            .next()
            .context("driver sign-fixture emitted no public key")?
            .trim()
            .to_string();
        let sig = lines
            .next()
            .context("driver sign-fixture emitted no signature")?
            .trim()
            .to_string();
        let manifest = json!({
            "version": args.version.to_string(),
            "notes": after,
            "platforms": {
                target.clone(): {
                    "signature": sig
                }
            }
        });
        (key, manifest)
    };

    let data = root.join("data");
    let app = root.join(APP_DIR);
    let resources = app.join(SHARE_REL);
    let daemon_bin = app.join(BIN_REL).join("tend-daemon");
    let daemon_args = vec![
        "--under".to_string(),
        data.display().to_string(),
        "--worktrees".to_string(),
        root.join("worktrees").display().to_string(),
        "--code".to_string(),
        resources.join("code").display().to_string(),
        "--ships".to_string(),
        resources.join("ships").display().to_string(),
    ];

    let mut supervisor =
        DaemonSupervisor::start(daemon_bin, daemon_args, root.clone(), profile.clone()).await?;
    let first_pid = supervisor.first_pid;
    let first_alive = supervisor.first_alive.clone();

    let marker_value = random_hex(24)?;
    let probe_res: Result<()> = async {
        // 1. Launch original desktop window against old daemon.
        let mut window1 =
            DesktopWindow::start(&root, &before, &profile, first_alive.clone(), args.quiet).await?;

        // 2. Persist random marker and configure personal toolkit.
        let saved = ask_rpc(
            &data,
            &old_requests,
            "keep",
            BTreeMap::from([
                ("key".into(), Value::String("upgrade probe".into())),
                ("value".into(), Value::String(marker_value.clone())),
            ]),
        )
        .await?;
        if saved.get("kind").and_then(|v| v.as_str()) != Some("done") {
            bail!("old daemon did not persist the test value: {saved}");
        }
        let edited = edit_personal_toolkit(&root, &data, &old_requests, &first_alive, args.previous).await?;

        // 3. Serve update feed in-process and invoke the updater driver.
        let feed = FeedServer::start(&archive, target.clone(), manifest).await?;
        let driver_res = run_driver(
            &driver,
            &root,
            &args.previous.to_string(),
            &after,
            feed.port,
            &key,
            &first_pid.to_string(),
            &profile,
        )
        .await;
        let restarted = match driver_res {
            Ok(()) => supervisor.wait_restarted().await,
            Err(err) => {
                feed.shutdown().await;
                return Err(err);
            }
        };
        feed.shutdown().await;
        let second_alive = restarted?;

        if window1.has_exited() {
            bail!("the original window crashed during the update");
        }
        window1.stop().await;

        // 4. Verify replaced binary identity.
        let installed = read_build_id(&root.join(APP_DIR), args.version).await?;
        if installed != after {
            bail!("installed the wrong build: expected {after}, got {installed}");
        }

        // 5. Launch upgraded desktop window and verify persisted marker + personal toolkit.
        let mut window2 =
            DesktopWindow::start(&root, &after, &profile, second_alive.clone(), args.quiet).await?;
        let restored = ask_rpc(
            &data,
            &new_requests,
            "kept",
            BTreeMap::from([("key".into(), Value::String("upgrade probe".into()))]),
        )
        .await?;
        if restored.get("value").and_then(|v| v.as_str()) != Some(marker_value.as_str())
            || window2.has_exited()
            || !second_alive.load(Ordering::SeqCst)
        {
            bail!("the application did not preserve the original profile (kept={restored})");
        }
        require_edited_toolkit(&edited, &data, &new_requests, &second_alive).await?;
        window2.stop().await;

        Ok(())
    }
    .await;

    supervisor.shutdown().await;
    probe_res?;

    #[cfg(not(target_os = "macos"))]
    {
        let prev = root.join(format!("{APP_DIR}.previous"));
        if read_build_id(&prev, args.previous).await? != before {
            bail!("the previous Linux app did not survive the new launch");
        }
    }

    let elapsed = started.elapsed();
    if !args.quiet {
        println!(
            "Upgraded {before} to {after} on {target} and read back the previous value ({:.2}s).",
            elapsed.as_secs_f64()
        );
    }

    Ok(DesktopProbeReport {
        before_build: before,
        after_build: after,
        target,
        clone_method: match clone_method {
            CloneMethod::ApfsClonefile => "apfs-clonefile".to_string(),
            CloneMethod::RecursiveCopy => "copy".to_string(),
        },
        elapsed_ms: elapsed.as_millis() as u64,
    })
}

fn build_isolated_env(root: &Path) -> Vec<(String, String)> {
    #[allow(unused_mut)]
    let mut env = vec![
        ("HOME".into(), root.display().to_string()),
        ("TMPDIR".into(), root.display().to_string()),
        (
            "XDG_CONFIG_HOME".into(),
            root.join("config").display().to_string(),
        ),
        (
            "XDG_DATA_HOME".into(),
            root.join("share").display().to_string(),
        ),
        (
            "XDG_CACHE_HOME".into(),
            root.join("cache").display().to_string(),
        ),
        (
            "XDG_STATE_HOME".into(),
            root.join("state").display().to_string(),
        ),
        (
            "PATH".into(),
            std::env::var("PATH").unwrap_or_else(|_| "/usr/bin:/bin".into()),
        ),
    ];
    #[cfg(not(target_os = "macos"))]
    env.push(("MESA_SHADER_CACHE_DISABLE".into(), "true".into()));
    env
}

async fn read_build_id(bundle: &Path, expected: SemVer) -> Result<String> {
    let daemon = bundle.join(BIN_REL).join("tend-daemon");
    let out = tokio::time::timeout(
        Duration::from_secs(30),
        Command::new(&daemon)
            .arg("--version")
            .stdin(Stdio::null())
            .output(),
    )
    .await
    .context("tend-daemon --version timed out")?
    .with_context(|| format!("run {} --version", daemon.display()))?;
    if !out.status.success() {
        bail!(
            "{} --version exited {}: {}",
            daemon.display(),
            out.status,
            String::from_utf8_lossy(&out.stderr).trim()
        );
    }
    let found = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let prefix = format!("{expected}+");
    let suffix = found
        .strip_prefix(&prefix)
        .ok_or_else(|| anyhow!("expected {expected}, found {found}"))?;
    if suffix.len() != 12 || !suffix.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f')) {
        bail!("expected {expected}+<12 hex>, found {found}");
    }
    Ok(found)
}

#[allow(clippy::too_many_arguments)]
async fn run_driver(
    driver: &Path,
    root: &Path,
    previous: &str,
    after: &str,
    port: u16,
    key: &str,
    proof: &str,
    env: &[(String, String)],
) -> Result<()> {
    let mut cmd = Command::new(driver);
    cmd.args([
        root.display().to_string(),
        previous.to_string(),
        after.to_string(),
        port.to_string(),
        key.to_string(),
        proof.to_string(),
    ])
    .current_dir(root)
    .stdin(Stdio::null())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped())
    .env_clear();
    for (k, v) in env {
        cmd.env(k, v);
    }
    let out = tokio::time::timeout(Duration::from_secs(420), cmd.output())
        .await
        .context("upgrade driver timed out after 420s")?
        .context("run upgrade driver")?;
    if !out.status.success() {
        bail!(
            "upgrade driver exited {}:\nstdout: {}\nstderr: {}",
            out.status,
            String::from_utf8_lossy(&out.stdout).trim(),
            String::from_utf8_lossy(&out.stderr).trim()
        );
    }
    Ok(())
}

async fn unix_http_json(
    data_dir: &Path,
    method: Method,
    path: &str,
    body: Option<Value>,
) -> Result<Value> {
    let sock_path = data_dir.join("daemon.sock");
    let token = fs::read_to_string(data_dir.join("credentials/app"))
        .context("read credentials/app")?
        .trim()
        .to_string();

    let stream = tokio::time::timeout(Duration::from_secs(5), UnixStream::connect(&sock_path))
        .await
        .context("connect daemon.sock timed out")?
        .with_context(|| format!("connect {}", sock_path.display()))?;

    let io = TokioIo::new(stream);
    let (mut sender, conn) = hyper::client::conn::http1::handshake(io)
        .await
        .context("HTTP/1.1 handshake on daemon.sock")?;
    tokio::spawn(async move {
        drop(conn.await);
    });

    let payload = match body {
        Some(v) => Bytes::from(serde_json::to_vec(&v)?),
        None => Bytes::new(),
    };
    let req = Request::builder()
        .method(method)
        .uri(path)
        .header("Host", "tend.local")
        .header("Content-Type", "application/json")
        .header("Authorization", format!("Bearer {token}"))
        .body(Full::new(payload))?;

    let resp = tokio::time::timeout(Duration::from_secs(10), sender.send_request(req))
        .await
        .context("daemon HTTP request timed out")?
        .with_context(|| format!("send {path} to daemon"))?;
    let status = resp.status();
    let bytes = resp.into_body().collect().await?.to_bytes();
    if status != StatusCode::OK {
        bail!(
            "{path} returned {status}: {}",
            String::from_utf8_lossy(&bytes)
        );
    }
    serde_json::from_slice(&bytes).with_context(|| format!("parse JSON from {path}"))
}

async fn ask_rpc(
    data_dir: &Path,
    catalog: &RequestCatalog,
    name: &str,
    values: BTreeMap<String, Value>,
) -> Result<Value> {
    let (procedure, body) = catalog.fill(name, &values)?;
    unix_http_json(
        data_dir,
        Method::POST,
        &format!("/v1/rpc/{procedure}"),
        Some(body),
    )
    .await
}

struct EditedToolkit {
    title: String,
    files: Vec<(PathBuf, Vec<u8>)>,
}

async fn edit_personal_toolkit(
    root: &Path,
    data: &Path,
    catalog: &RequestCatalog,
    daemon_alive: &Arc<AtomicBool>,
    previous: SemVer,
) -> Result<EditedToolkit> {
    let folder = root.join("personal");
    fs::create_dir_all(folder.join("toolkits"))?;
    let entry = folder.join("toolkits/lantern.ts");
    let label = folder.join("label.ts");
    fs::write(&entry, personal_toolkit(previous))?;
    let title = format!("My lantern {}", random_hex(10)?);
    fs::write(&label, format!("export const label = \"{title}\"\n"))?;

    let written = EditedToolkit {
        title: title.clone(),
        files: vec![
            (entry.clone(), fs::read(&entry)?),
            (label.clone(), fs::read(&label)?),
        ],
    };
    let edited = EditedToolkit {
        title,
        files: vec![
            (entry.clone(), personal_toolkit(JOBS_FROM).into_bytes()),
            (label.clone(), fs::read(&label)?),
        ],
    };

    let chosen = ask_rpc(
        data,
        catalog,
        "writeHere",
        BTreeMap::from([
            ("id".into(), Value::String("code.own".into())),
            ("value".into(), Value::String(folder.display().to_string())),
        ]),
    )
    .await?;
    if chosen.get("kind").and_then(|v| v.as_str()) != Some("done") {
        bail!("old daemon refused the personal toolkit folder: {chosen}");
    }
    require_edited_toolkit(&written, data, catalog, daemon_alive).await?;
    Ok(edited)
}

async fn require_edited_toolkit(
    edited: &EditedToolkit,
    data: &Path,
    catalog: &RequestCatalog,
    daemon_alive: &Arc<AtomicBool>,
) -> Result<()> {
    let expected_folder = data
        .parent()
        .context("data has no parent")?
        .join("personal")
        .display()
        .to_string();

    let deadline = Instant::now() + Duration::from_secs(60);
    let mut backoff_ms = 20u64;
    loop {
        if !daemon_alive.load(Ordering::SeqCst) {
            bail!("daemon exited early while loading the edited personal toolkit");
        }
        if let Ok(report) = ask_rpc(
            data,
            catalog,
            "yours",
            BTreeMap::from([("machine".into(), Value::String("local".into()))]),
        )
        .await
        {
            if report.get("kind").and_then(|v| v.as_str()) == Some("refused")
                || report.get("refused").is_some_and(is_json_truthy)
            {
                bail!("personal toolkit refused: {report}");
            }
            let ok_kind = report.get("kind").and_then(|v| v.as_str()) == Some("current");
            let ok_folder =
                report.get("folder").and_then(|v| v.as_str()) == Some(expected_folder.as_str());
            let ok_toolkit = report
                .get("toolkits")
                .and_then(|v| v.as_array())
                .is_some_and(|arr| {
                    arr.iter()
                        .any(|item| item.as_str() == Some(edited.title.as_str()))
                });
            if ok_kind && ok_folder && ok_toolkit {
                break;
            }
        }
        if Instant::now() >= deadline {
            bail!("timed out loading the edited personal toolkit");
        }
        tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
        backoff_ms = (backoff_ms * 2).min(100);
    }

    for (path, original) in &edited.files {
        let meta = fs::symlink_metadata(path)
            .with_context(|| format!("stat personal toolkit file {}", path.display()))?;
        if meta.file_type().is_symlink() || !meta.file_type().is_file() {
            bail!("changed personal toolkit file type: {}", path.display());
        }
        if fs::read(path)? != *original {
            bail!("changed personal toolkit file: {}", path.display());
        }
    }
    Ok(())
}

struct DaemonSupervisor {
    first_pid: u32,
    first_alive: Arc<AtomicBool>,
    stopped: Arc<AtomicBool>,
    restarted_rx: Option<oneshot::Receiver<Result<Arc<AtomicBool>>>>,
    stop_tx: Option<oneshot::Sender<()>>,
    task: Option<tokio::task::JoinHandle<()>>,
}

impl DaemonSupervisor {
    async fn start(
        program: PathBuf,
        args: Vec<String>,
        cwd: PathBuf,
        env: Vec<(String, String)>,
    ) -> Result<Self> {
        let mut first = spawn_isolated(&program, &args, &cwd, &env)?;
        let first_pid = first.id().context("first daemon has no PID")?;
        let first_alive = Arc::new(AtomicBool::new(true));
        let stopped = Arc::new(AtomicBool::new(false));
        let (restarted_tx, restarted_rx) = oneshot::channel();
        let (stop_tx, mut stop_rx) = oneshot::channel::<()>();

        let first_alive_task = first_alive.clone();
        let stopped_task = stopped.clone();
        let task = tokio::spawn(async move {
            let mut restarted_tx = Some(restarted_tx);
            let first_exit = tokio::select! {
                res = first.wait() => Some(res),
                _ = &mut stop_rx => {
                    terminate_child(&mut first).await;
                    None
                }
            };
            first_alive_task.store(false, Ordering::SeqCst);

            let Some(first_exit) = first_exit else {
                return;
            };
            if stopped_task.load(Ordering::SeqCst) {
                return;
            }
            let exit_ok = matches!(first_exit, Ok(status) if status.code() == Some(0));
            if !exit_ok {
                if let Some(tx) = restarted_tx.take() {
                    drop(tx.send(Err(anyhow!(
                        "the first daemon did not retire cleanly: {first_exit:?}"
                    ))));
                }
                return;
            }

            let second = match spawn_isolated(&program, &args, &cwd, &env) {
                Ok(child) => child,
                Err(err) => {
                    if let Some(tx) = restarted_tx.take() {
                        drop(tx.send(Err(err)));
                    }
                    return;
                }
            };
            let second_pid = second.id().unwrap_or(0);
            if second_pid == 0 || second_pid == first_pid {
                let mut second = second;
                terminate_child(&mut second).await;
                if let Some(tx) = restarted_tx.take() {
                    drop(tx.send(Err(anyhow!("restarted daemon had invalid or identical PID"))));
                }
                return;
            }

            let mut second = second;
            let second_alive = Arc::new(AtomicBool::new(true));
            if let Some(tx) = restarted_tx.take() {
                drop(tx.send(Ok(second_alive.clone())));
            }
            tokio::select! {
                _ = second.wait() => {}
                _ = &mut stop_rx => {
                    terminate_child(&mut second).await;
                }
            }
            second_alive.store(false, Ordering::SeqCst);
        });

        Ok(Self {
            first_pid,
            first_alive,
            stopped,
            restarted_rx: Some(restarted_rx),
            stop_tx: Some(stop_tx),
            task: Some(task),
        })
    }

    async fn wait_restarted(&mut self) -> Result<Arc<AtomicBool>> {
        let rx = self
            .restarted_rx
            .take()
            .context("wait_restarted called twice")?;
        tokio::time::timeout(Duration::from_secs(60), rx)
            .await
            .context("timed out waiting for daemon retirement and restart")?
            .context("daemon supervisor exited before restarting")?
    }

    async fn shutdown(mut self) {
        self.stopped.store(true, Ordering::SeqCst);
        if let Some(tx) = self.stop_tx.take() {
            signal_stop(tx);
        }
        if let Some(task) = self.task.take() {
            drop(tokio::time::timeout(Duration::from_secs(12), task).await);
        }
    }
}

struct DesktopWindow {
    child: Child,
    proxy_stop: Option<oneshot::Sender<()>>,
    proxy_task: Option<tokio::task::JoinHandle<()>>,
}

impl DesktopWindow {
    async fn start(
        root: &Path,
        expected_build: &str,
        env: &[(String, String)],
        daemon_alive: Arc<AtomicBool>,
        quiet: bool,
    ) -> Result<Self> {
        let data = root.join("data");
        // Wait for daemon /v1/health to report expected build (fast backoff).
        let deadline = Instant::now() + Duration::from_secs(60);
        let mut backoff_ms = 15u64;
        loop {
            if !daemon_alive.load(Ordering::SeqCst) {
                bail!("daemon {expected_build} exited early before becoming healthy");
            }
            if let Ok(health) = unix_http_json(&data, Method::GET, "/v1/health", None).await
                && health.get("build").and_then(|v| v.as_str()) == Some(expected_build)
            {
                break;
            }
            if Instant::now() >= deadline {
                bail!("timed out waiting for daemon {expected_build} /v1/health");
            }
            tokio::time::sleep(Duration::from_millis(backoff_ms)).await;
            backoff_ms = (backoff_ms * 2).min(100);
        }

        let proxy_dir = root.join("window");
        fs::create_dir_all(&proxy_dir)?;
        let creds_link = proxy_dir.join("credentials");
        if creds_link.symlink_metadata().is_err() {
            symlink(data.join("credentials"), &creds_link)?;
        }
        let proxy_sock = proxy_dir.join("daemon.sock");
        if proxy_sock.exists() {
            drop(fs::remove_file(&proxy_sock));
        }
        let listener = UnixListener::bind(&proxy_sock)
            .with_context(|| format!("bind proxy socket {}", proxy_sock.display()))?;

        let ready_flag = Arc::new(AtomicBool::new(false));
        let ready_notify = Arc::new(Notify::new());
        let (proxy_stop, mut proxy_stop_rx) = oneshot::channel::<()>();

        let data_sock = data.join("daemon.sock");
        let rf = ready_flag.clone();
        let rn = ready_notify.clone();
        let proxy_task = tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut proxy_stop_rx => break,
                    accepted = listener.accept() => {
                        let Ok((client, _)) = accepted else {
                            break;
                        };
                        let upstream_path = data_sock.clone();
                        let rf = rf.clone();
                        let rn = rn.clone();
                        tokio::spawn(async move {
                            drop(bridge_stream(client, upstream_path, rf, rn).await);
                        });
                    }
                }
            }
        });

        let window_bin = root.join(APP_DIR).join(BIN_REL).join("tend-window");
        let mut child = spawn_isolated(
            &window_bin,
            &["--under".to_string(), proxy_dir.display().to_string()],
            root,
            env,
        )?;

        // Wait event-driven until the embedded page opens GET /v1/data/stream -> HTTP/1.1 200.
        let wait_res = tokio::time::timeout(Duration::from_secs(60), async {
            loop {
                if ready_flag.load(Ordering::SeqCst) {
                    return Ok(());
                }
                tokio::select! {
                    _ = ready_notify.notified() => {
                        if ready_flag.load(Ordering::SeqCst) {
                            return Ok(());
                        }
                    }
                    exit = child.wait() => {
                        return Err(anyhow!("rendered desktop {expected_build} exited early: {exit:?}"));
                    }
                }
            }
        })
        .await;

        match wait_res {
            Ok(Ok(())) => {
                if !quiet {
                    println!("Window connected to {expected_build}");
                }
                Ok(Self {
                    child,
                    proxy_stop: Some(proxy_stop),
                    proxy_task: Some(proxy_task),
                })
            }
            other => {
                terminate_child(&mut child).await;
                signal_stop(proxy_stop);
                drop(tokio::time::timeout(Duration::from_secs(2), proxy_task).await);
                match other {
                    Ok(Err(e)) => Err(e),
                    Err(_) => Err(anyhow!("timed out waiting for rendered desktop {expected_build}")),
                    Ok(Ok(())) => unreachable!(),
                }
            }
        }
    }

    fn has_exited(&mut self) -> bool {
        matches!(self.child.try_wait(), Ok(Some(_)))
    }

    async fn stop(&mut self) {
        terminate_child(&mut self.child).await;
        if let Some(tx) = self.proxy_stop.take() {
            signal_stop(tx);
        }
        if let Some(task) = self.proxy_task.take() {
            drop(tokio::time::timeout(Duration::from_secs(2), task).await);
        }
    }
}

async fn bridge_stream(
    client: UnixStream,
    upstream_path: PathBuf,
    ready_flag: Arc<AtomicBool>,
    ready_notify: Arc<Notify>,
) -> std::io::Result<()> {
    let upstream = UnixStream::connect(&upstream_path).await?;
    let (mut c_read, mut c_write) = client.into_split();
    let (mut u_read, mut u_write) = upstream.into_split();

    let asked = Arc::new(tokio::sync::Mutex::new(Vec::<u8>::with_capacity(128)));
    let asked_in = asked.clone();
    let c_to_u = tokio::spawn(async move {
        let mut buf = [0u8; 64 * 1024];
        loop {
            let n = c_read.read(&mut buf).await?;
            if n == 0 {
                drop(u_write.shutdown().await);
                return Ok::<(), std::io::Error>(());
            }
            {
                let mut guard = asked_in.lock().await;
                if guard.len() < 128 {
                    let take = (128 - guard.len()).min(n);
                    guard.extend_from_slice(&buf[..take]);
                }
            }
            u_write.write_all(&buf[..n]).await?;
        }
    });

    let mut heard = Vec::<u8>::with_capacity(256);
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = u_read.read(&mut buf).await?;
        if n == 0 {
            drop(c_write.shutdown().await);
            break;
        }
        if heard.len() < 256 {
            let take = (256 - heard.len()).min(n);
            heard.extend_from_slice(&buf[..take]);
            if heard.starts_with(b"HTTP/1.1 200 ") {
                let guard = asked.lock().await;
                if guard.starts_with(b"GET /v1/data/stream ")
                    && !ready_flag.swap(true, Ordering::SeqCst)
                {
                    ready_notify.notify_waiters();
                }
            }
        }
        c_write.write_all(&buf[..n]).await?;
    }
    drop(c_to_u.await);
    Ok(())
}

struct FeedServer {
    port: u16,
    stop_tx: oneshot::Sender<()>,
    task: tokio::task::JoinHandle<()>,
}

impl FeedServer {
    async fn start(archive_path: &Path, target: String, mut manifest: Value) -> Result<Self> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .await
            .context("bind loopback update feed")?;
        let port = listener.local_addr()?.port();
        if let Some(entry) = manifest.pointer_mut(&format!("/platforms/{target}"))
            && let Some(obj) = entry.as_object_mut()
        {
            obj.insert(
                "url".to_string(),
                Value::String(format!("http://127.0.0.1:{port}/update")),
            );
        }
        let manifest_bytes = Bytes::from(serde_json::to_vec(&manifest)?);
        let archive_bytes = Bytes::from(
            fs::read(archive_path)
                .with_context(|| format!("read {}", archive_path.display()))?,
        );
        let (stop_tx, mut stop_rx) = oneshot::channel::<()>();

        let task = tokio::spawn(async move {
            loop {
                tokio::select! {
                    _ = &mut stop_rx => break,
                    accepted = listener.accept() => {
                        let Ok((stream, _)) = accepted else {
                            break;
                        };
                        let m = manifest_bytes.clone();
                        let a = archive_bytes.clone();
                        tokio::spawn(async move {
                            let io = TokioIo::new(stream);
                            let svc = service_fn(move |req: Request<Incoming>| {
                                let m = m.clone();
                                let a = a.clone();
                                async move {
                                    let resp = match req.uri().path() {
                                        "/latest.json" => Response::builder()
                                            .status(StatusCode::OK)
                                            .header("Content-Type", "application/json")
                                            .header("Content-Length", m.len())
                                            .body(Full::new(m)),
                                        "/update" => Response::builder()
                                            .status(StatusCode::OK)
                                            .header("Content-Type", "application/octet-stream")
                                            .header("Content-Length", a.len())
                                            .body(Full::new(a)),
                                        _ => Response::builder()
                                            .status(StatusCode::NOT_FOUND)
                                            .body(Full::new(Bytes::from_static(b"not found"))),
                                    };
                                    Ok::<_, hyper::http::Error>(resp.unwrap_or_else(|_| {
                                        Response::new(Full::new(Bytes::new()))
                                    }))
                                }
                            });
                            drop(server_http1::Builder::new().serve_connection(io, svc).await);
                        });
                    }
                }
            }
        });

        Ok(Self {
            port,
            stop_tx,
            task,
        })
    }

    async fn shutdown(self) {
        signal_stop(self.stop_tx);
        drop(tokio::time::timeout(Duration::from_secs(2), self.task).await);
    }
}

fn signal_stop(tx: oneshot::Sender<()>) {
    let _already_closed = tx.send(());
}

fn is_json_truthy(value: &Value) -> bool {
    match value {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64().is_some_and(|f| f != 0.0),
        Value::String(s) => !s.is_empty(),
        Value::Array(arr) => !arr.is_empty(),
        Value::Object(map) => !map.is_empty(),
    }
}

fn spawn_isolated(
    program: &Path,
    args: &[String],
    cwd: &Path,
    env: &[(String, String)],
) -> Result<Child> {
    let mut cmd = Command::new(program);
    cmd.args(args)
        .current_dir(cwd)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .env_clear()
        .kill_on_drop(true);
    for (k, v) in env {
        cmd.env(k, v);
    }
    cmd.spawn()
        .with_context(|| format!("spawn {}", program.display()))
}

async fn terminate_child(child: &mut Child) {
    if let Ok(Some(_)) = child.try_wait() {
        return;
    }
    if let Some(pid) = child.id() {
        // SAFETY: Sending SIGTERM to our own child process.
        unsafe {
            libc::kill(pid as libc::pid_t, libc::SIGTERM);
        }
    }
    if tokio::time::timeout(Duration::from_secs(10), child.wait())
        .await
        .is_err()
    {
        drop(child.kill().await);
        drop(child.wait().await);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_toolkit_written_for_a_build_before_jobs_is_expected_back_with_jobs_added() {
        let before = SemVer::parse("0.0.20").unwrap_or_else(|e| panic!("{e}"));
        let after = SemVer::parse("0.0.21").unwrap_or_else(|e| panic!("{e}"));
        assert!(!personal_toolkit(before).contains(TOOLKIT_JOBS));
        assert!(personal_toolkit(before).contains(TOOLKIT_WHY));
        assert_eq!(
            personal_toolkit(after),
            personal_toolkit(before)
                .replacen(TOOLKIT_OPENS, &format!("{TOOLKIT_OPENS}{TOOLKIT_JOBS}"), 1)
                .replacen(TOOLKIT_WHY, TOOLKIT_RUNS, 1)
        );
    }

    #[test]
    fn request_catalog_fills_whole_and_inline_placeholders() {
        let mut reqs = HashMap::new();
        reqs.insert(
            "keep".to_string(),
            RenderedRequest {
                params: vec!["key".into(), "value".into()],
                procedure: "settings.keep".into(),
                input: json!({
                    "key": "{{key}}",
                    "wrapped": "prefix-{{value}}-suffix",
                    "nested": ["{{key}}"],
                }),
            },
        );
        let cat = RequestCatalog { requests: reqs };
        let (proc_name, body) = cat
            .fill(
                "keep",
                &BTreeMap::from([
                    ("key".into(), Value::String("k1".into())),
                    ("value".into(), Value::String("v1".into())),
                ]),
            )
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(proc_name, "settings.keep");
        assert_eq!(
            body,
            json!({
                "key": "k1",
                "wrapped": "prefix-v1-suffix",
                "nested": ["k1"],
            })
        );
    }

    #[test]
    fn request_catalog_rejects_non_string_inline_interpolation() {
        let mut reqs = HashMap::new();
        reqs.insert(
            "keep".to_string(),
            RenderedRequest {
                params: vec!["value".into()],
                procedure: "settings.keep".into(),
                input: json!({"wrapped": "hello {{value}}"}),
            },
        );
        let cat = RequestCatalog { requests: reqs };
        assert!(
            cat.fill(
                "keep",
                &BTreeMap::from([("value".into(), json!(42))]),
            )
            .is_err()
        );
    }

    #[test]
    fn json_truthy_matches_python_empty_container_semantics() {
        assert!(!is_json_truthy(&json!(null)));
        assert!(!is_json_truthy(&json!(false)));
        assert!(!is_json_truthy(&json!([])));
        assert!(!is_json_truthy(&json!({})));
        assert!(!is_json_truthy(&json!("")));
        assert!(is_json_truthy(&json!(["bad"])));
        assert!(is_json_truthy(&json!(true)));
        assert!(is_json_truthy(&json!("reason")));
    }
}
