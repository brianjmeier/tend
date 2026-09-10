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
            #[allow(clippy::let_underscore_must_use, reason = "writing into a String cannot fail")]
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
    let position = line.map_or_else(String::new, |line| position_suffix(line, column));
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

fn position_suffix(line: u32, column: Option<u32>) -> String {
    column.map_or_else(|| format!(":{line}"), |column| format!(":{line}:{column}"))
}

/** A local file with a position is an editor's to open, never the OS
 * opener's: `open`/`xdg-open` take a path alone, so a link that named
 * `:42:7` landed at the top of the file (ledger 299). VS Code and its kin
 * take `<scheme>://file<path>:line[:column]` — the form macOS reaches
 * through the application bundle itself. */
fn local_file_url(scheme: &str, path: &str, line: u32, column: Option<u32>) -> String {
    let encoded_path = path
        .split('/')
        .map(encode_url_component)
        .collect::<Vec<_>>()
        .join("/");
    let position = position_suffix(line, column);
    format!(
        "{scheme}://file{}{position}",
        if encoded_path.starts_with('/') {
            encoded_path
        } else {
            format!("/{encoded_path}")
        },
    )
}

/** The editor Tend found, and how much of it Tend proved. On macOS the
 * application bundle itself is in hand, so `open -a <App>` carries a
 * `<scheme>://…` deep link straight to it. Everywhere else only an
 * executable on PATH was found, which is no evidence that
 * `x-scheme-handler/<scheme>` is registered with anyone — a tarball, Nix, or
 * asdf install registers nothing — so that executable is run itself. The
 * scheme rides along for the remote link, which has no plain-path form to
 * fall back to. */
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum InstalledEditor {
    Application {
        scheme: &'static str,
        application: &'static str,
    },
    Executable {
        scheme: &'static str,
        executable: &'static str,
    },
}

impl InstalledEditor {
    fn scheme(self) -> &'static str {
        match self {
            Self::Application { scheme, .. } | Self::Executable { scheme, .. } => scheme,
        }
    }
}

/** Select an editor that understands VS Code deep links — `://file` here,
 * `://vscode-remote/ssh-remote+` across an SSH alias, where the alias
 * remains the route so ProxyJump, IdentityFile, and other local SSH
 * configuration still apply. */
fn installed_editor() -> Option<InstalledEditor> {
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
                return Some(InstalledEditor::Application {
                    scheme,
                    application,
                });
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
            return Some(InstalledEditor::Executable { scheme, executable });
        }
    }
    None
}

/** The OS opener, which honours the default application the person chose for
 * this file type. It is the route for every local file Tend cannot open at a
 * position, and it is never dropped for a scheme nobody proved is
 * registered. */
fn os_opener_command(argument: String) -> Vec<String> {
    let opener = if cfg!(target_os = "macos") {
        "/usr/bin/open"
    } else {
        "xdg-open"
    };
    vec![opener.to_owned(), argument]
}

/** macOS only: the application bundle takes the deep link by name. */
fn application_command(application: &str, url: String) -> Vec<String> {
    vec![
        "/usr/bin/open".to_owned(),
        "-a".to_owned(),
        application.to_owned(),
        url,
    ]
}

/** The whole decision a link asks of the OS, as words, so it can be read
 * without spawning anything. */
