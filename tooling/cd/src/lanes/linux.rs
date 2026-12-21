//! Parallel Linux distro container rehearsal lane via local Docker / Kiri / OrbStack.
//!
//! Uses the exact pinned GHCR runtime image digests from `tooling/release/runtime-images.json`
//! and the same hardened container sandbox (`--read-only`, `--cap-drop ALL`, `--network none`,
//! `dbus-run-session -- xvfb-run -a python3 /probe/desktop-upgrade.py`) as `linux-runtime.sh`.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use tokio::sync::Semaphore;

use crate::apfs::ScratchDir;
use crate::archive::{extract_tar_gz, verify_minisign_file};
use crate::cas::{Cas, hash_inputs};
use crate::exec::CmdSpec;
use crate::lanes::{LaneResult, LaneStatus, StepTiming, download_https};
use crate::plan::{RehearsalPlan, load_runtime_images, resolve_updater_pubkey};
use crate::toolchain::Environment;

const LINUX_HASH_PATHS: &[&str] = &[
    "apps/app",
    "apps/channel",
    "apps/daemon",
    "apps/pack",
    "apps/relay",
    "packages",
    "native/shell",
    "roles",
    "toolkits",
    "tests/own",
    "tooling/release/requests.ts",
    "tooling/release/requests-beside.ts",
    "bun.lock",
    "package.json",
    "tsconfig.json",
];

