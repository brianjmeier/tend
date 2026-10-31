//! The app's hold on its daemon: N1's supervisor brings up a daemon of the app's build, and the
//! board stream's `hello` catches one swapped for another build after that. The words for each way
//! it fails are what the shell shows.

use std::fmt;
use std::io;

use dioxus::prelude::*;
use tend_client::{Client, ClientError};
use tend_supervise::{SuperviseFault, Supervisor};
use tend_wire::stream::BuildId;
use tend_world::Files;

/// Why the app has no daemon to show.
#[derive(Debug)]
pub enum Unreached {
    /// N1 could not bring up a daemon of the app's build.
    Down(SuperviseFault),
    /// The daemon's credential for the app could not be read.
    Credential(io::Error),
    /// The board stream could not be opened, or ended before naming its build.
    Stream(Option<ClientError>),
    /// The daemon answering the stream runs another build than the app: swapped after `ensure`.
    Skew { app: BuildId, daemon: String },
}

impl fmt::Display for Unreached {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Down(fault) => fault.fmt(f),
            Self::Credential(error) => write!(f, "Tend could not read its local service's key: {error}"),
            Self::Stream(Some(error)) => write!(f, "Tend's local service did not open its board: {error}"),
            Self::Stream(None) => f.write_str("Tend's local service closed its board before naming its build."),
            Self::Skew { .. } => f.write_str("Tend’s local service runs a different Tend build. Quit Tend and open it again to replace it."),
        }
    }
}

impl std::error::Error for Unreached {}

/// The person's client to a daemon of `build`: `sup` brings one up, the client sends the
/// credential that daemon keeps for the app beside its socket, and the board stream's `hello` must
/// name `build`. One attempt; the shell calls it at launch and again when its stream ends.
///
/// # Errors
/// What [`Unreached`] names.
pub async fn connect(sup: &Supervisor, files: &dyn Files, build: BuildId) -> Result<Client, Unreached> {
    let socket = sup.ensure().await.map_err(Unreached::Down)?;
    // shortcut: the path repeats R2's `app_credential`, until C3's `Install` names it for both roots.
    let credential = files.read(&socket.with_file_name("credentials").join("app")).await.map_err(Unreached::Credential)?;
    let credential = String::from_utf8_lossy(&credential);
    let client = Client::for_app(&socket, credential.trim()).map_err(|error| Unreached::Credential(io::Error::other(error)))?;
    let mut stream = client.board().await.map_err(|error| Unreached::Stream(Some(error)))?;
    stream.next().await.map_err(|error| Unreached::Stream(Some(error)))?;
    match stream.build_id() {
        Some(named) if named == build.as_str() => Ok(client),
        Some(named) => Err(Unreached::Skew { app: build, daemon: named.to_owned() }),
        None => Err(Unreached::Stream(None)),
    }
}

/// The shell's one line while it has no daemon: why, in words.
#[component]
pub fn DaemonLine(why: String) -> Element {
    rsx! {
        p { role: "alert", "data-daemon-line": "", "{why}" }
    }
}
