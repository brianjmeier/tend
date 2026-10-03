use crate::desktop::issue::Issue;
use std::path::Path;

use serde::Deserialize;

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

pub(crate) type MachineFileLinkIssue = Issue;

const fn machine_file_link_refused() -> MachineFileLinkIssue {
    Issue::new("machine-file-link-refused", "Tend refused this file link.")
}

const fn machine_file_link_unavailable() -> MachineFileLinkIssue {
    Issue::new(
        "machine-file-link-unavailable",
        "Tend could not open this file link.",
    )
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
            #[allow(
                clippy::let_underscore_must_use,
                reason = "writing into a String cannot fail"
            )]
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

fn os_opener_command(argument: String) -> Vec<String> {
    let opener = if cfg!(target_os = "macos") {
        "/usr/bin/open"
    } else {
        "xdg-open"
    };
    vec![opener.to_owned(), argument]
}

fn application_command(application: &str, url: String) -> Vec<String> {
    vec![
        "/usr/bin/open".to_owned(),
        "-a".to_owned(),
        application.to_owned(),
        url,
    ]
}

fn machine_file_command(
    target: &NativeMachineFileTarget,
    editor: Option<InstalledEditor>,
) -> Result<Vec<String>, MachineFileLinkIssue> {
    if !valid_file_link_path(&target.path)
        || target.line == Some(0)
        || target.column == Some(0)
        || (target.column.is_some() && target.line.is_none())
    {
        return Err(machine_file_link_refused());
    }
    if target.machine == "local" {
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
        .ok_or_else(machine_file_link_refused)?;
    let editor = editor.ok_or_else(machine_file_link_unavailable)?;
    let url = remote_file_url(
        editor.scheme(),
        host,
        &target.path,
        target.line,
        target.column,
    );
    Ok(match editor {
        InstalledEditor::Application { application, .. } => application_command(application, url),
        InstalledEditor::Executable { .. } => os_opener_command(url),
    })
}

fn run_file_opener(argv: &[String]) -> Result<(), MachineFileLinkIssue> {
    let (program, arguments) = argv
        .split_first()
        .ok_or_else(machine_file_link_unavailable)?;
    let status = std::process::Command::new(program)
        .args(arguments)
        .status()
        .map_err(|_| machine_file_link_unavailable())?;
    if status.success() {
        Ok(())
    } else {
        Err(machine_file_link_unavailable())
    }
}

#[tauri::command]
pub(crate) async fn native_open_machine_file(
    target: NativeMachineFileTarget,
) -> Result<(), MachineFileLinkIssue> {
    let command = machine_file_command(&target, installed_editor())?;
    tauri::async_runtime::spawn_blocking(move || run_file_opener(&command))
        .await
        .map_err(|_| machine_file_link_unavailable())?
}

#[cfg(test)]
mod tests {
    use super::{
        local_file_url, machine_file_command, remote_file_url, run_file_opener,
        valid_file_link_path, valid_ssh_host, InstalledEditor, NativeMachineFileTarget,
    };

    const CURSOR_APPLICATION: InstalledEditor = InstalledEditor::Application {
        scheme: "cursor",
        application: "Cursor",
    };
    const CODE_EXECUTABLE: InstalledEditor = InstalledEditor::Executable {
        scheme: "vscode",
        executable: "code",
    };

    #[test]
    fn a_failed_file_opener_is_refused() {
        assert_eq!(
            run_file_opener(&["/bin/sh".to_owned(), "-c".to_owned(), "exit 17".to_owned()]),
            Err(super::machine_file_link_unavailable()),
        );
    }

    #[test]
    fn a_successful_file_opener_is_accepted() {
        assert_eq!(
            run_file_opener(&["/bin/sh".to_owned(), "-c".to_owned(), "exit 0".to_owned()]),
            Ok(()),
        );
    }

    #[test]
    fn a_missing_file_opener_is_refused() {
        assert_eq!(
            run_file_opener(&["/private/tmp/tend-no-such-file-opener".to_owned()]),
            Err(super::machine_file_link_unavailable()),
        );
    }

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
            Err(super::machine_file_link_refused()),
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
            Err(super::machine_file_link_unavailable()),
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
                Err(super::machine_file_link_refused()),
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
