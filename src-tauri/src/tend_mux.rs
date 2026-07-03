// tend_mux.rs
//
// The SessionHost axis: *how* a durable context session is hosted, independent
// of *where* it runs (the Transport axis in `tend_transport`).
//
// Every context session — local or remote — runs its Pi process inside a
// terminal multiplexer (tmux by default, zellij opt-in per profile). That is
// what makes a session survive a dropped SSH connection or an app restart:
// the connection only *attaches* to a long-lived mux session; closing it
// leaves Pi running. Composed with a Transport, the session lifecycle is:
//
//     transport.run( mux.create(name, cwd, "pi", &pi_args) )   // start detached
//     transport.pty( mux.attach(name) )                        // enter (PTY)
//     // detach = drop the PTY; mux + Pi keep running
//     transport.run( mux.kill(name) )                          // close
//
// Each method returns a transport-agnostic `ExecSpec`; the injected Transport
// turns it into a local spawn or an `ssh` invocation over the shared master.
// No handler branches on `if tmux` any more than it branches on `if ssh`.

use serde_json::Value;

use crate::tend_transport::{shell_join, shell_quote, validate_executable, ExecSpec, TransportError};

/// Builds the commands that create/attach/probe/kill a durable session for one
/// multiplexer. Implemented once per mux; the runtime injects the right one.
pub trait Mux {
    /// Attach to `session` if it exists, otherwise create it running
    /// `program args` in `cwd` and attach — in a single interactive command.
    /// This is what the terminal uses: reopening a session reattaches to the
    /// still-running Pi process; opening a fresh one starts it. Durability and
    /// first-start collapse into one idempotent call.
    fn attach_or_create(
        &self,
        session: &str,
        cwd: &str,
        program: &str,
        args: &[String],
    ) -> Result<ExecSpec, TransportError>;

    /// Kill `session` (and the Pi process inside it) — the true teardown the
    /// terminal runs on close, vs. detach which leaves the session running.
    fn kill(&self, session: &str) -> Result<ExecSpec, TransportError>;
}

/// tmux — the default. Every operation is a single, well-trodden tmux command.
pub struct Tmux {
    command: String,
}

impl Tmux {
    pub fn new() -> Self {
        Self {
            command: binary("PI_TEND_TMUX", "tmux"),
        }
    }
}

impl Default for Tmux {
    fn default() -> Self {
        Self::new()
    }
}

impl Mux for Tmux {
    fn attach_or_create(
        &self,
        session: &str,
        cwd: &str,
        program: &str,
        args: &[String],
    ) -> Result<ExecSpec, TransportError> {
        validate_executable(&self.command)?;
        validate_executable(program)?;
        let name = safe_session_name(session)?;
        // `new-session -A`: attach if the session exists, else create it running
        // the command and attach — exactly the durable-reattach semantics, in
        // one command. No `-d`, so it attaches (interactive PTY).
        let inner = shell_join(&join_command(program, args));
        Ok(ExecSpec::new(
            &self.command,
            vec![
                "new-session".to_string(),
                "-A".to_string(),
                "-s".to_string(),
                name,
                "-c".to_string(),
                cwd.to_string(),
                inner,
            ],
        )
        .interactive(true))
    }

    fn kill(&self, session: &str) -> Result<ExecSpec, TransportError> {
        validate_executable(&self.command)?;
        let name = safe_session_name(session)?;
        Ok(ExecSpec::new(
            &self.command,
            vec!["kill-session".to_string(), "-t".to_string(), name],
        ))
    }
}

/// zellij — the default. zellij has no single flag to create a *named* session
/// from a custom layout, so each session is driven by two tiny generated files
/// (in a per-user cache dir): a config that names the session, reattaches if it
/// already exists, and turns OFF pane frames; and a single-pane layout running
/// the command. One pane, no tab/status bar, no frame ⇒ the command renders
/// FULLSCREEN, sized to the attaching client — like `tmux new-session`. Assumes
/// zellij >= 0.40 (`--config`, `--layout`, `session_name`, `attach_to_session`).
pub struct Zellij {
    command: String,
}

impl Zellij {
    pub fn new() -> Self {
        Self {
            command: binary("PI_TEND_ZELLIJ", "zellij"),
        }
    }
}

impl Default for Zellij {
    fn default() -> Self {
        Self::new()
    }
}

