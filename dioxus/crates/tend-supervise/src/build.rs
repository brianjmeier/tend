//! Which build the daemon on a socket runs, read from its health answer, every failure typed.

use std::fmt;
use std::path::Path;
use std::time::Duration;

use futures::future::{Either, select};
use tend_client::{Client, ClientError};
use tend_wire::stream::{BuildId, PROTOCOL_VERSION};
use tend_world::World;

/// How long a health read waits for its answer.
pub const HEALTH_PATIENCE: Duration = Duration::from_secs(3);

/// Why the running daemon's build could not be read.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BuildRead {
    /// Nothing answers on the socket.
    Connect(String),
    /// It took the connection and said nothing within `HEALTH_PATIENCE`.
    Timeout,
    /// The connection closed without a whole answer.
    Unanswered(String),
    Status(u16),
    Decode(String),
    /// The answer names itself in a way no Tend daemon does: the field and its value.
    Identity(&'static str, String),
    NoBuild,
}

impl fmt::Display for BuildRead {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("the running daemon's health read failed: ")?;
        match self {
            Self::Connect(why) => write!(f, "could not connect ({why})"),
            Self::Timeout => write!(f, "no answer within {} s", HEALTH_PATIENCE.as_secs()),
            Self::Unanswered(why) => write!(f, "the connection closed without a whole answer ({why})"),
            Self::Status(status) => write!(f, "status {status}"),
            Self::Decode(why) => write!(f, "the answer did not decode ({why})"),
            Self::Identity(field, value) => write!(f, "identity rejected: {field}={value}"),
            Self::NoBuild => f.write_str("the answer names no build"),
        }
    }
}

/// The build the daemon on `socket` names in its health answer.
pub async fn read_build(socket: &Path, w: &World) -> Result<String, BuildRead> {
    let client = Client::new(socket);
    let asked = Box::pin(client.health());
    let health = match select(asked, w.timers.sleep_until(w.clock.now() + HEALTH_PATIENCE)).await {
        Either::Left((answer, _)) => answer.map_err(|error| match error {
            ClientError::Io(error) => BuildRead::Connect(error.to_string()),
            ClientError::Http(error) => BuildRead::Unanswered(error.to_string()),
            ClientError::Status(status, _) => BuildRead::Status(status.as_u16()),
            ClientError::Json(error) => BuildRead::Decode(error.to_string()),
            other => BuildRead::Unanswered(other.to_string()),
        })?,
        Either::Right(_) => return Err(BuildRead::Timeout),
    };
    if health.protocol_version.as_u64() != Some(PROTOCOL_VERSION) {
        return Err(BuildRead::Identity("protocolVersion", health.protocol_version.to_string()));
    }
    if health.daemon_instance_id.is_empty() || health.daemon_instance_id.trim() != health.daemon_instance_id {
        return Err(BuildRead::Identity("daemonInstanceId", health.daemon_instance_id));
    }
    if health.build_id.is_empty() {
        return Err(BuildRead::NoBuild);
    }
    BuildId::parse(health.build_id.as_str()).map(String::from).map_err(|_| BuildRead::Identity("buildId", health.build_id))
}
