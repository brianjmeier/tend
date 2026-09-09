use std::path::Path;

use serde::{Deserialize, Serialize};

const MAXIMUM_FILE_LINK_PATH_BYTES: usize = 4096;
const MAXIMUM_SSH_HOST_BYTES: usize = 255;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct NativeMachineFileTarget {
    machine: String,
    ssh_host: Option<String>,
    path: String,
    line: Option<u32>,
    column: Option<u32>,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MachineFileLinkIssue {
    code: &'static str,
    message: &'static str,
}

impl MachineFileLinkIssue {
    fn refused() -> Self {
        Self {
            code: "machine-file-link-refused",
            message: "Tend refused this file link.",
        }
    }

    fn unavailable() -> Self {
        Self {
            code: "machine-file-link-unavailable",
            message: "Tend could not open this file link.",
        }
    }
}

fn valid_file_link_path(path: &str) -> bool {
    !path.is_empty()
        && path.len() <= MAXIMUM_FILE_LINK_PATH_BYTES
        && Path::new(path).is_absolute()
        && !path.chars().any(char::is_control)
}

fn valid_ssh_host(host: &str) -> bool {
    host.as_bytes()
        .first()
        .is_some_and(u8::is_ascii_alphanumeric)
        && host.len() <= MAXIMUM_SSH_HOST_BYTES
        && host.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '-' | '_' | '@' | '+')
        })
}

fn encode_url_component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            encoded.push(char::from(byte));
        } else {
            use std::fmt::Write;
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    encoded
}

fn remote_file_url(
    scheme: &str,
    host: &str,
    path: &str,
    line: Option<u32>,
    column: Option<u32>,
) -> String {
    let encoded_path = path
        .split('/')
        .map(encode_url_component)
        .collect::<Vec<_>>()
        .join("/");
    let position = line.map_or_else(String::new, |line| {
        column.map_or_else(|| format!(":{line}"), |column| format!(":{line}:{column}"))
    });
    format!(
        "{scheme}://vscode-remote/ssh-remote+{}{}{position}",
        encode_url_component(host),
        if encoded_path.starts_with('/') {
            encoded_path
        } else {
            format!("/{encoded_path}")
        },
    )
}

/** A local file with a position is an editor's to open, never the OS
 * opener's: `open`/`xdg-open` take a path alone, so a link that named
 * `:42:7` landed at the top of the file (ledger 299). VS Code and its kin
 * take `<scheme>://file<path>:line[:column]`. */
fn local_file_url(scheme: &str, path: &str, line: u32, column: Option<u32>) -> String {
    let encoded_path = path
        .split('/')
        .map(encode_url_component)
        .collect::<Vec<_>>()
        .join("/");
    let position = column.map_or_else(|| format!(":{line}"), |column| format!(":{line}:{column}"));
    format!(
        "{scheme}://file{}{position}",
        if encoded_path.starts_with('/') {
            encoded_path
        } else {
            format!("/{encoded_path}")
        },
    )
}

/** Select an editor that understands VS Code deep links — `://file` here,
 * `://vscode-remote/ssh-remote+` across an SSH alias, where the alias
 * remains the route so ProxyJump, IdentityFile, and other local SSH
 * configuration still apply. */
fn installed_editor() -> Option<(&'static str, Option<&'static str>)> {
    if cfg!(target_os = "macos") {
        for (scheme, application, path) in [
            ("cursor", "Cursor", "/Applications/Cursor.app"),
            (
                "vscode",
                "Visual Studio Code",
                "/Applications/Visual Studio Code.app",
            ),
            (
                "vscode-insiders",
                "Visual Studio Code - Insiders",
                "/Applications/Visual Studio Code - Insiders.app",
            ),
            ("vscodium", "VSCodium", "/Applications/VSCodium.app"),
        ] {
            if Path::new(path).is_dir() {
                return Some((scheme, Some(application)));
            }
        }
        return None;
    }
    for (scheme, executable) in [
        ("cursor", "cursor"),
        ("vscode", "code"),
        ("vscode-insiders", "code-insiders"),
        ("vscodium", "codium"),
    ] {
        let found = std::env::var_os("PATH").is_some_and(|paths| {
            std::env::split_paths(&paths).any(|directory| directory.join(executable).is_file())
        });
        if found {
            return Some((scheme, None));
        }
    }
    None
}

