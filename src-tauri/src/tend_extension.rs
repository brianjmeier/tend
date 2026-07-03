// tend_extension.rs
//
// Tend owns and injects its own Pi extension. The app bundles
// `agent/extensions/tend.ts` at build time (`build.rs` -> `bun build` ->
// `$OUT_DIR/tend.bundle.mjs`), embeds the resulting `.mjs` here with
// `include_str!`, and — every time it launches a Pi session — writes that bundle
// (and the context recipes) into the session's home over the SAME transport the
// session runs on, then launches `pi --extension <bundle>`.
//
// This decouples the app from any separately-deployed
// `~/.pi/agent/extensions/islands.ts`: the `/tend` command and the tend tools
// come from bytes the app carries. Pi auto-discovery stays ON (we never pass
// `--no-extensions`), so other extensions on the machine still load — we only
// stop depending on the deployed copy to provide OUR extension.
//
// Writes ride the injected transport: local sessions write straight to the
// filesystem; remote sessions reuse the base64-over-ssh push from
// `tend_provision` (same master, quoting/injection-safe). A content version
// marker (FNV-32 of the bundle) next to the bundle lets an already-current
// install skip the rewrite and update only when the embedded bundle changes.

use crate::tend_provision::{base64_encode, quote_home_path};
use crate::tend_transport::{ExecSpec, Transport, TransportError, REMOTE_USER_BIN_PATH};

/// The Tend Pi extension bundle, produced by `build.rs` (`bun build`) and
/// embedded so the shipped app carries the exact bytes it injects.
pub const TEND_EXTENSION_BUNDLE: &str =
    include_str!(concat!(env!("OUT_DIR"), "/tend.bundle.mjs"));

/// Context recipes the extension loads from `PI_TEND_CODE_DIR`. Same bytes
/// `tend_provision` pushes to a remote; embedded here so a Pi launch can ensure
/// them without a separate provision step.
const CONTEXT_DEFINE: &str = include_str!("../../agent/contexts/define.mjs");
const CONTEXT_WORKING: &str = include_str!("../../agent/contexts/working.mjs");
const CONTEXT_REVIEWERS: &str = include_str!("../../agent/contexts/reviewers.mjs");
const CONTEXT_BABYSIT: &str = include_str!("../../agent/contexts/babysit-prs.mjs");

/// Default Pi home (`PI_TEND_HOME`) when a profile carries no override. Uses a
/// `$HOME`-relative form the transport expands (locally we expand it ourselves).
const DEFAULT_TEND_HOME: &str = "$HOME/.pi/tend";
/// Default recipe dir (`PI_TEND_CODE_DIR`). Matches the extension's built-in
/// default (`~/.pi/agent/contexts`) so local and remote agree.
const DEFAULT_CODE_DIR: &str = "$HOME/.pi/agent/contexts";

/// Where the bundle + its version marker live under `PI_TEND_HOME`.
const EXTENSION_SUBDIR: &str = "extension";
const BUNDLE_FILE: &str = "tend.bundle.mjs";
const VERSION_FILE: &str = "tend.bundle.version";

/// Resolved on-disk locations for one ensure. `bundle_path` is what gets passed
/// to `pi --extension`.
pub struct ExtensionPaths {
    pub bundle_path: String,
    pub code_dir: String,
}

/// FNV-32 (1a) hex of the embedded bundle — a short, stable content version.
/// Same algorithm as `tend_workspace::hash_text`; kept local so the marker never
/// depends on that module's private fn.
pub fn bundle_version() -> String {
    let mut hash = 2166136261u32;
    for byte in TEND_EXTENSION_BUNDLE.as_bytes() {
        hash ^= u32::from(*byte);
        hash = hash.wrapping_mul(16777619);
    }
    format!("{hash:x}")
}

/// One embedded recipe destined for `PI_TEND_CODE_DIR`.
struct RecipeFile {
    name: &'static str,
    contents: &'static str,
}

fn recipe_files() -> [RecipeFile; 4] {
    [
        RecipeFile { name: "define.mjs", contents: CONTEXT_DEFINE },
        RecipeFile { name: "working.mjs", contents: CONTEXT_WORKING },
        RecipeFile { name: "reviewers.mjs", contents: CONTEXT_REVIEWERS },
        RecipeFile { name: "babysit-prs.mjs", contents: CONTEXT_BABYSIT },
    ]
}

