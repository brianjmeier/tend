use std::{fmt::Write, path::Path};

use serde::Deserialize;

const MAXIMUM_FILE_LINK_PATH_BYTES: usize = 4096;
const MAXIMUM_SSH_HOST_BYTES: usize = 255;

pub const REFUSED: &str = "Tend refused this file link.";
pub const UNAVAILABLE: &str = "Tend could not open this file link.";

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Target {
    pub machine: String,
    pub host: Host,
    pub path: String,
    pub position: Position,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Host {
    Here,
    Ssh { name: String },
}

#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Position {
    None,
    Line { line: u32 },
    Column { line: u32, column: u32 },
}

impl Position {
    fn counts_from_one(self) -> bool {
        match self {
            Self::None => true,
            Self::Line { line } => line >= 1,
            Self::Column { line, column } => line >= 1 && column >= 1,
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Editor {
    Application { scheme: &'static str, application: &'static str },
    Executable { scheme: &'static str, executable: &'static str },
}

impl Editor {
    const fn scheme(self) -> &'static str {
        match self {
            Self::Application { scheme, .. } | Self::Executable { scheme, .. } => scheme,
        }
    }
}

pub fn valid_file_link_path(path: &str) -> bool {
    !path.is_empty() && path.len() <= MAXIMUM_FILE_LINK_PATH_BYTES && Path::new(path).is_absolute() && !path.chars().any(char::is_control)
}

pub fn valid_ssh_host(host: &str) -> bool {
    host.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
        && host.len() <= MAXIMUM_SSH_HOST_BYTES
        && host.chars().all(|character| character.is_ascii_alphanumeric() || matches!(character, '.' | '-' | '_' | '@' | '+'))
}

fn encode_url_component(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            encoded.push(char::from(byte));
        } else {
            #[allow(clippy::let_underscore_must_use, reason = "writing into a String cannot fail")]
            let _ = write!(encoded, "%{byte:02X}");
        }
    }
    encoded
}

fn encoded_path(path: &str) -> String {
    let encoded = path.split('/').map(encode_url_component).collect::<Vec<_>>().join("/");
    if encoded.starts_with('/') { encoded } else { format!("/{encoded}") }
}

fn suffix_of(position: Position) -> String {
    match position {
        Position::None => String::new(),
        Position::Line { line } => format!(":{line}"),
        Position::Column { line, column } => format!(":{line}:{column}"),
    }
}

pub fn remote_file_url(scheme: &str, host: &str, path: &str, position: Position) -> String {
    format!("{scheme}://vscode-remote/ssh-remote+{}{}{}", encode_url_component(host), encoded_path(path), suffix_of(position))
}

pub fn local_file_url(scheme: &str, path: &str, position: Position) -> String {
    format!("{scheme}://file{}{}", encoded_path(path), suffix_of(position))
}

pub fn installed_editor() -> Option<Editor> {
    if cfg!(target_os = "macos") {
        return [
            ("cursor", "Cursor", "/Applications/Cursor.app"),
            ("vscode", "Visual Studio Code", "/Applications/Visual Studio Code.app"),
            ("vscode-insiders", "Visual Studio Code - Insiders", "/Applications/Visual Studio Code - Insiders.app"),
            ("vscodium", "VSCodium", "/Applications/VSCodium.app"),
        ]
        .into_iter()
        .find(|(_, _, folder)| Path::new(folder).is_dir())
        .map(|(scheme, application, _)| Editor::Application { scheme, application });
    }
    [("cursor", "cursor"), ("vscode", "code"), ("vscode-insiders", "code-insiders"), ("vscodium", "codium")]
        .into_iter()
        .find(|(_, executable)| std::env::var_os("PATH").is_some_and(|paths| std::env::split_paths(&paths).any(|directory| directory.join(executable).is_file())))
        .map(|(scheme, executable)| Editor::Executable { scheme, executable })
}

fn os_opener_command(argument: String) -> Vec<String> {
    let opener = if cfg!(target_os = "macos") { "/usr/bin/open" } else { "xdg-open" };
    vec![opener.to_owned(), argument]
}

fn application_command(application: &str, url: String) -> Vec<String> {
    vec!["/usr/bin/open".to_owned(), "-a".to_owned(), application.to_owned(), url]
}

fn local_command(path: &str, position: Position, editor: Option<Editor>) -> Result<Vec<String>, String> {
    match editor {
        Some(Editor::Application { scheme, application }) => Ok(application_command(application, local_file_url(scheme, path, position))),
        Some(Editor::Executable { executable, .. }) => Ok(vec![executable.to_owned(), "-g".to_owned(), format!("{path}{}", suffix_of(position))]),
        None if cfg!(target_os = "macos") => Ok(vec!["/usr/bin/open".to_owned(), "-t".to_owned(), path.to_owned()]),
        None => Err(UNAVAILABLE.to_owned()),
    }
}

pub fn machine_file_command(target: &Target, editor: Option<Editor>) -> Result<Vec<String>, String> {
    if !valid_file_link_path(&target.path) || !target.position.counts_from_one() {
        return Err(REFUSED.to_owned());
    }
    let host = match &target.host {
        Host::Here => return local_command(&target.path, target.position, editor),
        Host::Ssh { name } if valid_ssh_host(name) => name,
        Host::Ssh { .. } => return Err(REFUSED.to_owned()),
    };
    let editor = editor.ok_or_else(|| UNAVAILABLE.to_owned())?;
    let url = remote_file_url(editor.scheme(), host, &target.path, target.position);
    Ok(match editor {
        Editor::Application { application, .. } => application_command(application, url),
        Editor::Executable { .. } => os_opener_command(url),
    })
}

pub fn run_file_opener(argv: &[String]) -> Result<(), String> {
    let (program, arguments) = argv.split_first().ok_or_else(|| UNAVAILABLE.to_owned())?;
    let status = std::process::Command::new(program).args(arguments).status().map_err(|_| UNAVAILABLE.to_owned())?;
    if status.success() { Ok(()) } else { Err(UNAVAILABLE.to_owned()) }
}
