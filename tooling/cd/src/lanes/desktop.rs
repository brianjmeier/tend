//! macOS desktop rehearsal lane:
//! - Parallel baseline (`old`) & candidate (`new`) preparation with CAS + APFS clonefile
//! - Native Rust `probe_desktop` (`old -> new`) + loopback SSH `linked-upgrade.ts`
//! - Overlapped APFS-cloned forward candidate (`next`) build + (`new -> next`) desktop & SSH probes

use std::fs;
use std::path::Path;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use flate2::Compression;

use crate::apfs::{ScratchDir, clone_path};
use crate::archive::{create_tar_gz_with_sha256, extract_tar_gz, verify_minisign_file};
use crate::cas::{Cas, hash_inputs};
use crate::exec::{CmdSpec, fmt_duration};
use crate::lanes::{
    CargoSeedProfile, LaneResult, LaneStatus, StepTiming, download_https, find_single_build_dir,
    prepare_isolated_checkout, refresh_cargo_seed,
};
use crate::plan::{RehearsalPlan, SemVer, resolve_updater_pubkey};
use crate::probe_desktop::{DesktopProbeArgs, run_desktop_probe};
use crate::toolchain::Environment;

const DESKTOP_HASH_PATHS: &[&str] = &[
    "apps/app",
    "apps/channel",
    "apps/daemon",
    "apps/pack",
    "apps/relay",
    "packages",
    "native/shell",
    "native/computer",
    "roles",
    "toolkits",
    "tests/own",
    "tooling/release/requests.ts",
    "tooling/release/requests-beside.ts",
    "tooling/release/requests-before.ts",
    "bun.lock",
    "package.json",
    "tsconfig.json",
];

#[derive(Debug, Clone)]
pub struct DesktopLaneOptions {
    pub skip_forward: bool,
    pub skip_linked: bool,
    pub keep_scratch: bool,
    pub quiet: bool,
}