/// Join a dir and a file component with `/`. Both local and remote paths are
/// POSIX here (`$HOME/...` or an absolute local dir), so a plain `/` join is
/// correct and avoids platform-specific separators leaking into remote commands.
fn join(dir: &str, file: &str) -> String {
    format!("{}/{}", dir.trim_end_matches('/'), file)
}

/// Abstracts *how* files land for a transport: local sessions write straight to
/// the filesystem; remote sessions push over the SSH master. Injected so tests
/// assert the write plan (paths + argv) without disk or network.
pub trait ExtensionWriter {
    /// Read a small text file, returning `None` if it does not exist (or the read
    /// fails). Used only for the version marker; a missing/unreadable marker means
    /// "not current", so the bundle is (re)written.
    fn read_text(&mut self, path: &str) -> Option<String>;
    /// Ensure the parent directory of `path` exists, then write `contents` to it.
    fn write_file(&mut self, path: &str, contents: &str) -> Result<(), TransportError>;
}

/// Resolve the `--extension` bundle path + code dir for a session WITHOUT any
/// I/O. `ensure_extension` writes to exactly these paths, so callers that only
/// need the path (e.g. after a skipped ensure) get the identical value.
pub fn resolve_extension_paths(pi_tend_home: &str, code_dir: &str) -> ExtensionPaths {
    let bundle_path = join(&join(pi_tend_home, EXTENSION_SUBDIR), BUNDLE_FILE);
    ExtensionPaths {
        bundle_path,
        code_dir: code_dir.to_string(),
    }
}

/// Ensure the embedded extension bundle + context recipes are present for a Pi
/// session, over the given writer, and return the path to pass to `pi
/// --extension`. Idempotent: if the version marker already matches the embedded
/// bundle, the bundle + marker are not rewritten (recipes are still ensured,
/// which is cheap). `pi_tend_home`/`code_dir` are the resolved session dirs.
pub fn ensure_extension(
    writer: &mut dyn ExtensionWriter,
    pi_tend_home: &str,
    code_dir: &str,
) -> Result<ExtensionPaths, TransportError> {
    let extension_dir = join(pi_tend_home, EXTENSION_SUBDIR);
    let bundle_path = join(&extension_dir, BUNDLE_FILE);
    let version_path = join(&extension_dir, VERSION_FILE);
    let version = bundle_version();

    // Idempotency: skip the (large) bundle rewrite when the marker is current.
    let current = writer
        .read_text(&version_path)
        .map(|value| value.trim() == version)
        .unwrap_or(false);
    if !current {
        writer.write_file(&bundle_path, TEND_EXTENSION_BUNDLE)?;
        writer.write_file(&version_path, &version)?;
    }

    // Recipes are small; ensure them every launch so a fresh home is complete.
    for recipe in recipe_files() {
        writer.write_file(&join(code_dir, recipe.name), recipe.contents)?;
    }

    Ok(ExtensionPaths {
        bundle_path,
        code_dir: code_dir.to_string(),
    })
}

/// Resolve the concrete `(pi_tend_home, code_dir)` for a session. `home_override`
/// is the profile's state dir (local override or remote state dir); when absent,
/// the `$HOME`-relative defaults are used. For LOCAL sessions the `$HOME`
/// placeholder is expanded to the real home directory so filesystem writes hit an
/// absolute path; for REMOTE sessions it is left as `$HOME/...` for the remote
/// shell (and the base64-push) to expand.
pub fn resolve_paths(home_override: Option<&str>, is_remote: bool) -> (String, String) {
    let home = home_override.unwrap_or(DEFAULT_TEND_HOME).to_string();
    let code_dir = DEFAULT_CODE_DIR.to_string();
    if is_remote {
        (normalize_remote_home(&home), code_dir)
    } else {
        (expand_local_home(&home), expand_local_home(&code_dir))
    }
}

