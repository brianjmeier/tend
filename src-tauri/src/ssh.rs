//! Shared argv builders for the plain `ssh` invocations that provisioning and
//! remote attachments both issue.
//!
//! # Search for what you want; never read it by position
//!
//! Anything run through here shares its stdout with the remote shell's startup
//! files. sshd's non-login bash sources `~/.bashrc`, and Debian's stock guard
//! only silences dotfiles that respect it — nvm's installer writes above it, so
//! a normal developer box prints banners in front of your answer. Two bugs came
//! from forgetting that, both of them silent in the ways that cost the most:
//!
//! * the remote `$HOME` came back as `"[profile] nvm loaded\n/home/user"` and
//!   was spliced whole into an `-L` forward;
//! * `uname -sm` came back with a banner in front and `detect-arch` reported an
//!   **unsupported CPU** for a host whose CPU was fine.
//!
//! The code that never had the bug is `attachment.rs`, which finds the session
//! by scanning for a line shaped like a session entry. That is the difference,
//! and it is the rule: **search survives an unrelated writer on the stream;
//! position cannot.** So when a new remote command needs an answer back:
//!
//! 1. prefer a value you can *recognise* — scan the lines for the one that
//!    matches a known shape, as `target_triple_for_uname` does;
//! 2. if the answer has no recognisable shape (a path, a name), print it behind
//!    a sentinel — `printf "TEND_HOME=%s\n" "$HOME"` — and read it by prefix.
//!    A sentinel survives noise on *either* side, where "the last non-empty
//!    line" only survives noise that comes first;
//! 3. only ever exact-match the whole output when you also control what runs on
//!    the far side, which over ssh you do not. The tunnel forward in `homes.rs` is a
//! genuinely different shape (`-N`/`-L`, no remote command) and stays there;
//! this module owns only the `-o BatchMode=yes <host> -- …` base and the
//! single-quoted `sh -lc` login-shell wrapping that the two call sites share.

/// Argv after `ssh` for a plain remote command (no login shell, no quoting):
/// `-o BatchMode=yes <host> -- <remote...>`.
pub(crate) fn remote_arguments(host: &str, remote: &[&str]) -> Vec<String> {
    let mut arguments = vec![
        "-o".into(),
        "BatchMode=yes".into(),
        host.into(),
        "--".into(),
    ];
    arguments.extend(remote.iter().map(|part| (*part).to_owned()));
    arguments
}

/// Argv after `ssh` for a login-shell script: `-o BatchMode=yes <host> -- sh
/// -lc '<script>'`. `sh -lc` because the remote binaries live on the login
/// PATH, not the non-interactive one; single-quoting keeps the script one
/// argument. Callers pass scripts that contain no single quotes of their own,
/// so the wrapping can never be broken out of.
pub(crate) fn login_shell_arguments(host: &str, script: &str) -> Vec<String> {
    let mut arguments = remote_arguments(host, &["sh", "-lc"]);
    arguments.push(format!("'{script}'"));
    arguments
}

#[cfg(test)]
mod tests {
    use super::{login_shell_arguments, remote_arguments};

    #[test]
    fn a_plain_remote_command_batches_mode_and_terminates_ssh_options() {
        assert_eq!(
            remote_arguments("devbox", &["uname", "-sm"]),
            vec!["-o", "BatchMode=yes", "devbox", "--", "uname", "-sm"],
        );
    }

    #[test]
    fn a_login_shell_script_is_single_quoted_into_one_argument() {
        assert_eq!(
            login_shell_arguments("devbox", "echo hi"),
            vec!["-o", "BatchMode=yes", "devbox", "--", "sh", "-lc", "'echo hi'"],
        );
    }
}
