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
    /// Whether that port opens on the network, or only on this computer: an install run for a test
    /// or beside another never faces the network, or asks the firewall.
    pub on_network: bool,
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
    /// Where D15 keeps this install's worktrees: no folder below the home folder starts with a
    /// dot, so a repository's own ignore rules never match a worktree's paths.
    pub worktrees: PathBuf,
    pub socket: PathBuf,
    pub ports: Ports,
    pub launchd_label: String,
    pub version: Version,
}

const BUNDLE: &str = "dev.tend";
const SOCKET: &str = "daemon.sock";

/// FNV-1a: a hash that stays the same across builds and toolchains, so a checkout keeps its install.
fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, byte| (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3))
}

impl Install {
    /// The install for the person whose home folder is `home`.
    pub fn for_home(home: &Path) -> Install {
        Install::named(home, BUNDLE.to_owned(), 7520)
    }

    /// A development build's install, derived from its checkout: its own data folder, socket, label
    /// and port from a hash of the checkout's path, so builds of two worktrees run beside each other
    /// and beside both installed apps.
    pub fn for_checkout(home: &Path, checkout: &Path) -> Install {
        let hash = fnv1a(checkout.as_os_str().as_encoded_bytes());
        let [low, high, ..] = hash.to_le_bytes();
        // 20000-29999, away from both installed apps' gateways (7420 and 7520)
        let gateway = 20_000 + u16::from_le_bytes([low, high]) % 10_000;
        Install::named(home, format!("{BUNDLE}.dev-{hash:016x}"), gateway)
    }

    fn named(home: &Path, bundle: String, gateway: u16) -> Install {
        let macos = cfg!(target_os = "macos");
        let data_dir = home.join(if macos { "Library/Application Support" } else { ".local/share" }).join(&bundle);
        let worktrees = if macos { data_dir.join("worktrees") } else { home.join("tend-worktrees").join(&bundle) };
        Install {
            socket: data_dir.join(SOCKET),
            data_dir,
            worktrees,
            ports: Ports { gateway, on_network: true },
            launchd_label: format!("{bundle}.daemon"),
            bundle_id: BundleId(bundle),
            version: Version::FIRST,
        }
    }

    /// An install whose every path is inside `dir`, with system-chosen ports: tests, and daemons
    /// run side by side.
    pub fn under(dir: &Path) -> Install {
        Install {
            bundle_id: BundleId(BUNDLE.to_owned()),
            data_dir: dir.to_path_buf(),
            worktrees: dir.join("worktrees"),
            socket: dir.join(SOCKET),
            ports: Ports { gateway: 0, on_network: false },
            launchd_label: format!("{BUNDLE}.test"),
            version: Version::FIRST,
        }
    }

    /// The state document's folder, inside the data folder: the one the daemon's writer opens and
    /// the helper's rollback restores.
    pub fn state_dir(&self) -> PathBuf {
        self.data_dir.join("state")
    }

    /// The credential the person's app sends, in a folder beside the socket: the file the daemon
    /// writes and the app reads.
    pub fn app_credential(&self) -> PathBuf {
        self.socket.with_file_name("credentials").join("app")
    }
}
