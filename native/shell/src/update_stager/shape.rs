use super::{APP, DAEMON, archive, remove_tree};
use crate::updater::Build;
use serde::Deserialize;
use std::fs::File;
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Component, Path, PathBuf};

pub const LINUX_TOP: &str = "Tend";
pub const WINDOW: &str = "tend-window";
pub const BUILD_FILE: &str = "build.json";
const SPECIAL_MODES: u32 = 0o7000;
const WORLD_WRITABLE: u32 = 0o002;
const OWNER_WRITABLE: u32 = 0o200;
const RUNNABLE: u32 = 0o111;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    MacBundle,
    LinuxDirectory,
}

impl Shape {
    pub const HOST: Shape = if cfg!(target_os = "macos") { Shape::MacBundle } else { Shape::LinuxDirectory };

    pub fn top(self) -> &'static str {
        match self {
            Shape::MacBundle => APP,
            Shape::LinuxDirectory => LINUX_TOP,
        }
    }

    pub fn daemon(self, application: &Path) -> PathBuf {
        match self {
            Shape::MacBundle => application.join("Contents").join("MacOS").join(DAEMON),
            Shape::LinuxDirectory => application.join("bin").join(DAEMON),
        }
    }

    pub fn sdk(self, application: &Path) -> PathBuf {
        match self {
            Shape::MacBundle => application.join("Contents").join("Resources").join("code"),
            Shape::LinuxDirectory => share(application).join("code"),
        }
    }

    pub fn ships(self, application: &Path) -> PathBuf {
        self.sdk(application).with_file_name("ships")
    }

    pub fn tarball(self, version: &str) -> String {
        match self {
            Shape::MacBundle => format!("Tend-{version}.app.tar.gz"),
            Shape::LinuxDirectory => format!("Tend-{version}.tar.gz"),
        }
    }

    pub fn application_of(self, executable: &Path) -> Result<PathBuf, String> {
        match self {
            Shape::MacBundle => tauri_plugin_updater::extract_path_from_executable(executable)
                .map_err(|error| format!("Tend could not tell which application holds {}: {error}", executable.display())),
            Shape::LinuxDirectory => executable
                .parent()
                .filter(|bin| bin.file_name().is_some_and(|name| name == "bin"))
                .and_then(Path::parent)
                .map(Path::to_path_buf)
                .ok_or_else(|| format!("Tend could not tell which application holds {}: it is not in an app folder's bin.", executable.display())),
        }
    }

    pub fn is_top(self, unpacked: &Path) -> bool {
        let is_folder = unpacked.symlink_metadata().is_ok_and(|meta| meta.is_dir());
        match self {
            Shape::MacBundle => is_folder && unpacked.extension().is_some_and(|extension| extension == "app"),
            Shape::LinuxDirectory => is_folder && unpacked.file_name().is_some_and(|name| name == LINUX_TOP),
        }
    }

    pub fn check_archive(self, tarball: &[u8]) -> Result<(), String> {
        match self {
            Shape::MacBundle => Ok(()),
            Shape::LinuxDirectory => check_linux_archive(tarball),
        }
    }

    pub fn check_bundle(self, bundle: &Path, build: &Build, running: &Path) -> Result<(), String> {
        match self {
            Shape::MacBundle => Ok(()),
            Shape::LinuxDirectory => check_linux_bundle(bundle, build, &build_document(running)?.identifier),
        }
    }

    pub fn own_build(self, application: &Path) -> Result<String, String> {
        match self {
            Shape::MacBundle => crate::updates::window_build(application),
            Shape::LinuxDirectory => crate::updates::linux_window_build(application),
        }
    }

    pub fn kept_version(self, previous: &Path) -> Option<String> {
        match self {
            Shape::MacBundle => {
                let plist = std::fs::read_to_string(previous.join("Contents").join("Info.plist")).ok()?;
                let (_, after) = plist.split_once("<key>CFBundleShortVersionString</key>")?;
                let value = after.trim_start().strip_prefix("<string>")?;
                Some(value.split_once("</string>")?.0.trim().to_owned())
            }
            Shape::LinuxDirectory => build_document(previous).ok().map(|document| document.version),
        }
    }
}

fn share(application: &Path) -> PathBuf {
    application.join("share").join("tend")
}

#[derive(Debug, Deserialize)]
pub struct BuildDocument {
    pub identifier: String,
    pub version: String,
    pub build: String,
}

pub fn build_document(application: &Path) -> Result<BuildDocument, String> {
    let path = share(application).join(BUILD_FILE);
    let unread = || format!("{} names no build of Tend.", path.display());
    let text = std::fs::read_to_string(&path).map_err(|error| format!("{} could not be read: {error}", path.display()))?;
    let document: BuildDocument = serde_json::from_str(&text).map_err(|_| unread())?;
    if super::is_build_identity(document.build.trim()) && !document.identifier.trim().is_empty() && !document.version.trim().is_empty() {
        Ok(BuildDocument { identifier: document.identifier.trim().to_owned(), version: document.version.trim().to_owned(), build: document.build.trim().to_owned() })
    } else {
        Err(unread())
    }
}

