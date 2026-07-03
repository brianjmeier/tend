// tend_pr.rs
//
// `tend_list_prs` — list open pull requests for an context's repo via the
// installed `gh` CLI. The reviewers context's "+ New session" picker calls this
// to choose a PR; the chosen PR's headRefName becomes the session branch.
//
// Local transport runs `gh pr list ...` (optionally `-C <cwd>` to target the
// context's repo). Remote (SSH) transport wraps the same `gh` invocation through
// `ssh -T <target>` so a devbox profile lists the devbox repo's PRs. The SSH
// wrapping mirrors the pattern in tend_workspace.rs; the small validators are
// copied here (not shared) to keep this command self-contained and avoid a
// cross-file edit collision with the start path.

use std::process::Command;

use serde_json::{json, Value};

use crate::tend_transport::{
    resolve_profile, transport_for, ExecSpec, TransportError, REMOTE_USER_BIN_PATH,
};
use crate::tend_util::first_non_empty;

const DEFAULT_GH_COMMAND: &str = "gh";
const PR_LIST_LIMIT: &str = "50";

#[derive(Debug)]
pub struct PrsError {
    pub code: String,
    pub message: String,
}

impl PrsError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

pub fn list_context_prs(request: &Value) -> Result<Value, PrsError> {
    let spec = list_prs_command(request)?;
    let mut runner = ProcessCommandRunner;
    list_context_prs_with_runner(&spec, &mut runner)
}

fn list_context_prs_with_runner(
    spec: &CommandSpec,
    runner: &mut impl CommandRunner,
) -> Result<Value, PrsError> {
    let output = runner.run(spec).map_err(|message| {
        PrsError::new(
            "LIST_PRS_FAILED",
            first_non_empty(&[message.as_str()]).unwrap_or("could not list pull requests"),
        )
    })?;
    if !output.success {
        return Err(PrsError::new(
            "LIST_PRS_FAILED",
            first_non_empty(&[output.stderr.as_str(), output.stdout.as_str()])
                .unwrap_or("gh pr list failed"),
        ));
    }
    let parsed = serde_json::from_str::<Value>(&output.stdout).map_err(|error| {
        PrsError::new(
            "INVALID_LIST_PRS",
            format!("gh pr list JSON was invalid: {error}"),
        )
    })?;
    let rows = parsed.as_array().ok_or_else(|| {
        PrsError::new("INVALID_LIST_PRS", "gh pr list JSON must be an array")
    })?;
    let prs = rows.iter().map(normalize_pr).collect::<Vec<Value>>();
    Ok(json!({ "prs": prs }))
}

/// Flatten one `gh` PR row into the wire shape. `author` arrives as
/// `{ "login": "…" }`; we surface the login string directly.
fn normalize_pr(row: &Value) -> Value {
    let author = row
        .get("author")
        .and_then(|author| author.get("login"))
        .and_then(Value::as_str)
        .unwrap_or("");
    json!({
        "number": row.get("number").and_then(Value::as_i64).unwrap_or(0),
        "title": row.get("title").and_then(Value::as_str).unwrap_or(""),
        "headRefName": row.get("headRefName").and_then(Value::as_str).unwrap_or(""),
        "author": author,
        "isDraft": row.get("isDraft").and_then(Value::as_bool).unwrap_or(false),
    })
}

#[derive(Clone, Debug)]
struct CommandSpec {
    command: String,
    args: Vec<String>,
    cwd: Option<String>,
}

#[derive(Clone, Debug)]
struct CommandOutput {
    success: bool,
    stdout: String,
    stderr: String,
}

trait CommandRunner {
    fn run(&mut self, spec: &CommandSpec) -> Result<CommandOutput, String>;
}

struct ProcessCommandRunner;

