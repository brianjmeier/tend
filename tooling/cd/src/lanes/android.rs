//! Local Android APK build (CAS-cached) + Apple Silicon HVF emulator upgrade rehearsal lane.

use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use anyhow::{Result, bail};

use crate::apfs::{ScratchDir, clone_path};
use crate::cas::{Cas, hash_inputs};
use crate::exec::CmdSpec;
use crate::lanes::{
    CargoSeedProfile, LaneResult, LaneStatus, StepTiming, prepare_isolated_checkout,
    refresh_cargo_seed,
};
use crate::plan::{RehearsalPlan, SemVer};
use crate::toolchain::Environment;

const ANDROID_HASH_PATHS: &[&str] = &[
    "apps/app",
    "apps/phone",
    "packages",
    "native/shell",
    "tooling/release/build-apk.sh",
    "tooling/release/maven-mirror.gradle",
    "bun.lock",
    "package.json",
    "tsconfig.json",
];

#[derive(Debug, Clone)]
pub struct AndroidLaneOptions {
    pub keep_scratch: bool,
    pub quiet: bool,
}

pub async fn run(
    env: &Environment,
    cas: &Cas,
    plan: &RehearsalPlan,
    run_dir: &Path,
    opts: AndroidLaneOptions,
) -> LaneResult {
    let started = Instant::now();
    let log_dir = run_dir.join("android");
    drop(fs::create_dir_all(&log_dir));

    let Some(android) = env.android.as_ref() else {
        return LaneResult {
            lane: "android-emulator".to_string(),
            status: LaneStatus::Skipped,
            duration_ms: started.elapsed().as_millis() as u64,
            summary: "Android SDK not found locally".to_string(),
            steps: Vec::new(),
            log_dir,
        };
    };
    if android.build_tools.is_none() || android.emulator.is_none() || !android.system_image_arm64 {
        return LaneResult {
            lane: "android-emulator".to_string(),
            status: LaneStatus::Skipped,
            duration_ms: started.elapsed().as_millis() as u64,
            summary: format!(
                "Android SDK at {} missing build-tools;35.0.0, emulator, or android-35 arm64-v8a image",
                android.sdk_root.display()
            ),
            steps: Vec::new(),
            log_dir,
        };
    }

    match run_inner(env, &android.sdk_root, cas, plan, &log_dir, &opts).await {
        Ok((summary, steps)) => LaneResult {
            lane: "android-emulator".to_string(),
            status: LaneStatus::Passed,
            duration_ms: started.elapsed().as_millis() as u64,
            summary,
            steps,
            log_dir,
        },
        Err(err) => LaneResult {
            lane: "android-emulator".to_string(),
            status: LaneStatus::Failed,
            duration_ms: started.elapsed().as_millis() as u64,
            summary: format!("{err:#}"),
            steps: Vec::new(),
            log_dir,
        },
    }
}

