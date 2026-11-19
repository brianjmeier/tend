use std::path::{Path, PathBuf};

pub const DOWNLOADS: &str = "Downloads/Tend";

pub fn outside_refusal(path: &str) -> String {
    format!("Tend shows only the files it downloaded, under ~/{DOWNLOADS}; {path} is not one of them.")
}

pub fn shown_folder(root: &Path, path: &str) -> Result<PathBuf, String> {
    let kept = root.canonicalize().map_err(|error| format!("Tend has downloaded nothing here yet: {} cannot be read: {error}", root.display()))?;
    let landed = Path::new(path).canonicalize().map_err(|error| format!("{path} is not there any more: {error}"))?;
    let folder = landed.parent().ok_or_else(|| outside_refusal(path))?;
    if landed == kept || !folder.starts_with(&kept) {
        return Err(outside_refusal(path));
    }
    Ok(folder.to_path_buf())
}

pub fn reveal_download(root: &Path, path: &str, opener: impl FnOnce(&Path) -> Result<(), String>) -> Result<(), String> {
    let folder = shown_folder(root, path)?;
    opener(&folder)
}

pub fn open_folder(folder: &Path) -> Result<(), String> {
    let mut opener = std::process::Command::new("/usr/bin/open")
        .arg(folder)
        .spawn()
        .map_err(|error| format!("Tend could not open {}: {error}", folder.display()))?;
    std::thread::spawn(move || {
        #[allow(clippy::let_underscore_must_use, reason = "reaping only; the opener's exit says nothing the page can act on")]
        let _ = opener.wait();
    });
    Ok(())
}
