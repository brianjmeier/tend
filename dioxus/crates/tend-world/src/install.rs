//! The Rust app's install identity, resolved once in each composition root. It installs beside the
//! TS app (`dev.michiadas.tend`) and shares none of its paths, labels or ports.

use std::fmt;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct BundleId(String);

impl BundleId {
    pub fn as_str(&self) -> &str {
        &self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Ports {
    /// The phone gateway's port; 0 asks the system for a free one.
    pub gateway: u16,
}

/// The Rust app's own version line.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Version {
    pub major: u32,
    pub minor: u32,
    pub patch: u32,
}

impl Version {
    pub const FIRST: Version = Version { major: 0, minor: 1, patch: 0 };
}

impl fmt::Display for Version {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}.{}.{}", self.major, self.minor, self.patch)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Install {
    pub bundle_id: BundleId,
    pub data_dir: PathBuf,
    pub socket: PathBuf,
    pub ports: Ports,
    pub launchd_label: String,
    pub version: Version,
}

const BUNDLE: &str = "dev.tend";
const SOCKET: &str = "daemon.sock";

impl Install {
    /// The install for the person whose home folder is `home`.
    pub fn for_home(home: &Path) -> Install {
        let data_dir = if cfg!(target_os = "macos") { home.join("Library/Application Support").join(BUNDLE) } else { home.join(".local/share").join(BUNDLE) };
        Install {
            bundle_id: BundleId(BUNDLE.to_owned()),
            socket: data_dir.join(SOCKET),
            data_dir,
            ports: Ports { gateway: 7520 },
            launchd_label: format!("{BUNDLE}.daemon"),
            version: Version::FIRST,
        }
    }

    /// An install whose every path is inside `dir`, with system-chosen ports: tests, and daemons
    /// run side by side.
    pub fn under(dir: &Path) -> Install {
        Install {
            bundle_id: BundleId(BUNDLE.to_owned()),
            data_dir: dir.to_path_buf(),
            socket: dir.join(SOCKET),
            ports: Ports { gateway: 0 },
            launchd_label: format!("{BUNDLE}.test"),
            version: Version::FIRST,
        }
    }
}