fn machine_file_command(
    target: &NativeMachineFileTarget,
    editor: Option<InstalledEditor>,
) -> Result<Vec<String>, MachineFileLinkIssue> {
    if !valid_file_link_path(&target.path)
        || target.line == Some(0)
        || target.column == Some(0)
        || (target.column.is_some() && target.line.is_none())
    {
        return Err(MachineFileLinkIssue::refused());
    }
    if target.machine == "local" {
        /* The position the words carried is the point of the link, and only
        an editor honours it. With no position, or no editor, the file goes
        to the OS opener exactly as it always did. */
        return Ok(match (target.line, editor) {
            (
                Some(line),
                Some(InstalledEditor::Application {
                    scheme,
                    application,
                }),
            ) => application_command(
                application,
                local_file_url(scheme, &target.path, line, target.column),
            ),
            (Some(line), Some(InstalledEditor::Executable { executable, .. })) => vec![
                executable.to_owned(),
                "-g".to_owned(),
                format!("{}{}", target.path, position_suffix(line, target.column)),
            ],
            _ => os_opener_command(target.path.clone()),
        });
    }

    let host = target
        .ssh_host
        .as_deref()
        .filter(|host| valid_ssh_host(host))
        .ok_or_else(MachineFileLinkIssue::refused)?;
    let editor = editor.ok_or_else(MachineFileLinkIssue::unavailable)?;
    let url = remote_file_url(
        editor.scheme(),
        host,
        &target.path,
        target.line,
        target.column,
    );
    Ok(match editor {
        InstalledEditor::Application { application, .. } => application_command(application, url),
        /* A file on another machine has no plain-path form, so the scheme is
        all there is off macOS. */
        InstalledEditor::Executable { .. } => os_opener_command(url),
    })
}

/* Spawning succeeds before the opener runs, so an `xdg-open` that fails at
   once still answers Ok — the renderer can only toast what this command
   REFUSES (ledger 299(2), still open: awaiting the opener's first exit is
   the fix, and it is the feature owner's call, not this slice's). Running
   an editor directly at least fails here when the binary has gone. */
fn spawn_reaped(argv: &[String]) -> Result<(), MachineFileLinkIssue> {
    let (program, arguments) = argv
        .split_first()
        .ok_or_else(MachineFileLinkIssue::unavailable)?;
    let mut child = std::process::Command::new(program)
        .args(arguments)
        .spawn()
        .map_err(|_| MachineFileLinkIssue::unavailable())?;
    std::thread::spawn(move || {
        #[allow(clippy::let_underscore_must_use, reason = "reaping only; the opener's exit status is nobody's business")]
        let _ = child.wait();
    });
    Ok(())
}

#[tauri::command]
pub(crate) fn native_open_machine_file(
    target: NativeMachineFileTarget,
) -> Result<(), MachineFileLinkIssue> {
    spawn_reaped(&machine_file_command(&target, installed_editor())?)
}

#[cfg(test)]
mod tests {
    use super::{
        local_file_url, machine_file_command, remote_file_url, valid_file_link_path,
        valid_ssh_host, InstalledEditor, NativeMachineFileTarget,
    };

    const CURSOR_APPLICATION: InstalledEditor = InstalledEditor::Application {
        scheme: "cursor",
        application: "Cursor",
    };
    const CODE_EXECUTABLE: InstalledEditor = InstalledEditor::Executable {
        scheme: "vscode",
        executable: "code",
    };

