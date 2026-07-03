// tend_provision.rs
//
// Explicit remote self-provisioning: push the self-contained `tend` CLI (and its
// context recipes) onto a chosen SSH remote and migrate any existing
// `~/.pi/islands` state into `~/.pi/tend`, with NO repo clone and NO manual
// steps. Triggered only by the app's "Set up remote" action — never automatic.
//
// The CLI is two dependency-free Node files (`tools/tend`, `tools/tend-runtime.mjs`)
// plus a handful of `agent/contexts/*.mjs` recipes. We embed them at compile time
// with `include_str!`, so the shipped app carries the exact bytes it needs and can
// install them onto a bare devbox that only has Node.
//
// Every remote step rides the SAME multiplexed SSH master the board command uses
// (`tend_transport`): we resolve the request's `Profile` once and build each step
// as an `sh -c` `ExecSpec`, so auth/host/user/options match the profile the user
// already selected — we never open a parallel ssh path. Files are pushed by
// inlining a base64 blob and decoding it remotely
// (`printf %s <b64> | base64 -d > <path>`), which is binary-safe and needs no
// stdin streaming.
//
// The command/script CONSTRUCTION is unit-tested here (base64-pipe shape, migrate
// string, node gate) the way `tend_transport` tests assert remote command shape —
// without touching the network.

use serde_json::{json, Value};

use crate::tend_transport::{
    resolve_profile, shell_quote, transport_for, ExecSpec, Profile, Transport, TransportError,
    REMOTE_USER_BIN_PATH,
};

/// Minimum remote Node major version. `tend` calls `require()` on a synchronous
/// ESM file (`tend-runtime.mjs`), which Node only supports from 22.
const MIN_NODE_MAJOR: u32 = 22;

/// Embedded CLI + recipes, carried in the app binary so a bare remote can be
/// provisioned without a clone. Paths are relative to this source file
/// (`src-tauri/src/`), so `../../` reaches the repo root.
const TEND_CLI: &str = include_str!("../../tools/tend");
const TEND_RUNTIME: &str = include_str!(concat!(env!("OUT_DIR"), "/tend-runtime.bundle.mjs"));
const CONTEXT_DEFINE: &str = include_str!("../../agent/contexts/define.mjs");
const CONTEXT_WORKING: &str = include_str!("../../agent/contexts/working.mjs");
const CONTEXT_REVIEWERS: &str = include_str!("../../agent/contexts/reviewers.mjs");
const CONTEXT_BABYSIT: &str = include_str!("../../agent/contexts/babysit-prs.mjs");

/// Remote install locations. `tend` `require("./tend-runtime.mjs")` resolves the
/// runtime next to it, so both must land in the same dir.
const REMOTE_BIN_DIR: &str = "$HOME/.local/bin";
const REMOTE_TEND: &str = "$HOME/.local/bin/tend";
const REMOTE_RUNTIME: &str = "$HOME/.local/bin/tend-runtime.mjs";
const REMOTE_CONTEXTS_DIR: &str = "$HOME/.pi/agent/contexts";
const REMOTE_TEND_HOME: &str = "$HOME/.pi/tend";
const REMOTE_ISLANDS_HOME: &str = "$HOME/.pi/islands";

#[derive(Debug)]
pub struct ProvisionError {
    pub code: String,
    pub message: String,
}

impl ProvisionError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

fn provision_err(error: TransportError) -> ProvisionError {
    ProvisionError::new(&error.code, error.message)
}

/// One embedded file destined for the remote.
struct EmbeddedFile {
    /// Remote install path (may contain `$HOME`, expanded by the remote shell).
    remote_path: &'static str,
    contents: &'static str,
    /// Whether to `chmod +x` after writing (the `tend` launcher only).
    executable: bool,
}