impl Mux for Zellij {
    fn attach_or_create(
        &self,
        session: &str,
        cwd: &str,
        program: &str,
        args: &[String],
    ) -> Result<ExecSpec, TransportError> {
        validate_executable(&self.command)?;
        validate_executable(program)?;
        let name = safe_session_name(session)?;
        let zellij = shell_quote(&self.command);
        let config = printf_lines(&zellij_session_config(&name));
        let layout = printf_lines(&zellij_session_layout(cwd, program, args));
        // Write the per-session config + layout side by side, then exec zellij
        // against them. Each file is written with `printf '%s\n' <line>...` so the
        // KDL's required newlines come from printf's FORMAT and never appear inside a
        // command arg — the transport rejects args containing real newlines.
        // `attach_to_session` (in the config) makes this one command attach-or-create:
        // a reopen reattaches to the running session (no duplicate, no extra tab), a
        // first open creates it from the single-pane layout. The files persist so a
        // resurrected session keeps the same shape. `exec` hands the PTY straight to
        // zellij so SIGWINCH reaches it and the pane tracks the window size.
        let compound = format!(
            "d=\"$HOME/.cache/pi-contexts/zellij\"; mkdir -p \"$d\"; \
             printf '%s\\n' {config} > \"$d/{name}.config.kdl\"; \
             printf '%s\\n' {layout} > \"$d/{name}.layout.kdl\"; \
             exec {zellij} --config \"$d/{name}.config.kdl\" --layout \"$d/{name}.layout.kdl\"",
        );
        Ok(ExecSpec::new("sh", vec!["-c".to_string(), compound]).interactive(true))
    }

    fn kill(&self, session: &str) -> Result<ExecSpec, TransportError> {
        validate_executable(&self.command)?;
        let name = safe_session_name(session)?;
        // `delete-session --force` kills the running session AND removes it, so a
        // Stop leaves nothing to resurrect and dead sessions don't pile up.
        Ok(ExecSpec::new(
            &self.command,
            vec!["delete-session".to_string(), name, "--force".to_string()],
        ))
    }
}

/// zellij config (KDL) lines that pin the session name, reattach instead of
/// duplicating, and drop pane frames so a single pane renders edge-to-edge.
/// One node per line — zellij's config parser requires newline-separated nodes.
fn zellij_session_config(name: &str) -> Vec<String> {
    vec![
        "pane_frames false".to_string(),
        format!("session_name {}", kdl_quote(name)),
        "attach_to_session true".to_string(),
    ]
}

/// A single-pane zellij layout (KDL) running `program args` in `cwd`, one KDL
/// node per line. One pane and no tab/status bar means the command owns the whole
/// client area.
fn zellij_session_layout(cwd: &str, program: &str, args: &[String]) -> Vec<String> {
    let pane = format!(
        "    pane command={} cwd={} close_on_exit=true",
        kdl_quote(program),
        kdl_quote(cwd),
    );
    let mut lines = vec!["layout {".to_string()];
    if args.is_empty() {
        lines.push(pane);
    } else {
        lines.push(format!("{pane} {{"));
        let mut args_line = String::from("        args");
        for arg in args {
            args_line.push(' ');
            args_line.push_str(&kdl_quote(arg));
        }
        lines.push(args_line);
        lines.push("    }".to_string());
    }
    lines.push("}".to_string());
    lines
}

/// Shell-quote each KDL line into a `printf '%s\n' …` argument list, so the
/// file's newlines come from printf's format and never appear inside a command
/// argument (the transport rejects args that contain real newlines).
fn printf_lines(lines: &[String]) -> String {
    lines
        .iter()
        .map(|line| shell_quote(line))
        .collect::<Vec<_>>()
        .join(" ")
}

/// Quote a value as a KDL string literal (double-quoted, backslash-escaped).
fn kdl_quote(value: &str) -> String {
    let mut out = String::with_capacity(value.len() + 2);
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            _ => out.push(ch),
        }
    }
    out.push('"');
    out
}

/// Resolve the multiplexer for a request: `mux` (flat) or `transport.mux`,
/// defaulting to zellij. The choice is stored per profile (it depends on what the
/// devbox has installed), so a profile can opt back into tmux.
pub fn resolve_mux(request: &Value) -> Result<Box<dyn Mux>, TransportError> {
    let choice = request
        .get("mux")
        .and_then(Value::as_str)
        .or_else(|| {
            request
                .get("transport")
                .and_then(|transport| transport.get("mux"))
                .and_then(Value::as_str)
        })
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .unwrap_or("zellij");
    match choice {
        "tmux" => Ok(Box::new(Tmux::new())),
        "zellij" => Ok(Box::new(Zellij::new())),
        other => Err(TransportError::new(
            "INVALID_MUX",
            format!("session multiplexer must be tmux or zellij, got {other:?}"),
        )),
    }
}

fn join_command(program: &str, args: &[String]) -> Vec<String> {
    let mut tokens = Vec::with_capacity(args.len() + 1);
    tokens.push(program.to_string());
    tokens.extend(args.iter().cloned());
    tokens
}

