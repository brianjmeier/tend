// tend_env.rs
//
// Finder-launched apps inherit launchd's minimal PATH (/usr/bin:/bin:...), so
// every bare Command::new("node"|"pi"|"gh"|...) spawn fails with "No such file
// or directory" even though the tool is on the user's shell PATH (homebrew,
// ~/.local/bin, nvm, ...). Session terminals dodge this by spawning a login
// shell; the direct spawns (core dispatch, models, PR list) do not.
//
// adopt_login_shell_path() runs once at startup: it asks the user's login
// shell for its PATH and prepends it to the process PATH, so every subsequent
// spawn resolves exactly what a terminal launch would. Best-effort — a missing
// or failing shell leaves the environment untouched (a terminal launch already
// has the right PATH and needs no help).

use std::process::Command;

/// Merge the login shell's PATH ahead of the current process PATH, deduped,
/// preserving order. Pure — the testable core of adopt_login_shell_path().
fn merge_paths(shell_path: &str, current_path: &str) -> String {
    let mut seen = std::collections::HashSet::new();
    let mut merged = Vec::new();
    for entry in shell_path.split(':').chain(current_path.split(':')) {
        let entry = entry.trim();
        if entry.is_empty() || !seen.insert(entry.to_string()) {
            continue;
        }
        merged.push(entry.to_string());
    }
    merged.join(":")
}

/// Ask the user's login shell (SHELL, fallback /bin/zsh — the macOS default)
/// for its PATH. Non-interactive login (-l -c) so profiles run but nothing
/// prompts. Returns None when the shell fails or prints nothing.
fn login_shell_path() -> Option<String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".to_string());
    let output = Command::new(shell)
        .args(["-l", "-c", "printf %s \"$PATH\""])
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if path.is_empty() {
        None
    } else {
        Some(path)
    }
}

/// Adopt the login shell's PATH for this process. Call once at startup, before
/// anything spawns commands or threads.
pub fn adopt_login_shell_path() {
    let Some(shell_path) = login_shell_path() else {
        return;
    };
    let current = std::env::var("PATH").unwrap_or_default();
    std::env::set_var("PATH", merge_paths(&shell_path, &current));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shell_entries_come_first_and_duplicates_collapse() {
        let merged = merge_paths("/opt/homebrew/bin:/usr/bin", "/usr/bin:/bin");
        assert_eq!(merged, "/opt/homebrew/bin:/usr/bin:/bin");
    }

    #[test]
    fn empty_entries_are_dropped() {
        let merged = merge_paths("::/usr/local/bin:", "/bin");
        assert_eq!(merged, "/usr/local/bin:/bin");
    }

    #[test]
    fn login_shell_path_resolves_a_real_path() {
        // On any dev machine SHELL exists; the login PATH must contain /usr/bin.
        let path = login_shell_path().expect("login shell PATH");
        assert!(path.contains("/usr/bin"), "unexpected PATH: {path}");
    }
}
