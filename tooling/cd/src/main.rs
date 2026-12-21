//! `tend-cd` — Fast local CD rehearsal orchestrator and native Rust upgrade probe runner.

mod apfs;
mod archive;
mod cas;
mod cut;
mod exec;
mod lanes;
mod plan;
mod probe_desktop;
mod rehearse;
mod toolchain;

use std::path::PathBuf;
use std::process::ExitCode;

use anyhow::{Result, bail};
use clap::{Args, Parser, Subcommand};

use crate::cas::{CacheLock, Cas, fmt_bytes, prune_all};
use crate::cut::{CutOptions, run_cut};
use crate::plan::{SemVer, load_runtime_images, resolve_plan};
use crate::probe_desktop::{DesktopProbeArgs, run_desktop_probe};
use crate::rehearse::{RehearseOptions, run_rehearsal};
use crate::toolchain::Environment;

#[derive(Parser)]
#[command(
    name = "tend-cd",
    version,
    about = "Fast local CD rehearsal orchestrator & native upgrade probe runner for Tend (Mode A)"
)]
struct Cli {
    /// Override repository root path (defaults to current git worktree root)
    #[arg(long, global = true)]
    repo: Option<PathBuf>,

    #[command(subcommand)]
    command: Commands,
}

#[derive(Subcommand)]
enum Commands {
    /// Inspect local Mac toolchains, APFS clonefile, Docker/Kiri, Xcode simulators, Android SDK, and CAS cache
    Doctor {
        /// Output machine-readable JSON
        #[arg(long)]
        json: bool,
    },
    /// Run fast local CD rehearsals on this Mac (zero supply-chain trust regression)
    Rehearse(RehearseCliArgs),
    /// Run native Rust upgrade probes directly (drop-in replacement for desktop-upgrade.py)
    Probe {
        #[command(subcommand)]
        kind: ProbeCommands,
    },
    /// Inspect or prune the content-addressed stage cache (~/.cache/tend-cd/cas)
    Cache {
        #[command(subcommand)]
        action: CacheCommands,
    },
    /// Rehearse locally and (with --push) push annotated vX.Y.Z tag to trigger trusted GitHub signing/publish
    Cut {
        /// Actually create and push the annotated vX.Y.Z tag (default is dry-run rehearsal only)
        #[arg(long)]
        push: bool,
        #[command(flatten)]
        rehearse: RehearseCliArgs,
    },
}

#[derive(Args, Clone)]
struct RehearseCliArgs {
    /// Rehearse macOS desktop upgrade (old -> new + SSH + forward new -> next)
    #[arg(long)]
    desktop: bool,
    /// Rehearse Linux distro containers via local Docker/Kiri
    #[arg(long)]
    linux: bool,
    /// Rehearse iOS simulator in-place upgrades (iPhone + iPad in parallel)
    #[arg(long)]
    ios: bool,
    /// Rehearse Android HVF API 35 emulator in-place upgrade
    #[arg(long)]
    android: bool,
    /// Run all lanes (desktop + linux + ios + android) in parallel
    #[arg(long)]
    all: bool,
    /// Also run static checks (`bun run check`) concurrently
    #[arg(long)]
    gates: bool,
    /// Override baseline git ref/tag (defaults to latest published GitHub release)
    #[arg(long)]
    baseline: Option<String>,
    /// Override GitHub distribution repository (defaults to brianjmeier/tend)
    #[arg(long)]
    distribution: Option<String>,
    /// Build baseline from local git checkout instead of downloading published release tarball
    #[arg(long)]
    local_baseline: bool,
    /// Skip forward (new -> next) desktop rehearsal probe
    #[arg(long)]
    skip_forward: bool,
    /// Skip loopback SSH linked-machine probe
    #[arg(long)]
    skip_linked: bool,
    /// Comma-separated Linux distros (e.g. ubuntu-24.04,debian-13 or 'all'; default: ubuntu-24.04)
    #[arg(long, default_value = "ubuntu-24.04")]
    linux_distros: String,
    /// Linux architectures to verify: arm64, x64, or both (default: arm64)
    #[arg(long, default_value = "arm64")]
    linux_arch: String,
    /// Use an existing Linux fixture directory (containing old/, new/, driver) instead of building in Docker
    #[arg(long)]
    linux_fixture: Option<PathBuf>,
    /// iOS simulator device families: iphone, ipad, or both (default: both)
    #[arg(long, default_value = "both")]
    ios_devices: String,
    /// Bypass the content-addressed stage cache
    #[arg(long)]
    no_cache: bool,
    /// Keep scratch work directories for post-mortem inspection
    #[arg(long)]
    keep_scratch: bool,
    /// Allow running even when source folders have uncommitted changes (still rehearses committed HEAD)
    #[arg(long)]
    allow_dirty: bool,
    /// Emit machine-readable JSON summary
    #[arg(long)]
    json: bool,
}

