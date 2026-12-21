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

use crate::apfs::{clone_path, clone_replace, remove_any};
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

    // Seed `.cache/cargo` via zero-copy APFS clonefile scoped to the lane's profile
    // so Cargo compiles incrementally without copying unrelated 10+ GiB `debug/` test trees.
    let dest_cargo = dest_dir.join(".cache/cargo");
    fs::create_dir_all(&dest_cargo)?;
    seed_cargo_profile(env, cargo_seed_dir, &dest_cargo, seed_profile);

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

fn seed_cargo_profile(
    env: &Environment,
    cargo_seed_dir: &Path,
    dest_cargo: &Path,
    profile: CargoSeedProfile,
) {
    match profile {
        CargoSeedProfile::MacosRelease => {
            let candidates = [
                cargo_seed_dir.join("release"),
                env.repo_root.join(".cache/cargo/release"),
            ];
            if let Some(src) = candidates.into_iter().find(|p| p.is_dir()) {
                drop(clone_path(&src, &dest_cargo.join("release")));
            }
        }
        CargoSeedProfile::IosSim | CargoSeedProfile::Android => {
            if cargo_seed_dir.is_dir() {
                drop(remove_any(dest_cargo));
                drop(clone_path(cargo_seed_dir, dest_cargo));
            }
        }
    }
}

/// Minimum free bytes required on the cache volume before persisting multi-GiB Cargo seeds.
const MIN_FREE_FOR_CARGO_SEED: u64 = 12 * 1024 * 1024 * 1024;

/// Persist a target-scoped Cargo cache back into `~/.cache/tend-cd/cargo-seed/...`
/// using zero-copy APFS clonefile so future rehearsals stay incremental without
/// storing unrelated `debug/` desktop test artifacts or filling tight disks.
pub fn refresh_cargo_seed(
    built_cargo_dir: &Path,
    cargo_seed_dir: &Path,
    profile: CargoSeedProfile,
) {
    let probe_dir = cargo_seed_dir
        .parent()
        .filter(|p| p.exists())
        .unwrap_or(built_cargo_dir);
    if crate::apfs::available_bytes(probe_dir).is_some_and(|free| free < MIN_FREE_FOR_CARGO_SEED) {
        return;
    }
    match profile {
        CargoSeedProfile::MacosRelease => {
            let rel = built_cargo_dir.join("release");
            if rel.is_dir() {
                drop(fs::create_dir_all(cargo_seed_dir));
                drop(clone_replace(&rel, &cargo_seed_dir.join("release")));
                // Clean up any legacy `debug/` tree if present from earlier runs.
                drop(remove_any(&cargo_seed_dir.join("debug")));
            }
        }
        CargoSeedProfile::IosSim | CargoSeedProfile::Android => {
            if built_cargo_dir.is_dir() {
                drop(clone_replace(built_cargo_dir, cargo_seed_dir));
            }
        }
    }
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