fn binary(env_var: &str, default: &str) -> String {
    std::env::var(env_var)
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_else(|| default.to_string())
}

/// Mux session names must be plain identifiers (tmux rejects `.`/`:`; zellij is
/// similarly picky), so map anything else to `-` and guard against empties.
fn safe_session_name(session: &str) -> Result<String, TransportError> {
    let cleaned: String = session
        .trim()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '-' })
        .collect();
    let trimmed = cleaned.trim_matches('-').to_string();
    if trimmed.is_empty() {
        return Err(TransportError::new(
            "INVALID_SESSION_NAME",
            "session name must contain at least one alphanumeric character",
        ));
    }
    Ok(trimmed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn tmux_kill_is_a_single_command() {
        assert_eq!(
            Tmux::new().kill("working-main").unwrap().args,
            vec!["kill-session", "-t", "working-main"]
        );
    }

    #[test]
    fn tmux_attach_or_create_is_one_interactive_idempotent_command() {
        let spec = Tmux::new()
            .attach_or_create(
                "working-main",
                "/work/ws",
                "pi",
                &["--session".to_string(), "s.json".to_string()],
            )
            .unwrap();
        assert!(spec.interactive, "attach_or_create attaches → needs a PTY");
        // `-A` = attach if exists, else create-and-attach: durable reattach AND
        // first-start in one command.
        assert_eq!(spec.args[..5], [
            "new-session".to_string(),
            "-A".to_string(),
            "-s".to_string(),
            "working-main".to_string(),
            "-c".to_string(),
        ]);
        assert_eq!(spec.args[5], "/work/ws");
        assert_eq!(spec.args[6], "'pi' '--session' 's.json'");
    }

    #[test]
    fn zellij_attach_or_create_writes_single_pane_layout_and_execs() {
        let spec = Zellij::new()
            .attach_or_create(
                "rev-12",
                "/w",
                "pi",
                &["--session".to_string(), "s.json".to_string()],
            )
            .unwrap();
        assert!(spec.interactive, "attach_or_create attaches → needs a PTY");
        let compound = &spec.args[1];
        // The compound must be newline-free: the transport rejects args containing
        // real newlines, so the KDL files' newlines must come from `printf '%s\n'`.
        assert!(
            !compound.contains('\n'),
            "compound must contain no real newlines: {compound:?}"
        );
        assert!(compound.contains("printf '%s\\n'"), "compound: {compound}");
        // The config names the session, reattaches instead of duplicating, and
        // drops frames (the single-quoted file contents keep the KDL `"` literal).
        assert!(compound.contains("session_name \"rev-12\""), "compound: {compound}");
        assert!(compound.contains("attach_to_session true"), "compound: {compound}");
        assert!(compound.contains("pane_frames false"), "compound: {compound}");
        // The layout is ONE pi pane (fullscreen: no tab/status bar) with its args.
        assert!(compound.contains("pane command=\"pi\""), "compound: {compound}");
        assert!(
            compound.contains("args \"--session\" \"s.json\""),
            "compound: {compound}"
        );
        // A single zellij exec against the generated config + layout files.
        assert!(
            compound.contains("exec 'zellij' --config \"$d/rev-12.config.kdl\" --layout \"$d/rev-12.layout.kdl\""),
            "compound: {compound}"
        );
    }

    #[test]
    fn resolve_mux_defaults_to_zellij_and_honors_opt_in() {
        // zellij removes with `delete-session NAME --force`, tmux with
        // `kill-session -t NAME` — the arg shape tells which mux resolve_mux returned.
        assert_eq!(
            resolve_mux(&json!({})).unwrap().kill("s").unwrap().args,
            vec!["delete-session", "s", "--force"]
        );
        assert_eq!(
            resolve_mux(&json!({ "mux": "tmux" })).unwrap().kill("s").unwrap().args,
            vec!["kill-session", "-t", "s"]
        );
        assert_eq!(
            resolve_mux(&json!({ "transport": { "mux": "tmux" } })).unwrap().kill("s").unwrap().args,
            vec!["kill-session", "-t", "s"]
        );
        // `.err()` avoids requiring `Box<dyn Mux>: Debug` for `unwrap_err`.
        assert_eq!(
            resolve_mux(&json!({ "mux": "screen" })).err().unwrap().code,
            "INVALID_MUX"
        );
    }

    #[test]
    fn session_names_are_sanitized_and_non_empty() {
        assert_eq!(
            Tmux::new().kill("review-pr:123.flight").unwrap().args[2],
            "review-pr-123-flight"
        );
        assert_eq!(
            Tmux::new().kill("...").err().unwrap().code,
            "INVALID_SESSION_NAME"
        );
    }
}