/// Every file we push, in write order. The runtime must land beside the launcher.
fn embedded_files() -> Vec<EmbeddedFile> {
    vec![
        EmbeddedFile {
            remote_path: REMOTE_TEND,
            contents: TEND_CLI,
            executable: true,
        },
        EmbeddedFile {
            remote_path: REMOTE_RUNTIME,
            contents: TEND_RUNTIME,
            executable: false,
        },
        EmbeddedFile {
            remote_path: "$HOME/.pi/agent/contexts/define.mjs",
            contents: CONTEXT_DEFINE,
            executable: false,
        },
        EmbeddedFile {
            remote_path: "$HOME/.pi/agent/contexts/working.mjs",
            contents: CONTEXT_WORKING,
            executable: false,
        },
        EmbeddedFile {
            remote_path: "$HOME/.pi/agent/contexts/reviewers.mjs",
            contents: CONTEXT_REVIEWERS,
            executable: false,
        },
        EmbeddedFile {
            remote_path: "$HOME/.pi/agent/contexts/babysit-prs.mjs",
            contents: CONTEXT_BABYSIT,
            executable: false,
        },
    ]
}

/// Output of a single remote step: exit success + captured stdout/stderr.
pub struct StepOutput {
    pub success: bool,
    pub stdout: String,
    pub stderr: String,
}

/// Runs a built remote command. Abstracted so tests can assert the argv shape and
/// inject success/failure without spawning ssh.
pub trait ProvisionRunner {
    fn run(&mut self, command: &str, args: &[String]) -> Result<StepOutput, String>;
}

/// Real runner: spawn the ssh command the transport built and capture its output.
pub struct ProcessProvisionRunner;

