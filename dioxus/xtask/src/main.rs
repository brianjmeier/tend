use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode};

use xtask::{boundaries, history, leaks, publish, release, traceability, workspace};

const USAGE: &str =
    "usage: cargo xtask boundaries | leaks | scarf-diff <base> | traceability [<module>...] | edge-tests [<base>] | linux | release ... | publish ...";
const RELEASE_USAGE: &str = "usage: cargo xtask release --version <x.y.z[-pre]> --floor <x.y.z> --out <empty folder> (--key <secret key file> | --dry-run)";
const PUBLISH_USAGE: &str = "usage: cargo xtask publish --version <x.y.z[-pre]> --from <the release's --out> [--dry-run]";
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
        Some("publish") => publish(&args[1..]),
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
    out: PathBuf,
    /// The release key's secret file, or none for a dry run's throwaway key.
    key: Option<PathBuf>,
}

fn asked(args: &[String]) -> Result<Asked, String> {
    let usage = || RELEASE_USAGE.to_owned();
    let (mut version, mut floor, mut out, mut key, mut dry) = (None, None, None, None, false);
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        let mut value = || args.next().cloned().ok_or_else(usage);
        match arg.as_str() {
            "--version" => version = Some(value()?),
            "--floor" => floor = Some(value()?),
            "--out" => out = Some(PathBuf::from(value()?)),
            "--key" => key = Some(PathBuf::from(value()?)),
            "--dry-run" => dry = true,
            _ => return Err(usage()),
        }
    }
    let (Some(version), Some(floor), Some(out)) = (version, floor, out) else { return Err(usage()) };
    if dry == key.is_some() {
        return Err(format!("pass --key <secret key file> or --dry-run, not both or neither\n{}", usage()));
    }
    if release::version(&floor)? > release::version(&version)? {
        return Err(format!("the floor {floor} is above the release {version}"));
    }
    Ok(Asked { version, floor, out, key })
}

fn run(command: &mut Command, what: &str) -> Result<(), String> {
    let status = command.status().map_err(|error| format!("{what}: {error}"))?;
    if status.success() { Ok(()) } else { Err(format!("{what} failed: {status}")) }
}

/// The person's login Keychain, read through macOS's `security`.
struct LoginKeychain;

impl release::Keychain for LoginKeychain {
    fn password(&self, service: &str) -> Result<String, String> {
        let read = Command::new("security").args(["find-generic-password", "-s", service, "-w"]).output();
        let read = read.map_err(|error| format!("security: {error}"))?;
        if !read.status.success() {
            return Err(format!("the login Keychain has no password for {service} ({})", read.status));
        }
        let password = String::from_utf8(read.stdout).map_err(|_| format!("the Keychain's password for {service} is not text"))?;
        Ok(password.strip_suffix('\n').unwrap_or(&password).to_owned())
    }
}

/// Runs programs for real.
struct Programs;

impl publish::Process for Programs {
    fn run(&self, program: &str, args: &[String]) -> Result<publish::Ran, String> {
        let ran = Command::new(program).args(args).output().map_err(|error| format!("{program}: {error}"))?;
        let text = |bytes: Vec<u8>| String::from_utf8_lossy(&bytes).into_owned();
        Ok(publish::Ran { ok: ran.status.success(), out: text(ran.stdout), err: text(ran.stderr) })
    }
}

/// The Mac bundle's signing, said with every release: a free Apple team signs nothing for others.
const MAC_SIGNING: &str = "Mac: the programs are ad-hoc signed only. The Apple team is free, so there is no Developer ID and no notarization: the first open needs right-click > Open.";