async fn run_inner(
    env: &Environment,
    android_home: &Path,
    cas: &Cas,
    plan: &RehearsalPlan,
    log_dir: &Path,
    opts: &AndroidLaneOptions,
) -> Result<(String, Vec<StepTiming>)> {
    let bun = env.require_bun()?;
    let rustc_ver = env
        .rustc
        .as_ref()
        .and_then(|r| r.version.as_deref())
        .unwrap_or("unknown");
    let bun_ver = bun.version.as_deref().unwrap_or("unknown");

    // Ensure all 4 Android Rust targets required for Tauri universal APKs are installed.
    ensure_android_rust_targets(env, log_dir).await?;

    let scratch = ScratchDir::new_in(&env.cache_dir.join("work"), "android-", opts.keep_scratch)?;
    let base_src = scratch.path().join("base-src");
    let old_apk = scratch.path().join("old.apk");
    let new_apk = scratch.path().join("new.apk");
    let cargo_seed = env.cache_dir.join("cargo-seed/android");

    let old_key = format!(
        "v{}-{}-{}",
        plan.current,
        &plan.baseline_sha[..12.min(plan.baseline_sha.len())],
        &blake3::hash(format!("{bun_ver}:{rustc_ver}").as_bytes()).to_hex()[..12]
    );
    let new_key = hash_inputs(
        &env.repo_root,
        ANDROID_HASH_PATHS,
        &[
            ("head", &plan.head_sha),
            ("version", &plan.candidate_version.to_string()),
            ("build", &plan.build_number.to_string()),
            ("bun", bun_ver),
            ("rustc", rustc_ver),
        ],
    )?;

    if !opts.quiet {
        println!(
            "[android] preparing old APK {} ({}) and new APK {} ({})...",
            plan.current,
            if cas.has("android-apk", &old_key) { "HIT" } else { "MISS" },
            plan.candidate_version,
            if cas.has("android-apk", &new_key) { "HIT" } else { "MISS" },
        );
    }

    // Build `new` APK first so it warms `cargo-seed/android` (and frees its scratch tree)
    // before `old` clones the warm seed for an incremental build.
    let new_step = prepare_apk_fresh_checkout(
        env,
        android_home,
        cas,
        &plan.head_sha,
        plan.candidate_version,
        plan.build_number,
        plan.repin,
        &new_key,
        &new_apk,
        &cargo_seed,
        log_dir,
        "new",
        opts.keep_scratch,
    )
    .await?;
    let base_log = log_dir.join("base");
    prepare_isolated_checkout(
        env,
        &plan.baseline_sha,
        &base_src,
        None,
        &cargo_seed,
        CargoSeedProfile::Android,
        &base_log,
    )
    .await?;
    let old_step = prepare_apk_from_checkout(
        env,
        android_home,
        cas,
        &base_src,
        plan.current,
        plan.old_number,
        &old_key,
        &old_apk,
        &cargo_seed,
        log_dir,
        "old",
    )
    .await?;
    // Reclaim baseline build intermediates before launching the Android emulator (keep tooling/release for mobile-peer.ts).
    if !opts.keep_scratch {
        drop(crate::apfs::remove_any(&base_src.join(".cache/cargo")));
        drop(crate::apfs::remove_any(&base_src.join("native/shell/gen")));
    }

    let mut steps = vec![old_step, new_step];

    if !opts.quiet {
        println!(
            "[android] running HVF API 35 emulator upgrade {} -> {}...",
            plan.current, plan.candidate_version
        );
    }

    let emu_started = Instant::now();
    let runner_temp = scratch.path().join("runner-temp");
    fs::create_dir_all(&runner_temp)?;
    let base_abs = fs::canonicalize(&base_src)?;
    let old_abs = fs::canonicalize(&old_apk)?;
    let new_abs = fs::canonicalize(&new_apk)?;

    CmdSpec::new("bash", &env.repo_root)
        .args([
            "tooling/release/android-upgrade.sh",
            "rehearse-apks",
            &old_abs.display().to_string(),
            &new_abs.display().to_string(),
        ])
        .env("PATH", env.augmented_path())
        .env("ANDROID_HOME", android_home.display().to_string())
        .env("BASE_DIR", base_abs.display().to_string())
        .env("CURRENT", plan.current.to_string())
        .env("VERSION", plan.candidate_version.to_string())
        .env("OLD_NUMBER", plan.old_number.to_string())
        .env("BUILD_NUMBER", plan.build_number.to_string())
        .env("RUNNER_TEMP", runner_temp.display().to_string())
        .log_file(log_dir.join("emulator-upgrade.log"))
        .timeout(Duration::from_secs(900))
        .run_checked("android-upgrade.sh rehearse-apks")
        .await?;

    steps.push(StepTiming {
        name: format!("android-emu {}->{}", plan.current, plan.candidate_version),
        duration_ms: emu_started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some("paired + upgraded in place".into()),
    });

    Ok((
        format!(
            "Android {} ({}) -> {} ({}) passed",
            plan.current, plan.old_number, plan.candidate_version, plan.build_number
        ),
        steps,
    ))
}