    fn os_opener() -> &'static str {
        if cfg!(target_os = "macos") {
            "/usr/bin/open"
        } else {
            "xdg-open"
        }
    }

    fn target(
        machine: &str,
        ssh_host: Option<&str>,
        path: &str,
        line: Option<u32>,
        column: Option<u32>,
    ) -> NativeMachineFileTarget {
        NativeMachineFileTarget {
            machine: machine.to_owned(),
            ssh_host: ssh_host.map(str::to_owned),
            path: path.to_owned(),
            line,
            column,
        }
    }

    /* Review of ledger 299: an executable on PATH is no evidence that
    `x-scheme-handler/<scheme>` is registered, so a PATH-only install opened
    NOTHING. The editor Tend proved is on PATH is the editor it runs. */
    #[test]
    fn a_positioned_local_file_runs_the_editor_proven_on_path() {
        assert_eq!(
            machine_file_command(
                &target(
                    "local",
                    None,
                    "/home/brian/My repo/src/worker.ts",
                    Some(42),
                    Some(7)
                ),
                Some(CODE_EXECUTABLE),
            ),
            Ok(vec![
                "code".to_owned(),
                "-g".to_owned(),
                "/home/brian/My repo/src/worker.ts:42:7".to_owned(),
            ]),
        );
        assert_eq!(
            machine_file_command(
                &target("local", None, "/home/brian/notes.md", Some(12), None),
                Some(CODE_EXECUTABLE),
            ),
            Ok(vec![
                "code".to_owned(),
                "-g".to_owned(),
                "/home/brian/notes.md:12".to_owned(),
            ]),
        );
    }

    /* macOS holds the application bundle itself, so the deep link reaches it
    without asking anyone what handles the scheme. */
    #[test]
    fn a_positioned_local_file_on_macos_takes_the_application_deep_link() {
        assert_eq!(
            machine_file_command(
                &target(
                    "local",
                    None,
                    "/Users/brian/My repo/src/worker.ts",
                    Some(42),
                    Some(7)
                ),
                Some(CURSOR_APPLICATION),
            ),
            Ok(vec![
                "/usr/bin/open".to_owned(),
                "-a".to_owned(),
                "Cursor".to_owned(),
                "cursor://file/Users/brian/My%20repo/src/worker.ts:42:7".to_owned(),
            ]),
        );
    }

    /* No position to honour, or no editor to honour it: the OS opener, which
    honours the default application the person chose for the file type. */
    #[test]
    fn a_local_file_without_a_position_or_an_editor_keeps_the_os_opener() {
        for editor in [Some(CODE_EXECUTABLE), Some(CURSOR_APPLICATION), None] {
            assert_eq!(
                machine_file_command(
                    &target("local", None, "/home/brian/notes.md", None, None),
                    editor,
                ),
                Ok(vec![
                    os_opener().to_owned(),
                    "/home/brian/notes.md".to_owned()
                ]),
            );
        }
        assert_eq!(
            machine_file_command(
                &target("local", None, "/home/brian/notes.md", Some(12), None),
                None,
            ),
            Ok(vec![
                os_opener().to_owned(),
                "/home/brian/notes.md".to_owned()
            ]),
        );
    }

    #[test]
    fn a_remote_machine_file_reaches_the_editor_and_refuses_without_a_route() {
        assert_eq!(
            machine_file_command(
                &target(
                    "dev",
                    Some("dev-brian"),
                    "/home/brian/worker.ts",
                    Some(42),
                    None
                ),
                Some(CODE_EXECUTABLE),
            ),
            Ok(vec![
                os_opener().to_owned(),
                "vscode://vscode-remote/ssh-remote+dev-brian/home/brian/worker.ts:42".to_owned(),
            ]),
        );
        assert_eq!(
            machine_file_command(
                &target(
                    "dev",
                    Some("dev brian"),
                    "/home/brian/worker.ts",
                    None,
                    None
                ),
                Some(CODE_EXECUTABLE),
            ),
            Err(super::MachineFileLinkIssue::refused()),
        );
        assert_eq!(
            machine_file_command(
                &target(
                    "dev",
                    Some("dev-brian"),
                    "/home/brian/worker.ts",
                    None,
                    None
                ),
                None,
            ),
            Err(super::MachineFileLinkIssue::unavailable()),
        );
    }

    #[test]
    fn a_link_that_names_no_openable_file_is_refused() {
        for refused in [
            target("local", None, "src/worker.ts", None, None),
            target("local", None, "/home/brian/worker.ts", Some(0), None),
            target("local", None, "/home/brian/worker.ts", Some(42), Some(0)),
            target("local", None, "/home/brian/worker.ts", None, Some(7)),
        ] {
            assert_eq!(
                machine_file_command(&refused, Some(CODE_EXECUTABLE)),
                Err(super::MachineFileLinkIssue::refused()),
                "accepted {refused:?}",
            );
        }
    }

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