impl CommandRunner for ProcessCommandRunner {
    fn run(&mut self, spec: &CommandSpec) -> Result<CommandOutput, String> {
        let mut command = Command::new(&spec.command);
        command.args(&spec.args);
        if let Some(cwd) = &spec.cwd {
            command.current_dir(cwd);
        }
        let output = command
            .output()
            .map_err(|error| format!("Could not run gh command: {error}"))?;
        Ok(CommandOutput {
            success: output.status.success(),
            stdout: String::from_utf8_lossy(&output.stdout).to_string(),
            stderr: String::from_utf8_lossy(&output.stderr).to_string(),
        })
    }
}

fn list_prs_command(request: &Value) -> Result<CommandSpec, PrsError> {
    // gh resolves the repo from its WORKING DIRECTORY — it has no `-C` flag (that
    // is git, not gh). So we run gh with cwd set to the context repo dir locally,
    // and wrap `cd <cwd> && gh ...` for the remote path.
    let gh_args = vec![
        "pr".to_string(),
        "list".to_string(),
        "--json".to_string(),
        "number,title,headRefName,author,isDraft".to_string(),
        "--limit".to_string(),
        PR_LIST_LIMIT.to_string(),
    ];
    let cwd = plain_path_arg(request.get("cwd"), "cwd")?;
    let gh = std::env::var("PI_TEND_GH_COMMAND").unwrap_or_else(|_| DEFAULT_GH_COMMAND.to_string());
    let gh = gh.trim().to_string();

    // One path: run `gh` through the resolved transport. Local sets the repo dir
    // as the process cwd (gh has no -C); remote inlines `cd <cwd> && … gh …` over
    // the SSH master. No `if ssh` and no local ssh plumbing.
    let profile = resolve_profile(request).map_err(pr_err)?;
    let transport = transport_for(&profile).map_err(pr_err)?;
    let mut spec = ExecSpec::new(gh, gh_args);
    if let Some(cwd) = &cwd {
        spec = spec.cwd(cwd.clone());
    }
    if transport.is_remote() {
        spec = spec.env("PATH", REMOTE_USER_BIN_PATH);
    }
    let plan = transport.plan(&spec).map_err(pr_err)?;
    Ok(CommandSpec {
        command: plan.command,
        args: plan.args,
        cwd: plan.cwd,
    })
}

fn pr_err(error: TransportError) -> PrsError {
    PrsError::new(&error.code, error.message)
}

