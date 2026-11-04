use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};

use xtask::{boundaries, history, leaks, release, traceability, workspace};

const USAGE: &str = "usage: cargo xtask boundaries | leaks | scarf-diff <base> | traceability [<module>...] | edge-tests [<base>] | linux | release ...";
const RELEASE_USAGE: &str =
    "usage: cargo xtask release --version <x.y.z> --floor <x.y.z> --base-url <url> --out <empty folder> (--key <secret key file> | --dry-run)";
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
        Some("release") => release(&root, &args[1..]),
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
    let target = target_dir(root)?;
    for binary in ["tend-daemon", "tend-helper"] {
        println!("{}", target.join(LINUX).join("release").join(binary).display());
    }
    Ok(Vec::new())
}

/// Where cargo builds this workspace.
fn target_dir(root: &Path) -> Result<PathBuf, String> {
    let target = Command::new("cargo").args(["metadata", "--format-version", "1", "--no-deps"]).current_dir(root).output();
    let target = target.map_err(|error| format!("cargo metadata: {error}"))?.stdout;
    let target = String::from_utf8_lossy(&target);
    let target = target.split("\"target_directory\":\"").nth(1).and_then(|rest| rest.split('"').next()).ok_or("cargo metadata names no target directory")?;
    Ok(PathBuf::from(target))
}

/// What `release` was asked for.
struct Asked {
    version: String,
    floor: String,
    base_url: String,
    out: PathBuf,
    /// The release key's secret file, or none for a dry run's throwaway key.
    key: Option<PathBuf>,
}

fn asked(args: &[String]) -> Result<Asked, String> {
    let usage = || RELEASE_USAGE.to_owned();
    let (mut version, mut floor, mut base_url, mut out, mut key, mut dry) = (None, None, None, None, None, false);
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        let mut value = || args.next().cloned().ok_or_else(usage);
        match arg.as_str() {
            "--version" => version = Some(value()?),
            "--floor" => floor = Some(value()?),
            "--base-url" => base_url = Some(value()?),
            "--out" => out = Some(PathBuf::from(value()?)),
            "--key" => key = Some(PathBuf::from(value()?)),
            "--dry-run" => dry = true,
            _ => return Err(usage()),
        }
    }
    let (Some(version), Some(floor), Some(base_url), Some(out)) = (version, floor, base_url, out) else { return Err(usage()) };
    if dry == key.is_some() {
        return Err(format!("pass --key <secret key file> or --dry-run, not both or neither\n{}", usage()));
    }
    if release::version(&floor)? > release::version(&version)? {
        return Err(format!("the floor {floor} is above the release {version}"));
    }
    Ok(Asked { version, floor, base_url, out, key })
}

fn run(command: &mut Command, what: &str) -> Result<(), String> {
    let status = command.status().map_err(|error| format!("{what}: {error}"))?;
    if status.success() { Ok(()) } else { Err(format!("{what} failed: {status}")) }
}

/// Builds the release named in `args` into `--out`: the source at HEAD with its version stamped,
/// the three programs built with the feed and key compiled in, packed, signed and listed. Writes
/// nothing outside `--out` and the workspace's target folder, and sends nothing anywhere.
fn release(root: &Path, args: &[String]) -> Result<Vec<String>, String> {
    let Asked { version, floor, base_url, out, key } = asked(args)?;
    let keys = match &key {
        Some(file) => {
            let password = std::env::var("TEND_UPDATE_KEY_PASSWORD").ok();
            let sk = minisign::SecretKey::from_file(file, password).map_err(|error| format!("{}: {error}", file.display()))?;
            let pk = minisign::PublicKey::from_secret_key(&sk).map_err(|error| error.to_string())?;
            minisign::KeyPair { pk, sk }
        }
        None => minisign::KeyPair::generate_unencrypted_keypair().map_err(|error| error.to_string())?,
    };
    let public = release::public_key(&keys.pk)?;
    let source = out.join("source");
    if source.exists() {
        return Err(format!("{} is there already; pick an empty --out", source.display()));
    }
    fs::create_dir_all(&source).map_err(|error| format!("{}: {error}", source.display()))?;
    let repo = repo_of(root);
    let mut archive = Command::new("git")
        .args(["archive", "--format=tar", "HEAD", "dioxus"])
        .current_dir(&repo)
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|error| format!("git archive: {error}"))?;
    let tree = archive.stdout.take().ok_or("git archive gave no output")?;
    run(Command::new("tar").arg("-x").arg("-C").arg(&source).stdin(tree), "tar")?;
    let archived = archive.wait().map_err(|error| format!("git archive: {error}"))?;
    if !archived.success() {
        return Err(format!("git archive failed: {archived}"));
    }
    let workspace = source.join("dioxus");
    for manifest in release::STAMPED {
        let path = workspace.join(manifest);
        let text = fs::read_to_string(&path).map_err(|error| format!("{}: {error}", path.display()))?;
        fs::write(&path, release::stamp(&text, &version)?).map_err(|error| format!("{}: {error}", path.display()))?;
    }
    // Its own folder: the export's crates sit at another path, so the checkout's would rebuild both
    // and lose its own release programs.
    let target = target_dir(root)?.join("release-export");
    let feed_url = format!("{}/{}", base_url.trim_end_matches('/'), release::FEED);
    let mut build = Command::new("cargo");
    build.args(["build", "--release", "--features", "tend-app/desktop"]);
    for program in release::PROGRAMS {
        build.args(["-p", program]);
    }
    build.arg("--target-dir").arg(&target).env("TEND_UPDATE_FEED", &feed_url).env("TEND_UPDATE_KEY", &public).current_dir(&workspace);
    run(&mut build, "cargo build --release")?;
    let mut programs = Vec::new();
    for program in release::PROGRAMS {
        let path = target.join("release").join(program);
        programs.push((program, fs::read(&path).map_err(|error| format!("{}: {error}", path.display()))?));
    }
    let artifact = release::archive(&version, &programs)?;
    let name = release::artifact_name(&version);
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_err(|error| error.to_string())?.as_secs();
    let signature = release::sign(&keys.sk, &artifact, &release::trusted_comment(now, &name, &version, &floor, &release::sha256(&artifact)))?;
    let write = |file: &str, bytes: &[u8]| fs::write(out.join(file), bytes).map_err(|error| format!("{file}: {error}"));
    write(&name, &artifact)?;
    write(&format!("{name}.sig"), signature.as_bytes())?;
    write(release::FEED, release::feed(&base_url, &name, &signature).as_bytes())?;
    write("update.pub", public.as_bytes())?;
    println!("Tend {version} (from {floor}) is in {}: {name}, {name}.sig, {}, update.pub. Nothing was published.", out.display(), release::FEED);
    if key.is_none() {
        println!("Dry run: signed with a throwaway key, which was not kept; this build trusts only that key.");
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
