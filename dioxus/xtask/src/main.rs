use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

use xtask::{boundaries, history, leaks, traceability, workspace};

const USAGE: &str = "usage: cargo xtask boundaries | leaks | scarf-diff <base> | traceability [<module>...] | edge-tests [<base>] | linux";
/// The devbox's target: what `linux` builds tend-daemon and tend-helper for.
const LINUX: &str = "x86_64-unknown-linux-gnu";

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().map(Path::to_path_buf).unwrap_or_default();
    let found = match args.first().map(String::as_str) {
        Some("boundaries") => workspace::load(&root).map(|ws| boundaries::check(&ws)),
        Some("leaks") => workspace::load(&root).and_then(|ws| Ok(leaks::check(&ws, &leaks::kept_at(&root)?))),
        Some("scarf-diff") => match args.get(1) {
            Some(base) => changed_since(&root, base).map(|changed| history::scarf_diff(&changed)),
            None => Err(USAGE.to_owned()),
        },
        Some("traceability") => trace(&root, &args[1..]),
        Some("edge-tests") => edge_tests(&root, args.get(1).map_or("origin/main", String::as_str)),
        Some("linux") => linux(&root),
        _ => Err(USAGE.to_owned()),
    };
    match found {
        Ok(found) if found.is_empty() => ExitCode::SUCCESS,
        Ok(found) => {
            for finding in &found {
                eprintln!("{finding}");
            }
            eprintln!("{} finding(s)", found.len());
            ExitCode::FAILURE
        }
        Err(error) => {
            eprintln!("xtask: {error}");
            ExitCode::from(2)
        }
    }
}

/// Cross-builds the two binaries a devbox runs with cargo-zigbuild (zig links them against the
/// glibc there), both from mise.toml, and prints where they are.
fn linux(root: &Path) -> Result<Vec<String>, String> {
    let built = Command::new("cargo")
        .args(["zigbuild", "--release", "--target", LINUX, "-p", "tend-daemon", "-p", "tend-helper"])
        .current_dir(root)
        .status()
        .map_err(|error| format!("cargo zigbuild: {error} (run it under `mise exec --`)"))?;
    if !built.success() {
        return Err(format!("cargo zigbuild for {LINUX} failed: {built}"));
    }
    let target = Command::new("cargo").args(["metadata", "--format-version", "1", "--no-deps"]).current_dir(root).output();
    let target = target.map_err(|error| format!("cargo metadata: {error}"))?.stdout;
    let target = String::from_utf8_lossy(&target);
    let target = target.split("\"target_directory\":\"").nth(1).and_then(|rest| rest.split('"').next()).ok_or("cargo metadata names no target directory")?;
    for binary in ["tend-daemon", "tend-helper"] {
        println!("{}", Path::new(target).join(LINUX).join("release").join(binary).display());
    }
    Ok(Vec::new())
}

fn repo_of(root: &Path) -> PathBuf {
    root.parent().map(Path::to_path_buf).unwrap_or_default()
}

fn git(repo: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git").args(args).current_dir(repo).output().map_err(|error| format!("git: {error}"))?;
    if !output.status.success() {
        return Err(format!("git {}: {}", args.join(" "), String::from_utf8_lossy(&output.stderr).trim()));
    }
    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

/// Repo-relative paths, made workspace-relative when they are inside the workspace.
fn in_workspace(root: &Path, listing: &str) -> Vec<String> {
    let prefix = format!("{}/", root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
    listing.lines().filter(|l| !l.is_empty()).map(|l| l.strip_prefix(&prefix).unwrap_or(l).to_owned()).collect()
}

fn changed_since(root: &Path, base: &str) -> Result<Vec<String>, String> {
    let repo = repo_of(root);
    let fork = git(&repo, &["merge-base", base, "HEAD"])?;
    let mut changed = in_workspace(root, &git(&repo, &["diff", "--name-only", fork.trim()])?);
    changed.extend(in_workspace(root, &git(&repo, &["ls-files", "--others", "--exclude-standard"])?));
    Ok(changed)
}

fn sources(root: &Path) -> Result<Vec<(String, String)>, String> {
    let ws = workspace::load(root)?;
    let mut files = Vec::new();
    for member in &ws.members {
        for path in workspace::rust_files(&root.join(&member.dir)) {
            let text = fs::read_to_string(&path).map_err(|error| format!("{}: {error}", path.display()))?;
            files.push((path.strip_prefix(root).unwrap_or(&path).to_string_lossy().into_owned(), text));
        }
    }
    Ok(files)
}

fn trace(root: &Path, modules: &[String]) -> Result<Vec<String>, String> {
    let cards_path = repo_of(root).join("backlog/rust-rewrite/modules.md");
    let cards = fs::read_to_string(&cards_path).map_err(|error| format!("{}: {error}", cards_path.display()))?;
    let carded = traceability::modules(&cards);
    if let Some(unknown) = modules.iter().find(|module| !carded.contains(module.as_str())) {
        return Err(format!("no card in {} is headed `#### {unknown} `", cards_path.display()));
    }
    let mut traces = Vec::new();
    let mut found = Vec::new();
    for (file, text) in sources(root)? {
        let (mut claimed, errors) = traceability::traces(&file, &text);
        traces.append(&mut claimed);
        found.extend(errors);
    }
    let report = traceability::check(&traceability::bullets(&cards), &traces, modules);
    for (bullet, tests) in &report.map {
        println!("{} {:?}: {} -> {}", bullet.module, bullet.kind, bullet.text, if tests.is_empty() { "(none)".to_owned() } else { tests.join(", ") });
    }
    found.extend(report.errors);
    found.extend(report.orphans.iter().map(|b| format!("orphan: {} {:?}: {}", b.module, b.kind, b.text)));
    Ok(found)
}

fn edge_tests(root: &Path, base: &str) -> Result<Vec<String>, String> {
    let repo = repo_of(root);
    let mut found = Vec::new();
    let log = git(&repo, &["log", "--format=%H%x1f%s", &format!("{base}..HEAD")])?;
    let edge_commits = log.lines().filter_map(|line| line.split_once('\u{1f}')).filter(|(_, subject)| subject.starts_with(history::EDGE_SUBJECT));
    for (sha, subject) in edge_commits {
        let touched = in_workspace(root, &git(&repo, &["diff-tree", "--no-commit-id", "--name-only", "-r", sha])?);
        found.extend(history::edge_commit(sha, subject, &touched));
    }
    for (file, text) in sources(root)? {
        if history::is_edge_test(&file) {
            found.extend(history::ignored_edge_tests(&file, &text));
        }
    }
    Ok(found)
}
