use std::{
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
};

pub(crate) fn temporary_beside(path: &Path) -> PathBuf {
    let mut temporary = path.as_os_str().to_owned();
    temporary.push(format!(".tmp-{}", std::process::id()));
    PathBuf::from(temporary)
}

fn open_exclusive(path: &Path) -> io::Result<fs::File> {
    #[cfg(unix)]
    use std::os::unix::fs::OpenOptionsExt;

    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    options.mode(0o600);
    match options.open(path) {
        Err(error) if error.kind() == io::ErrorKind::AlreadyExists => {
            fs::remove_file(path)?;
            options.open(path)
        }
        outcome => outcome,
    }
}

pub fn replace_private_file(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "the path has no parent"))?;
    fs::create_dir_all(parent)?;
    let temporary = temporary_beside(path);
    let result = (|| {
        let mut file = open_exclusive(&temporary)?;
        file.write_all(bytes)?;
        file.sync_all()?;
        fs::rename(&temporary, path)
    })();
    if result.is_err() {
        #[allow(clippy::let_underscore_must_use, reason = "the write already failed and its error is returned; the temporary file is best-effort cleanup")]
        let _ = fs::remove_file(&temporary);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_replacement_lands_whole_at_mode_0600_and_leaves_no_temporary() {
        let root = std::env::temp_dir().join(format!("tend-atomic-file-{}", std::process::id()));
        let path = root.join("nested").join("document.json");
        replace_private_file(&path, b"{\"a\":1}\n").expect("first write");
        replace_private_file(&path, b"{\"a\":2}\n").expect("replacement");
        assert_eq!(fs::read_to_string(&path).expect("read"), "{\"a\":2}\n");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(&path).expect("metadata").permissions().mode() & 0o777, 0o600);
        }
        let leftovers: Vec<_> = fs::read_dir(path.parent().expect("parent"))
            .expect("list")
            .filter_map(Result::ok)
            .filter(|entry| entry.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty());
        fs::remove_dir_all(root).expect("cleanup");
    }
}