#[derive(Subcommand)]
enum ProbeCommands {
    /// Run the native Rust desktop upgrade probe (parity with tooling/release/desktop-upgrade.py)
    Desktop {
        /// Path to old build directory (contains Tend.app / Tend and requests.json)
        old: PathBuf,
        /// Path to new build directory (contains Tend.app / Tend, update.tar.gz, requests.json)
        new: PathBuf,
        /// Previous version (e.g. 0.0.20)
        previous: String,
        /// Candidate version (e.g. 0.0.21)
        version: String,
        /// Path to compiled `upgrade` example driver binary
        driver: PathBuf,
        /// Keep /tmp/tend-upgrade-* directory after completion
        #[arg(long)]
        keep_scratch: bool,
        /// Output JSON summary
        #[arg(long)]
        json: bool,
    },
}

#[derive(Subcommand)]
enum CacheCommands {
    /// Show CAS cache size and stage breakdown
    Status {
        #[arg(long)]
        json: bool,
    },
    /// Prune cached entries older than N days or wipe all entries
    Prune {
        /// Remove entries older than this many days
        #[arg(long)]
        keep_days: Option<u64>,
        /// Remove everything rebuildable: cached stages, saved Cargo output, Linux caches and kept scratch
        #[arg(long)]
        all: bool,
    },
}

#[tokio::main]
async fn main() -> ExitCode {
    let cli = Cli::parse();
    match run(cli).await {
        Ok(true) => ExitCode::SUCCESS,
        Ok(false) => ExitCode::from(1),
        Err(err) => {
            eprintln!("tend-cd error: {err:#}");
            ExitCode::from(1)
        }
    }
}

async fn run(cli: Cli) -> Result<bool> {
    match cli.command {
        Commands::Doctor { json } => {
            let env = Environment::discover(cli.repo.as_deref())?;
            let cas = Cas::open(&env.cache_dir, true)?;
            let stats = cas.stats()?;
            let plan = resolve_plan(
                &env.repo_root,
                None,
                None,
                env.gh.as_ref().map(|g| g.path.as_path()),
                false,
            )
            .ok();
            let runtime_images = load_runtime_images(&env.repo_root).unwrap_or_default();

            if json {
                let doc = serde_json::json!({
                    "environment": env,
                    "plan": plan,
                    "cas": stats,
                    "runtimeImagesCount": runtime_images.len(),
                });
                println!("{}", serde_json::to_string_pretty(&doc)?);
            } else {
                println!("tend-cd doctor");
                println!("  repo:           {}", env.repo_root.display());
                println!(
                    "  cache dir:      {}{}",
                    env.cache_dir.display(),
                    env.cache_free_bytes
                        .map(|b| format!(" ({} free)", fmt_bytes(b)))
                        .unwrap_or_default()
                );
                println!(
                    "  APFS clonefile: {}",
                    if env.apfs_clonefile { "enabled (<1ms zero-copy)" } else { "fallback copy" }
                );
                match &env.bun {
                    Some(b) => println!(
                        "  bun:            {} ({})",
                        b.version.as_deref().unwrap_or("?"),
                        b.path.display()
                    ),
                    None => println!("  bun:            MISSING (need >= 1.5.0)"),
                }
                match &env.rustc {
                    Some(r) => println!(
                        "  rustc:          {} ({})",
                        r.version.as_deref().unwrap_or("?"),
                        r.path.display()
                    ),
                    None => println!("  rustc:          MISSING"),
                }
                match &env.docker {
                    Some(d) => println!(
                        "  docker:         {} (server: {}, arm64={}, amd64={}, {} pinned GHCR images)",
                        d.path.display(),
                        d.server.as_deref().unwrap_or("unknown"),
                        d.arm64,
                        d.amd64,
                        runtime_images.len()
                    ),
                    None => println!("  docker:         not running / not installed"),
                }
                match &env.ios {
                    Some(i) => println!(
                        "  ios:            xcrun ok, xcodegen={}, simulators: {} iPhone, {} iPad",
                        if i.xcodegen.is_some() { "ok" } else { "missing" },
                        i.available_iphones,
                        i.available_ipads
                    ),
                    None => println!("  ios:            unavailable"),
                }
                match &env.android {
                    Some(a) => println!(
                        "  android:        {} (build-tools-35={}, emu={}, arm64-img={}, avds={:?})",
                        a.sdk_root.display(),
                        a.build_tools.is_some(),
                        a.emulator.is_some(),
                        a.system_image_arm64,
                        a.avds
                    ),
                    None => println!("  android:        SDK not found"),
                }
                match &env.gh {
                    Some(g) => println!(
                        "  gh:             {} ({})",
                        g.version.as_deref().unwrap_or("ok"),
                        g.path.display()
                    ),
                    None => println!("  gh:             not found"),
                }
                if let Some(p) = &plan {
                    println!(
                        "  release plan:   baseline {} ({}) -> candidate {} -> forward {} (pinned {}, dirty={})",
                        p.current,
                        if p.published { "published" } else { "source" },
                        p.candidate_version,
                        p.next_version,
                        p.pinned,
                        p.dirty_source_files.len()
                    );
                }
                println!(
                    "  CAS cache:      {} entries ({})",
                    stats.entries,
                    fmt_bytes(stats.total_bytes)
                );
            }
            Ok(true)
        }
        Commands::Rehearse(args) => {
            let env = Environment::discover(cli.repo.as_deref())?;
            let opts = to_rehearse_options(args)?;
            let report = run_rehearsal(&env, opts).await?;
            Ok(report.passed)
        }
        Commands::Probe { kind } => match kind {
            ProbeCommands::Desktop {
                old,
                new,
                previous,
                version,
                driver,
                keep_scratch,
                json,
            } => {
                let report = run_desktop_probe(DesktopProbeArgs {
                    old_dir: old,
                    new_dir: new,
                    previous: SemVer::parse(&previous)?,
                    version: SemVer::parse(&version)?,
                    driver,
                    keep_scratch,
                    quiet: json,
                })
                .await?;
                if json {
                    println!("{}", serde_json::to_string_pretty(&report)?);
                }
                Ok(true)
            }
        },
        Commands::Cache { action } => {
            let env = Environment::discover(cli.repo.as_deref())?;
            let cas = Cas::open(&env.cache_dir, true)?;
            match action {
                CacheCommands::Status { json } => {
                    let stats = cas.stats()?;
                    if json {
                        println!("{}", serde_json::to_string_pretty(&stats)?);
                    } else {
                        println!(
                            "CAS root: {} ({} entries, {})",
                            stats.root.display(),
                            stats.entries,
                            fmt_bytes(stats.total_bytes)
                        );
                        for (stage, count, bytes) in &stats.stages {
                            println!("  {:<24} {:>4} entries  {:>10}", stage, count, fmt_bytes(*bytes));
                        }
                    }
                    Ok(true)
                }
                CacheCommands::Prune { keep_days, all } => {
                    if !all && keep_days.is_none() {
                        bail!("specify --keep-days <N> or --all");
                    }
                    if all {
                        let held = prune_all(&env.cache_dir)?;
                        println!("Removed {} of rehearsal caches.", fmt_bytes(held));
                    } else {
                        let _lock = CacheLock::for_prune(&env.cache_dir)?;
                        let (removed, freed) = cas.prune(keep_days, false)?;
                        println!("Pruned {removed} CAS entries ({} freed).", fmt_bytes(freed));
                    }
                    Ok(true)
                }
            }
        }
        Commands::Cut { push, rehearse } => {
            let env = Environment::discover(cli.repo.as_deref())?;
            let r_opts = to_rehearse_options(rehearse)?;
            run_cut(&env, CutOptions { push, rehearse: r_opts }).await?;
            Ok(true)
        }
    }
}

