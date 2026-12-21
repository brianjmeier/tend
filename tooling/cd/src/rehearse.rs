//! Multi-lane local rehearsal orchestrator (`tend-cd rehearse`).

use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use anyhow::{Result, bail};
use serde::Serialize;

use crate::cas::{CacheLock, Cas};
use crate::exec::{CmdSpec, fmt_duration};
use crate::lanes::android::AndroidLaneOptions;
use crate::lanes::desktop::DesktopLaneOptions;
use crate::lanes::linux::LinuxLaneOptions;
use crate::lanes::ios::IosLaneOptions;
use crate::lanes::{LaneResult, LaneStatus, StepTiming};
use crate::plan::{RehearsalPlan, resolve_plan};
use crate::toolchain::Environment;

#[derive(Debug, Clone)]
pub struct RehearseOptions {
    pub desktop: bool,
    pub linux: bool,
    pub ios: bool,
    pub android: bool,
    pub gates: bool,
    pub baseline: Option<String>,
    pub distribution: Option<String>,
    pub local_baseline: bool,
    pub skip_forward: bool,
    pub skip_linked: bool,
    pub linux_distros: Vec<String>,
    pub linux_targets: Vec<String>,
    pub linux_fixture: Option<PathBuf>,
    pub ios_families: Vec<String>,
    pub no_cache: bool,
    pub keep_scratch: bool,
    pub allow_dirty: bool,
    pub json: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct RehearsalReport {
    pub passed: bool,
    pub total_ms: u64,
    pub run_dir: PathBuf,
    pub plan: RehearsalPlan,
    pub lanes: Vec<LaneResult>,
}

pub async fn run_rehearsal(env: &Environment, opts: RehearseOptions) -> Result<RehearsalReport> {
    let started = Instant::now();
    let plan = resolve_plan(
        &env.repo_root,
        opts.baseline.as_deref(),
        opts.distribution.as_deref(),
        env.gh.as_ref().map(|g| g.path.as_path()),
        opts.local_baseline,
    )?;

    if !plan.dirty_source_files.is_empty() && !opts.allow_dirty {
        bail!(
            "source tree has uncommitted changes ({}) — commit them first (local rehearsals test committed HEAD so results match CI), or pass --allow-dirty to rehearse HEAD anyway",
            plan.dirty_source_files.join(", ")
        );
    }

    let _in_use = CacheLock::for_rehearsal(&env.cache_dir)?;
    let cas = Cas::open(&env.cache_dir, !opts.no_cache)?;
    let run_id = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs());
    let run_dir = env
        .repo_root
        .join(".cache/tend-cd/runs")
        .join(format!("{run_id}-{}", std::process::id()));
    fs::create_dir_all(&run_dir)?;

    if !opts.json {
        println!(
            "tend-cd rehearse · HEAD {} · baseline {} ({}) -> candidate {}{}",
            &plan.head_sha[..12.min(plan.head_sha.len())],
            plan.current,
            if plan.published { "published" } else { "source" },
            plan.candidate_version,
            if plan.repin { " (repin in scratch)" } else { "" },
        );
        println!(
            "  cache: {} · apfs-clonefile: {} · free: {} · logs: {}",
            if opts.no_cache { "disabled" } else { "enabled" },
            env.apfs_clonefile,
            env.cache_free_bytes
                .map(crate::cas::fmt_bytes)
                .unwrap_or_else(|| "?".into()),
            run_dir.display()
        );
        if let Some(free) = env.cache_free_bytes
            && free < 4 * 1024 * 1024 * 1024
        {
            eprintln!(
                "warning: only {} free on cache volume; Rust/mobile builds may fail (to reclaim space, stop this rehearsal and run `bun run cd -- cache prune --all`)",
                crate::cas::fmt_bytes(free)
            );
        }
    }

    let mut handles: Vec<tokio::task::JoinHandle<LaneResult>> = Vec::new();

    if opts.gates {
        let env = env.clone();
        let run_dir = run_dir.clone();
        handles.push(tokio::spawn(async move { run_gates_lane(&env, &run_dir).await }));
    }

    if opts.desktop {
        let env = env.clone();
        let cas = cas.clone();
        let plan = plan.clone();
        let run_dir = run_dir.clone();
        let d_opts = DesktopLaneOptions {
            skip_forward: opts.skip_forward,
            skip_linked: opts.skip_linked,
            keep_scratch: opts.keep_scratch,
            quiet: opts.json,
        };
        handles.push(tokio::spawn(async move {
            crate::lanes::desktop::run(&env, &cas, &plan, &run_dir, d_opts).await
        }));
    }

