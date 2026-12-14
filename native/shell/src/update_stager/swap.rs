use super::shape::{WINDOW, build_document, check_linux_bundle, copy_tree};
use super::{Exchange, Layout, remove_tree};
use crate::updater::{Build, InstallFailure};
use std::fs::{self, File};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::Path;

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

fn discard(landing: &Path) {
    if let Err(stays) = remove_tree(landing) {
        eprintln!("[tend] the folder beside the app stays: {stays}");
    }
}

fn landed(layout: &Layout, bundle: &Path, landing: &Path, build: &Build) -> Result<(u64, u64), String> {
    let identifier = build_document(&layout.application)?.identifier;
    place(bundle, landing)?;
    check_linux_bundle(landing, build, &identifier)?;
    sync_tree(landing)?;
    sync(parent(landing)?)?;
    identity(&landing.join("bin").join(WINDOW))
}

// The exchange itself leaves the exact running tree in the rollback slot, even if the next launch never succeeds.
pub(super) fn swap_in(layout: &Layout, exchange: &Exchange, bundle: &Path, build: &Build) -> Result<(), InstallFailure> {
    let application = &layout.application;
    let folder = parent(application).map_err(InstallFailure::Untouched)?;
    let landing = layout.previous();
    if landing.try_exists().map_err(|e| InstallFailure::Untouched(e.to_string()))? {
        let previous = build_document(&landing).map_err(InstallFailure::Untouched)?;
        if previous.identifier != build_document(application).map_err(InstallFailure::Untouched)?.identifier {
            return Err(InstallFailure::Untouched(format!("{} is not an earlier Tend.", landing.display())));
        }
        remove_tree(&landing).map_err(InstallFailure::Untouched)?;
    }
    let arriving = landed(layout, bundle, &landing, build).map_err(|message| {
        discard(&landing);
        InstallFailure::Untouched(message)
    })?;
    if let Err(message) = exchange(&landing, application) {
        discard(&landing);
        return Err(InstallFailure::Untouched(format!("The new Tend could not be swapped into {}: {message}", application.display())));
    }
    let verified = sync(folder).and_then(|()| {
        if identity(&layout.executable)? == arriving { Ok(()) } else { Err(format!("After the swap {} was not the new window", layout.executable.display())) }
    });
    let Err(reason) = verified else { return Ok(()) };
    match exchange(&landing, application).and_then(|()| sync(folder)) {
        Ok(()) => {
            discard(&landing);
            Err(InstallFailure::Untouched(format!("{reason}, so the running Tend was put back.")))
        }
        Err(message) => Err(InstallFailure::Incomplete(format!("{reason}. Could not confirm recovery from {}: {message}", landing.display()))),
    }
}
