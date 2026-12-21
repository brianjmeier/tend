//! Content-addressed stage cache (`~/.cache/tend-cd/cas`) with parallel `blake3` input hashing
//! and zero-copy APFS `clonefile(2)` materialization.

use std::fs::{self, File, TryLockError};
use std::io::Read;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};

use crate::apfs::{CloneMethod, clone_path, clone_replace, remove_any};

const SKIP_DIRS: &[&str] = &[
    ".git",
    ".cache",
    ".scratch",
    "node_modules",
    "dist",
    "target",
    "binaries",
    "gen",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CasMeta {
    pub stage: String,
    pub digest: String,
    pub created_unix: u64,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct CasStats {
    pub root: PathBuf,
    pub entries: usize,
    pub total_bytes: u64,
    pub stages: Vec<(String, usize, u64)>,
}

/// Content-addressed store rooted at `~/.cache/tend-cd/cas`.
#[derive(Debug, Clone)]
pub struct Cas {
    root: PathBuf,
    enabled: bool,
}

impl Cas {
    pub fn open(cache_dir: &Path, enabled: bool) -> Result<Self> {
        let root = cache_dir.join("cas");
        fs::create_dir_all(&root)
            .with_context(|| format!("create CAS root {}", root.display()))?;
        Ok(Self { root, enabled })
    }

    pub fn entry_dir(&self, stage: &str, key: &str) -> PathBuf {
        self.root.join(stage).join(key)
    }

    pub fn payload_path(&self, stage: &str, key: &str) -> PathBuf {
        self.entry_dir(stage, key).join("payload")
    }

    pub fn has(&self, stage: &str, key: &str) -> bool {
        if !self.enabled {
            return false;
        }
        let dir = self.entry_dir(stage, key);
        dir.join("meta.json").is_file() && dir.join("payload").exists()
    }

    /// Materialize a cached stage payload to `dst` using APFS `clonefile(2)`.
    /// Returns `Some(CloneMethod)` on a cache hit, `None` on a miss.
    pub fn materialize(&self, stage: &str, key: &str, dst: &Path) -> Result<Option<CloneMethod>> {
        if !self.has(stage, key) {
            return Ok(None);
        }
        let payload = self.payload_path(stage, key);
        let method = clone_replace(&payload, dst)?;
        // Touch meta.json mtime for LRU pruning.
        let meta_path = self.entry_dir(stage, key).join("meta.json");
        if let Ok(bytes) = fs::read(&meta_path) {
            drop(fs::write(&meta_path, bytes));
        }
        Ok(Some(method))
    }

    /// Store `src` into the CAS atomically under `(stage, key)`.
    pub fn store(&self, stage: &str, key: &str, src: &Path) -> Result<CloneMethod> {
        let stage_dir = self.root.join(stage);
        fs::create_dir_all(&stage_dir)
            .with_context(|| format!("create CAS stage dir {}", stage_dir.display()))?;
        let final_dir = stage_dir.join(key);
        let pid = std::process::id();
        let nonce = crate::apfs::random_hex(4)?;
        let tmp_dir = stage_dir.join(format!(".tmp-{key}-{pid}-{nonce}"));
        fs::create_dir_all(&tmp_dir)?;

        let store_res = (|| -> Result<CloneMethod> {
            let method = clone_path(src, &tmp_dir.join("payload"))?;
            let bytes = dir_size(&tmp_dir.join("payload")).unwrap_or(0);
            let meta = CasMeta {
                stage: stage.to_string(),
                digest: key.to_string(),
                created_unix: now_unix(),
                bytes,
            };
            fs::write(
                tmp_dir.join("meta.json"),
                serde_json::to_vec_pretty(&meta)?,
            )?;
            if final_dir.exists() {
                let old = stage_dir.join(format!(".old-{key}-{pid}-{nonce}"));
                drop(fs::rename(&final_dir, &old));
                fs::rename(&tmp_dir, &final_dir)?;
                drop(remove_any(&old));
            } else {
                fs::rename(&tmp_dir, &final_dir)?;
            }
            Ok(method)
        })();

        if store_res.is_err() {
            drop(remove_any(&tmp_dir));
        }
        store_res
    }

    pub fn stats(&self) -> Result<CasStats> {
        let mut total_bytes = 0u64;
        let mut entries = 0usize;
        let mut stages = Vec::new();
        if self.root.is_dir() {
            let mut stage_dirs: Vec<PathBuf> = fs::read_dir(&self.root)?
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.is_dir())
                .collect();
            stage_dirs.sort();
            for stage_dir in stage_dirs {
                let stage_name = stage_dir
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default();
                let mut stage_count = 0usize;
                let mut stage_bytes = 0u64;
                if let Ok(read) = fs::read_dir(&stage_dir) {
                    for entry in read.flatten() {
                        let name = entry.file_name().to_string_lossy().to_string();
                        if name.starts_with('.') {
                            continue;
                        }
                        let meta_path = entry.path().join("meta.json");
                        let size = fs::read(&meta_path)
                            .ok()
                            .and_then(|b| serde_json::from_slice::<CasMeta>(&b).ok())
                            .map(|m| m.bytes)
                            .unwrap_or_else(|| dir_size(&entry.path()).unwrap_or(0));
                        stage_count += 1;
                        stage_bytes += size;
                    }
                }
                entries += stage_count;
                total_bytes += stage_bytes;
                stages.push((stage_name, stage_count, stage_bytes));
            }
        }
        Ok(CasStats {
            root: self.root.clone(),
            entries,
            total_bytes,
            stages,
        })
    }

    pub fn prune(&self, keep_days: Option<u64>, all: bool) -> Result<(usize, u64)> {
        let mut removed = 0usize;
        let mut freed = 0u64;
        if !self.root.is_dir() {
            return Ok((0, 0));
        }
        let cutoff = keep_days.map(|days| {
            SystemTime::now()
                .checked_sub(Duration::from_secs(days * 86_400))
                .unwrap_or(UNIX_EPOCH)
        });
        for stage_entry in fs::read_dir(&self.root)?.flatten() {
            let stage_dir = stage_entry.path();
            if !stage_dir.is_dir() {
                continue;
            }
            for entry in fs::read_dir(&stage_dir)?.flatten() {
                let path = entry.path();
                let should_remove = if all {
                    true
                } else if let Some(cut) = cutoff {
                    let mtime = fs::metadata(path.join("meta.json"))
                        .or_else(|_| fs::metadata(&path))
                        .and_then(|m| m.modified())
                        .unwrap_or(UNIX_EPOCH);
                    mtime < cut
                } else {
                    false
                };
                if should_remove {
                    let bytes = fs::read(path.join("meta.json"))
                        .ok()
                        .and_then(|b| serde_json::from_slice::<CasMeta>(&b).ok())
                        .map(|m| m.bytes)
                        .unwrap_or_else(|| dir_size(&path).unwrap_or(0));
                    remove_any(&path)?;
                    removed += 1;
                    freed += bytes;
                }
            }
        }
        Ok((removed, freed))
    }
}

/// Held while the cache is in use: shared by any number of rehearsals, or by one prune alone.
#[derive(Debug)]
pub struct CacheLock {
    file: File,
}

impl Drop for CacheLock {
    /// Unlock by name: closing the file is not enough while a process being
    /// started still holds its inherited copy.
    fn drop(&mut self) {
        if let Err(err) = self.file.unlock() {
            eprintln!("warning: could not unlock the rehearsal cache: {err}");
        }
    }
}

impl CacheLock {
    /// Wait out a prune, then keep further prunes away until this is dropped.
    pub fn for_rehearsal(cache_dir: &Path) -> Result<Self> {
        let file = lock_file(cache_dir)?;
        file.lock_shared().context("lock the rehearsal cache")?;
        Ok(Self { file })
    }

    pub fn for_prune(cache_dir: &Path) -> Result<Self> {
        let file = lock_file(cache_dir)?;
        match file.try_lock() {
            Ok(()) => Ok(Self { file }),
            Err(TryLockError::WouldBlock) => bail!(
                "a rehearsal is using {}: prune once it has finished",
                cache_dir.display()
            ),
            Err(TryLockError::Error(err)) => Err(err).context("lock the rehearsal cache"),
        }
    }
}

fn lock_file(cache_dir: &Path) -> Result<File> {
    let path = cache_dir.join("in-use.lock");
    File::options()
        .create(true)
        .append(true)
        .open(&path)
        .with_context(|| format!("open {}", path.display()))
}

/// Folders beside the stage cache that `cache prune --all` clears too: saved Cargo
/// output, the Linux builder's caches, and scratch left by `--keep-scratch`.
const REBUILDABLE: &[&str] = &[
    "cargo-seed",
    "linux-cargo",
    "linux-cargo-registry",
    "linux-bun",
    "work",
];

/// Remove every cached stage and rebuildable folder, returning the bytes they held.
pub fn prune_all(cache_dir: &Path) -> Result<u64> {
    let _lock = CacheLock::for_prune(cache_dir)?;
    let (_, mut held) = Cas::open(cache_dir, true)?.prune(None, true)?;
    for name in REBUILDABLE {
        let path = cache_dir.join(name);
        let bytes = dir_size(&path).unwrap_or(0);
        remove_any(&path).with_context(|| format!("remove {}", path.display()))?;
        held += bytes;
    }
    Ok(held)
}

/// Compute a deterministic parallel `blake3` hash across a set of repo-relative paths
/// (files or directories) plus explicit extra tags (like toolchain versions or target names).
pub fn hash_inputs(repo: &Path, rel_paths: &[&str], tags: &[(&str, &str)]) -> Result<String> {
    let mut files: Vec<(String, PathBuf)> = Vec::new();
    for rel in rel_paths {
        let full = repo.join(rel);
        let Ok(meta) = fs::symlink_metadata(&full) else {
            continue;
        };
        if meta.file_type().is_dir() {
            collect_files(repo, &full, &mut files)?;
        } else {
            files.push(((*rel).to_string(), full));
        }
    }
    files.sort_by(|a, b| a.0.cmp(&b.0));
    files.dedup_by(|a, b| a.0 == b.0);

    let per_file: Result<Vec<(String, [u8; 32], u32)>> = files
        .par_iter()
        .map(|(rel, full)| {
            let meta = fs::symlink_metadata(full)
                .with_context(|| format!("stat {}", full.display()))?;
            let mut hasher = blake3::Hasher::new();
            let mode = if meta.file_type().is_symlink() {
                let target = fs::read_link(full)?;
                hasher.update(b"symlink:");
                hasher.update(target.to_string_lossy().as_bytes());
                0o120000
            } else {
                let mut file = fs::File::open(full)
                    .with_context(|| format!("open {}", full.display()))?;
                let mut buf = [0u8; 64 * 1024];
                loop {
                    let n = file.read(&mut buf)?;
                    if n == 0 {
                        break;
                    }
                    hasher.update(&buf[..n]);
                }
                meta.permissions().mode() & 0o111
            };
            Ok((rel.clone(), *hasher.finalize().as_bytes(), mode))
        })
        .collect();
    let per_file = per_file?;

    let mut root_hasher = blake3::Hasher::new();
    root_hasher.update(b"tend-cd-cas-v1\n");
    for (k, v) in tags {
        root_hasher.update(k.as_bytes());
        root_hasher.update(b"=");
        root_hasher.update(v.as_bytes());
        root_hasher.update(b"\n");
    }
    for (rel, digest, mode) in per_file {
        root_hasher.update(rel.as_bytes());
        root_hasher.update(b"\0");
        root_hasher.update(&mode.to_le_bytes());
        root_hasher.update(&digest);
    }
    Ok(root_hasher.finalize().to_hex()[..24].to_string())
}

fn collect_files(repo: &Path, dir: &Path, out: &mut Vec<(String, PathBuf)>) -> Result<()> {
    for entry in fs::read_dir(dir).with_context(|| format!("readdir {}", dir.display()))? {
        let entry = entry?;
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        let path = entry.path();
        let ft = entry.file_type()?;
        if ft.is_dir() {
            if SKIP_DIRS.contains(&name_str.as_ref()) {
                continue;
            }
            collect_files(repo, &path, out)?;
        } else {
            let rel = path
                .strip_prefix(repo)
                .unwrap_or(&path)
                .to_string_lossy()
                .to_string();
            out.push((rel, path));
        }
    }
    Ok(())
}

fn dir_size(path: &Path) -> std::io::Result<u64> {
    let meta = fs::symlink_metadata(path)?;
    if !meta.file_type().is_dir() {
        return Ok(meta.len());
    }
    let mut total = 0u64;
    for entry in fs::read_dir(path)? {
        let entry = entry?;
        total += dir_size(&entry.path()).unwrap_or(0);
    }
    Ok(total)
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Human-readable byte formatter (e.g. `142.3 MiB`).
pub fn fmt_bytes(bytes: u64) -> String {
    const KIB: f64 = 1024.0;
    const MIB: f64 = KIB * 1024.0;
    const GIB: f64 = MIB * 1024.0;
    let b = bytes as f64;
    if b >= GIB {
        format!("{:.2} GiB", b / GIB)
    } else if b >= MIB {
        format!("{:.1} MiB", b / MIB)
    } else if b >= KIB {
        format!("{:.1} KiB", b / KIB)
    } else {
        format!("{bytes} B")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blake3_input_hash_is_deterministic_and_sensitive_to_edits() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        fs::create_dir_all(tmp.path().join("apps/app/src")).unwrap_or_else(|e| panic!("{e}"));
        fs::create_dir_all(tmp.path().join("apps/app/node_modules"))
            .unwrap_or_else(|e| panic!("{e}"));
        fs::write(tmp.path().join("apps/app/src/main.ts"), b"const a = 1;\n")
            .unwrap_or_else(|e| panic!("{e}"));
        fs::write(
            tmp.path().join("apps/app/node_modules/ignored.js"),
            b"ignored",
        )
        .unwrap_or_else(|e| panic!("{e}"));

        let h1 = hash_inputs(tmp.path(), &["apps/app"], &[("bun", "1.5.0")])
            .unwrap_or_else(|e| panic!("{e}"));
        let h2 = hash_inputs(tmp.path(), &["apps/app"], &[("bun", "1.5.0")])
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(h1, h2);

        // Changing ignored node_modules does not affect hash.
        fs::write(
            tmp.path().join("apps/app/node_modules/ignored.js"),
            b"changed",
        )
        .unwrap_or_else(|e| panic!("{e}"));
        let h3 = hash_inputs(tmp.path(), &["apps/app"], &[("bun", "1.5.0")])
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(h1, h3);

        // Changing source or tag changes hash.
        fs::write(tmp.path().join("apps/app/src/main.ts"), b"const a = 2;\n")
            .unwrap_or_else(|e| panic!("{e}"));
        let h4 = hash_inputs(tmp.path(), &["apps/app"], &[("bun", "1.5.0")])
            .unwrap_or_else(|e| panic!("{e}"));
        assert_ne!(h1, h4);
    }

    #[test]
    fn cas_store_materialize_stats_and_prune_work() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let cas = Cas::open(tmp.path(), true).unwrap_or_else(|e| panic!("{e}"));
        let src = tmp.path().join("built-page");
        fs::create_dir_all(&src).unwrap_or_else(|e| panic!("{e}"));
        fs::write(src.join("index.html"), b"<html>tend</html>").unwrap_or_else(|e| panic!("{e}"));

        assert!(!cas.has("page", "abc123"));
        cas.store("page", "abc123", &src).unwrap_or_else(|e| panic!("{e}"));
        assert!(cas.has("page", "abc123"));

        let dst = tmp.path().join("out-page");
        let hit = cas
            .materialize("page", "abc123", &dst)
            .unwrap_or_else(|e| panic!("{e}"));
        assert!(hit.is_some());
        assert_eq!(
            fs::read(dst.join("index.html")).unwrap_or_else(|e| panic!("{e}")),
            b"<html>tend</html>"
        );

        let stats = cas.stats().unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(stats.entries, 1);
        assert!(stats.total_bytes > 0);

        let (removed, _) = cas.prune(None, true).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(removed, 1);
        assert!(!cas.has("page", "abc123"));
    }

    #[test]
    fn prune_all_refuses_while_a_rehearsal_runs_and_clears_everything_after() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let scratch = tmp.path().join("work/ios-1/Tend.app");
        fs::create_dir_all(&scratch).unwrap_or_else(|e| panic!("{e}"));
        fs::write(scratch.join("bin"), vec![0u8; 2048]).unwrap_or_else(|e| panic!("{e}"));

        let rehearsal = CacheLock::for_rehearsal(tmp.path()).unwrap_or_else(|e| panic!("{e}"));
        let beside = CacheLock::for_rehearsal(tmp.path()).unwrap_or_else(|e| panic!("{e}"));
        assert!(prune_all(tmp.path()).is_err());
        assert!(scratch.join("bin").exists());

        drop(rehearsal);
        assert!(prune_all(tmp.path()).is_err());
        drop(beside);
        let held = prune_all(tmp.path()).unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(held, 2048);
        assert!(!tmp.path().join("work").exists());
    }
}