/// Builds the release named in `args` into `--out`: the source at HEAD with its version stamped,
/// the three programs built with the feed and key compiled in, packed, signed and listed. Writes
/// nothing outside `--out` and the workspace's target folder, and sends nothing anywhere.
fn release(root: &Path, args: &[String]) -> Result<Vec<String>, String> {
    let Asked { version, floor, out, key } = asked(args)?;
    let (keys, public) = match &key {
        Some(file) => {
            let secret = fs::read_to_string(file).map_err(|error| format!("{}: {error}", file.display()))?;
            let keys = release::release_key(&secret, &LoginKeychain, release::UPDATE_KEY).map_err(|error| format!("{}: {error}", file.display()))?;
            (keys, release::update_key()?)
        }
        None => {
            let keys = minisign::KeyPair::generate_unencrypted_keypair().map_err(|error| error.to_string())?;
            let public = release::public_key(&keys.pk)?;
            (keys, public)
        }
    };
    let source = out.join("source");
    if source.exists() {
        return Err(format!("{} is there already; pick an empty --out", source.display()));
    }
    // A clone, not an archive: the daemon's build reads the commits it was built from (D7).
    let repo = repo_of(root);
    let head = git(&repo, &["rev-parse", "HEAD"])?;
    run(Command::new("git").args(["clone", "--quiet", "--shared", "--no-checkout"]).arg(&repo).arg(&source), "git clone")?;
    run(Command::new("git").args(["checkout", "--quiet", "--detach", head.trim()]).current_dir(&source), "git checkout")?;
    let workspace = source.join("dioxus");
    for manifest in release::STAMPED {
        let path = workspace.join(manifest);
        let text = fs::read_to_string(&path).map_err(|error| format!("{}: {error}", path.display()))?;
        fs::write(&path, release::stamp(&text, &version)?).map_err(|error| format!("{}: {error}", path.display()))?;
    }
    // Its own folder: the export's crates sit at another path, so the checkout's would rebuild both
    // and lose its own release programs.
    let target = target_dir(root)?.join("release-export");
    let mut build = Command::new("cargo");
    build.args(["build", "--release", "--features", "tend-app/desktop"]);
    for program in release::PROGRAMS {
        build.args(["-p", program]);
    }
    build.arg("--target-dir").arg(&target).env("TEND_UPDATE_FEED", release::feed_url()).env("TEND_UPDATE_KEY", &public).current_dir(&workspace);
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
    write(release::FEED, release::feed(&release::artifact_base(&version), &name, &signature).as_bytes())?;
    write("update.pub", public.as_bytes())?;
    println!("Tend {version} (from {floor}) is in {}: {name}, {name}.sig, {}, update.pub. Nothing was published.", out.display(), release::FEED);
    println!("{MAC_SIGNING}");
    if key.is_none() {
        println!("Dry run: signed with a throwaway key, which was not kept; this build trusts only that key.");
    }
    Ok(Vec::new())
}

/// Publishes the release folder named in `args` to GitHub Releases, or says what it would.
fn publish(args: &[String]) -> Result<Vec<String>, String> {
    let usage = || PUBLISH_USAGE.to_owned();
    let (mut version, mut from, mut dry_run) = (None, None, false);
    let mut args = args.iter();
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--version" => version = Some(args.next().cloned().ok_or_else(usage)?),
            "--from" => from = Some(PathBuf::from(args.next().ok_or_else(usage)?)),
            "--dry-run" => dry_run = true,
            _ => return Err(usage()),
        }
    }
    let (Some(version), Some(from)) = (version, from) else { return Err(usage()) };
    release::version(&version)?;
    let name = release::artifact_name(&version);
    let ready = publish::Ready {
        commit: git(&from.join("source"), &["rev-parse", "HEAD"])?.trim().to_owned(),
        artifact: from.join(&name),
        signature: from.join(format!("{name}.sig")),
        feed: from.join(release::FEED),
        feed_text: fs::read_to_string(from.join(release::FEED)).map_err(|error| format!("{}: {error}", from.join(release::FEED).display()))?,
        version,
    };
    for file in [&ready.artifact, &ready.signature] {
        if !file.is_file() {
            return Err(format!("{} is missing", file.display()));
        }
    }
    publish::publish(&ready, dry_run, &Programs, &mut |line| println!("{line}"))?;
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
