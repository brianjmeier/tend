//! Which app a program is, as an administrator installed it.
//!
//! Linux programs carry no developer's signature. What holds instead: the file that runs, and every folder
//! above it, may be changed only by an administrator, and the computer's own package list says which package
//! it came in. A program that runs as the person cannot make such a file. It can still load code of its own
//! into one that is there, which nothing here can tell.

use std::collections::HashMap;
use std::fs::{self, Metadata};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

/// Programs that run whatever they are given, so a yes to one would cover all of that.
const HOSTS: &[&str] = &[
    "python", "pypy", "perl", "ruby", "node", "nodejs", "bun", "deno", "java", "gjs", "gjs-console", "cjs", "cjs-console", "seed", "wine", "wine64", "wine-preloader", "wine64-preloader", "mono", "mono-sgen", "dotnet",
    "electron", "bash", "sh", "dash", "zsh", "fish", "ksh", "busybox", "env", "lua", "luajit", "tclsh", "wish", "guile", "php", "Rscript", "R", "qemu", "gapplication", "ld-linux", "nw", "love",
];

const MOST_PARENTS: usize = 32;
const DEBIAN: &str = "/var/lib/dpkg/info";
const DEBIAN_STAMP: &str = "/var/lib/dpkg/status";
const ARCH: &str = "/var/lib/pacman/local";
const NIX_SYSTEM: &str = "/run/current-system";
const NIX_STORE: &str = "/nix/store/";

/// The package a program came in.
#[derive(Clone, Debug, PartialEq)]
pub struct Package {
    /// Which list names it, such as Debian's.
    pub list: &'static str,
    /// The one it was built as. Some apps are cut into several, of which one has the menu entry and another the program.
    pub name: String,
    /// The menu entries that came with it.
    pub entries: Vec<PathBuf>,
}

pub fn program_of(pid: u32) -> Option<PathBuf> {
    fs::read_link(format!("/proc/{pid}/exe")).ok()
}

/// The process itself and those it was started from.
pub fn line_of(pid: u32) -> Vec<u32> {
    std::iter::successors(Some(pid), |one| parent_in(&fs::read_to_string(format!("/proc/{one}/stat")).ok()?)).take_while(|one| *one > 1).take(MOST_PARENTS).collect()
}

/// The name in the brackets before it can hold spaces and brackets of its own.
fn parent_in(stat: &str) -> Option<u32> {
    stat.rsplit_once(')')?.1.split_whitespace().nth(1)?.parse().ok()
}

/// The program a process runs, when it is still the file at that path. A process in a file system of its own can show any path.
fn running(pid: u32) -> Result<(PathBuf, Metadata), String> {
    let gone = || "Tend could not read which program that is.".to_owned();
    let path = program_of(pid).ok_or_else(gone)?;
    let runs = fs::metadata(format!("/proc/{pid}/exe")).map_err(|_| gone())?;
    if Path::new(&format!("/proc/{pid}/root/.flatpak-info")).exists() {
        return Err(NOT_YET.replace("{kind}", "Flatpak"));
    }
    if path.starts_with("/snap") || path.starts_with("/var/lib/snapd") {
        return Err(NOT_YET.replace("{kind}", "Snap"));
    }
    match fs::metadata(&path) {
        Ok(there) if (there.dev(), there.ino()) == (runs.dev(), runs.ino()) => Ok((path, runs)),
        _ => Err(REPLACED.to_owned()),
    }
}

/// Whether a process may run a program of that package. One that nobody can tell may.
pub fn may_run(pid: u32, package: &str, list: &str) -> bool {
    match of_process(pid) {
        Ok(one) => one.name == package && one.list == list,
        Err(why) => why == REPLACED || program_of(pid).is_none(),
    }
}

pub const REPLACED: &str = "Its program was updated or replaced since it started. Once the person closes and opens it, it can be asked for.";
const NOT_YET: &str = "It was installed with {kind}, and Tend cannot check those apps yet. A version from this computer's own packages could be allowed.";

/// Whether only an administrator may change a file and every folder above it.
fn is_administrators(path: &Path) -> bool {
    path.ancestors().all(|one| {
        fs::symlink_metadata(one).is_ok_and(|it| {
            // In a sticky folder, as the Nix store is for its builders, others add files of their own and cannot touch root's.
            let by_group = it.mode() & 0o020 != 0 && it.gid() != 0 && !(it.is_dir() && it.mode() & 0o1000 != 0);
            it.uid() == 0 && (it.is_symlink() || (it.mode() & 0o002 == 0 && !by_group))
        })
    })
}

