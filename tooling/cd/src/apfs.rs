//! Zero-copy APFS `clonefile(2)` helpers on macOS with portable recursive copy fallback.

use std::fs;
use std::io;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use anyhow::{Context, Result};

#[cfg(target_os = "macos")]
mod darwin {
    use std::ffi::CString;
    use std::io;
    use std::os::unix::ffi::OsStrExt;
    use std::path::Path;

    const CLONE_NOFOLLOW: u32 = 0x0001;

    unsafe extern "C" {
        fn clonefile(src: *const libc::c_char, dst: *const libc::c_char, flags: u32) -> libc::c_int;
    }

    pub(super) fn try_clonefile(src: &Path, dst: &Path) -> io::Result<()> {
        let c_src = CString::new(src.as_os_str().as_bytes())
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "interior NUL in src path"))?;
        let c_dst = CString::new(dst.as_os_str().as_bytes())
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "interior NUL in dst path"))?;
        // SAFETY: Both pointers are valid NUL-terminated C strings passed to macOS clonefile(2).
        let rc = unsafe { clonefile(c_src.as_ptr(), c_dst.as_ptr(), CLONE_NOFOLLOW) };
        if rc == 0 {
            Ok(())
        } else {
            Err(io::Error::last_os_error())
        }
    }
}

/// Outcome of a clone/copy operation so callers can report zero-copy hits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CloneMethod {
    ApfsClonefile,
    RecursiveCopy,
}

/// Clone `src` (file, symlink, or directory tree) to `dst` (which must not exist).
/// Uses macOS `clonefile(2)` first for instant copy-on-write cloning on APFS,
/// falling back to a symlink- and permission-preserving recursive copy when
/// crossing filesystems or running on non-APFS platforms.
pub fn clone_path(src: &Path, dst: &Path) -> Result<CloneMethod> {
    if let Some(parent) = dst.parent() {
        fs::create_dir_all(parent)
            .with_context(|| format!("create parent directory {}", parent.display()))?;
    }

    #[cfg(target_os = "macos")]
    {
        match darwin::try_clonefile(src, dst) {
            Ok(()) => return Ok(CloneMethod::ApfsClonefile),
            Err(err) => {
                // Fall back on cross-device or unsupported filesystem errors.
                let code = err.raw_os_error();
                if !matches!(
                    code,
                    Some(libc::EXDEV)
                        | Some(libc::ENOTSUP)
                        | Some(libc::EOPNOTSUPP)
                        | Some(libc::EINVAL)
                        | Some(libc::ENOSYS)
                ) {
                    // Clean up partial target if any, then attempt fallback copy just in case
                    // (e.g. clonefile on certain special entries inside a tree).
                    drop(remove_any(dst));
                }
            }
        }
    }

    copy_recursive(src, dst)
        .with_context(|| format!("copy {} -> {}", src.display(), dst.display()))?;
    Ok(CloneMethod::RecursiveCopy)
}

/// Replace `dst` atomically with a zero-copy clone of `src` by staging into a sibling temp path
/// and renaming over `dst`.
pub fn clone_replace(src: &Path, dst: &Path) -> Result<CloneMethod> {
    let parent = dst
        .parent()
        .context("clone_replace target has no parent directory")?;
    fs::create_dir_all(parent)
        .with_context(|| format!("create parent directory {}", parent.display()))?;
    let name = dst
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("entry");
    let pid = std::process::id();
    let nonce = random_hex(6)?;
    let staging = parent.join(format!(".{name}.clone-{pid}-{nonce}"));
    let old = parent.join(format!(".{name}.old-{pid}-{nonce}"));

    let method = match clone_path(src, &staging) {
        Ok(m) => m,
        Err(err) => {
            drop(remove_any(&staging));
            return Err(err);
        }
    };

    let had_dst = dst.symlink_metadata().is_ok();
    if had_dst {
        fs::rename(dst, &old).with_context(|| {
            drop(remove_any(&staging));
            format!("move previous {} aside", dst.display())
        })?;
    }
    if let Err(err) = fs::rename(&staging, dst) {
        if had_dst {
            drop(fs::rename(&old, dst));
        }
        drop(remove_any(&staging));
        return Err(err).with_context(|| format!("move staged clone to {}", dst.display()));
    }
    if had_dst {
        drop(remove_any(&old));
    }
    Ok(method)
}

/// Probe whether `clonefile(2)` works inside `dir`.
pub fn probe_apfs_clonefile(dir: &Path) -> bool {
    #[cfg(not(target_os = "macos"))]
    {
        let _ = dir;
        false
    }
    #[cfg(target_os = "macos")]
    {
        let Ok(tmp) = tempfile::tempdir_in(dir) else {
            return false;
        };
        let src = tmp.path().join("src");
        let dst = tmp.path().join("dst");
        if fs::write(&src, b"tend-cd-apfs-probe").is_err() {
            return false;
        }
        darwin::try_clonefile(&src, &dst).is_ok()
    }
}

/// Remove a file, symlink, or directory tree cleanly if it exists.
pub fn remove_any(path: &Path) -> io::Result<()> {
    match fs::symlink_metadata(path) {
        Ok(meta) => {
            if meta.file_type().is_dir() {
                fs::remove_dir_all(path)
            } else {
                fs::remove_file(path)
            }
        }
        Err(err) if err.kind() == io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(err),
    }
}