/// Rewrite a leading `~` in a REMOTE home to the `$HOME` form the rest of the
/// pipeline understands: `quote_home_path` keeps `$HOME` unquoted (so the remote
/// shell expands it) but single-quotes everything else — a quoted `~` never
/// expands, so a `~/.pi/tend` profile state dir would silently write into a
/// literal `./~` directory. `substitute_home` also only absolutizes `$HOME`.
fn normalize_remote_home(path: &str) -> String {
    if path == "~" {
        "$HOME".to_string()
    } else if let Some(rest) = path.strip_prefix("~/") {
        format!("$HOME/{rest}")
    } else {
        path.to_string()
    }
}

/// Expand a leading `$HOME`/`~` to the local home directory for filesystem writes.
/// A path that is already absolute (a `stateDir` override) is returned unchanged.
fn expand_local_home(path: &str) -> String {
    let home = local_home_dir();
    if let Some(rest) = path.strip_prefix("$HOME") {
        format!("{home}{rest}")
    } else if path == "~" {
        home
    } else if let Some(rest) = path.strip_prefix("~/") {
        format!("{home}/{rest}")
    } else {
        path.to_string()
    }
}

fn local_home_dir() -> String {
    std::env::var("HOME")
        .ok()
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| ".".to_string())
}

// --- local writer -----------------------------------------------------------

/// Writes files directly on this machine.
pub struct LocalExtensionWriter;

impl ExtensionWriter for LocalExtensionWriter {
    fn read_text(&mut self, path: &str) -> Option<String> {
        std::fs::read_to_string(path).ok()
    }

    fn write_file(&mut self, path: &str, contents: &str) -> Result<(), TransportError> {
        if let Some(parent) = std::path::Path::new(path).parent() {
            std::fs::create_dir_all(parent).map_err(|error| {
                TransportError::new(
                    "EXTENSION_WRITE_FAILED",
                    format!("could not create {}: {error}", parent.display()),
                )
            })?;
        }
        std::fs::write(path, contents).map_err(|error| {
            TransportError::new(
                "EXTENSION_WRITE_FAILED",
                format!("could not write {path}: {error}"),
            )
        })
    }
}

// --- remote writer ----------------------------------------------------------

/// Runs a built remote command (an ssh argv), optionally streaming `input` to
/// its stdin. Abstracted so tests assert the argv/stdin shape and inject
/// stdout/success without spawning ssh — mirrors `tend_provision::ProvisionRunner`.
pub trait ExtensionRunner {
    fn run(&mut self, command: &str, args: &[String], input: Option<&str>) -> Result<StepOutput, String>;
}

pub struct StepOutput {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

/// Real runner: spawn the ssh command the transport built, stream any stdin
/// payload, and capture stdout AND stderr (the stderr is what turns "remote
/// write failed" into an actionable message).
pub struct ProcessExtensionRunner;

impl ExtensionRunner for ProcessExtensionRunner {
    fn run(&mut self, command: &str, args: &[String], input: Option<&str>) -> Result<StepOutput, String> {
        use std::io::Write;
        use std::process::Stdio;
        let mut child = std::process::Command::new(command)
            .args(args)
            .stdin(if input.is_some() { Stdio::piped() } else { Stdio::null() })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| format!("could not run remote extension command: {error}"))?;
        if let Some(payload) = input {
            let mut stdin = child
                .stdin
                .take()
                .ok_or_else(|| "could not open stdin for remote extension command".to_string())?;
            stdin
                .write_all(payload.as_bytes())
                .map_err(|error| format!("could not stream extension payload: {error}"))?;
            // Drop closes the pipe so the remote `base64 -d` sees EOF and exits.
        }
        let output = child
            .wait_with_output()
            .map_err(|error| format!("could not run remote extension command: {error}"))?;
        Ok(StepOutput {
            success: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    }
}

/// Writes files onto a remote over the session's transport, riding the ssh
/// master. Payloads are base64-encoded and STREAMED over stdin (`base64 -d`
/// reads the pipe) — never inlined into the command line: the embedded bundle
/// is ~190 KB, and a base64-inlined argument blows Linux's ~128 KB per-argument
/// limit (`MAX_ARG_STRLEN`), failing with "Argument list too long" before the
/// remote shell even runs. `$HOME`-rooted destinations still expand remotely.
pub struct RemoteExtensionWriter<'a, R: ExtensionRunner> {
    pub transport: &'a dyn Transport,
    pub runner: &'a mut R,
}

impl<R: ExtensionRunner> ExtensionWriter for RemoteExtensionWriter<'_, R> {
    fn read_text(&mut self, path: &str) -> Option<String> {
        // `cat` the marker; a missing file exits non-zero -> treated as "not
        // current". Runs through the transport's master like every other step.
        let dest = quote_home_path(path);
        let remote = format!("cat {dest} 2>/dev/null");
        let (command, args) = plan_remote(self.transport, remote).ok()?;
        let output = self.runner.run(&command, &args, None).ok()?;
        if output.success {
            Some(output.stdout)
        } else {
            None
        }
    }