const BUILDER_DOCKERFILE: &str = r#"FROM public.ecr.aws/docker/library/ubuntu:24.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    build-essential ca-certificates curl git pkg-config unzip xz-utils \
    libssl-dev libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
    librsvg2-dev patchelf python3 dbus xvfb xauth \
    && rm -rf /var/lib/apt/lists/*
ENV CARGO_HOME=/opt/cargo RUSTUP_HOME=/opt/rustup BUN_INSTALL=/opt/bun
ENV PATH=/opt/bun/bin:/opt/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN curl --proto '=https' -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.99.1 \
    && curl --proto '=https' -fsSL https://bun.sh/install | bash -s "bun-v1.5.0"
"#;

#[derive(Debug, Clone)]
pub struct LinuxLaneOptions {
    /// Target architectures: `linux-arm64`, `linux-x64`, or both.
    pub targets: Vec<String>,
    /// Distro filter (e.g. `["ubuntu-24.04"]` or `["all"]`).
    pub distros: Vec<String>,
    /// Optional prebuilt fixture dir (containing `old/`, `new/`, `driver`) to skip container build.
    pub fixture_override: Option<PathBuf>,
    pub max_parallel_containers: usize,
    pub keep_scratch: bool,
    pub quiet: bool,
}

pub async fn run(
    env: &Environment,
    cas: &Cas,
    plan: &RehearsalPlan,
    run_dir: &Path,
    opts: LinuxLaneOptions,
) -> LaneResult {
    let started = Instant::now();
    let log_dir = run_dir.join("linux");
    drop(fs::create_dir_all(&log_dir));

    let Some(docker) = env.docker.as_ref() else {
        return LaneResult {
            lane: "linux-distros".to_string(),
            status: LaneStatus::Skipped,
            duration_ms: started.elapsed().as_millis() as u64,
            summary: "docker runtime not available locally".to_string(),
            steps: Vec::new(),
            log_dir,
        };
    };

    match run_inner(env, &docker.path, cas, plan, &log_dir, &opts).await {
        Ok((summary, steps)) => LaneResult {
            lane: "linux-distros".to_string(),
            status: LaneStatus::Passed,
            duration_ms: started.elapsed().as_millis() as u64,
            summary,
            steps,
            log_dir,
        },
        Err(err) => LaneResult {
            lane: "linux-distros".to_string(),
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
    docker: &Path,
    cas: &Cas,
    plan: &RehearsalPlan,
    log_dir: &Path,
    opts: &LinuxLaneOptions,
) -> Result<(String, Vec<StepTiming>)> {
    let all_images = load_runtime_images(&env.repo_root)?;
    let want_all = opts.distros.iter().any(|d| d == "all");
    let mut steps = Vec::new();
    let mut total_verified = 0usize;

    let scratch = ScratchDir::new_in(&env.cache_dir.join("work"), "linux-", opts.keep_scratch)?;
    let sem = Arc::new(Semaphore::new(opts.max_parallel_containers.max(1)));

    for target in &opts.targets {
        let docker_platform = match target.as_str() {
            "linux-arm64" => "linux/arm64",
            "linux-x64" => "linux/amd64",
            other => bail!("unsupported linux target: {other}"),
        };

        let matching_images: Vec<(String, String)> = all_images
            .iter()
            .filter(|(distro, tgt, _)| {
                tgt == target && (want_all || opts.distros.iter().any(|d| d == distro))
            })
            .map(|(distro, _, digest)| (distro.clone(), digest.clone()))
            .collect();
        if matching_images.is_empty() {
            bail!(
                "no pinned runtime images matched target={target} distros={:?}",
                opts.distros
            );
        }

        let fixture_dir = if let Some(ref over) = opts.fixture_override {
            fs::canonicalize(over)?
        } else {
            let out = scratch.path().join(target);
            let build_step = prepare_linux_fixture(
                env,
                docker,
                cas,
                plan,
                target,
                docker_platform,
                &out,
                log_dir,
                opts.quiet,
            )
            .await?;
            steps.push(build_step);
            out
        };

        if !opts.quiet {
            let names: Vec<&str> = matching_images.iter().map(|(d, _)| d.as_str()).collect();
            println!(
                "[linux] fanning out {} ({}) across {} distro(s): {}",
                target,
                docker_platform,
                names.len(),
                names.join(", ")
            );
        }

        // Fan out all selected distros for this target in parallel!
        let mut handles = Vec::new();
        for (distro, pinned_digest) in matching_images {
            let docker = docker.to_path_buf();
            let repo_root = env.repo_root.clone();
            let fixture = fixture_dir.clone();
            let log_dir = log_dir.to_path_buf();
            let target = target.clone();
            let platform = docker_platform.to_string();
            let current = plan.current.to_string();
            let version = plan.candidate_version.to_string();
            let sem = sem.clone();

            handles.push(tokio::spawn(async move {
                let _permit = sem.acquire_owned().await?;
                run_distro_container(
                    &docker,
                    &repo_root,
                    &fixture,
                    &target,
                    &platform,
                    &distro,
                    &pinned_digest,
                    &current,
                    &version,
                    &log_dir,
                )
                .await
            }));
        }

        for handle in handles {
            let step = handle.await.context("join distro container task")??;
            total_verified += 1;
            steps.push(step);
        }
    }

    Ok((
        format!(
            "{total_verified} Linux distro container(s) passed ({})",
            opts.targets.join(", ")
        ),
        steps,
    ))
}

#[allow(clippy::too_many_arguments)]
async fn prepare_linux_fixture(
    env: &Environment,
    docker: &Path,
    cas: &Cas,
    plan: &RehearsalPlan,
    target: &str,
    docker_platform: &str,
    out_dir: &Path,
    log_dir: &Path,
    quiet: bool,
) -> Result<StepTiming> {
    let started = Instant::now();
    let cas_key = hash_inputs(
        &env.repo_root,
        LINUX_HASH_PATHS,
        &[
            ("target", target),
            ("head", &plan.head_sha),
            ("baseline", &plan.baseline_sha),
            ("current", &plan.current.to_string()),
            ("version", &plan.candidate_version.to_string()),
            ("published", if plan.published { "1" } else { "0" }),
        ],
    )?;

    if let Some(method) = cas.materialize(&format!("linux-fixture-{target}"), &cas_key, out_dir)? {
        return Ok(StepTiming {
            name: format!("linux-build {target}"),
            duration_ms: started.elapsed().as_millis() as u64,
            cache_hit: true,
            detail: Some(format!("CAS hit ({method:?})")),
        });
    }

    // Ensure the reusable local Linux builder image exists (cached by Docker/Kiri across runs).
    let builder_tag = format!("tend-cd-linux-builder:{target}");
    let inspect = CmdSpec::new(docker, &env.repo_root)
        .args(["image", "inspect", &builder_tag])
        .run()
        .await?;
    if inspect.status_code != 0 {
        if !quiet {
            println!("[linux] building reusable {builder_tag} ({docker_platform}) once...");
        }
        let ctx = ScratchDir::new_in(&env.cache_dir.join("work"), "builder-ctx-", false)?;
        fs::write(ctx.path().join("Dockerfile"), BUILDER_DOCKERFILE)?;
        CmdSpec::new(docker, ctx.path())
            .args([
                "build",
                "--platform",
                docker_platform,
                "--tag",
                &builder_tag,
                ".",
            ])
            .log_file(log_dir.join(format!("builder-{target}.log")))
            .timeout(Duration::from_secs(900))
            .run_checked(&format!("docker build {builder_tag}"))
            .await?;
    }

    fs::create_dir_all(out_dir.join("old"))?;
    fs::create_dir_all(out_dir.join("new"))?;

    // Download & minisign-verify the published Linux baseline tarball on the host if available.
    let pubkey = if plan.published {
        resolve_updater_pubkey(env.gh.as_ref().map(|g| g.path.as_path()))
    } else {
        None
    };
    let has_published_old = if let Some(pk) = &pubkey {
        let url = format!(
            "https://github.com/{}/releases/download/v{}/Tend-{}-{target}.tar.gz",
            plan.distribution, plan.current, plan.current
        );
        let tgz = out_dir.join("old-published.tar.gz");
        let sig = out_dir.join("old-published.tar.gz.sig");
        if download_https(&url, &tgz, &log_dir.join(format!("dl-{target}.log")))
            .await
            .is_ok()
            && download_https(
                &format!("{url}.sig"),
                &sig,
                &log_dir.join(format!("dl-{target}-sig.log")),
            )
            .await
            .is_ok()
        {
            let sig_text = fs::read_to_string(&sig)?;
            verify_minisign_file(&tgz, &sig_text, pk)?;
            extract_tar_gz(&tgz, &out_dir.join("old"))?;
            fs::write(out_dir.join("old/pubkey"), format!("{pk}\n"))?;
            drop(fs::remove_file(&tgz));
            drop(fs::remove_file(&sig));
            true
        } else {
            false
        }
    } else {
        false
    };

    // Persistent Linux Cargo target cache + Bun cache on host so incremental Linux builds are fast.
    let cargo_cache = env.cache_dir.join(format!("linux-cargo/{target}"));
    let cargo_reg = env.cache_dir.join("linux-cargo-registry");
    let bun_cache = env.cache_dir.join(format!("linux-bun/{target}"));
    fs::create_dir_all(&cargo_cache)?;
    fs::create_dir_all(&cargo_reg)?;
    fs::create_dir_all(&bun_cache)?;

    if !quiet {
        println!("[linux] building {target} candidate + driver inside {builder_tag}...");
    }

    let script = format!(
        r#"set -euo pipefail
git config --global --add safe.directory '*'
mkdir -p /work/cand /work/base
git clone --quiet --no-hardlinks --no-checkout /repo /work/cand
git -C /work/cand checkout --quiet --detach {head_sha}
git clone --quiet --no-hardlinks --no-checkout /repo /work/base
git -C /work/base checkout --quiet --detach {base_sha}
mkdir -p /work/cand/.cache /work/base/.cache
ln -s /cargo-target /work/cand/.cache/cargo
ln -s /cargo-target /work/base/.cache/cargo
(cd /work/cand && bun install --frozen-lockfile)
if cmp -s /work/cand/bun.lock /work/base/bun.lock; then
  ln -s /work/cand/node_modules /work/base/node_modules
else
  (cd /work/base && bun install --frozen-lockfile)
fi
if [[ "{repin}" == "true" ]]; then
  (cd /work/cand && GITHUB_ACTIONS=true bun tooling/release/upgrade.ts rehearse {version} && \
    git -c user.name='Local Rehearsal' -c user.email='rehearsal@tend.invalid' -c commit.gpgsign=false \
    commit --quiet -m 'Local rehearsal pin' -- packages/world/src/install.ts native/shell/Cargo.toml native/shell/Cargo.lock)
fi
if [[ "{has_pub}" != "true" ]]; then
  (cd /work/base && bun run build)
  old=(/work/base/.cache/tend/build/{current}+*)
  cp -a "${{old[0]}}/Tend" /out/old/
else
  (cd /work/base && bun run build:page)
fi
(cd /work/cand && bun run build)
new=(/work/cand/.cache/tend/build/{version}+*)
cp -a "${{new[0]}}/Tend" /out/new/
(cd /work/cand && bun tooling/release/requests-beside.ts /work/base /out/old)
(cd /work/cand && bun tooling/release/requests-beside.ts /work/cand /out/new)
tar -czf /out/new/update.tar.gz -C /out/new Tend
if [[ ! -e /work/base/native/shell/examples/upgrade.rs ]]; then
  mkdir -p /work/base/native/shell/examples
  cp /work/cand/native/shell/examples/upgrade.rs /work/base/native/shell/examples/
fi
(cd /work/base && CARGO_PROFILE_RELEASE_LTO=thin CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 cargo build --release --locked --manifest-path native/shell/Cargo.toml --example upgrade --target-dir .cache/cargo)
cp /cargo-target/release/examples/upgrade /out/driver
chmod a+rx /out/driver
find /out -type d -exec chmod a+rx {{}} +
find /out -type f -exec chmod a+r {{}} +
"#,
        head_sha = plan.head_sha,
        base_sha = plan.baseline_sha,
        repin = if plan.repin { "true" } else { "false" },
        version = plan.candidate_version,
        current = plan.current,
        has_pub = if has_published_old { "true" } else { "false" },
    );

    // Mount the repo's git common dir too when running inside a git worktree so `--local` clone finds objects!
    let git_common = crate::plan::git_stdout(
        &env.repo_root,
        &["rev-parse", "--path-format=absolute", "--git-common-dir"],
    )?;
    let mut docker_args = vec![
        "run".to_string(),
        "--rm".to_string(),
        "--platform".to_string(),
        docker_platform.to_string(),
        "-v".to_string(),
        format!("{}:/repo:ro", env.repo_root.display()),
        "-v".to_string(),
        format!("{}:/out", out_dir.display()),
        "-v".to_string(),
        format!("{}:/cargo-target", cargo_cache.display()),
        "-v".to_string(),
        format!("{}:/opt/cargo/registry", cargo_reg.display()),
        "-v".to_string(),
        format!("{}:/root/.bun/install/cache", bun_cache.display()),
    ];
    if Path::new(&git_common) != env.repo_root.join(".git") {
        // When repo_root is a linked worktree, mount the parent .git directory at its exact path
        // so git inside the container resolves the worktree's gitdir file cleanly.
        let git_common_path = Path::new(&git_common);
        docker_args.push("-v".to_string());
        docker_args.push(format!("{git_common}:{git_common}:ro"));
        let git_file = fs::read_to_string(env.repo_root.join(".git")).unwrap_or_default();
        if let Some(gitdir_line) = git_file.lines().find_map(|l| l.strip_prefix("gitdir:")) {
            let wt_gitdir = Path::new(gitdir_line.trim());
            if !wt_gitdir.starts_with(git_common_path) {
                docker_args.push("-v".to_string());
                docker_args.push(format!("{}:{}:ro", wt_gitdir.display(), wt_gitdir.display()));
            }
        }
    }
    docker_args.extend([
        builder_tag,
        "bash".to_string(),
        "-c".to_string(),
        script,
    ]);

    CmdSpec::new(docker, &env.repo_root)
        .args(docker_args)
        .log_file(log_dir.join(format!("build-{target}.log")))
        .timeout(Duration::from_secs(1200))
        .run_checked(&format!("linux container build {target}"))
        .await?;

    drop(cas.store(&format!("linux-fixture-{target}"), &cas_key, out_dir));

    Ok(StepTiming {
        name: format!("linux-build {target}"),
        duration_ms: started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some(format!("built in container ({docker_platform})")),
    })
}

#[allow(clippy::too_many_arguments)]
async fn run_distro_container(
    docker: &Path,
    repo_root: &Path,
    fixture_dir: &Path,
    target: &str,
    docker_platform: &str,
    distro: &str,
    pinned_digest: &str,
    current: &str,
    version: &str,
    log_dir: &Path,
) -> Result<StepTiming> {
    let started = Instant::now();
    let label = format!("{distro} ({target})");

    // Pull pinned digest only if not already cached locally by Kiri/Docker.
    let have_image = CmdSpec::new(docker, repo_root)
        .args(["image", "inspect", pinned_digest])
        .run()
        .await?
        .status_code
        == 0;
    if !have_image {
        CmdSpec::new(docker, repo_root)
            .args(["pull", "--platform", docker_platform, pinned_digest])
            .log_file(log_dir.join(format!("pull-{distro}-{target}.log")))
            .timeout(Duration::from_secs(300))
            .run_checked(&format!("docker pull {label}"))
            .await?;
    }

    // Mirror linux-runtime.sh: add a non-root user entry matching uid 1000 so `--read-only` works cleanly.
    let runtime_tag = format!("tend-cd-runtime:{distro}-{target}");
    let have_tagged = CmdSpec::new(docker, repo_root)
        .args(["image", "inspect", &runtime_tag])
        .run()
        .await?
        .status_code
        == 0;
    if !have_tagged {
        let ctx = ScratchDir::new_in(&PathBuf::from("/tmp"), "tend-rt-", false)?;
        fs::write(
            ctx.path().join("Dockerfile"),
            format!(
                "FROM {pinned_digest}\nRUN grep -q '^tend:' /etc/passwd || echo 'tend:x:1000:1000:Tend:/tmp:/bin/sh' >> /etc/passwd\n"
            ),
        )?;
        CmdSpec::new(docker, ctx.path())
            .args([
                "build",
                "--network",
                "none",
                "--platform",
                docker_platform,
                "--tag",
                &runtime_tag,
                ".",
            ])
            .log_file(log_dir.join(format!("tag-{distro}-{target}.log")))
            .timeout(Duration::from_secs(120))
            .run_checked(&format!("docker build {runtime_tag}"))
            .await?;
    }

    let rel_dir = repo_root.join("tooling/release");
    CmdSpec::new(docker, repo_root)
        .args([
            "run",
            "--rm",
            "--pull",
            "never",
            "--platform",
            docker_platform,
            "--user",
            "1000:1000",
            "--read-only",
            "--tmpfs",
            "/tmp:exec,mode=1777",
            "--shm-size",
            "512m",
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges",
            "--network",
            "none",
            "--volume",
            &format!("{}:/fixture:ro", fixture_dir.display()),
            "--volume",
            &format!("{}:/probe/desktop-upgrade.py:ro", rel_dir.join("desktop-upgrade.py").display()),
            "--volume",
            &format!("{}:/probe/personal_upgrade.py:ro", rel_dir.join("personal_upgrade.py").display()),
            "--volume",
            &format!("{}:/probe/home_requests.py:ro", rel_dir.join("home_requests.py").display()),
            &runtime_tag,
            "dbus-run-session",
            "--",
            "xvfb-run",
            "-a",
            "python3",
            "/probe/desktop-upgrade.py",
            "/fixture/old",
            "/fixture/new",
            current,
            version,
            "/fixture/driver",
        ])
        .log_file(log_dir.join(format!("probe-{distro}-{target}.log")))
        .timeout(Duration::from_secs(420))
        .run_checked(&format!("linux probe {label}"))
        .await?;

    Ok(StepTiming {
        name: label,
        duration_ms: started.elapsed().as_millis() as u64,
        cache_hit: false,
        detail: Some(format!("passed ({docker_platform})")),
    })
}