/** The OS opener, optionally told which application takes the argument. */
fn open_with(argument: String, application: Option<&str>) -> Result<(), MachineFileLinkIssue> {
    let mut command = std::process::Command::new(if cfg!(target_os = "macos") {
        "/usr/bin/open"
    } else {
        "xdg-open"
    });
    if let Some(application) = application {
        command.args(["-a", application]);
    }
    command.arg(argument);
    spawn_reaped(command)
}

/* Spawning succeeds before the opener runs, so a `xdg-open` that fails at
   once still answers Ok — the renderer can only toast what this command
   REFUSES (ledger 299(2), still open: awaiting the opener's first exit is
   the fix, and it is the feature owner's call, not this slice's). */
fn spawn_reaped(mut command: std::process::Command) -> Result<(), MachineFileLinkIssue> {
    let mut child = command
        .spawn()
        .map_err(|_| MachineFileLinkIssue::unavailable())?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command]
pub(crate) fn native_open_machine_file(
    target: NativeMachineFileTarget,
) -> Result<(), MachineFileLinkIssue> {
    if !valid_file_link_path(&target.path)
        || target.line == Some(0)
        || target.column == Some(0)
        || (target.column.is_some() && target.line.is_none())
    {
        return Err(MachineFileLinkIssue::refused());
    }
    if target.machine == "local" {
        /* The position the words carried is the point of the link: an
        installed editor opens at it. No line, or no editor: the OS
        opener, exactly as before. */
        if let (Some(line), Some((scheme, application))) = (target.line, installed_editor()) {
            return open_with(
                local_file_url(scheme, &target.path, line, target.column),
                application,
            );
        }
        return open_with(target.path, None);
    }

    let host = target
        .ssh_host
        .as_deref()
        .filter(|host| valid_ssh_host(host))
        .ok_or_else(MachineFileLinkIssue::refused)?;
    let (scheme, application) = installed_editor().ok_or_else(MachineFileLinkIssue::unavailable)?;
    let url = remote_file_url(scheme, host, &target.path, target.line, target.column);
    open_with(url, application)
}

#[cfg(test)]
mod tests {
    use super::{local_file_url, remote_file_url, valid_file_link_path, valid_ssh_host};

    #[test]
    fn a_remote_machine_file_becomes_an_encoded_editor_link() {
        assert_eq!(
            remote_file_url(
                "cursor",
                "dev-brian",
                "/home/brian/My repo/src/worker.ts",
                Some(42),
                Some(7),
            ),
            "cursor://vscode-remote/ssh-remote+dev-brian/home/brian/My%20repo/src/worker.ts:42:7",
        );
    }

    /* Ledger 299: `open <path>` dropped the position the words carried. */
    #[test]
    fn a_local_machine_file_keeps_the_position_the_words_carried() {
        assert_eq!(
            local_file_url("cursor", "/Users/brian/My repo/src/worker.ts", 42, Some(7)),
            "cursor://file/Users/brian/My%20repo/src/worker.ts:42:7",
        );
        assert_eq!(
            local_file_url("vscode", "/home/brian/notes.md", 12, None),
            "vscode://file/home/brian/notes.md:12",
        );
    }

    #[test]
    fn only_absolute_control_free_paths_are_openable() {
        assert!(valid_file_link_path("/home/brian/tend/src/worker.ts"));
        assert!(!valid_file_link_path("src/worker.ts"));
        assert!(!valid_file_link_path("/tmp/worker\n.ts"));
    }

    #[test]
    fn an_ssh_route_cannot_become_shell_syntax_or_a_path() {
        assert!(valid_ssh_host("brian@dev+brian"));
        for refused in ["", "-dev", "dev brian", "../../socket", "dev-brian/path"] {
            assert!(!valid_ssh_host(refused), "accepted {refused:?}");
        }
    }
}
