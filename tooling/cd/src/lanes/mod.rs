//! Rehearsal lanes (desktop, linux, ios, android) and shared workspace helpers.

pub mod android;
pub mod desktop;
pub mod ios;
pub mod linux;

use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result, bail};
use serde::Serialize;

use tokio::task::JoinHandle;

use crate::apfs::{clone_path, clone_replace, remove_any};
use crate::cas::fmt_bytes;
use crate::exec::CmdSpec;
use crate::plan::{PIN_PATHS, SemVer, write_pins};
use crate::toolchain::Environment;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum LaneStatus {
    Passed,
    Failed,
    Skipped,
}

#[derive(Debug, Clone, Serialize)]
pub struct StepTiming {
    pub name: String,
    pub duration_ms: u64,
    pub cache_hit: bool,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct LaneResult {
    pub lane: String,
    pub status: LaneStatus,
    pub duration_ms: u64,
    pub summary: String,
    pub steps: Vec<StepTiming>,
    pub log_dir: PathBuf,
}

/// Which Cargo target subdirectories a lane needs seeded (avoids copying huge
/// unrelated `debug/` test artifacts into release or mobile builds).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CargoSeedProfile {
    /// Desktop macOS release builds only need `release/`.
    MacosRelease,
    /// iOS simulator builds keep their own isolated seed (`cargo-seed/ios-sim`).
    IosSim,
    /// Android builds keep their own isolated seed (`cargo-seed/android`).
    Android,
}

/// Create an isolated local git checkout at `commit_sha` inside `dest_dir`,
/// sharing `node_modules` (when `bun.lock` matches) and zero-copy APFS-cloning
/// a target-scoped Cargo target directory so incremental Rust builds stay fast
/// without bloating disk usage with unrelated profiles.
pub async fn prepare_isolated_checkout(
    env: &Environment,
    commit_sha: &str,
    dest_dir: &Path,
    repin_to: Option<SemVer>,
    cargo_seed_dir: &Path,
    seed_profile: CargoSeedProfile,
    log_path: &Path,
) -> Result<()> {
    let bun = env.require_bun()?;
    let augmented_path = env.augmented_path();

    // Clone locally without checkout first (~20ms), then detach at exact commit SHA.
    CmdSpec::new("git", &env.repo_root)
        .args([
            "clone",
            "--quiet",
            "--local",
            "--no-checkout",
            &env.repo_root.display().to_string(),
            &dest_dir.display().to_string(),
        ])
        .log_file(log_path.with_extension("clone.log"))
        .run_checked("git clone --local")
        .await?;

    // Seed `.cache/cargo` before the sources are written, so a seed another rehearsal
    // saves meanwhile is never newer than the sources Cargo compares it with.
    seed_cargo_profile(
        &env.repo_root,
        cargo_seed_dir,
        &dest_dir.join(".cache/cargo"),
        seed_profile,
    )?;

    CmdSpec::new("git", dest_dir)
        .args(["checkout", "--quiet", "--detach", commit_sha])
        .log_file(log_path.with_extension("checkout.log"))
        .run_checked("git checkout baseline/candidate")
        .await?;

    // Symlink node_modules when bun.lock is byte-identical; otherwise run bun install.
    let same_lock = match (
        fs::read(env.repo_root.join("bun.lock")),
        fs::read(dest_dir.join("bun.lock")),
    ) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    };
    let parent_nm = env.repo_root.join("node_modules");
    if same_lock && parent_nm.is_dir() {
        symlink(&parent_nm, dest_dir.join("node_modules"))
            .context("symlink node_modules into isolated checkout")?;
    } else {
        CmdSpec::new(&bun.path, dest_dir)
            .args(["install", "--frozen-lockfile"])
            .env("PATH", &augmented_path)
            .log_file(log_path.with_extension("install.log"))
            .timeout(Duration::from_secs(300))
            .run_checked("bun install --frozen-lockfile")
            .await?;
    }

    if let Some(ver) = repin_to {
        write_pins(dest_dir, ver)?;
        let mut commit_args = vec![
            "-c".to_string(),
            "user.name=Local Rehearsal".to_string(),
            "-c".to_string(),
            "user.email=rehearsal@tend.invalid".to_string(),
            "-c".to_string(),
            "commit.gpgsign=false".to_string(),
            "commit".to_string(),
            "--quiet".to_string(),
            "-m".to_string(),
            format!("Local rehearsal: pin {ver}"),
            "--".to_string(),
        ];
        commit_args.extend(PIN_PATHS.iter().map(|s| (*s).to_string()));
        CmdSpec::new("git", dest_dir)
            .args(commit_args)
            .log_file(log_path.with_extension("repin.log"))
            .run_checked("git commit local rehearsal pin")
            .await?;
    }

    Ok(())
}