    fn write_file(&mut self, path: &str, contents: &str) -> Result<(), TransportError> {
        let dest = quote_home_path(path);
        let dir = quote_home_path(parent_dir(path));
        // mkdir the parent, then decode the stdin-streamed base64 into the target.
        let remote = format!("mkdir -p {dir} && base64 -d > {dest}");
        let (command, args) = plan_remote(self.transport, remote)?;
        let payload = base64_encode(contents.as_bytes());
        let output = self
            .runner
            .run(&command, &args, Some(&payload))
            .map_err(|message| TransportError::new("EXTENSION_WRITE_FAILED", message))?;
        if !output.success {
            let stderr = output.stderr.trim();
            let detail = if stderr.is_empty() { "remote command exited non-zero" } else { stderr };
            return Err(TransportError::new(
                "EXTENSION_WRITE_FAILED",
                format!("remote write of {path} failed: {detail}"),
            ));
        }
        Ok(())
    }
}

/// Resolve the remote `$HOME` to an absolute path via one `echo $HOME` over the
/// transport, so paths handed to `pi --extension` (which the mux shell-quotes,
/// preventing `$HOME` expansion) are absolute and match what the base64-push
/// wrote. Returns `None` if the probe fails; the caller then keeps the `$HOME`
/// form (writes still expand it; only the launch arg risks being literal).
pub fn resolve_remote_home<R: ExtensionRunner>(
    transport: &dyn Transport,
    runner: &mut R,
) -> Option<String> {
    let (command, args) = plan_remote(transport, "echo \"$HOME\"".to_string()).ok()?;
    let output = runner.run(&command, &args, None).ok()?;
    if !output.success {
        return None;
    }
    let home = output.stdout.trim();
    if home.is_empty() {
        None
    } else {
        Some(home.to_string())
    }
}

/// Replace a leading `$HOME` in `path` with `home` (absolute). Non-`$HOME` paths
/// (an absolute state-dir override) are returned unchanged.
pub fn substitute_home(path: &str, home: &str) -> String {
    if let Some(rest) = path.strip_prefix("$HOME") {
        format!("{}{}", home.trim_end_matches('/'), rest)
    } else {
        path.to_string()
    }
}

/// POSIX parent dir of a `/`-joined path (`$HOME/.pi/tend/extension/x` ->
/// `$HOME/.pi/tend/extension`). Falls back to the path itself when it has no `/`.
fn parent_dir(path: &str) -> &str {
    match path.rfind('/') {
        Some(0) => "/",
        Some(index) => &path[..index],
        None => path,
    }
}

