//! Mode A local-rehearsal -> trusted GitHub tag helper (`tend-cd cut`).
//!
//! Zero trust regression: this command NEVER signs binaries or runs release publishing locally.
//! It verifies release preconditions, runs the fast local rehearsal on this Mac, and (only when
//! `--push` is explicitly passed) creates and pushes the annotated `vX.Y.Z` tag on a clean `main`
//! commit so GitHub-hosted `request-release.yml` -> `update.yml` / `mobile-release.yml` perform
//! all official builds, signing, notarization, remote probes, and publication.

use std::process::Command;

use anyhow::{Result, bail};

use crate::plan::{RELEASE_TOOLING, git_stdout, read_agreed_pin};
use crate::rehearse::{RehearseOptions, run_rehearsal};
use crate::toolchain::Environment;

#[derive(Debug, Clone)]
pub struct CutOptions {
    pub push: bool,
    pub rehearse: RehearseOptions,
}

pub async fn run_cut(env: &Environment, opts: CutOptions) -> Result<()> {
    // 1. Verify clean tree and pinned version.
    let status = git_stdout(&env.repo_root, &["status", "--porcelain"])?;
    if !status.is_empty() {
        bail!("working tree is dirty; commit or stash all changes before `tend-cd cut`");
    }

    let pinned = read_agreed_pin(&env.repo_root)?;
    let tag = format!("v{pinned}");
    let head = git_stdout(&env.repo_root, &["rev-parse", "--verify", "HEAD^{commit}"])?;

    // Fetch origin/main & tags so ancestry and spent-tag checks are accurate.
    drop(git_stdout(&env.repo_root, &["fetch", "--tags", "origin", "main"]));
    let origin_main = git_stdout(&env.repo_root, &["rev-parse", "refs/remotes/origin/main"])?;

    let is_ancestor = Command::new("git")
        .args(["merge-base", "--is-ancestor", &head, &origin_main])
        .current_dir(&env.repo_root)
        .status()?
        .success();
    if opts.push && !is_ancestor {
        bail!(
            "HEAD ({}) is not on origin/main ({}); official release tags must point to a reviewed commit on main",
            &head[..12],
            &origin_main[..12]
        );
    }

    // Verify tag does not already exist (never reuse a spent tag).
    let existing_tag = Command::new("git")
        .args(["rev-parse", "--verify", "--quiet", &format!("refs/tags/{tag}")])
        .current_dir(&env.repo_root)
        .status()?
        .success();
    if existing_tag {
        bail!("tag {tag} already exists; bump version pins to the next patch before cutting");
    }

    // Verify RELEASE_TOOLING did not diverge from origin/main tip.
    let mut diff_args = vec!["diff", "--quiet", &head, &origin_main, "--"];
    diff_args.extend_from_slice(RELEASE_TOOLING);
    let tooling_same = Command::new("git")
        .args(&diff_args)
        .current_dir(&env.repo_root)
        .status()?
        .success();
    if opts.push && !tooling_same {
        bail!(
            "release tooling ({}) changed between HEAD and origin/main; rebase or cut on latest main",
            RELEASE_TOOLING.join(", ")
        );
    }

    println!(
        "tend-cd cut · candidate {tag} at {} (mode: {})",
        &head[..12],
        if opts.push { "REHEARSE + PUSH TAG" } else { "DRY-RUN (rehearse only)" }
    );

    // 2. Run local rehearsal.
    let report = run_rehearsal(env, opts.rehearse).await?;
    if !report.passed {
        bail!("local rehearsal failed — refusing to tag {tag}");
    }

    if !opts.push {
        println!();
        println!(
            "Dry-run passed! All local rehearsal lanes succeeded for {tag} ({}).",
            &head[..12]
        );
        println!("To trigger the trusted GitHub-hosted release pipeline, re-run with `--push`:");
        println!("  bun run cd -- cut --push");
        return Ok(());
    }

    // 3. Create annotated tag and push to origin to trigger request-release.yml on GitHub.
    git_stdout(
        &env.repo_root,
        &["tag", "-a", &tag, &head, "-m", &format!("Tend {pinned}")],
    )?;
    git_stdout(&env.repo_root, &["push", "origin", &format!("refs/tags/{tag}")])?;
    println!();
    println!("Pushed {tag} ({}) to origin.", &head[..12]);
    println!(
        "GitHub-hosted `request-release.yml` -> `update.yml` & `mobile-release.yml` will now build, sign, notarize, and publish."
    );
    Ok(())
}