/// Clone the saved Cargo output a profile builds on into `dest_cargo`. A seed that
/// cannot be cloned whole is dropped, so Cargo starts cold instead of on part of one.
fn seed_cargo_profile(
    repo_root: &Path,
    cargo_seed_dir: &Path,
    dest_cargo: &Path,
    profile: CargoSeedProfile,
) -> Result<()> {
    let seed = match profile {
        CargoSeedProfile::MacosRelease => [
            cargo_seed_dir.join("release"),
            repo_root.join(".cache/cargo/release"),
        ]
        .into_iter()
        .find(|dir| dir.is_dir())
        .map(|dir| (dir, dest_cargo.join("release"))),
        CargoSeedProfile::IosSim | CargoSeedProfile::Android => cargo_seed_dir
            .is_dir()
            .then(|| (cargo_seed_dir.to_path_buf(), dest_cargo.to_path_buf())),
    };
    if let Some((from, to)) = seed
        && let Err(err) = clone_path(&from, &to)
    {
        eprintln!("warning: building without the saved Cargo output: {err:#}");
        remove_any(&to).with_context(|| format!("remove partial {}", to.display()))?;
    }
    fs::create_dir_all(dest_cargo).with_context(|| format!("create {}", dest_cargo.display()))
}

/// Free space needed before saving a multi-GiB Cargo seed.
const MIN_FREE_FOR_CARGO_SEED: u64 = 12 * 1024 * 1024 * 1024;

/// Save a build's Cargo output into `~/.cache/tend-cd/cargo-seed/...` so the next
/// rehearsal builds incrementally. The build already succeeded, so a seed that is
/// not saved is reported and nothing fails.
pub fn refresh_cargo_seed(
    built_cargo_dir: &Path,
    cargo_seed_dir: &Path,
    profile: CargoSeedProfile,
) {
    let free = crate::apfs::available_bytes(built_cargo_dir);
    if let Err(err) = save_cargo_seed(built_cargo_dir, cargo_seed_dir, profile, free) {
        eprintln!("warning: did not save Cargo output for the next rehearsal: {err:#}");
    }
}

fn save_cargo_seed(
    built_cargo_dir: &Path,
    cargo_seed_dir: &Path,
    profile: CargoSeedProfile,
    free: Option<u64>,
) -> Result<()> {
    if let Some(free) = free.filter(|free| *free < MIN_FREE_FOR_CARGO_SEED) {
        bail!(
            "{} free, and it needs {}",
            fmt_bytes(free),
            fmt_bytes(MIN_FREE_FOR_CARGO_SEED)
        );
    }
    match profile {
        CargoSeedProfile::MacosRelease => {
            clone_replace(
                &built_cargo_dir.join("release"),
                &cargo_seed_dir.join("release"),
            )?;
            // Earlier versions saved the unrelated `debug/` tree here as well.
            remove_any(&cargo_seed_dir.join("debug"))?;
        }
        CargoSeedProfile::IosSim | CargoSeedProfile::Android => {
            clone_replace(built_cargo_dir, cargo_seed_dir)?;
        }
    }
    Ok(())
}

/// Wait for every parallel run before returning the first error, so each one
/// finishes its own cleanup and none loses files it still uses.
pub async fn join_all_steps(handles: Vec<JoinHandle<Result<StepTiming>>>) -> Result<Vec<StepTiming>> {
    let mut results = Vec::with_capacity(handles.len());
    for handle in handles {
        results.push(handle.await.context("join parallel run").flatten());
    }
    results.into_iter().collect()
}