fn to_rehearse_options(args: RehearseCliArgs) -> Result<RehearseOptions> {
    let any_selected = args.desktop || args.linux || args.ios || args.android || args.all;
    let desktop = args.all || args.desktop || !any_selected;
    let linux = args.all || args.linux;
    let ios = args.all || args.ios;
    let android = args.all || args.android;

    let linux_targets = match args.linux_arch.as_str() {
        "arm64" | "linux-arm64" => vec!["linux-arm64".to_string()],
        "x64" | "amd64" | "linux-x64" => vec!["linux-x64".to_string()],
        "both" | "all" => vec!["linux-arm64".to_string(), "linux-x64".to_string()],
        other => bail!("invalid --linux-arch '{other}': expected arm64, x64, or both"),
    };

    let linux_distros: Vec<String> = args
        .linux_distros
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let ios_families = match args.ios_devices.to_ascii_lowercase().as_str() {
        "iphone" => vec!["iPhone".to_string()],
        "ipad" => vec!["iPad".to_string()],
        "both" | "all" => vec!["iPhone".to_string(), "iPad".to_string()],
        other => bail!("invalid --ios-devices '{other}': expected iphone, ipad, or both"),
    };

    Ok(RehearseOptions {
        desktop,
        linux,
        ios,
        android,
        gates: args.gates,
        baseline: args.baseline,
        distribution: args.distribution,
        local_baseline: args.local_baseline,
        skip_forward: args.skip_forward,
        skip_linked: args.skip_linked,
        linux_distros,
        linux_targets,
        linux_fixture: args.linux_fixture,
        ios_families,
        no_cache: args.no_cache,
        keep_scratch: args.keep_scratch,
        allow_dirty: args.allow_dirty,
        json: args.json,
    })
}
