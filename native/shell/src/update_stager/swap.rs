use super::shape::{WINDOW, build_document, check_linux_bundle, copy_tree};
use super::{Exchange, Layout, remove_tree};
use crate::updater::{Build, InstallFailure};
use std::fs::{self, File};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};

fn sync(path: &Path) -> Result<(), String> {
    File::open(path).and_then(|file| file.sync_all()).map_err(|error| format!("Could not flush {}: {error}", path.display()))
}

fn sync_tree(path: &Path) -> Result<(), String> {
    let failed = |error: std::io::Error| format!("Could not prepare {}: {error}", path.display());
    let meta = path.symlink_metadata().map_err(failed)?;
    if meta.is_dir() {
        for child in fs::read_dir(path).map_err(failed)? {
            sync_tree(&child.map_err(failed)?.path())?;
        }
    } else if !meta.is_file() {
        return Err(format!("{} is not an ordinary file.", path.display()));
    }
    if meta.mode() & 0o022 != 0 {
        fs::set_permissions(path, fs::Permissions::from_mode(meta.mode() & !0o022)).map_err(failed)?;
    }
    sync(path)
}

fn parent(application: &Path) -> Result<&Path, String> {
    application.parent().ok_or_else(|| format!("{} has no parent folder.", application.display()))
}

pub(super) fn check_exchange(layout: &Layout, exchange: &Exchange) -> Result<(), String> {
    let folder = parent(&layout.application)?;
    let probe = folder.join(format!(".tend-exchange-{}", std::process::id()));
    fs::create_dir(&probe).map_err(|e| format!("Cannot test atomic replacement beside {}: {e}", layout.application.display()))?;
    let attempt = || {
        let one = probe.join("one");
        let two = probe.join("two");
        fs::create_dir(&one).and_then(|()| fs::create_dir(&two)).map_err(|e| e.to_string())?;
        exchange(&one, &two)?;
        sync(&probe)?;
        sync(folder)
    };
    let result = attempt();
    remove_tree(&probe)?;
    result
}

fn identity(path: &Path) -> Result<(u64, u64), String> {
    fs::metadata(path).map(|meta| (meta.dev(), meta.ino())).map_err(|error| format!("{} could not be read: {error}", path.display()))
}

fn place(bundle: &Path, landing: &Path) -> Result<(), String> {
    match fs::rename(bundle, landing) {
        Ok(()) => Ok(()),
        Err(error) if error.raw_os_error() == Some(libc::EXDEV) => copy_tree(bundle, landing),
        Err(error) => Err(format!("{} could not be moved beside {}: {error}", bundle.display(), landing.display())),
    }
}

const FROM: &str = ".tend-rollback-from";

fn sibling(layout: &Layout, suffix: &str) -> Result<PathBuf, String> {
    let name = layout.application.file_name().ok_or_else(|| "Missing application name".to_string())?;
    let mut file = std::ffi::OsString::from(".");
    file.push(name);
    file.push(suffix);
    Ok(layout.application.with_file_name(file))
}

// Before the exchange this is an untrusted candidate. After it, the new live
// tree names the old build now parked here, even if publication was interrupted.
pub(super) fn rollback_slot(layout: &Layout) -> Option<PathBuf> {
    let expected = fs::read_to_string(layout.application.join(FROM)).ok()?;
    let live = build_document(&layout.application).ok()?;
    if !crate::updater::is_newer_build(&expected, &live.build) {
        return None;
    }
    [sibling(layout, ".incoming").ok()?, layout.previous()].into_iter().find(|path| {
        path.symlink_metadata().is_ok_and(|meta| meta.is_dir())
            && build_document(path).is_ok_and(|doc| doc.build == expected && doc.identifier == live.identifier)
    })
}

fn move_durably(from: &Path, to: &Path) -> Result<(), String> {
    fs::rename(from, to).map_err(|error| format!("Could not move {} to {}: {error}", from.display(), to.display()))?;
    sync(parent(to)?)
}

fn retire(layout: &Layout, path: &Path) -> Result<(), String> {
    let discarded = sibling(layout, ".discard")?;
    let folder = parent(path)?;
    sync(folder)?;
    remove_tree(&discarded)?;
    match path.symlink_metadata() {
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error.to_string()),
        Ok(meta) if !meta.is_dir() => return Err(format!("{} is not an app folder.", path.display())),
        Ok(_) => {}
    }
    move_durably(path, &discarded)?;
    remove_tree(&discarded)
}

fn publish(layout: &Layout, incoming: &Path) -> Result<(), String> {
    let previous = layout.previous();
    retire(layout, &previous)?;
    move_durably(incoming, &previous)
}

pub(super) fn recover(layout: &Layout, incoming: &Path) -> Result<(), String> {
    if rollback_slot(layout).as_deref() == Some(incoming) {
        publish(layout, incoming)
    } else {
        retire(layout, incoming)
    }
}

fn landed(layout: &Layout, bundle: &Path, incoming: &Path, build: &Build) -> Result<(u64, u64), String> {
    let running = build_document(&layout.application)?;
    if !crate::updater::is_newer_build(&running.build, &build.id) {
        return Err("The running app changed before installation.".into());
    }
    if build_document(&layout.previous()).is_ok_and(|previous| previous.identifier != running.identifier) {
        return Err("The rollback folder belongs to another application.".into());
    }
    place(bundle, incoming)?;
    check_linux_bundle(incoming, build, &running.identifier)?;
    fs::write(incoming.join(FROM), &running.build).map_err(|error| format!("Could not record the previous build: {error}"))?;
    sync_tree(incoming)?;
    sync(parent(incoming)?)?;
    identity(&incoming.join("bin").join(WINDOW))
}

fn rejected(layout: &Layout, incoming: &Path, reason: String) -> InstallFailure {
    if let Err(error) = retire(layout, incoming) {
        return InstallFailure::Untouched(format!("{reason} Could not retire the candidate: {error}"));
    }
    InstallFailure::Untouched(reason)
}

pub(super) fn swap_in(layout: &Layout, exchange: &Exchange, bundle: &Path, build: &Build) -> Result<(), InstallFailure> {
    let application = &layout.application;
    let folder = parent(application).map_err(InstallFailure::Untouched)?;
    let incoming = sibling(layout, ".incoming").map_err(InstallFailure::Untouched)?;
    recover(layout, &incoming).map_err(InstallFailure::Untouched)?;
    let arriving = landed(layout, bundle, &incoming, build).map_err(|reason| rejected(layout, &incoming, reason))?;
    if let Err(message) = exchange(&incoming, application) {
        return Err(rejected(layout, &incoming, format!("The new Tend could not be swapped into {}: {message}", application.display())));
    }
    let verified = sync(folder).and_then(|()| {
        if identity(&layout.executable)? == arriving { Ok(()) } else { Err(format!("After the swap {} was not the new window", layout.executable.display())) }
    });
    let Err(reason) = verified else {
        return publish(layout, &incoming).map_err(InstallFailure::Incomplete);
    };
    match exchange(&incoming, application).and_then(|()| sync(folder)) {
        Ok(()) => Err(rejected(layout, &incoming, format!("{reason}, so the running Tend was put back."))),
        Err(message) => Err(InstallFailure::Incomplete(format!("{reason}. Could not confirm recovery from {}: {message}", incoming.display()))),
    }
}