/// Find the single `<version>+<digest>` folder inside `<checkout>/.cache/tend/build/`.
pub fn find_single_build_dir(checkout: &Path, version: SemVer) -> Result<PathBuf> {
    let build_root = checkout.join(".cache/tend/build");
    let prefix = format!("{version}+");
    let mut matches = Vec::new();
    for entry in fs::read_dir(&build_root)
        .with_context(|| format!("read {}", build_root.display()))?
    {
        let entry = entry?;
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with(&prefix) && entry.path().is_dir() {
            matches.push(entry.path());
        }
    }
    if matches.len() != 1 {
        bail!(
            "expected 1 build folder matching {prefix}* in {}, found {}",
            build_root.display(),
            matches.len()
        );
    }
    matches
        .into_iter()
        .next()
        .context("missing single build dir")
}

/// Download a URL to `dest` via HTTPS-only curl with retries.
pub async fn download_https(url: &str, dest: &Path, log_path: &Path) -> Result<()> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = dest.with_extension(format!("part.{}", std::process::id()));
    let res = CmdSpec::new("curl", dest.parent().unwrap_or_else(|| Path::new("/tmp")))
        .args([
            "--proto",
            "=https",
            "--proto-redir",
            "=https",
            "-fsSL",
            "--retry",
            "3",
            url,
            "-o",
            &tmp.display().to_string(),
        ])
        .log_file(log_path)
        .timeout(Duration::from_secs(180))
        .run_checked(&format!("curl {url}"))
        .await;
    match res {
        Ok(_) => {
            fs::rename(&tmp, dest)?;
            Ok(())
        }
        Err(err) => {
            drop(remove_any(&tmp));
            Err(err)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn write(path: std::path::PathBuf, text: &str) {
        let parent = path.parent().unwrap_or_else(|| panic!("no parent"));
        fs::create_dir_all(parent).unwrap_or_else(|e| panic!("{e}"));
        fs::write(path, text).unwrap_or_else(|e| panic!("{e}"));
    }

    #[test]
    fn a_desktop_seed_carries_release_output_and_drops_debug() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let (built, seed, next) = (
            tmp.path().join("built"),
            tmp.path().join("seed"),
            tmp.path().join("next/.cache/cargo"),
        );
        write(built.join("release/app"), "new");
        write(built.join("debug/tests"), "huge");
        write(seed.join("release/app"), "old");
        write(seed.join("debug/tests"), "huge");

        save_cargo_seed(&built, &seed, CargoSeedProfile::MacosRelease, None)
            .unwrap_or_else(|e| panic!("{e}"));
        seed_cargo_profile(tmp.path(), &seed, &next, CargoSeedProfile::MacosRelease)
            .unwrap_or_else(|e| panic!("{e}"));

        assert_eq!(fs::read_to_string(next.join("release/app")).ok().as_deref(), Some("new"));
        assert!(!next.join("debug").exists());
        assert!(!seed.join("debug").exists());
    }

    #[test]
    fn a_seed_is_kept_as_it_was_when_space_is_short() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let (built, seed) = (tmp.path().join("built"), tmp.path().join("seed"));
        write(built.join("aarch64-apple-ios-sim/app"), "new");
        write(seed.join("aarch64-apple-ios-sim/app"), "old");
        let save = |free| save_cargo_seed(&built, &seed, CargoSeedProfile::IosSim, Some(free));
        let saved = || fs::read_to_string(seed.join("aarch64-apple-ios-sim/app")).ok();

        assert!(save(MIN_FREE_FOR_CARGO_SEED - 1).is_err());
        assert_eq!(saved().as_deref(), Some("old"));
        assert!(save(MIN_FREE_FOR_CARGO_SEED).is_ok());
        assert_eq!(saved().as_deref(), Some("new"));
    }

    #[tokio::test]
    async fn a_failed_run_is_returned_only_after_the_others_finish() {
        let (finish, mut finished) = tokio::sync::oneshot::channel();
        let failing = tokio::spawn(async { anyhow::bail!("iPhone failed") });
        let cleaning = tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
            assert!(finish.send("cleaned").is_ok());
            anyhow::bail!("iPad failed")
        });

        let err = match join_all_steps(vec![failing, cleaning]).await {
            Ok(_) => panic!("both runs failed"),
            Err(err) => err.to_string(),
        };

        assert_eq!(err, "iPhone failed");
        assert_eq!(finished.try_recv(), Ok("cleaned"));
    }
}