fn copy_recursive(src: &Path, dst: &Path) -> io::Result<()> {
    let meta = fs::symlink_metadata(src)?;
    let ft = meta.file_type();
    if ft.is_symlink() {
        let target = fs::read_link(src)?;
        std::os::unix::fs::symlink(target, dst)?;
        return Ok(());
    }
    if ft.is_file() {
        fs::copy(src, dst)?;
        fs::set_permissions(dst, fs::Permissions::from_mode(meta.permissions().mode()))?;
        return Ok(());
    }
    if ft.is_dir() {
        fs::create_dir_all(dst)?;
        for entry in fs::read_dir(src)? {
            let entry = entry?;
            copy_recursive(&entry.path(), &dst.join(entry.file_name()))?;
        }
        fs::set_permissions(dst, fs::Permissions::from_mode(meta.permissions().mode()))?;
        return Ok(());
    }
    Err(io::Error::new(
        io::ErrorKind::Unsupported,
        format!("unsupported file type at {}", src.display()),
    ))
}

/// Query available free bytes on the filesystem containing `path`.
pub fn available_bytes(path: &Path) -> Option<u64> {
    use std::ffi::CString;
    use std::os::unix::ffi::OsStrExt;
    let c_path = CString::new(path.as_os_str().as_bytes()).ok()?;
    let mut stat: libc::statvfs = unsafe { std::mem::zeroed() };
    // SAFETY: Valid NUL-terminated path and writable statvfs struct.
    if unsafe { libc::statvfs(c_path.as_ptr(), &mut stat) } != 0 {
        return None;
    }
    let avail = stat.f_bavail as u64;
    let frsize = stat.f_frsize as u64;
    avail.checked_mul(frsize)
}

/// Generate `n_bytes` of cryptographically random lowercase hex (`2 * n_bytes` chars).
pub fn random_hex(n_bytes: usize) -> Result<String> {
    use std::io::Read;
    let mut buf = vec![0u8; n_bytes];
    let mut file = fs::File::open("/dev/urandom").context("open /dev/urandom")?;
    file.read_exact(&mut buf).context("read /dev/urandom")?;
    Ok(hex::encode(buf))
}

/// RAII temporary scratch directory that cleans itself up on drop unless `keep` is set.
pub struct ScratchDir {
    path: PathBuf,
    keep: bool,
}

impl ScratchDir {
    pub fn new_in(parent: &Path, prefix: &str, keep: bool) -> Result<Self> {
        fs::create_dir_all(parent)
            .with_context(|| format!("create scratch parent {}", parent.display()))?;
        let suffix = random_hex(6)?;
        let path = parent.join(format!("{prefix}{suffix}"));
        fs::create_dir(&path)
            .with_context(|| format!("create scratch dir {}", path.display()))?;
        Ok(Self { path, keep })
    }

    pub fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for ScratchDir {
    fn drop(&mut self) {
        if !self.keep {
            drop(remove_any(&self.path));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clones_directory_tree_preserving_symlinks_and_exec_bits() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let src = tmp.path().join("src");
        fs::create_dir_all(src.join("nested")).unwrap_or_else(|e| panic!("{e}"));
        let bin = src.join("nested/tool");
        fs::write(&bin, b"#!/bin/sh\necho hi\n").unwrap_or_else(|e| panic!("{e}"));
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o755))
            .unwrap_or_else(|e| panic!("{e}"));
        std::os::unix::fs::symlink("nested/tool", src.join("link"))
            .unwrap_or_else(|e| panic!("{e}"));

        let dst = tmp.path().join("dst");
        let method = clone_path(&src, &dst).unwrap_or_else(|e| panic!("{e}"));
        #[cfg(target_os = "macos")]
        assert_eq!(method, CloneMethod::ApfsClonefile);
        #[cfg(not(target_os = "macos"))]
        let _ = method;

        assert_eq!(
            fs::read(dst.join("nested/tool")).unwrap_or_else(|e| panic!("{e}")),
            b"#!/bin/sh\necho hi\n"
        );
        let mode = fs::metadata(dst.join("nested/tool"))
            .unwrap_or_else(|e| panic!("{e}"))
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o755);
        assert_eq!(
            fs::read_link(dst.join("link")).unwrap_or_else(|e| panic!("{e}")),
            PathBuf::from("nested/tool")
        );
    }

    #[test]
    fn clone_replace_overwrites_existing_dir_atomically() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let v1 = tmp.path().join("v1");
        let v2 = tmp.path().join("v2");
        let live = tmp.path().join("live");
        fs::create_dir_all(&v1).unwrap_or_else(|e| panic!("{e}"));
        fs::create_dir_all(&v2).unwrap_or_else(|e| panic!("{e}"));
        fs::write(v1.join("ver"), b"1").unwrap_or_else(|e| panic!("{e}"));
        fs::write(v2.join("ver"), b"2").unwrap_or_else(|e| panic!("{e}"));

        clone_replace(&v1, &live).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            fs::read(live.join("ver")).unwrap_or_else(|e| panic!("{e}")),
            b"1"
        );
        clone_replace(&v2, &live).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            fs::read(live.join("ver")).unwrap_or_else(|e| panic!("{e}")),
            b"2"
        );
    }
}