impl ProvisionRunner for ProcessProvisionRunner {
    fn run(&mut self, command: &str, args: &[String]) -> Result<StepOutput, String> {
        let output = std::process::Command::new(command)
            .args(args)
            .output()
            .map_err(|error| format!("could not run remote provision command: {error}"))?;
        Ok(StepOutput {
            success: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    }
}

/// Resolve the request's profile and require it to be an SSH remote — provisioning
/// only makes sense for a remote target. Local profiles already have the CLI.
fn require_remote_transport(
    request: &Value,
) -> Result<(Box<dyn Transport>, Profile), ProvisionError> {
    let profile = resolve_profile(request).map_err(provision_err)?;
    if !profile.is_remote() {
        return Err(ProvisionError::new(
            "PROVISION_NOT_REMOTE",
            "Set up remote is only available for an SSH remote profile, not the local machine.",
        ));
    }
    let transport = transport_for(&profile).map_err(provision_err)?;
    Ok((transport, profile))
}

/// Wrap a remote shell line into the concrete ssh argv, going through the same
/// transport (master reuse, keepalive, allowlisted options) the board uses.
fn plan_remote(
    transport: &dyn Transport,
    remote: String,
) -> Result<(String, Vec<String>), ProvisionError> {
    let plan = transport
        .plan(&ExecSpec::new("sh", vec!["-c".to_string(), remote]))
        .map_err(provision_err)?;
    Ok((plan.command, plan.args))
}

// --- remote command construction (unit-tested for shape) --------------------

/// Remote line that prints the Node major version to stdout. We resolve `node`
/// through the user bin PATH first (a devbox may install it there) then the login
/// PATH. `node --version` prints e.g. `v22.3.0`; we parse the major in Rust.
fn node_version_command(transport: &dyn Transport) -> Result<(String, Vec<String>), ProvisionError> {
    let remote = format!("PATH={REMOTE_USER_BIN_PATH} node --version");
    plan_remote(transport, remote)
}

/// Parse a major version out of `node --version` output (`v22.3.0` -> 22).
fn parse_node_major(raw: &str) -> Option<u32> {
    let trimmed = raw.trim().trim_start_matches('v');
    trimmed.split('.').next()?.parse::<u32>().ok()
}

/// Remote line that creates every install directory up front.
fn mkdir_command(transport: &dyn Transport) -> Result<(String, Vec<String>), ProvisionError> {
    let remote = format!(
        "mkdir -p {bin} {home} {contexts}",
        bin = REMOTE_BIN_DIR,
        home = REMOTE_TEND_HOME,
        contexts = REMOTE_CONTEXTS_DIR,
    );
    plan_remote(transport, remote)
}

/// Standard-alphabet base64 with padding. Inlined to avoid a new crate; the app's
/// dependency set is intentionally minimal. Binary-safe for the (UTF-8) CLI bytes.
pub(crate) fn base64_encode(bytes: &[u8]) -> String {
    const ALPHABET: &[u8; 64] =
        b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = *chunk.get(1).unwrap_or(&0) as u32;
        let b2 = *chunk.get(2).unwrap_or(&0) as u32;
        let n = (b0 << 16) | (b1 << 8) | b2;
        out.push(ALPHABET[((n >> 18) & 0x3f) as usize] as char);
        out.push(ALPHABET[((n >> 12) & 0x3f) as usize] as char);
        if chunk.len() > 1 {
            out.push(ALPHABET[((n >> 6) & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(ALPHABET[(n & 0x3f) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

/// Remote line that writes one embedded file: decode an inlined base64 blob into
/// the target path, `chmod +x` it when it's the launcher. The base64 alphabet is
/// `[A-Za-z0-9+/=]` — no shell metacharacters — but we single-quote it anyway so a
/// `+`/`/` can never be reinterpreted, and the target path is quoted only around
/// the fixed suffix so the leading `$HOME` still expands remotely.
///
/// Shape: `printf %s '<b64>' | base64 -d > "$HOME/..."` (+ optional
/// ` && chmod +x "$HOME/..."`).
fn write_file_command(
    transport: &dyn Transport,
    file: &EmbeddedFile,
) -> Result<(String, Vec<String>), ProvisionError> {
    let dest = quote_home_path(file.remote_path);
    let mut remote = base64_push_line(&dest, file.contents);
    if file.executable {
        remote.push_str(&format!(" && chmod +x {dest}"));
    }
    plan_remote(transport, remote)
}

/// Remote fragment that decodes `contents` (base64-inlined) into `quoted_dest`:
/// `printf %s '<b64>' | base64 -d > <dest>`. `quoted_dest` is already
/// `quote_home_path`-quoted by the caller (so a leading `$HOME` still expands).
///
/// SIZE LIMIT: the base64 is inlined as one shell word, and Linux caps a single
/// exec argument at ~128 KB (`MAX_ARG_STRLEN`) — so this is only safe for small
/// payloads (the provision CLI files). Anything big (the ~190 KB extension
/// bundle) must stream over stdin instead — see
/// `tend_extension::RemoteExtensionWriter`.
pub(crate) fn base64_push_line(quoted_dest: &str, contents: &str) -> String {
    let b64 = base64_encode(contents.as_bytes());
    format!("printf %s '{b64}' | base64 -d > {quoted_dest}")
}

/// Quote a `$HOME`-rooted remote path for the inner `sh -c` line. `$HOME` must
/// stay unquoted so the remote shell expands it; the rest is wrapped in double
/// quotes so any spaces or metacharacters in the fixed suffix are inert. Our paths
/// are all fixed ASCII, but this keeps the construction robust and injection-safe.
pub(crate) fn quote_home_path(path: &str) -> String {
    if let Some(rest) = path.strip_prefix("$HOME") {
        format!("\"$HOME{rest}\"")
    } else {
        shell_quote(path)
    }
}

/// Remote line that runs `tend migrate` if an old `~/.pi/islands` tree exists.
/// Guarded by `test -d` so a fresh remote (no old state) is a clean no-op. Runs
/// through the user bin PATH so the freshly-installed `tend` resolves.
fn migrate_command(transport: &dyn Transport) -> Result<(String, Vec<String>), ProvisionError> {
    let remote = format!(
        "if test -d {islands}; then PATH={path} tend migrate --from {islands} --to {home} --json; else echo '{{\"migrated\":false,\"reason\":\"no-islands-home\"}}'; fi",
        islands = quote_home_path(REMOTE_ISLANDS_HOME),
        home = quote_home_path(REMOTE_TEND_HOME),
        path = REMOTE_USER_BIN_PATH,
    );
    plan_remote(transport, remote)
}

/// Remote line that verifies the install by running `tend board --json`, whose
/// output we parse to confirm valid board JSON.
fn verify_board_command(
    transport: &dyn Transport,
) -> Result<(String, Vec<String>), ProvisionError> {
    let remote = format!("PATH={REMOTE_USER_BIN_PATH} tend board --json");
    plan_remote(transport, remote)
}

// --- orchestration ----------------------------------------------------------

/// Provision `tend` onto the request's SSH remote, end to end:
/// 1. Node >= 22 gate. 2. mkdir install dirs. 3. push every embedded file (+chmod).
/// 4. migrate `~/.pi/islands` if present. 5. verify `tend board --json`.
/// Returns `{ nodeVersion, filesWritten, migrated?, boardOk }`.
pub fn provision_remote(
    request: &Value,
    runner: &mut impl ProvisionRunner,
) -> Result<Value, ProvisionError> {
    let (transport, profile) = require_remote_transport(request)?;
    let target = match &profile {
        Profile::Ssh { target, .. } => target.clone(),
        Profile::Local { .. } => unreachable!("require_remote_transport rejects local"),
    };

    // 1. Node version gate.
    let (cmd, args) = node_version_command(transport.as_ref())?;
    let node_out = run_step(runner, &cmd, &args, "REMOTE_NODE_CHECK_FAILED")?;
    let node_version = node_out.stdout.trim().to_string();
    let major = parse_node_major(&node_version).ok_or_else(|| {
        ProvisionError::new(
            "REMOTE_NODE_MISSING",
            format!("Could not determine remote Node version (got {node_version:?}). Install Node >= {MIN_NODE_MAJOR} on the remote."),
        )
    })?;
    if major < MIN_NODE_MAJOR {
        return Err(ProvisionError::new(
            "REMOTE_NODE_TOO_OLD",
            format!(
                "Remote Node is {node_version} but tend requires Node >= {MIN_NODE_MAJOR}. Upgrade Node on the remote and retry."
            ),
        ));
    }

    // 2. mkdir install dirs.
    let (cmd, args) = mkdir_command(transport.as_ref())?;
    run_step(runner, &cmd, &args, "REMOTE_MKDIR_FAILED")?;

    // 3. push every embedded file.
    let files = embedded_files();
    let mut files_written = Vec::with_capacity(files.len());
    for file in &files {
        let (cmd, args) = write_file_command(transport.as_ref(), file)?;
        run_step(runner, &cmd, &args, "REMOTE_WRITE_FAILED")?;
        files_written.push(file.remote_path.to_string());
    }

    // 4. migrate old islands state if present.
    let (cmd, args) = migrate_command(transport.as_ref())?;
    let migrate_out = run_step(runner, &cmd, &args, "REMOTE_MIGRATE_FAILED")?;
    let migrated: Value =
        serde_json::from_str(migrate_out.stdout.trim()).unwrap_or_else(|_| json!(null));

    // 5. verify board.
    let (cmd, args) = verify_board_command(transport.as_ref())?;
    let board_out = run_step(runner, &cmd, &args, "REMOTE_BOARD_VERIFY_FAILED")?;
    let board_ok = serde_json::from_str::<Value>(board_out.stdout.trim())
        .ok()
        .and_then(|value| value.get("contexts").cloned())
        .is_some();
    if !board_ok {
        return Err(ProvisionError::new(
            "REMOTE_BOARD_VERIFY_FAILED",
            format!(
                "tend was installed but `tend board --json` did not return valid board JSON: {}",
                board_out.stdout.trim()
            ),
        ));
    }

    Ok(json!({
        "target": target,
        "nodeVersion": node_version,
        "filesWritten": files_written,
        "migrated": migrated,
        "boardOk": board_ok,
    }))
}

/// Run one step through the runner, mapping a non-zero exit into a coded error
/// carrying the remote's stderr/stdout for the UI.
fn run_step(
    runner: &mut impl ProvisionRunner,
    command: &str,
    args: &[String],
    code: &str,
) -> Result<StepOutput, ProvisionError> {
    let output = runner
        .run(command, args)
        .map_err(|message| ProvisionError::new(code, message))?;
    if !output.success {
        let stderr = output.stderr.trim();
        let stdout = output.stdout.trim();
        let detail = if !stderr.is_empty() {
            stderr
        } else if !stdout.is_empty() {
            stdout
        } else {
            "remote command failed"
        };
        return Err(ProvisionError::new(code, detail.to_string()));
    }
    Ok(output)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ssh_transport() -> Box<dyn Transport> {
        // Resolve a real SshTransport through the public transport factory so the
        // constructed argv matches production (master options, target, etc.).
        let profile = resolve_profile(&json!({
            "sshTarget": "devbox",
            "sshOptions": ["ConnectTimeout=10"],
        }))
        .unwrap();
        transport_for(&profile).unwrap()
    }

    /// Extract the single remote-command argument ssh runs (the last argv entry).
    fn remote_arg(args: &[String]) -> &str {
        args.last().unwrap()
    }

    #[test]
    fn base64_roundtrips_including_padding() {
        // Compare against a byte-for-byte manual expectation for a few sizes so the
        // pad handling (0/1/2 trailing bytes) is locked down.
        assert_eq!(base64_encode(b""), "");
        assert_eq!(base64_encode(b"f"), "Zg==");
        assert_eq!(base64_encode(b"fo"), "Zm8=");
        assert_eq!(base64_encode(b"foo"), "Zm9v");
        assert_eq!(base64_encode(b"foob"), "Zm9vYg==");
        assert_eq!(base64_encode(b"fooba"), "Zm9vYmE=");
        assert_eq!(base64_encode(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn parses_node_major_from_version_string() {
        assert_eq!(parse_node_major("v22.3.0"), Some(22));
        assert_eq!(parse_node_major("v20.11.1\n"), Some(20));
        assert_eq!(parse_node_major("  v24.0.0  "), Some(24));
        assert_eq!(parse_node_major("not-a-version"), None);
    }

    #[test]
    fn node_version_command_probes_through_user_bin_path() {
        let transport = ssh_transport();
        let (cmd, args) = node_version_command(transport.as_ref()).unwrap();
        assert_eq!(cmd, "ssh");
        // Same master the board rides.
        assert!(args.iter().any(|a| a.contains("ControlPath=")));
        assert!(args.iter().any(|a| a == "ConnectTimeout=10"));
        assert_eq!(args[args.len() - 2], "devbox");
        let remote = remote_arg(&args);
        assert!(remote.contains("PATH=$HOME/.local/bin:$PATH"));
        assert!(remote.contains("node --version"));
    }

    #[test]
    fn mkdir_command_creates_all_install_dirs() {
        let transport = ssh_transport();
        let (_, args) = mkdir_command(transport.as_ref()).unwrap();
        let remote = remote_arg(&args);
        assert!(remote.contains("mkdir -p"));
        assert!(remote.contains("$HOME/.local/bin"));
        assert!(remote.contains("$HOME/.pi/tend"));
        assert!(remote.contains("$HOME/.pi/agent/contexts"));
    }

    #[test]
    fn write_file_command_base64_pipes_and_chmods_the_launcher() {
        let transport = ssh_transport();
        let launcher = EmbeddedFile {
            remote_path: REMOTE_TEND,
            contents: "#!/usr/bin/env node\nconsole.log('hi')\n",
            executable: true,
        };
        let (_, args) = write_file_command(transport.as_ref(), &launcher).unwrap();
        let remote = remote_arg(&args);
        // The whole line is the argument of the transport's `sh -c '<line>'`, so the
        // inner single quotes around the base64 blob are shell-escaped to `'\''`.
        // Assert the quote-agnostic parts: `printf %s`, the exact base64 payload
        // (its alphabet has no quotes, so it survives verbatim), the base64-decode
        // redirect into the unquoted-$HOME target, and the chmod.
        let expected_b64 = base64_encode(launcher.contents.as_bytes());
        assert!(remote.contains("printf %s "), "missing printf: {remote}");
        assert!(remote.contains(&expected_b64), "missing exact base64 payload: {remote}");
        assert!(
            remote.contains("base64 -d > \"$HOME/.local/bin/tend\""),
            "base64-pipe redirect shape wrong: {remote}"
        );
        // Launcher is made executable; $HOME stays unquoted so it expands remotely.
        assert!(remote.contains("chmod +x \"$HOME/.local/bin/tend\""));
        assert!(!remote.contains("'$HOME"), "HOME must expand, not be quoted: {remote}");
    }

    #[test]
    fn write_file_command_does_not_chmod_non_executables() {
        let transport = ssh_transport();
        let runtime = EmbeddedFile {
            remote_path: REMOTE_RUNTIME,
            contents: "export const x = 1;\n",
            executable: false,
        };
        let (_, args) = write_file_command(transport.as_ref(), &runtime).unwrap();
        let remote = remote_arg(&args);
        assert!(remote.contains("base64 -d > \"$HOME/.local/bin/tend-runtime.mjs\""));
        assert!(!remote.contains("chmod"), "runtime must not be chmodded: {remote}");
    }

    #[test]
    fn migrate_command_is_guarded_and_json() {
        let transport = ssh_transport();
        let (_, args) = migrate_command(transport.as_ref()).unwrap();
        let remote = remote_arg(&args);
        assert!(remote.contains("test -d \"$HOME/.pi/islands\""));
        assert!(remote.contains("tend migrate --from \"$HOME/.pi/islands\" --to \"$HOME/.pi/tend\" --json"));
        assert!(remote.contains("PATH=$HOME/.local/bin:$PATH"));
        // No-islands path yields a clean, parseable no-op summary.
        assert!(remote.contains("\"migrated\":false"));
    }

    #[test]
    fn verify_board_command_runs_board_json_through_user_bin_path() {
        let transport = ssh_transport();
        let (_, args) = verify_board_command(transport.as_ref()).unwrap();
        let remote = remote_arg(&args);
        assert!(remote.contains("PATH=$HOME/.local/bin:$PATH"));
        assert!(remote.contains("tend board --json"));
    }

    #[test]
    fn embedded_files_cover_cli_runtime_and_all_contexts() {
        let files = embedded_files();
        let paths: Vec<&str> = files.iter().map(|f| f.remote_path).collect();
        assert!(paths.contains(&REMOTE_TEND));
        assert!(paths.contains(&REMOTE_RUNTIME));
        assert!(paths.contains(&"$HOME/.pi/agent/contexts/define.mjs"));
        assert!(paths.contains(&"$HOME/.pi/agent/contexts/working.mjs"));
        assert!(paths.contains(&"$HOME/.pi/agent/contexts/reviewers.mjs"));
        assert!(paths.contains(&"$HOME/.pi/agent/contexts/babysit-prs.mjs"));
        // Only the launcher is executable.
        let execs: Vec<&str> = files.iter().filter(|f| f.executable).map(|f| f.remote_path).collect();
        assert_eq!(execs, vec![REMOTE_TEND]);
        // Embedded contents are non-empty (the include_str! actually resolved).
        assert!(files.iter().all(|f| !f.contents.is_empty()));
    }

    /// Fake runner: replays scripted step outputs and records the argv it saw so we
    /// can assert the orchestration order without any network.
    struct FakeRunner {
        outputs: Vec<StepOutput>,
        seen: Vec<(String, Vec<String>)>,
    }

    impl ProvisionRunner for FakeRunner {
        fn run(&mut self, command: &str, args: &[String]) -> Result<StepOutput, String> {
            self.seen.push((command.to_string(), args.to_vec()));
            Ok(self.outputs.remove(0))
        }
    }

    fn ok(stdout: &str) -> StepOutput {
        StepOutput { success: true, stdout: stdout.to_string(), stderr: String::new() }
    }

    fn fail(stderr: &str) -> StepOutput {
        StepOutput { success: false, stdout: String::new(), stderr: stderr.to_string() }
    }

    #[test]
    fn provision_runs_every_step_in_order_and_reports_result() {
        // node, mkdir, 6 file writes, migrate, verify.
        let mut outputs = vec![ok("v22.3.0"), ok("")];
        for _ in 0..embedded_files().len() {
            outputs.push(ok(""));
        }
        outputs.push(ok("{\"migrated\":true,\"dirs\":4,\"records\":3}"));
        outputs.push(ok("{\"contexts\":[]}"));
        let mut runner = FakeRunner { outputs, seen: Vec::new() };

        let result = provision_remote(&json!({ "sshTarget": "devbox" }), &mut runner).unwrap();
        assert_eq!(result["nodeVersion"], "v22.3.0");
        assert_eq!(result["boardOk"], true);
        assert_eq!(result["migrated"]["migrated"], true);
        let written = result["filesWritten"].as_array().unwrap();
        assert_eq!(written.len(), embedded_files().len());
        // First step was the node probe; last was the board verify.
        assert!(remote_arg(&runner.seen[0].1).contains("node --version"));
        assert!(remote_arg(&runner.seen.last().unwrap().1).contains("tend board --json"));
    }

    #[test]
    fn provision_rejects_old_node() {
        let mut runner = FakeRunner { outputs: vec![ok("v18.19.0")], seen: Vec::new() };
        let err = provision_remote(&json!({ "sshTarget": "devbox" }), &mut runner).unwrap_err();
        assert_eq!(err.code, "REMOTE_NODE_TOO_OLD");
    }

    #[test]
    fn provision_surfaces_a_failed_step_with_remote_stderr() {
        // Node ok, then mkdir fails: the coded error carries the remote stderr.
        let mut runner = FakeRunner {
            outputs: vec![ok("v22.3.0"), fail("mkdir: permission denied")],
            seen: Vec::new(),
        };
        let err = provision_remote(&json!({ "sshTarget": "devbox" }), &mut runner).unwrap_err();
        assert_eq!(err.code, "REMOTE_MKDIR_FAILED");
        assert!(err.message.contains("permission denied"), "message: {}", err.message);
    }

    #[test]
    fn provision_refuses_local_profile() {
        let mut runner = FakeRunner { outputs: Vec::new(), seen: Vec::new() };
        let err = provision_remote(&json!({}), &mut runner).unwrap_err();
        assert_eq!(err.code, "PROVISION_NOT_REMOTE");
        assert!(runner.seen.is_empty(), "must not run any remote step for local");
    }

    #[test]
    fn provision_surfaces_board_verify_failure() {
        let mut outputs = vec![ok("v22.3.0"), ok("")];
        for _ in 0..embedded_files().len() {
            outputs.push(ok(""));
        }
        outputs.push(ok("{\"migrated\":false,\"reason\":\"no-islands-home\"}"));
        outputs.push(ok("not json"));
        let mut runner = FakeRunner { outputs, seen: Vec::new() };
        let err = provision_remote(&json!({ "sshTarget": "devbox" }), &mut runner).unwrap_err();
        assert_eq!(err.code, "REMOTE_BOARD_VERIFY_FAILED");
    }
}