    if opts.linux {
        let env = env.clone();
        let cas = cas.clone();
        let plan = plan.clone();
        let run_dir = run_dir.clone();
        let l_opts = LinuxLaneOptions {
            targets: opts.linux_targets.clone(),
            distros: opts.linux_distros.clone(),
            fixture_override: opts.linux_fixture.clone(),
            max_parallel_containers: 4,
            keep_scratch: opts.keep_scratch,
            quiet: opts.json,
        };
        handles.push(tokio::spawn(async move {
            crate::lanes::linux::run(&env, &cas, &plan, &run_dir, l_opts).await
        }));
    }

    if opts.ios {
        let env = env.clone();
        let cas = cas.clone();
        let plan = plan.clone();
        let run_dir = run_dir.clone();
        let i_opts = IosLaneOptions {
            families: opts.ios_families.clone(),
            keep_scratch: opts.keep_scratch,
            quiet: opts.json,
        };
        handles.push(tokio::spawn(async move {
            crate::lanes::ios::run(&env, &cas, &plan, &run_dir, i_opts).await
        }));
    }

    if opts.android {
        let env = env.clone();
        let cas = cas.clone();
        let plan = plan.clone();
        let run_dir = run_dir.clone();
        let a_opts = AndroidLaneOptions {
            keep_scratch: opts.keep_scratch,
            quiet: opts.json,
        };
        handles.push(tokio::spawn(async move {
            crate::lanes::android::run(&env, &cas, &plan, &run_dir, a_opts).await
        }));
    }

    let mut lanes = Vec::with_capacity(handles.len());
    for handle in handles {
        lanes.push(handle.await?);
    }

    let passed = lanes.iter().all(|l| l.status != LaneStatus::Failed);
    let report = RehearsalReport {
        passed,
        total_ms: started.elapsed().as_millis() as u64,
        run_dir: run_dir.clone(),
        plan,
        lanes,
    };

    drop(fs::write(
        run_dir.join("summary.json"),
        serde_json::to_vec_pretty(&report)?,
    ));

    if opts.json {
        println!("{}", serde_json::to_string_pretty(&report)?);
    } else {
        print_summary(&report);
    }

    Ok(report)
}

async fn run_gates_lane(env: &Environment, run_dir: &Path) -> LaneResult {
    let started = Instant::now();
    let log_dir = run_dir.join("gates");
    drop(fs::create_dir_all(&log_dir));
    let res = async {
        let bun = env.require_bun()?;
        CmdSpec::new(&bun.path, &env.repo_root)
            .args(["run", "check"])
            .env("PATH", env.augmented_path())
            .log_file(log_dir.join("check.log"))
            .timeout(Duration::from_secs(180))
            .run_checked("bun run check")
            .await
    }
    .await;

    match res {
        Ok(out) => LaneResult {
            lane: "static-gates".into(),
            status: LaneStatus::Passed,
            duration_ms: started.elapsed().as_millis() as u64,
            summary: format!("bun run check passed ({})", fmt_duration(out.elapsed)),
            steps: vec![StepTiming {
                name: "bun run check".into(),
                duration_ms: out.elapsed.as_millis() as u64,
                cache_hit: false,
                detail: None,
            }],
            log_dir,
        },
        Err(err) => LaneResult {
            lane: "static-gates".into(),
            status: LaneStatus::Failed,
            duration_ms: started.elapsed().as_millis() as u64,
            summary: format!("{err:#}"),
            steps: Vec::new(),
            log_dir,
        },
    }
}

fn print_summary(report: &RehearsalReport) {
    println!();
    println!("=== tend-cd rehearsal summary ===");
    for lane in &report.lanes {
        let badge = match lane.status {
            LaneStatus::Passed => "PASS",
            LaneStatus::Failed => "FAIL",
            LaneStatus::Skipped => "SKIP",
        };
        println!(
            "  {badge:<4}  {:<18} {:>8}  {}",
            lane.lane,
            fmt_duration(Duration::from_millis(lane.duration_ms)),
            lane.summary
        );
        for step in &lane.steps {
            let hit = if step.cache_hit { " [CAS HIT]" } else { "" };
            let detail = step
                .detail
                .as_deref()
                .map(|d| format!(" — {d}"))
                .unwrap_or_default();
            println!(
                "        · {:<28} {:>7}{hit}{detail}",
                step.name,
                fmt_duration(Duration::from_millis(step.duration_ms))
            );
        }
    }
    println!(
        "Total: {} · {} · summary {}",
        fmt_duration(Duration::from_millis(report.total_ms)),
        if report.passed { "ALL PASSED" } else { "FAILED" },
        report.run_dir.join("summary.json").display()
    );
}
