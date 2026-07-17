//! Shared argv builders for the plain `ssh` invocations that provisioning and
//! remote attachments both issue. The tunnel forward in `homes.rs` is a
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
