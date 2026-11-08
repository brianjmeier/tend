//! The Rust app's install identity, resolved once in each composition root. It installs beside the
//! TS app (`dev.michiadas.tend`) and shares none of its paths, labels or ports.

use std::fmt;
use std::io;
use std::path::{Path, PathBuf};

use bytes::Bytes;
use serde::{Deserialize, Serialize};

use crate::{Files, MachineId};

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

/// What made this build: a release compiles in its update feed (`cargo xtask release`); any other
/// build is a development build of the checkout it was built in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Build {
    Released,
    Checkout(PathBuf),
}

impl Build {
    pub fn this() -> Build {
        match option_env!("TEND_UPDATE_FEED") {
            Some(_) => Build::Released,
            None => {
                let crate_dir = Path::new(env!("CARGO_MANIFEST_DIR"));
                // <checkout>/dioxus/crates/tend-world
                Build::Checkout(crate_dir.ancestors().nth(3).unwrap_or(crate_dir).to_path_buf())
            }
        }
    }
}

/// Which install a daemon and its app run on, as both take it from their arguments.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Placement {
    /// Every path inside a folder (`--under`).
    Under(PathBuf),
    /// A development build's checkout's (`--checkout`).
    Checkout(PathBuf),
    /// The person's, in their home folder.
    Home,
}

impl Placement {
    /// The install this placement names and the machine its daemon runs as. The person's is the one
    /// their install file names (`Configured`), written down with its defaults the first time; a
    /// development placement is its arguments' alone, runs as `local` and reads no file.
    ///
    /// # Errors
    /// When the person's install file cannot be read or written, naming it.
    pub async fn resolve(&self, home: &Path, files: &dyn Files) -> Result<(Install, MachineId), String> {
        match self {
            Placement::Under(under) => Ok((Install::under(under), MachineId::local())),
            Placement::Checkout(checkout) => Ok((Install::for_checkout(home, checkout), MachineId::local())),
            Placement::Home => {
                let configured = Configured::read(files, home).await?;
                Ok((Install::configured(home, &configured), configured.machine))
            }
        }
    }

    /// The daemon's arguments that name this placement.
    pub fn args(&self) -> Vec<String> {
        match self {
            Placement::Under(under) => vec!["--under".to_owned(), under.display().to_string()],
            Placement::Checkout(checkout) => vec!["--checkout".to_owned(), checkout.display().to_string()],
            Placement::Home => Vec::new(),
        }
    }
}

const BUNDLE: &str = "dev.tend";
const SOCKET: &str = "daemon.sock";
const INSTALL_FILE: &str = "install.json";

/// What the person chose for their install, kept in one small file in the home folder's
/// `dev.tend` (`Configured::file`), never in `~/.config/tend`: the repository Tend's builds come
/// from, the data folder, and the machine the daemon runs as (`local`, or a linked machine's id).
/// The app and the daemon both read it, wherever the app was opened from.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Configured {
    pub repo: Option<PathBuf>,
    pub folder: PathBuf,
    pub machine: MachineId,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Kept {
    repo: Option<PathBuf>,
    folder: PathBuf,
    machine: String,
}

impl Configured {
    /// Where the person's install file is.
    pub fn file(home: &Path) -> PathBuf {
        Install::for_home(home).data_dir.join(INSTALL_FILE)
    }

    /// What a first launch writes down: no repository, the person's data folder, this machine.
    pub fn defaults(home: &Path) -> Configured {
        Configured { repo: None, folder: Install::for_home(home).data_dir, machine: MachineId::local() }
    }

    /// The person's choice, the defaults written down when there is no file yet. A file that does
    /// not read is refused, naming it, and left as it is.
    ///
    /// # Errors
    /// When the file cannot be read, does not read as one, or the defaults cannot be written.
    pub async fn read(files: &dyn Files, home: &Path) -> Result<Configured, String> {
        let file = Configured::file(home);
        let refused = |why: String| format!("{}: {why}", file.display());
        match files.read(&file).await {
            Ok(bytes) => {
                let kept: Kept = serde_json::from_slice(&bytes).map_err(|error| refused(error.to_string()))?;
                let machine = MachineId::parse(&kept.machine).map_err(|error| refused(error.to_string()))?;
                Ok(Configured { repo: kept.repo, folder: kept.folder, machine })
            }
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                let defaults = Configured::defaults(home);
                defaults.write(files, home).await?;
                Ok(defaults)
            }
            Err(error) => Err(refused(error.to_string())),
        }
    }

    /// Writes this choice down for the next launch.
    ///
    /// # Errors
    /// When the file cannot be written, naming it.
    pub async fn write(&self, files: &dyn Files, home: &Path) -> Result<(), String> {
        let file = Configured::file(home);
        let refused = |why: String| format!("{}: {why}", file.display());
        let kept = Kept { repo: self.repo.clone(), folder: self.folder.clone(), machine: self.machine.to_string() };
        let text = serde_json::to_vec_pretty(&kept).map_err(|error| refused(error.to_string()))?;
        if let Some(folder) = file.parent() {
            files.create_dir_all(folder).await.map_err(|error| refused(error.to_string()))?;
        }
        files.write_atomic(&file, Bytes::from(text)).await.map_err(|error| refused(error.to_string()))
    }
}

/// FNV-1a: a hash that stays the same across builds and toolchains, so a checkout keeps its install.
fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |hash, byte| (hash ^ u64::from(*byte)).wrapping_mul(0x0100_0000_01b3))
}

impl Install {
    /// The install for the person whose home folder is `home`.
    pub fn for_home(home: &Path) -> Install {
        Install::named(home, BUNDLE.to_owned(), 7520)
    }

    /// The person's install as `c` names it: its data, socket and worktrees in `c`'s folder, its
    /// bundle, label and port the person's.
    pub fn configured(home: &Path, c: &Configured) -> Install {
        let person = Install::for_home(home);
        if c.folder == person.data_dir {
            person
        } else {
            Install { data_dir: c.folder.clone(), worktrees: c.folder.join("worktrees"), socket: c.folder.join(SOCKET), ..person }
        }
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

    /// A name for what this install keeps outside its data folder, such as a keychain item's
    /// service: its bundle, `what`, and a hash of its data folder, so two installs never share one.
    pub fn own_name(&self, what: &str) -> String {
        format!("{}.{what}.{:016x}", self.bundle_id.as_str(), fnv1a(self.data_dir.as_os_str().as_encoded_bytes()))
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