fn is_host(program: &Path) -> bool {
    let Some(name) = program.file_name().and_then(|name| name.to_str()) else { return true };
    // python3.13 and lua5.4 are hosts as python and lua are.
    let bare = name.trim_end_matches(|one: char| one.is_ascii_digit() || one == '.' || one == '-');
    HOSTS.contains(&name) || HOSTS.contains(&bare) || name.starts_with("ld-linux") || name.starts_with("qemu-")
}

/// /bin and /usr/bin are one folder now, and a list may name either.
fn merged(path: &str) -> &str {
    path.strip_prefix("/usr").filter(|rest| ["/bin/", "/sbin/", "/lib"].iter().any(|one| rest.starts_with(one))).unwrap_or(path)
}

fn is_entry(path: &str) -> bool {
    path.ends_with(".desktop") && path.contains("/applications/")
}

/// The one package whose files hold this path. Two would mean that nobody can tell.
fn only(found: Vec<Package>) -> Option<Package> {
    <[Package; 1]>::try_from(found).ok().map(|[one]| one)
}

fn debian_source(status: &str, package: &str) -> String {
    let about = status.split("\n\n").find(|one| one.lines().any(|line| line.strip_prefix("Package: ") == Some(package)));
    let source = about.and_then(|one| one.lines().find_map(|line| line.strip_prefix("Source: ")));
    source.and_then(|line| line.split(' ').next()).unwrap_or(package).to_owned()
}

fn debian(path: &str) -> Option<Package> {
    let wanted = merged(path);
    let lists = fs::read_dir(DEBIAN).ok()?.flatten().filter(|file| file.path().extension().is_some_and(|kind| kind == "list"));
    only(
        lists
            .filter_map(|file| {
                let text = fs::read_to_string(file.path()).ok()?;
                // Most lists do not hold the path at all, and that is told fastest from the whole.
                if !text.contains(wanted) || !text.lines().any(|line| merged(line) == wanted) {
                    return None;
                }
                let stem = file.path().file_stem()?.to_str()?.to_owned();
                let name = debian_source(&fs::read_to_string(DEBIAN_STAMP).ok()?, stem.split(':').next()?);
                Some(Package { list: "Debian", name, entries: text.lines().filter(|line| is_entry(line)).map(PathBuf::from).collect() })
            })
            .collect(),
    )
}

fn arch(path: &str) -> Option<Package> {
    let wanted = path.strip_prefix('/')?;
    only(
        fs::read_dir(ARCH)
            .ok()?
            .flatten()
            .filter_map(|folder| {
                let text = fs::read_to_string(folder.path().join("files")).ok()?;
                if !text.contains(wanted) || !text.lines().any(|line| line == wanted) {
                    return None;
                }
                let about = fs::read_to_string(folder.path().join("desc")).ok()?;
                let field = |name: &str| about.lines().skip_while(|line| *line != name).nth(1).map(ToOwned::to_owned);
                let name = field("%BASE%").or_else(|| field("%NAME%"))?;
                Some(Package { list: "Arch", name, entries: text.lines().filter(|line| is_entry(line)).map(|line| Path::new("/").join(line)).collect() })
            })
            .collect(),
    )
}

/// harbour-unwrapped-140.0.2 is harbour: the wrapper and what it wraps are one app.
fn nix_name(store: &str) -> Option<&str> {
    let named = store.split_once('-')?.1;
    let at = named.match_indices('-').map(|(at, _)| at).find(|at| named[at + 1..].starts_with(|one: char| one.is_ascii_digit()));
    let name = at.map_or(named, |at| &named[..at]);
    Some(name.strip_suffix("-unwrapped").unwrap_or(name)).filter(|name| !name.is_empty())
}

/// Anyone may add to the Nix store. Only what the system itself is made of was chosen by an administrator.
fn nix(path: &str) -> Option<Package> {
    let store = path.strip_prefix(NIX_STORE)?.split('/').next()?;
    let system = Path::new(NIX_SYSTEM);
    let asked = system.join("sw/bin/nix-store");
    if !is_administrators(system) {
        return None;
    }
    let told = std::process::Command::new(asked).args(["--query", "--requisites", NIX_SYSTEM]).env_clear().output().ok().filter(|told| told.status.success())?;
    let wanted = format!("{NIX_STORE}{store}");
    String::from_utf8(told.stdout).ok()?.lines().any(|line| line == wanted).then_some(())?;
    let name = nix_name(store)?;
    let folder = Path::new(&wanted).join("share/applications");
    let entries = fs::read_dir(folder).into_iter().flatten().flatten().map(|file| file.path()).filter(|file| file.extension().is_some_and(|kind| kind == "desktop")).collect();
    Some(Package { list: "NixOS", name: name.to_owned(), entries })
}

type Stamp = Vec<(PathBuf, i64, i64)>;