fn plain_path_arg(value: Option<&Value>, field: &str) -> Result<Option<String>, PrsError> {
    let Some(raw) = value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    else {
        return Ok(None);
    };
    if raw.starts_with('-') || raw.contains('\n') || raw.contains('\r') {
        return Err(PrsError::new(
            "INVALID_REQUEST",
            format!("{field} must be a plain path"),
        ));
    }
    Ok(Some(raw.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_local_gh_pr_list_command_with_cwd() {
        let spec = list_prs_command(&json!({
            "contextId": "reviewers",
            "cwd": "/repo/theo"
        }))
        .expect("command builds");

        assert_eq!(spec.command, "gh");
        // gh has no -C flag; the repo dir is the process cwd instead.
        assert!(!spec.args.iter().any(|arg| arg == "-C"));
        assert_eq!(spec.cwd.as_deref(), Some("/repo/theo"));
        assert_eq!(
            spec.args,
            vec![
                "pr",
                "list",
                "--json",
                "number,title,headRefName,author,isDraft",
                "--limit",
                "50",
            ]
        );
    }

    #[test]
    fn omits_cwd_flag_when_no_cwd_is_provided() {
        let spec = list_prs_command(&json!({ "contextId": "reviewers" })).expect("command builds");
        assert_eq!(spec.command, "gh");
        assert!(spec.cwd.is_none());
        assert!(!spec.args.iter().any(|arg| arg == "-C"));
    }

    #[test]
    fn rejects_cwd_that_looks_like_a_flag() {
        let err = list_prs_command(&json!({ "cwd": "--repo" })).expect_err("flag-like cwd rejected");
        assert_eq!(err.code, "INVALID_REQUEST");
    }

    #[test]
    fn builds_remote_gh_pr_list_command_with_safe_options() {
        let spec = list_prs_command(&json!({
            "contextId": "reviewers",
            "cwd": "/srv/theo",
            "transport": {
                "target": "devbox",
                "sshOptions": ["ConnectTimeout=5"]
            }
        }))
        .expect("remote command builds");

        assert_eq!(spec.command, "ssh");
        assert_eq!(spec.args[0], "-T");
        assert!(spec.args.iter().any(|a| a.contains("ControlPath=")), "args: {:?}", spec.args);
        assert!(spec.args.iter().any(|a| a == "ConnectTimeout=5"));
        assert_eq!(spec.args[spec.args.len() - 2], "devbox");
        assert_eq!(
            spec.args.last().unwrap(),
            "cd '/srv/theo' && PATH=$HOME/.local/bin:$PATH 'gh' 'pr' 'list' '--json' 'number,title,headRefName,author,isDraft' '--limit' '50'"
        );

        let bad_option = list_prs_command(&json!({
            "transport": { "target": "devbox", "sshOptions": ["ProxyCommand=nope"] }
        }))
        .expect_err("unsafe option rejected");
        assert_eq!(bad_option.code, "INVALID_SSH_OPTION");
    }

    #[test]
    fn flattens_author_login_and_parses_pr_rows() {
        let spec = CommandSpec {
            command: "gh".to_string(),
            args: vec!["pr".to_string(), "list".to_string()],
            cwd: None,
        };
        let mut runner = FakeCommandRunner {
            output: CommandOutput {
                success: true,
                stdout: json!([
                    {
                        "number": 128,
                        "title": "Fix RLS",
                        "headRefName": "fix/rls",
                        "author": { "login": "octocat" },
                        "isDraft": false
                    },
                    {
                        "number": 130,
                        "title": "WIP",
                        "headRefName": "wip/thing",
                        "author": { "login": "hubot" },
                        "isDraft": true
                    }
                ])
                .to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };

        let result = list_context_prs_with_runner(&spec, &mut runner).expect("prs parse");
        let prs = result["prs"].as_array().expect("prs array");
        assert_eq!(prs.len(), 2);
        assert_eq!(prs[0]["number"], 128);
        assert_eq!(prs[0]["title"], "Fix RLS");
        assert_eq!(prs[0]["headRefName"], "fix/rls");
        assert_eq!(prs[0]["author"], "octocat");
        assert_eq!(prs[0]["isDraft"], false);
        assert_eq!(prs[1]["author"], "hubot");
        assert_eq!(prs[1]["isDraft"], true);
        assert_eq!(runner.seen.len(), 1);
    }

    #[test]
    fn surfaces_gh_failure_stderr() {
        let spec = CommandSpec {
            command: "gh".to_string(),
            args: vec!["pr".to_string(), "list".to_string()],
            cwd: None,
        };
        let mut runner = FakeCommandRunner {
            output: CommandOutput {
                success: false,
                stdout: String::new(),
                stderr: "no git remote found".to_string(),
            },
            seen: Vec::new(),
        };

        let err = list_context_prs_with_runner(&spec, &mut runner).expect_err("failure surfaced");
        assert_eq!(err.code, "LIST_PRS_FAILED");
        assert!(err.message.contains("no git remote found"));
    }

    #[test]
    fn rejects_non_array_gh_json() {
        let spec = CommandSpec {
            command: "gh".to_string(),
            args: vec!["pr".to_string(), "list".to_string()],
            cwd: None,
        };
        let mut runner = FakeCommandRunner {
            output: CommandOutput {
                success: true,
                stdout: "{}".to_string(),
                stderr: String::new(),
            },
            seen: Vec::new(),
        };

        let err = list_context_prs_with_runner(&spec, &mut runner).expect_err("non-array rejected");
        assert_eq!(err.code, "INVALID_LIST_PRS");
    }

    #[derive(Clone)]
    struct FakeCommandRunner {
        output: CommandOutput,
        seen: Vec<CommandSpec>,
    }

    impl CommandRunner for FakeCommandRunner {
        fn run(&mut self, spec: &CommandSpec) -> Result<CommandOutput, String> {
            self.seen.push(spec.clone());
            Ok(self.output.clone())
        }
    }
}