/// Wrap a remote shell line into the concrete ssh argv, through the session's
/// transport (master reuse, keepalive, allowlisted options) — never a fresh ssh.
/// Adds the user bin PATH so `base64`/`cat` resolve on a bare devbox.
fn plan_remote(
    transport: &dyn Transport,
    remote: String,
) -> Result<(String, Vec<String>), TransportError> {
    let spec = ExecSpec::new("sh", vec!["-c".to_string(), remote]).env("PATH", REMOTE_USER_BIN_PATH);
    let plan = transport.plan(&spec)?;
    Ok((plan.command, plan.args))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tend_transport::{resolve_profile, transport_for};
    use serde_json::json;

    #[test]
    fn embedded_bundle_and_recipes_are_non_empty() {
        assert!(
            TEND_EXTENSION_BUNDLE.len() > 1000,
            "bundle must be a real bun build, got {} bytes",
            TEND_EXTENSION_BUNDLE.len()
        );
        assert!(recipe_files().iter().all(|r| !r.contents.is_empty()));
    }

    #[test]
    fn bundle_version_is_stable_hex() {
        let version = bundle_version();
        assert_eq!(version, bundle_version(), "version is deterministic");
        assert!(version.chars().all(|c| c.is_ascii_hexdigit()), "hex: {version}");
    }

    /// Recording writer: captures every write and serves a scripted marker.
    struct FakeWriter {
        marker: Option<String>,
        writes: Vec<(String, String)>,
    }

    impl ExtensionWriter for FakeWriter {
        fn read_text(&mut self, _path: &str) -> Option<String> {
            self.marker.clone()
        }
        fn write_file(&mut self, path: &str, contents: &str) -> Result<(), TransportError> {
            self.writes.push((path.to_string(), contents.to_string()));
            Ok(())
        }
    }

    #[test]
    fn ensure_writes_bundle_marker_and_all_recipes_when_absent() {
        let mut writer = FakeWriter { marker: None, writes: Vec::new() };
        let paths = ensure_extension(&mut writer, "$HOME/.pi/tend", "$HOME/.pi/agent/contexts")
            .expect("ensure");
        assert_eq!(paths.bundle_path, "$HOME/.pi/tend/extension/tend.bundle.mjs");
        assert_eq!(paths.code_dir, "$HOME/.pi/agent/contexts");

        let written: Vec<&str> = writer.writes.iter().map(|(p, _)| p.as_str()).collect();
        assert!(written.contains(&"$HOME/.pi/tend/extension/tend.bundle.mjs"));
        assert!(written.contains(&"$HOME/.pi/tend/extension/tend.bundle.version"));
        assert!(written.contains(&"$HOME/.pi/agent/contexts/define.mjs"));
        assert!(written.contains(&"$HOME/.pi/agent/contexts/working.mjs"));
        assert!(written.contains(&"$HOME/.pi/agent/contexts/reviewers.mjs"));
        assert!(written.contains(&"$HOME/.pi/agent/contexts/babysit-prs.mjs"));
        // The bundle write carries the embedded bytes; the marker carries the version.
        let bundle = writer.writes.iter().find(|(p, _)| p.ends_with("tend.bundle.mjs")).unwrap();
        assert_eq!(bundle.1, TEND_EXTENSION_BUNDLE);
        let marker = writer.writes.iter().find(|(p, _)| p.ends_with(".version")).unwrap();
        assert_eq!(marker.1, bundle_version());
    }

    #[test]
    fn ensure_skips_bundle_rewrite_when_marker_matches() {
        let mut writer = FakeWriter { marker: Some(bundle_version()), writes: Vec::new() };
        ensure_extension(&mut writer, "$HOME/.pi/tend", "$HOME/.pi/agent/contexts").expect("ensure");
        // Bundle + marker are NOT rewritten; only the (cheap) recipes are ensured.
        assert!(!writer.writes.iter().any(|(p, _)| p.ends_with("tend.bundle.mjs")));
        assert!(!writer.writes.iter().any(|(p, _)| p.ends_with(".version")));
        assert_eq!(writer.writes.len(), recipe_files().len());
    }

    #[test]
    fn ensure_rewrites_when_marker_is_stale() {
        let mut writer = FakeWriter { marker: Some("deadbeef".to_string()), writes: Vec::new() };
        ensure_extension(&mut writer, "$HOME/.pi/tend", "$HOME/.pi/agent/contexts").expect("ensure");
        assert!(writer.writes.iter().any(|(p, _)| p.ends_with("tend.bundle.mjs")));
        assert!(writer.writes.iter().any(|(p, _)| p.ends_with(".version")));
    }

    #[test]
    fn resolve_paths_local_expands_home_and_remote_keeps_placeholder() {
        // HOME is process-global: mutating it here without restoring poisons every
        // later test in the same binary (e.g. the core-dispatch install path in
        // tend_serve reads HOME to locate ~/.pi/tend/bin). Save + restore so this
        // test stays self-contained.
        let original_home = std::env::var("HOME").ok();
        std::env::set_var("HOME", "/home/tester");
        let (home, code) = resolve_paths(None, false);
        assert_eq!(home, "/home/tester/.pi/tend");
        assert_eq!(code, "/home/tester/.pi/agent/contexts");

        let (home, code) = resolve_paths(None, true);
        assert_eq!(home, "$HOME/.pi/tend");
        assert_eq!(code, "$HOME/.pi/agent/contexts");

        // An absolute stateDir override is honored verbatim (local).
        let (home, _) = resolve_paths(Some("/srv/pi/tend"), false);
        assert_eq!(home, "/srv/pi/tend");

        match original_home {
            Some(value) => std::env::set_var("HOME", value),
            None => std::env::remove_var("HOME"),
        }
    }

    fn ssh_transport() -> Box<dyn Transport> {
        let profile = resolve_profile(&json!({
            "sshTarget": "devbox",
            "sshOptions": ["ConnectTimeout=10"],
        }))
        .unwrap();
        transport_for(&profile).unwrap()
    }

    struct FakeRunner {
        outputs: Vec<StepOutput>,
        seen: Vec<(String, Vec<String>, Option<String>)>,
    }

    impl ExtensionRunner for FakeRunner {
        fn run(&mut self, command: &str, args: &[String], input: Option<&str>) -> Result<StepOutput, String> {
            self.seen.push((command.to_string(), args.to_vec(), input.map(str::to_string)));
            Ok(self.outputs.remove(0))
        }
    }

    fn ok(stdout: &str) -> StepOutput {
        StepOutput { success: true, stdout: stdout.to_string(), stderr: String::new() }
    }

    fn fail() -> StepOutput {
        StepOutput { success: false, stdout: String::new(), stderr: String::new() }
    }

    fn remote_arg(args: &[String]) -> &str {
        args.last().unwrap()
    }

    #[test]
    fn resolve_paths_normalizes_a_tilde_remote_home() {
        // A `~/.pi/tend` profile state dir must become `$HOME/...` for a remote:
        // quote_home_path single-quotes non-$HOME paths, and a quoted `~` never
        // expands on the remote shell (writes would land in a literal `./~`).
        assert_eq!(resolve_paths(Some("~/.pi/tend"), true).0, "$HOME/.pi/tend");
        assert_eq!(resolve_paths(Some("~"), true).0, "$HOME");
        assert_eq!(resolve_paths(Some("/srv/pi/tend"), true).0, "/srv/pi/tend");
        assert_eq!(resolve_paths(None, true).0, DEFAULT_TEND_HOME);
    }

    #[test]
    fn process_runner_streams_stdin_and_captures_stderr() {
        // Real-process proof of the stdin plumbing the bundle push depends on:
        // the payload arrives intact on stdin, and stderr is captured (that's
        // what makes a remote failure diagnosable).
        let dir = std::env::temp_dir().join(format!("tend-ext-runner-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let target = dir.join("payload.txt");
        let mut runner = ProcessExtensionRunner;
        let output = runner
            .run(
                "sh",
                &["-c".to_string(), format!("cat > {}", target.display())],
                Some("streamed-payload"),
            )
            .expect("runner runs");
        assert!(output.success);
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "streamed-payload");

        let failed = runner
            .run("sh", &["-c".to_string(), "echo boom >&2; exit 3".to_string()], None)
            .expect("runner runs");
        assert!(!failed.success);
        assert_eq!(failed.stderr.trim(), "boom");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn remote_write_failure_surfaces_stderr() {
        let transport = ssh_transport();
        let mut runner = FakeRunner {
            outputs: vec![StepOutput {
                success: false,
                stdout: String::new(),
                stderr: "bash: Argument list too long".to_string(),
            }],
            seen: Vec::new(),
        };
        let mut writer = RemoteExtensionWriter { transport: transport.as_ref(), runner: &mut runner };
        let error = writer
            .write_file("$HOME/.pi/tend/extension/tend.bundle.mjs", "x")
            .expect_err("write fails");
        assert_eq!(error.code, "EXTENSION_WRITE_FAILED");
        assert!(error.message.contains("Argument list too long"), "stderr in message: {}", error.message);
    }

    #[test]
    fn remote_writer_base64_pushes_over_the_session_transport() {
        let transport = ssh_transport();
        // marker read (miss) -> bundle -> version -> 4 recipes = 6 writes.
        let mut outputs = vec![fail()];
        for _ in 0..(2 + recipe_files().len()) {
            outputs.push(ok(""));
        }
        let mut runner = FakeRunner { outputs, seen: Vec::new() };
        {
            let mut writer = RemoteExtensionWriter { transport: transport.as_ref(), runner: &mut runner };
            let paths = ensure_extension(
                &mut writer,
                "$HOME/.pi/tend",
                "$HOME/.pi/agent/contexts",
            )
            .expect("remote ensure");
            assert_eq!(paths.bundle_path, "$HOME/.pi/tend/extension/tend.bundle.mjs");
        }

        // Every step rode ssh over the SAME multiplexed master the board uses.
        for (command, args, _input) in &runner.seen {
            assert_eq!(command, "ssh");
            assert!(args.iter().any(|a| a.contains("ControlPath=")), "master: {args:?}");
            assert!(args.iter().any(|a| a == "devbox"), "target: {args:?}");
        }
        // First step reads the marker (no stdin); then the bundle is pushed to
        // the exact path pi will be pointed at — base64 STREAMED over stdin, not
        // inlined (a ~190 KB bundle inlined as one argument blows Linux's
        // MAX_ARG_STRLEN and fails with "Argument list too long").
        assert!(remote_arg(&runner.seen[0].1).contains("cat \"$HOME/.pi/tend/extension/tend.bundle.version\""));
        assert!(runner.seen[0].2.is_none(), "marker read has no stdin payload");
        let bundle_write = remote_arg(&runner.seen[1].1);
        assert!(!bundle_write.contains("printf %s "), "no inline payload: {bundle_write}");
        assert!(bundle_write.contains("base64 -d > \"$HOME/.pi/tend/extension/tend.bundle.mjs\""), "dest: {bundle_write}");
        assert!(bundle_write.contains("mkdir -p \"$HOME/.pi/tend/extension\""), "mkdir parent: {bundle_write}");
        assert_eq!(
            runner.seen[1].2.as_deref(),
            Some(base64_encode(TEND_EXTENSION_BUNDLE.as_bytes()).as_str()),
            "bundle travels as the stdin payload"
        );
        // A recipe lands in PI_TEND_CODE_DIR.
        assert!(runner.seen.iter().any(|(_, a, _)| remote_arg(a)
            .contains("base64 -d > \"$HOME/.pi/agent/contexts/define.mjs\"")));
    }

    #[test]
    fn remote_writer_skips_bundle_when_marker_matches() {
        let transport = ssh_transport();
        // marker read hits with the current version -> only recipes are written.
        let mut outputs = vec![ok(&bundle_version())];
        for _ in 0..recipe_files().len() {
            outputs.push(ok(""));
        }
        let mut runner = FakeRunner { outputs, seen: Vec::new() };
        {
            let mut writer = RemoteExtensionWriter { transport: transport.as_ref(), runner: &mut runner };
            ensure_extension(&mut writer, "$HOME/.pi/tend", "$HOME/.pi/agent/contexts")
                .expect("remote ensure");
        }
        // No base64 push of the bundle or version marker (the marker is only
        // READ, never written, when it already matches).
        assert!(!runner.seen.iter().any(|(_, a, _)| remote_arg(a).contains("tend.bundle.mjs")));
        assert!(!runner
            .seen
            .iter()
            .any(|(_, a, _)| remote_arg(a).contains("base64 -d > \"$HOME/.pi/tend/extension/tend.bundle.version\"")));
        // 1 marker read + 4 recipe writes.
        assert_eq!(runner.seen.len(), 1 + recipe_files().len());
    }

    #[test]
    fn parent_dir_handles_nested_and_root() {
        assert_eq!(parent_dir("$HOME/.pi/tend/extension/x.mjs"), "$HOME/.pi/tend/extension");
        assert_eq!(parent_dir("/x"), "/");
        assert_eq!(parent_dir("noSlash"), "noSlash");
    }
}