/// What changes whenever packages do, so that nothing read before is believed after.
fn stamp() -> Stamp {
    let system = fs::canonicalize(NIX_SYSTEM).ok();
    [PathBuf::from(DEBIAN_STAMP), PathBuf::from(ARCH)]
        .into_iter()
        .chain(system)
        .filter_map(|path| fs::metadata(&path).ok().map(|it| (path, it.mtime(), it.mtime_nsec())))
        .collect()
}

/// The package of each program file read since.
type Known = HashMap<(u64, u64, i64, i64), Option<Package>>;
static KNOWN: Mutex<Option<(Stamp, Known)>> = Mutex::new(None);

fn package(path: &Path, file: &Metadata) -> Option<Package> {
    let now = stamp();
    let key = (file.dev(), file.ino(), file.ctime(), file.ctime_nsec());
    let mut kept = KNOWN.lock().unwrap_or_else(PoisonError::into_inner);
    let (was, known) = kept.get_or_insert_with(|| (now.clone(), Known::new()));
    if *was != now {
        *was = now;
        known.clear();
    }
    known
        .entry(key)
        .or_insert_with(|| {
            let path = path.to_str()?;
            if path.starts_with(NIX_STORE) { nix(path) } else { debian(path).or_else(|| arch(path)) }
        })
        .clone()
}

/// The package a program file came in, or why it cannot be allowed.
pub fn of_file(path: &Path) -> Result<Package, String> {
    let file = fs::metadata(path).map_err(|_| "Tend could not read its program.".to_owned())?;
    if !is_administrators(path) {
        return Err("Its program can be changed by any program that runs as the person, so it cannot be told from a copy. An app that an administrator installed from this computer's own packages could be allowed.".to_owned());
    }
    if is_host(path) {
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        return Err(format!("It runs inside {name}, which runs any script it is given, so a yes to it would cover all of those."));
    }
    package(path, &file).ok_or_else(|| "It did not come in one of the packages Tend can read, which are those of Debian, Ubuntu, Arch and the system of NixOS.".to_owned())
}

pub fn of_process(pid: u32) -> Result<Package, String> {
    running(pid).and_then(|(path, _)| of_file(&path))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_process_was_started_from_the_one_after_its_name() {
        assert_eq!(parent_in("412 (WebKit (Web) Pro) S 97 97 97 0 -1"), Some(97));
        assert_eq!(parent_in(""), None);
    }

    #[test]
    fn a_program_that_runs_scripts_is_no_app() {
        for host in ["/usr/bin/python3.13", "/usr/bin/gjs-console", "/usr/lib/electron/electron", "/usr/bin/qemu-x86_64", "/usr/bin/lua5.4"] {
            assert!(is_host(Path::new(host)), "{host}");
        }
        for app in ["/usr/bin/mousepad", "/usr/share/code/code", "/usr/lib/libreoffice/program/soffice.bin", "/usr/bin/shotwell"] {
            assert!(!is_host(Path::new(app)), "{app}");
        }
    }

    #[test]
    fn a_folder_of_the_persons_own_is_never_an_administrators() {
        assert!(!is_administrators(&std::env::temp_dir()));
        assert!(!is_administrators(Path::new("/nowhere/at/all")));
    }

    #[test]
    fn a_path_is_the_same_in_bin_and_usr_bin() {
        assert_eq!(merged("/usr/bin/ls"), merged("/bin/ls"));
        assert_eq!(merged("/usr/share/x"), "/usr/share/x");
    }

    #[test]
    fn a_nix_package_keeps_its_name_when_its_version_changes() {
        assert_eq!(nix_name("jhyrpx4bbkswvbrxgq7q5r51iiglaxgl-harbour-unwrapped-140.0.2"), Some("harbour"));
        assert_eq!(nix_name("jhyrpx4bbkswvbrxgq7q5r51iiglaxgl-gtk+3-3.24.1"), Some("gtk+3"));
        assert_eq!(nix_name("jhyrpx4bbkswvbrxgq7q5r51iiglaxgl"), None);
    }

    #[test]
    fn a_package_goes_by_what_it_was_built_as() {
        let status = "Package: vlc-bin\nSource: vlc (3.0)\nVersion: 1\n\nPackage: mousepad\nVersion: 2\n";
        assert_eq!(debian_source(status, "vlc-bin"), "vlc");
        assert_eq!(debian_source(status, "mousepad"), "mousepad");
    }

    #[test]
    fn two_packages_with_one_path_name_nobody() {
        let one = |name: &str| Package { list: "Debian", name: name.to_owned(), entries: Vec::new() };
        assert_eq!(only(vec![one("a"), one("b")]), None);
        assert_eq!(only(vec![one("a")]), Some(one("a")));
    }
}