fn not_linux_tend(path: &Path, why: &str) -> String {
    format!("The download holds {} {why}, so it is not Tend for Linux.", path.display())
}

fn check_linux_entry(path: &Path, kind: tar::EntryType, mode: u32) -> Result<(), String> {
    let mut parts = path.components();
    if parts.next() != Some(Component::Normal(LINUX_TOP.as_ref())) {
        return Err(not_linux_tend(path, &format!("outside one {LINUX_TOP} folder")));
    }
    if !parts.all(|part| matches!(part, Component::Normal(_))) {
        return Err(not_linux_tend(path, "with a path that leaves its folder"));
    }
    if !(kind.is_file() || kind.is_dir()) {
        return Err(not_linux_tend(path, "as a link or a special file"));
    }
    if mode & (SPECIAL_MODES | WORLD_WRITABLE) != 0 {
        return Err(not_linux_tend(path, &format!("with mode {mode:o}")));
    }
    Ok(())
}

fn check_linux_archive(tarball: &[u8]) -> Result<(), String> {
    let unreadable = |error: std::io::Error| format!("The download is not a readable application archive: {error}");
    let mut archive = archive(tarball);
    for entry in archive.entries().map_err(unreadable)? {
        let entry = entry.map_err(unreadable)?;
        let kind = entry.header().entry_type();
        if !kind.is_pax_global_extensions() {
            check_linux_entry(&entry.path().map_err(unreadable)?, kind, entry.header().mode().map_err(unreadable)?)?;
        }
    }
    Ok(())
}

pub fn check_linux_bundle(bundle: &Path, build: &Build, identifier: &str) -> Result<(), String> {
    for program in [WINDOW, DAEMON] {
        let path = bundle.join("bin").join(program);
        let runnable = path.symlink_metadata().is_ok_and(|meta| meta.is_file() && meta.mode() & RUNNABLE != 0);
        if !runnable {
            return Err(format!("The download holds no runnable bin/{program}."));
        }
    }
    let document = build_document(bundle)?;
    if document.build != build.id {
        return Err(format!("The download's build.json names {}, and the update channel named {}.", document.build, build.id));
    }
    if document.identifier != identifier {
        return Err(format!("The download is {}, and this Tend is {identifier}.", document.identifier));
    }
    Ok(())
}

pub fn user_install(application: &Path, executable: &Path, euid: u32) -> Result<(), String> {
    if executable != application.join("bin").join(WINDOW) || executable.canonicalize().ok().as_deref() != Some(executable) {
        return Err(format!("{} is not the window of a Tend app folder, so it does not update itself.", executable.display()));
    }
    let cannot = |why: String| format!("Tend in {} cannot replace itself: {why} Update it the way it was installed.", application.display());
    let parent = application.parent().ok_or_else(|| cannot("it has no parent folder.".into()))?;
    for folder in [application, parent] {
        let meta = folder.symlink_metadata().map_err(|error| cannot(format!("{} could not be read: {error}.", folder.display())))?;
        if meta.mode() & 0o022 != 0 {
            return Err(cannot(format!("other users can write to {}.", folder.display())));
        }
        if !meta.is_dir() || meta.uid() != euid || meta.mode() & OWNER_WRITABLE == 0 {
            return Err(cannot(format!("{} belongs to another user or to the system.", folder.display())));
        }
    }
    Ok(())
}

pub fn copy_tree(from: &Path, to: &Path) -> Result<(), String> {
    if to.symlink_metadata().is_ok() {
        return Err(format!("{} could not be copied to {}: it already exists.", from.display(), to.display()));
    }
    copy_into(from, to).inspect_err(|_| {
        if let Err(stays) = remove_tree(to) {
            eprintln!("[tend] the partial copy stays: {stays}");
        }
    })
}

fn copy_into(from: &Path, to: &Path) -> Result<(), String> {
    let failed = |error: std::io::Error| format!("{} could not be copied to {}: {error}", from.display(), to.display());
    let meta = from.symlink_metadata().map_err(failed)?;
    let kind = meta.file_type();
    if kind.is_symlink() {
        std::os::unix::fs::symlink(std::fs::read_link(from).map_err(failed)?, to).map_err(failed)
    } else if kind.is_dir() {
        std::fs::create_dir(to).map_err(failed)?;
        for entry in std::fs::read_dir(from).map_err(failed)? {
            let entry = entry.map_err(failed)?;
            copy_into(&entry.path(), &to.join(entry.file_name()))?;
        }
        std::fs::set_permissions(to, std::fs::Permissions::from_mode(meta.mode())).map_err(failed)
    } else if kind.is_file() {
        std::fs::copy(from, to).map_err(failed)?;
        File::open(to).and_then(|file| file.sync_all()).map_err(failed)
    } else {
        Err(format!("{} could not be copied: it is not a file, a folder or a link.", from.display()))
    }
}