pub async fn run(
    env: &Environment,
    cas: &Cas,
    plan: &RehearsalPlan,
    run_dir: &Path,
    opts: DesktopLaneOptions,
) -> LaneResult {
    let started = Instant::now();
    let log_dir = run_dir.join("desktop");
    drop(fs::create_dir_all(&log_dir));

    match run_inner(env, cas, plan, &log_dir, &opts).await {
        Ok((summary, steps)) => LaneResult {
            lane: "desktop-macos".to_string(),
            status: LaneStatus::Passed,
            duration_ms: started.elapsed().as_millis() as u64,
            summary,
            steps,
            log_dir,
        },
        Err(err) => LaneResult {
            lane: "desktop-macos".to_string(),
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
    opts: &DesktopLaneOptions,
) -> Result<(String, Vec<StepTiming>)> {
    if !cfg!(target_os = "macos") {
        bail!("desktop-macos lane requires macOS");
    }
    let bun = env.require_bun()?;
    let cargo = env.require_cargo()?;
    let rustc_ver = env
        .rustc
        .as_ref()
        .and_then(|r| r.version.as_deref())
        .unwrap_or("unknown");
    let bun_ver = bun.version.as_deref().unwrap_or("unknown");

    let work_root = env.cache_dir.join("work");
    let scratch = ScratchDir::new_in(&work_root, "desktop-", opts.keep_scratch)?;
    let old_dir = scratch.path().join("old");
    let new_dir = scratch.path().join("new");
    let next_dir = scratch.path().join("next");
    let cargo_seed = env.cache_dir.join("cargo-seed/macos-arm64");

    let mut steps = Vec::new();

    // Pre-compute CAS digests for candidate (`new`) and forward (`next`) in parallel via rayon+blake3.
    let hash_started = Instant::now();
    let new_cas_key = hash_inputs(
        &env.repo_root,
        DESKTOP_HASH_PATHS,
        &[
            ("target", "macos-arm64"),
            ("head", &plan.head_sha),
            ("version", &plan.candidate_version.to_string()),
            ("bun", bun_ver),
            ("rustc", rustc_ver),
        ],
    )?;
    let next_cas_key = hash_inputs(
        &env.repo_root,
        DESKTOP_HASH_PATHS,
        &[
            ("target", "macos-arm64"),
            ("head", &plan.head_sha),
            ("version", &plan.next_version.to_string()),
            ("bun", bun_ver),
            ("rustc", rustc_ver),
        ],
    )?;
    let old_cas_key = format!(
        "v{}-{}-pub{}-{}",
        plan.current,
        &plan.baseline_sha[..12.min(plan.baseline_sha.len())],
        if plan.published { "1" } else { "0" },
        &blake3::hash(format!("{bun_ver}:{rustc_ver}").as_bytes()).to_hex()[..12]
    );
    steps.push(StepTiming {
        name: "hash-inputs".into(),
        duration_ms: hash_started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some(format!("new={}", &new_cas_key[..10])),
    });

    if !opts.quiet {
        println!(
            "[desktop] preparing baseline {} and candidate {} (old_cas={}, new_cas={})...",
            plan.current,
            plan.candidate_version,
            if cas.has("desktop-old-macos", &old_cas_key) { "HIT" } else { "MISS" },
            if cas.has("desktop-new-macos", &new_cas_key) { "HIT" } else { "MISS" },
        );
    }

    // 1. Prepare `old` (baseline), `new` (candidate), and (if CAS-cached) `next` concurrently!
    let next_already_cached = !opts.skip_forward && cas.has("desktop-new-macos", &next_cas_key);
    let (old_step, new_step, cached_next_step) = tokio::join!(
        prepare_baseline(
            env,
            cas,
            plan,
            &old_cas_key,
            &old_dir,
            &cargo_seed,
            log_dir,
            opts.keep_scratch,
            cargo,
        ),
        prepare_candidate(
            env,
            cas,
            &plan.head_sha,
            plan.candidate_version,
            plan.repin,
            &new_cas_key,
            &new_dir,
            &cargo_seed,
            log_dir,
            "new",
            true,
            opts.keep_scratch,
            cargo,
        ),
        async {
            if !next_already_cached {
                return Ok::<Option<StepTiming>, anyhow::Error>(None);
            }
            let step = prepare_candidate(
                env,
                cas,
                &plan.head_sha,
                plan.next_version,
                true,
                &next_cas_key,
                &next_dir,
                &cargo_seed,
                log_dir,
                "next",
                false,
                opts.keep_scratch,
                cargo,
            )
            .await?;
            Ok(Some(step))
        },
    );
    steps.push(old_step?);
    steps.push(new_step?);
    if let Some(s) = cached_next_step? {
        steps.push(s);
    }

    // 2. Run `old -> new` probes concurrently WITH either:
    //    - `new -> next` probes immediately (when `next` was a CAS hit!), OR
    //    - building `next` (when `next` was a CAS miss), then immediately running `new -> next`!
    if !opts.quiet {
        println!(
            "[desktop] probing {} -> {} ({}{})...",
            plan.current,
            plan.candidate_version,
            if opts.skip_linked { "desktop" } else { "desktop + ssh" },
            if opts.skip_forward {
                ""
            } else if next_already_cached {
                " + parallel forward probes"
            } else {
                " + overlapped next build"
            }
        );
    }

    let old_driver = old_dir.join("driver");
    let new_driver = new_dir.join("driver");
    let old_to_new_fut = async {
        let p1 = async {
            let t = Instant::now();
            let report = run_desktop_probe(DesktopProbeArgs {
                old_dir: old_dir.clone(),
                new_dir: new_dir.clone(),
                previous: plan.current,
                version: plan.candidate_version,
                driver: old_driver.clone(),
                keep_scratch: opts.keep_scratch,
                quiet: true,
            })
            .await?;
            Ok::<StepTiming, anyhow::Error>(StepTiming {
                name: format!("probe-desktop {}->{}", plan.current, plan.candidate_version),
                duration_ms: t.elapsed().as_millis() as u64,
                cache_hit: false,
                detail: Some(format!("{} ({})", report.after_build, report.clone_method)),
            })
        };
        let ssh1 = async {
            if opts.skip_linked {
                return Ok::<Option<StepTiming>, anyhow::Error>(None);
            }
            let step = run_linked_ssh_probe(
                env,
                &old_dir,
                &new_dir,
                &log_dir.join("linked-old-to-new.log"),
                &format!("probe-ssh {}->{}", plan.current, plan.candidate_version),
            )
            .await?;
            Ok(Some(step))
        };
        let (p1, ssh1) = tokio::join!(p1, ssh1);
        Ok::<_, anyhow::Error>((p1?, ssh1?))
    };

    let forward_pipeline_fut = async {
        if opts.skip_forward {
            return Ok::<Vec<StepTiming>, anyhow::Error>(Vec::new());
        }
        let mut fwd_steps = Vec::new();
        if !next_already_cached {
            let built = prepare_candidate(
                env,
                cas,
                &plan.head_sha,
                plan.next_version,
                true,
                &next_cas_key,
                &next_dir,
                &cargo_seed,
                log_dir,
                "next",
                false,
                opts.keep_scratch,
                cargo,
            )
            .await?;
            fwd_steps.push(built);
            if !opts.quiet {
                println!(
                    "[desktop] probing forward {} -> {}...",
                    plan.candidate_version, plan.next_version
                );
            }
        }
        let p2 = async {
            let t = Instant::now();
            let report = run_desktop_probe(DesktopProbeArgs {
                old_dir: new_dir.clone(),
                new_dir: next_dir.clone(),
                previous: plan.candidate_version,
                version: plan.next_version,
                driver: new_driver.clone(),
                keep_scratch: opts.keep_scratch,
                quiet: true,
            })
            .await?;
            Ok::<StepTiming, anyhow::Error>(StepTiming {
                name: format!(
                    "probe-desktop {}->{}",
                    plan.candidate_version, plan.next_version
                ),
                duration_ms: t.elapsed().as_millis() as u64,
                cache_hit: false,
                detail: Some(format!("{} ({})", report.after_build, report.clone_method)),
            })
        };
        let ssh2 = async {
            if opts.skip_linked {
                return Ok::<Option<StepTiming>, anyhow::Error>(None);
            }
            let step = run_linked_ssh_probe(
                env,
                &new_dir,
                &next_dir,
                &log_dir.join("linked-new-to-next.log"),
                &format!("probe-ssh {}->{}", plan.candidate_version, plan.next_version),
            )
            .await?;
            Ok(Some(step))
        };
        let (p2_step, ssh2_step) = tokio::join!(p2, ssh2);
        fwd_steps.push(p2_step?);
        if let Some(s) = ssh2_step? {
            fwd_steps.push(s);
        }
        Ok(fwd_steps)
    };

    // Join, not try_join: a dropped build leaves its compiler writing into scratch being deleted.
    let (old_to_new, fwd_steps) = tokio::join!(old_to_new_fut, forward_pipeline_fut);
    let (p1_step, ssh1_step) = old_to_new?;
    steps.push(p1_step);
    if let Some(s) = ssh1_step {
        steps.push(s);
    }
    steps.extend(fwd_steps?);

    let summary = if opts.skip_forward {
        format!(
            "macos-arm64 {} -> {} verified",
            plan.current, plan.candidate_version
        )
    } else {
        format!(
            "macos-arm64 {} -> {} -> {} verified",
            plan.current, plan.candidate_version, plan.next_version
        )
    };
    Ok((summary, steps))
}

#[allow(clippy::too_many_arguments)]
async fn prepare_baseline(
    env: &Environment,
    cas: &Cas,
    plan: &RehearsalPlan,
    cas_key: &str,
    out_dir: &Path,
    cargo_seed: &Path,
    log_dir: &Path,
    keep_scratch: bool,
    cargo: &Path,
) -> Result<StepTiming> {
    let started = Instant::now();
    if let Some(method) = cas.materialize("desktop-old-macos", cas_key, out_dir)? {
        return Ok(StepTiming {
            name: format!("baseline {}", plan.current),
            duration_ms: started.elapsed().as_millis() as u64,
            cache_hit: true,
            detail: Some(format!("CAS hit ({method:?})")),
        });
    }

    let bun = env.require_bun()?;
    let augmented_path = env.augmented_path();
    fs::create_dir_all(out_dir)?;

    let checkout = ScratchDir::new_in(&env.cache_dir.join("work"), "base-src-", keep_scratch)?;
    prepare_isolated_checkout(
        env,
        &plan.baseline_sha,
        checkout.path(),
        None,
        cargo_seed,
        CargoSeedProfile::MacosRelease,
        &log_dir.join("baseline"),
    )
    .await?;

    let pubkey = if plan.published {
        resolve_updater_pubkey(env.gh.as_ref().map(|g| g.path.as_path()))
    } else {
        None
    };

    if plan.published && pubkey.is_some() {
        let pubkey_str = pubkey.as_deref().unwrap_or_default();
        fs::write(out_dir.join("pubkey"), format!("{pubkey_str}\n"))?;

        let base_url = format!(
            "https://github.com/{}/releases/download/v{}/Tend-{}-macos-arm64.app.tar.gz",
            plan.distribution, plan.current, plan.current
        );
        let tarball = out_dir.join("current.tar.gz");
        let sig_file = out_dir.join("current.tar.gz.sig");

        // Download tarball + sig while building baseline page (needed for requests-beside.ts)
        // and compiling baseline upgrade driver in parallel!
        let dl_fut = async {
            download_https(&base_url, &tarball, &log_dir.join("baseline-dl.log")).await?;
            download_https(
                &format!("{base_url}.sig"),
                &sig_file,
                &log_dir.join("baseline-dl-sig.log"),
            )
            .await?;
            let sig_text = fs::read_to_string(&sig_file)?;
            verify_minisign_file(&tarball, &sig_text, pubkey_str)?;
            extract_tar_gz(&tarball, out_dir)?;
            drop(fs::remove_file(&tarball));
            drop(fs::remove_file(&sig_file));

            // Verify embedded feed URL & pubkey in downloaded binary (parity with desktop-package.sh).
            let window_bytes = fs::read(out_dir.join("Tend.app/Contents/MacOS/tend-window"))
                .context("read downloaded tend-window binary")?;
            let expected_feed = format!(
                "https://github.com/{}/releases/latest/download/latest.json",
                plan.distribution
            );
            if !contains_subslice(&window_bytes, expected_feed.as_bytes()) {
                bail!("downloaded baseline tend-window does not contain expected feed URL");
            }
            if !contains_subslice(&window_bytes, pubkey_str.as_bytes()) {
                bail!("downloaded baseline tend-window does not contain expected updater pubkey");
            }
            Ok::<(), anyhow::Error>(())
        };

        let page_and_driver_fut = async {
            // Ensure upgrade.rs exists for 0.0.0 bootstrap baseline.
            let upgrade_example = checkout.path().join("native/shell/examples/upgrade.rs");
            if !upgrade_example.exists() {
                fs::create_dir_all(checkout.path().join("native/shell/examples"))?;
                fs::copy(
                    env.repo_root.join("native/shell/examples/upgrade.rs"),
                    &upgrade_example,
                )?;
            }
            // Build page first (tauri-build checks `.cache/tend/page` exists), then compile driver.
            CmdSpec::new(&bun.path, checkout.path())
                .args(["run", "build:page"])
                .env("PATH", &augmented_path)
                .log_file(log_dir.join("baseline-page.log"))
                .timeout(Duration::from_secs(180))
                .run_checked("baseline build:page")
                .await?;
            CmdSpec::new(cargo, checkout.path())
                .args([
                    "build",
                    "--release",
                    "--locked",
                    "--manifest-path",
                    "native/shell/Cargo.toml",
                    "--example",
                    "upgrade",
                    "--target-dir",
                    ".cache/cargo",
                ])
                .env("PATH", &augmented_path)
                .env("CARGO_PROFILE_RELEASE_LTO", "thin")
                .env("CARGO_PROFILE_RELEASE_CODEGEN_UNITS", "16")
                .log_file(log_dir.join("baseline-driver.log"))
                .timeout(Duration::from_secs(600))
                .run_checked("baseline cargo build --example upgrade")
                .await?;
            Ok::<(), anyhow::Error>(())
        };

        let (downloaded, built) = tokio::join!(dl_fut, page_and_driver_fut);
        downloaded.and(built)?;
        clone_path(
            &checkout.path().join(".cache/cargo/release/examples/upgrade"),
            &out_dir.join("driver"),
        )?;
    } else {
        // Local source build of baseline (when unpublished or offline without pubkey).
        build_desktop_bundle_and_driver(
            env,
            checkout.path(),
            plan.current,
            out_dir,
            cargo,
            log_dir,
            "baseline",
            false,
        )
        .await?;
    }

    CmdSpec::new(&bun.path, &env.repo_root)
        .args([
            "tooling/release/requests-beside.ts",
            &checkout.path().display().to_string(),
            &out_dir.display().to_string(),
        ])
        .env("PATH", &augmented_path)
        .log_file(log_dir.join("baseline-requests.log"))
        .run_checked("baseline requests-beside.ts")
        .await?;

    refresh_cargo_seed(
        &checkout.path().join(".cache/cargo"),
        cargo_seed,
        CargoSeedProfile::MacosRelease,
    );
    drop(cas.store("desktop-old-macos", cas_key, out_dir));

    Ok(StepTiming {
        name: format!("baseline {}", plan.current),
        duration_ms: started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some(if plan.published && pubkey.is_some() {
            "downloaded + minisign verified".into()
        } else {
            "built locally".into()
        }),
    })
}

#[allow(clippy::too_many_arguments)]
async fn prepare_candidate(
    env: &Environment,
    cas: &Cas,
    head_sha: &str,
    version: SemVer,
    repin: bool,
    cas_key: &str,
    out_dir: &Path,
    cargo_seed: &Path,
    log_dir: &Path,
    tag: &str,
    build_driver: bool,
    keep_scratch: bool,
    cargo: &Path,
) -> Result<StepTiming> {
    let started = Instant::now();
    if let Some(method) = cas.materialize("desktop-new-macos", cas_key, out_dir)? {
        return Ok(StepTiming {
            name: format!("build-{tag} {version}"),
            duration_ms: started.elapsed().as_millis() as u64,
            cache_hit: true,
            detail: Some(format!("CAS hit ({method:?})")),
        });
    }

    let bun = env.require_bun()?;
    let augmented_path = env.augmented_path();
    fs::create_dir_all(out_dir)?;

    let checkout = ScratchDir::new_in(
        &env.cache_dir.join("work"),
        &format!("cand-{tag}-"),
        keep_scratch,
    )?;
    prepare_isolated_checkout(
        env,
        head_sha,
        checkout.path(),
        repin.then_some(version),
        cargo_seed,
        CargoSeedProfile::MacosRelease,
        &log_dir.join(tag),
    )
    .await?;

    build_desktop_bundle_and_driver(
        env,
        checkout.path(),
        version,
        out_dir,
        cargo,
        log_dir,
        tag,
        build_driver,
    )
    .await?;

    CmdSpec::new(&bun.path, &env.repo_root)
        .args([
            "tooling/release/requests-beside.ts",
            &checkout.path().display().to_string(),
            &out_dir.display().to_string(),
        ])
        .env("PATH", &augmented_path)
        .log_file(log_dir.join(format!("{tag}-requests.log")))
        .run_checked(&format!("{tag} requests-beside.ts"))
        .await?;

    // Single-pass deterministic tar.gz + SHA-256 directly in Rust!
    let tar_started = Instant::now();
    let archive_summary = create_tar_gz_with_sha256(
        out_dir,
        "Tend.app",
        &out_dir.join("update.tar.gz"),
        Compression::fast(),
    )?;
    fs::write(
        out_dir.join("update.tar.gz.sha256"),
        format!("{}  update.tar.gz\n", archive_summary.sha256),
    )?;

    refresh_cargo_seed(
        &checkout.path().join(".cache/cargo"),
        cargo_seed,
        CargoSeedProfile::MacosRelease,
    );
    drop(cas.store("desktop-new-macos", cas_key, out_dir));

    Ok(StepTiming {
        name: format!("build-{tag} {version}"),
        duration_ms: started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some(format!(
            "packed+tar {} ({})",
            crate::cas::fmt_bytes(archive_summary.bytes),
            fmt_duration(tar_started.elapsed())
        )),
    })
}

#[allow(clippy::too_many_arguments)]
async fn build_desktop_bundle_and_driver(
    env: &Environment,
    checkout: &Path,
    version: SemVer,
    out_dir: &Path,
    cargo: &Path,
    log_dir: &Path,
    tag: &str,
    build_driver: bool,
) -> Result<()> {
    let bun = env.require_bun()?;
    let augmented_path = env.augmented_path();

    // 1. Build page + pack app (apps/pack overlaps cargo build --release with bun compile!).
    CmdSpec::new(&bun.path, checkout)
        .args(["run", "build"])
        .env("PATH", &augmented_path)
        .log_file(log_dir.join(format!("{tag}-build.log")))
        .timeout(Duration::from_secs(600))
        .run_checked(&format!("{tag} bun run build"))
        .await?;

    let built = find_single_build_dir(checkout, version)?;
    let app_src = built.join("Tend.app");
    if !app_src.is_dir() {
        bail!("missing Tend.app in {}", built.display());
    }
    clone_path(&app_src, &out_dir.join("Tend.app"))?;

    // Copy peer artifacts only for 0.0.0 baseline compatibility (modern Tend.app embeds them).
    if tag == "baseline" && version == (SemVer { major: 0, minor: 0, patch: 0 }) {
        for extra in ["manifest.json", "macos-arm64", "macos-arm64.tar.gz", "code"] {
            let p = built.join(extra);
            if p.exists() && !out_dir.join(extra).exists() {
                drop(clone_path(&p, &out_dir.join(extra)));
            }
        }
    }

    if build_driver {
        // Incremental link reusing the exact same `.cache/cargo` populated by `bun run build` (~3-5s!).
        CmdSpec::new(cargo, checkout)
            .args([
                "build",
                "--release",
                "--locked",
                "--manifest-path",
                "native/shell/Cargo.toml",
                "--example",
                "upgrade",
                "--target-dir",
                ".cache/cargo",
            ])
            .env("PATH", &augmented_path)
            .log_file(log_dir.join(format!("{tag}-driver.log")))
            .timeout(Duration::from_secs(600))
            .run_checked(&format!("{tag} cargo build --example upgrade"))
            .await?;
        clone_path(
            &checkout.join(".cache/cargo/release/examples/upgrade"),
            &out_dir.join("driver"),
        )?;
    }

    Ok(())
}

async fn run_linked_ssh_probe(
    env: &Environment,
    old_dir: &Path,
    new_dir: &Path,
    log_path: &Path,
    step_name: &str,
) -> Result<StepTiming> {
    let started = Instant::now();
    let bun = env.require_bun()?;
    let augmented_path = env.augmented_path();
    let old_abs = fs::canonicalize(old_dir)?;
    let new_abs = fs::canonicalize(new_dir)?;

    CmdSpec::new(&bun.path, &env.repo_root)
        .args([
            "tooling/release/linked-upgrade.ts",
            &old_abs.display().to_string(),
            &new_abs.display().to_string(),
            "--transport",
            "ssh",
        ])
        .env("PATH", &augmented_path)
        .log_file(log_path)
        .timeout(Duration::from_secs(300))
        .run_checked(step_name)
        .await?;

    Ok(StepTiming {
        name: step_name.to_string(),
        duration_ms: started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some("loopback SSH passed".into()),
    })
}

fn contains_subslice(haystack: &[u8], needle: &[u8]) -> bool {
    if needle.is_empty() {
        return true;
    }
    haystack.windows(needle.len()).any(|w| w == needle)
}
