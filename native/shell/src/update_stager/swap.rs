use super::shape::{WINDOW, build_document, check_linux_bundle, copy_tree};
use super::{Exchange, Layout, remove_tree};
use crate::updater::{Build, InstallFailure};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};

fn landing_of(application: &Path) -> Result<PathBuf, String> {
    let parent = application.parent().ok_or_else(|| format!("{} has no parent folder to update beside.", application.display()))?;
    let name = application.file_name().ok_or_else(|| format!("{} has no folder name.", application.display()))?;
    Ok(parent.join(format!(".{}.updating", name.to_string_lossy())))
}

fn identity(path: &Path) -> Result<(u64, u64), String> {
    std::fs::metadata(path).map(|meta| (meta.dev(), meta.ino())).map_err(|error| format!("{} could not be read: {error}", path.display()))
}

fn place(bundle: &Path, landing: &Path) -> Result<(), String> {
    match std::fs::rename(bundle, landing) {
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
    remove_tree(landing)?;
    place(bundle, landing)?;
    check_linux_bundle(landing, build, &identifier)?;
    identity(&landing.join("bin").join(WINDOW))
}

// The running window and daemon keep their inodes; the restart opens the path again and finds the new files.
pub(super) fn swap_in(layout: &Layout, exchange: &Exchange, bundle: &Path, build: &Build) -> Result<(), InstallFailure> {
    let application = &layout.application;
    let landing = landing_of(application).map_err(InstallFailure::Untouched)?;
    let arriving = landed(layout, bundle, &landing, build).map_err(|message| {
        discard(&landing);
        InstallFailure::Untouched(message)
    })?;
    if let Err(message) = exchange(&landing, application) {
        discard(&landing);
        return Err(InstallFailure::Untouched(format!("The new Tend could not be swapped into {}: {message}", application.display())));
    }
    if identity(&layout.executable) == Ok(arriving) {
        discard(&landing);
        return Ok(());
    }
    match exchange(&landing, application) {
        Ok(()) => {
            discard(&landing);
            Err(InstallFailure::Untouched(format!("After the swap {} was not the new window, so the running Tend was put back.", layout.executable.display())))
        }
        Err(message) => Err(InstallFailure::Incomplete(format!(
            "After the swap {} was not the new window, and the running Tend could not be put back from {}: {message}",
            layout.executable.display(),
            landing.display()
        ))),
    }
}
