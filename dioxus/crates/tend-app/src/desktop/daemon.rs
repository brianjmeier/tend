//! The app's hold on its daemon: N1's supervisor brings up a daemon of the app's build, and the
//! board stream's `hello` catches one swapped for another build after that. The words for each way
//! it fails are what the shell shows.

use std::fmt;
use std::io;
use std::path::Path;

use dioxus::prelude::*;
use tend_client::{BoardStream, Client, ClientError};
use tend_supervise::{SuperviseFault, Supervisor};
use tend_wire::stream::BuildId;
use tend_world::{Files, Install};

/// Why the app has no daemon to show.
#[derive(Debug)]
pub enum Unreached {
    /// N1 could not bring up a daemon of the app's build.
    Down(SuperviseFault),
    /// The daemon's credential for the app could not be read.
    Credential(io::Error),
    /// The board stream could not be opened or read.
    Stream(ClientError),
    /// The board stream ended before naming its build.
    NoHello,
    /// The daemon answering the stream runs another build than the app: swapped after `ensure`.
    Skew { app: BuildId, daemon: BuildId },
}

impl fmt::Display for Unreached {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Down(fault) => fault.fmt(f),
            Self::Credential(error) => write!(f, "Tend could not read its local service's key: {error}"),
            Self::Stream(error) => write!(f, "Tend's local service did not open its board: {error}"),
            Self::NoHello => f.write_str("Tend's local service closed its board before naming its build."),
            Self::Skew { .. } => f.write_str("Tend’s local service runs a different Tend build. Quit Tend and open it again to replace it."),
        }
    }
}

impl std::error::Error for Unreached {}

/// The person's client to a daemon of `build` and its board stream: `sup` brings one up, the client
/// sends the credential that daemon keeps for the app at `install`'s `app_credential`, and the
/// stream's `hello` must name `build`. The stream comes back with its first board in `latest()`
/// (none if it ended there). One attempt; the shell calls it at launch and again when its stream ends.
///
/// # Errors
/// What [`Unreached`] names.
pub async fn connect(sup: &Supervisor, install: &Install, files: &dyn Files, build: BuildId) -> Result<(Client, BoardStream), Unreached> {
    let socket = sup.ensure().await.map_err(Unreached::Down)?;
    let client = app_client(install, &socket, files).await.map_err(Unreached::Credential)?;
    let mut stream = client.board().await.map_err(Unreached::Stream)?;
    stream.next().await.map_err(Unreached::Stream)?;
    match stream.build_id() {
        Some(named) if *named == build => Ok((client, stream)),
        Some(named) => Err(Unreached::Skew { app: build, daemon: named.clone() }),
        None => Err(Unreached::NoHello),
    }
}

/// The person's client to the daemon on `socket`, sending the credential it keeps for the app at
/// `install`'s `app_credential`.
///
/// # Errors
/// When the credential cannot be read or is not one a client can send.
pub async fn app_client(install: &Install, socket: &Path, files: &dyn Files) -> io::Result<Client> {
    let credential = files.read(&install.app_credential()).await?;
    let credential = std::str::from_utf8(&credential).map_err(io::Error::other)?;
    Client::for_app(socket, credential.trim()).map_err(io::Error::other)
}

/// The shell's one line while it has no daemon: why, in words.
#[component]
pub fn DaemonLine(why: String) -> Element {
    rsx! {
        p { role: "alert", "data-daemon-line": "", "{why}" }
    }
}