#[allow(clippy::too_many_arguments)]
async fn prepare_apk_fresh_checkout(
    env: &Environment,
    android_home: &Path,
    cas: &Cas,
    commit_sha: &str,
    version: SemVer,
    build_number: u64,
    repin: bool,
    cas_key: &str,
    out_apk: &Path,
    cargo_seed: &Path,
    log_dir: &Path,
    tag: &str,
    keep_scratch: bool,
) -> Result<StepTiming> {
    let started = Instant::now();
    if let Some(method) = cas.materialize("android-apk", cas_key, out_apk)? {
        return Ok(StepTiming {
            name: format!("android-apk-{tag} {version}"),
            duration_ms: started.elapsed().as_millis() as u64,
            cache_hit: true,
            detail: Some(format!("CAS hit ({method:?})")),
        });
    }
    let checkout = ScratchDir::new_in(
        &env.cache_dir.join("work"),
        &format!("android-{tag}-src-"),
        keep_scratch,
    )?;
    prepare_isolated_checkout(
        env,
        commit_sha,
        checkout.path(),
        repin.then_some(version),
        cargo_seed,
        CargoSeedProfile::Android,
        &log_dir.join(tag),
    )
    .await?;
    prepare_apk_from_checkout(
        env,
        android_home,
        cas,
        checkout.path(),
        version,
        build_number,
        cas_key,
        out_apk,
        cargo_seed,
        log_dir,
        tag,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn prepare_apk_from_checkout(
    env: &Environment,
    android_home: &Path,
    cas: &Cas,
    checkout: &Path,
    version: SemVer,
    build_number: u64,
    cas_key: &str,
    out_apk: &Path,
    cargo_seed: &Path,
    log_dir: &Path,
    tag: &str,
) -> Result<StepTiming> {
    let started = Instant::now();
    if let Some(method) = cas.materialize("android-apk", cas_key, out_apk)? {
        return Ok(StepTiming {
            name: format!("android-apk-{tag} {version}"),
            duration_ms: started.elapsed().as_millis() as u64,
            cache_hit: true,
            detail: Some(format!("CAS hit ({method:?})")),
        });
    }
    let bun = env.require_bun()?;
    let augmented_path = env.augmented_path();
    let builder = env.repo_root.join("tooling/release/build-apk.sh");

    CmdSpec::new(&bun.path, checkout)
        .args(["run", "build:page"])
        .env("PATH", &augmented_path)
        .log_file(log_dir.join(format!("page-{tag}.log")))
        .timeout(Duration::from_secs(180))
        .run_checked(&format!("android-{tag} build:page"))
        .await?;

    CmdSpec::new("bash", checkout)
        .args([&builder.display().to_string(), &build_number.to_string()])
        .env("PATH", &augmented_path)
        .env("ANDROID_HOME", android_home.display().to_string())
        .log_file(log_dir.join(format!("apk-{tag}.log")))
        .timeout(Duration::from_secs(900))
        .run_checked(&format!("android-{tag} build-apk.sh"))
        .await?;

    let built = checkout.join(".cache/tend/phone/android/unsigned.apk");
    if !built.is_file() {
        bail!("missing built APK at {}", built.display());
    }
    clone_path(&built, out_apk)?;
    refresh_cargo_seed(
        &checkout.join(".cache/cargo"),
        cargo_seed,
        CargoSeedProfile::Android,
    );
    drop(cas.store("android-apk", cas_key, out_apk));

    Ok(StepTiming {
        name: format!("android-apk-{tag} {version}"),
        duration_ms: started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some(format!("universal APK build {build_number}")),
    })
}

const ANDROID_RUST_TARGETS: &[&str] = &[
    "aarch64-linux-android",
    "armv7-linux-androideabi",
    "i686-linux-android",
    "x86_64-linux-android",
];

async fn ensure_android_rust_targets(env: &Environment, log_dir: &Path) -> Result<()> {
    let listed = CmdSpec::new("rustup", &env.repo_root)
        .args(["target", "list", "--installed"])
        .run()
        .await?;
    if listed.status_code != 0 {
        return Ok(());
    }
    let missing: Vec<&str> = ANDROID_RUST_TARGETS
        .iter()
        .copied()
        .filter(|target| !listed.stdout.lines().any(|line| line.trim() == *target))
        .collect();
    if missing.is_empty() {
        return Ok(());
    }
    let mut args = vec!["target".to_string(), "add".to_string()];
    args.extend(missing.iter().map(|t| (*t).to_string()));
    CmdSpec::new("rustup", &env.repo_root)
        .args(args)
        .log_file(log_dir.join("rustup-android-targets.log"))
        .timeout(Duration::from_secs(300))
        .run_checked("rustup target add android targets")
        .await?;
    Ok(())
}
