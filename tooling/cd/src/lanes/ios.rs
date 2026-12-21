//! Parallel iOS Simulator upgrade rehearsal lane (iPhone + iPad concurrently on Apple Silicon).
//!
//! Caches:
//! - Prebuilt `ios-ui-runner` (`mobile-ios` + `PairingTests-Runner.app` + `.xctestrun`) via CAS
//! - `old` and `new` `arm64-sim` `Tend.app` simulator bundles via CAS + APFS `clonefile(2)`
//!
//! Runs `iPhone` and `iPad` in-place upgrade rehearsals concurrently via `mobile-upgrade.sh ios`.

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

const IOS_UI_HASH_PATHS: &[&str] = &[
    "tooling/release/mobile-ios.swift",
    "tooling/release/xcode.sh",
    "tooling/release/pairing",
];

const IOS_APP_HASH_PATHS: &[&str] = &[
    "apps/app",
    "apps/phone",
    "packages",
    "native/shell",
    "tooling/release/ios-upgrade.sh",
    "tooling/release/ios-simulator.sh",
    "bun.lock",
    "package.json",
    "tsconfig.json",
];

#[derive(Debug, Clone)]
pub struct IosLaneOptions {
    /// Families to test: `["iPhone", "iPad"]`, `["iPhone"]`, or `["iPad"]`.
    pub families: Vec<String>,
    pub keep_scratch: bool,
    pub quiet: bool,
}

pub async fn run(
    env: &Environment,
    cas: &Cas,
    plan: &RehearsalPlan,
    run_dir: &Path,
    opts: IosLaneOptions,
) -> LaneResult {
    let started = Instant::now();
    let log_dir = run_dir.join("ios");
    drop(fs::create_dir_all(&log_dir));

    let Some(ios_info) = env.ios.as_ref() else {
        return LaneResult {
            lane: "ios-simulator".to_string(),
            status: LaneStatus::Skipped,
            duration_ms: started.elapsed().as_millis() as u64,
            summary: "Xcode / xcrun simctl not available".to_string(),
            steps: Vec::new(),
            log_dir,
        };
    };
    if ios_info.available_iphones == 0 && ios_info.available_ipads == 0 {
        return LaneResult {
            lane: "ios-simulator".to_string(),
            status: LaneStatus::Skipped,
            duration_ms: started.elapsed().as_millis() as u64,
            summary: "no available iOS simulators installed".to_string(),
            steps: Vec::new(),
            log_dir,
        };
    }

    match run_inner(env, cas, plan, &log_dir, &opts).await {
        Ok((summary, steps)) => LaneResult {
            lane: "ios-simulator".to_string(),
            status: LaneStatus::Passed,
            duration_ms: started.elapsed().as_millis() as u64,
            summary,
            steps,
            log_dir,
        },
        Err(err) => LaneResult {
            lane: "ios-simulator".to_string(),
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
    cas: &Cas,
    plan: &RehearsalPlan,
    log_dir: &Path,
    opts: &IosLaneOptions,
) -> Result<(String, Vec<StepTiming>)> {
    let bun = env.require_bun()?;
    let rustc_ver = env
        .rustc
        .as_ref()
        .and_then(|r| r.version.as_deref())
        .unwrap_or("unknown");
    let bun_ver = bun.version.as_deref().unwrap_or("unknown");
    let xcode_ver = CmdSpec::new("xcodebuild", &env.repo_root)
        .arg("-version")
        .run()
        .await
        .map(|r| r.stdout.replace('\n', " "))
        .unwrap_or_default();

    let scratch = ScratchDir::new_in(&env.cache_dir.join("work"), "ios-", opts.keep_scratch)?;
    let ui_cache_dir = scratch.path().join("ui-runner");
    let old_app_dir = scratch.path().join("old");
    let new_app_dir = scratch.path().join("new");
    let base_src = scratch.path().join("base-src");
    let cargo_seed = env.cache_dir.join("cargo-seed/ios-sim");

    let ui_key = hash_inputs(
        &env.repo_root,
        IOS_UI_HASH_PATHS,
        &[("xcode", &xcode_ver)],
    )?;
    let old_key = format!(
        "v{}-{}-{}",
        plan.current,
        &plan.baseline_sha[..12.min(plan.baseline_sha.len())],
        &blake3::hash(format!("{bun_ver}:{rustc_ver}:{xcode_ver}").as_bytes()).to_hex()[..12]
    );
    let new_key = hash_inputs(
        &env.repo_root,
        IOS_APP_HASH_PATHS,
        &[
            ("head", &plan.head_sha),
            ("version", &plan.candidate_version.to_string()),
            ("build", &plan.build_number.to_string()),
            ("bun", bun_ver),
            ("rustc", rustc_ver),
            ("xcode", &xcode_ver),
        ],
    )?;

    if !opts.quiet {
        println!(
            "[ios] preparing ui-runner ({}), old {} ({}), new {} ({})...",
            if cas.has("ios-ui-runner", &ui_key) { "HIT" } else { "MISS" },
            plan.current,
            if cas.has("ios-sim-app", &old_key) { "HIT" } else { "MISS" },
            plan.candidate_version,
            if cas.has("ios-sim-app", &new_key) { "HIT" } else { "MISS" },
        );
    }

    // Build UI runner and candidate (`new`) simulator app concurrently first so `new`
    // warms `cargo-seed/ios-sim` (and drops its scratch tree) before `old` clones it.
    let ui_fut = prepare_ui_runner(env, cas, &ui_key, &ui_cache_dir, log_dir);
    let new_fut = prepare_sim_app(
        env,
        cas,
        &plan.head_sha,
        plan.candidate_version,
        plan.build_number,
        plan.repin,
        &new_key,
        &new_app_dir,
        &cargo_seed,
        log_dir,
        "new",
        opts.keep_scratch,
    );

    let (ui_step, new_step) = tokio::try_join!(ui_fut, new_fut)?;
    prepare_isolated_checkout(
        env,
        &plan.baseline_sha,
        &base_src,
        None,
        &cargo_seed,
        CargoSeedProfile::IosSim,
        &log_dir.join("base"),
    )
    .await?;
    let old_step = prepare_sim_app_from_existing_checkout(
        env,
        cas,
        &base_src,
        plan.current,
        plan.old_number,
        &old_key,
        &old_app_dir,
        &cargo_seed,
        log_dir,
        "old",
    )
    .await?;
    // Reclaim baseline build intermediates before booting parallel simulators (keep tooling/release for mobile-peer.ts).
    drop(crate::apfs::remove_any(&base_src.join(".cache/cargo")));
    drop(crate::apfs::remove_any(&base_src.join("native/shell/gen")));

    let mut steps = vec![ui_step, old_step, new_step];

    let old_app = fs::canonicalize(old_app_dir.join("Tend.app"))?;
    let new_app = fs::canonicalize(new_app_dir.join("Tend.app"))?;
    let base_abs = fs::canonicalize(&base_src)?;
    let ui_abs = fs::canonicalize(&ui_cache_dir)?;

    if !opts.quiet {
        println!(
            "[ios] running {} in parallel on local simulators...",
            opts.families.join(" + ")
        );
    }

    // Run iPhone and iPad in parallel on our 16-core Apple Silicon Mac!
    let mut handles = Vec::new();
    for family in &opts.families {
        let env = env.clone();
        let family = family.clone();
        let old_app = old_app.clone();
        let new_app = new_app.clone();
        let base_abs = base_abs.clone();
        let ui_abs = ui_abs.clone();
        let current = plan.current.to_string();
        let version = plan.candidate_version.to_string();
        let old_num = plan.old_number.to_string();
        let new_num = plan.build_number.to_string();
        let log_dir = log_dir.to_path_buf();
        let tmp_dir = scratch.path().join(format!("runner-temp-{family}"));
        fs::create_dir_all(&tmp_dir)?;

        handles.push(tokio::spawn(async move {
            let t = Instant::now();
            let augmented_path = env.augmented_path();
            CmdSpec::new("bash", &env.repo_root)
                .args([
                    "tooling/release/mobile-upgrade.sh",
                    "ios",
                    &old_app.display().to_string(),
                    &new_app.display().to_string(),
                    &current,
                    &version,
                ])
                .env("PATH", &augmented_path)
                .env("BASE_DIR", base_abs.display().to_string())
                .env("OLD_NUMBER", old_num)
                .env("BUILD_NUMBER", new_num)
                .env("TEND_IOS_FAMILY", &family)
                .env("TEND_IOS_UI_CACHE", ui_abs.display().to_string())
                .env("RUNNER_TEMP", tmp_dir.display().to_string())
                .log_file(log_dir.join(format!("upgrade-{family}.log")))
                .timeout(Duration::from_secs(600))
                .run_checked(&format!("iOS {family} in-place upgrade"))
                .await?;
            Ok::<StepTiming, anyhow::Error>(StepTiming {
                name: format!("ios-{family} {current}->{version}"),
                duration_ms: t.elapsed().as_millis() as u64,
                cache_hit: false,
                detail: Some("paired + upgraded in place".into()),
            })
        }));
    }

    // Await ALL parallel simulator runs before returning any error so each
    // `mobile-upgrade.sh` EXIT trap finishes deleting its disposable simulator.
    let mut first_err: Option<anyhow::Error> = None;
    for handle in handles {
        match handle.await {
            Ok(Ok(step)) => steps.push(step),
            Ok(Err(err)) => {
                if first_err.is_none() {
                    first_err = Some(err);
                }
            }
            Err(join_err) => {
                if first_err.is_none() {
                    first_err = Some(join_err.into());
                }
            }
        }
    }
    if let Some(err) = first_err {
        return Err(err);
    }

    Ok((
        format!(
            "iOS {} {} -> {} passed",
            opts.families.join(" + "),
            plan.current,
            plan.candidate_version
        ),
        steps,
    ))
}

async fn prepare_ui_runner(
    env: &Environment,
    cas: &Cas,
    cas_key: &str,
    out_dir: &Path,
    log_dir: &Path,
) -> Result<StepTiming> {
    let started = Instant::now();
    if let Some(method) = cas.materialize("ios-ui-runner", cas_key, out_dir)? {
        return Ok(StepTiming {
            name: "ios-ui-runner".into(),
            duration_ms: started.elapsed().as_millis() as u64,
            cache_hit: true,
            detail: Some(format!("CAS hit ({method:?})")),
        });
    }
    fs::create_dir_all(out_dir)?;
    let runner_tmp = ScratchDir::new_in(&env.cache_dir.join("work"), "ios-ui-tmp-", false)?;
    CmdSpec::new("bash", &env.repo_root)
        .args(["tooling/release/ios-upgrade.sh", "ui-runner"])
        .env("PATH", env.augmented_path())
        .env("RUNNER_TEMP", runner_tmp.path().display().to_string())
        .env("TEND_IOS_UI_CACHE", out_dir.display().to_string())
        .log_file(log_dir.join("build-ui-runner.log"))
        .timeout(Duration::from_secs(300))
        .run_checked("ios-upgrade.sh ui-runner")
        .await?;
    drop(cas.store("ios-ui-runner", cas_key, out_dir));
    Ok(StepTiming {
        name: "ios-ui-runner".into(),
        duration_ms: started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some("built + cached".into()),
    })
}

#[allow(clippy::too_many_arguments)]
async fn prepare_sim_app(
    env: &Environment,
    cas: &Cas,
    commit_sha: &str,
    version: SemVer,
    build_number: u64,
    repin: bool,
    cas_key: &str,
    out_dir: &Path,
    cargo_seed: &Path,
    log_dir: &Path,
    tag: &str,
    keep_scratch: bool,
) -> Result<StepTiming> {
    let started = Instant::now();
    if let Some(method) = cas.materialize("ios-sim-app", cas_key, out_dir)? {
        return Ok(StepTiming {
            name: format!("ios-sim-{tag} {version}"),
            duration_ms: started.elapsed().as_millis() as u64,
            cache_hit: true,
            detail: Some(format!("CAS hit ({method:?})")),
        });
    }
    let checkout = ScratchDir::new_in(
        &env.cache_dir.join("work"),
        &format!("ios-{tag}-src-"),
        keep_scratch,
    )?;
    prepare_isolated_checkout(
        env,
        commit_sha,
        checkout.path(),
        repin.then_some(version),
        cargo_seed,
        CargoSeedProfile::IosSim,
        &log_dir.join(tag),
    )
    .await?;
    prepare_sim_app_from_existing_checkout(
        env,
        cas,
        checkout.path(),
        version,
        build_number,
        cas_key,
        out_dir,
        cargo_seed,
        log_dir,
        tag,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn prepare_sim_app_from_existing_checkout(
    env: &Environment,
    cas: &Cas,
    checkout: &Path,
    version: SemVer,
    build_number: u64,
    cas_key: &str,
    out_dir: &Path,
    cargo_seed: &Path,
    log_dir: &Path,
    tag: &str,
) -> Result<StepTiming> {
    let started = Instant::now();
    if let Some(method) = cas.materialize("ios-sim-app", cas_key, out_dir)? {
        return Ok(StepTiming {
            name: format!("ios-sim-{tag} {version}"),
            duration_ms: started.elapsed().as_millis() as u64,
            cache_hit: true,
            detail: Some(format!("CAS hit ({method:?})")),
        });
    }
    let bun = env.require_bun()?;
    let augmented_path = env.augmented_path();
    fs::create_dir_all(out_dir)?;

    // Patch tauri.ios.conf.json with exact version + bundleVersion (parity with ios-upgrade.sh).
    let ios_conf = checkout.join("native/shell/tauri.ios.conf.json");
    let raw = fs::read_to_string(&ios_conf)?;
    let mut parsed: serde_json::Value = serde_json::from_str(&raw)?;
    if let Some(obj) = parsed.as_object_mut() {
        obj.insert("version".into(), serde_json::Value::String(version.to_string()));
    }
    if let Some(ios) = parsed.pointer_mut("/bundle/iOS").and_then(|v| v.as_object_mut()) {
        ios.insert(
            "bundleVersion".into(),
            serde_json::Value::String(build_number.to_string()),
        );
    }
    fs::write(&ios_conf, serde_json::to_vec_pretty(&parsed)?)?;

    let build_res = CmdSpec::new(&bun.path, checkout)
        .args(["run", "build:phone-sim"])
        .env("PATH", &augmented_path)
        .log_file(log_dir.join(format!("build-sim-{tag}.log")))
        .timeout(Duration::from_secs(900))
        .run()
        .await?;
    if build_res.status_code != 0 {
        if build_res.stderr.contains("is not installed")
            || build_res.stdout.contains("is not installed")
        {
            CmdSpec::new("bash", checkout)
                .args([
                    &env.repo_root
                        .join("tooling/release/ios-simulator.sh")
                        .display()
                        .to_string(),
                    &version.to_string(),
                    &build_number.to_string(),
                ])
                .env("PATH", &augmented_path)
                .log_file(log_dir.join(format!("build-sim-{tag}-fallback.log")))
                .timeout(Duration::from_secs(900))
                .run_checked(&format!("ios-simulator.sh {tag}"))
                .await?;
        } else {
            bail!(
                "ios-sim-{tag} build:phone-sim failed (code {}):\n{}",
                build_res.status_code,
                crate::exec::tail_lines(&build_res.stderr, 20)
            );
        }
    }

    let built_app = checkout.join("native/shell/gen/apple/build/arm64-sim/Tend.app");
    if !built_app.is_dir() {
        bail!("missing built simulator app at {}", built_app.display());
    }
    clone_path(&built_app, &out_dir.join("Tend.app"))?;
    refresh_cargo_seed(
        &checkout.join(".cache/cargo"),
        cargo_seed,
        CargoSeedProfile::IosSim,
    );
    drop(cas.store("ios-sim-app", cas_key, out_dir));

    Ok(StepTiming {
        name: format!("ios-sim-{tag} {version}"),
        duration_ms: started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some(format!("arm64-sim build {build_number}")),
    })
}
