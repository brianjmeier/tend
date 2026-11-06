//! `cargo xtask publish`: a release folder `release` wrote, put on GitHub Releases through `gh`.
//! The version's archive, signature and feed go to its own release, `rust-v<version>`; then its
//! `latest.json` replaces the feed on `rust-latest`, so the feed never names an archive that is
//! not up yet. Neither release becomes the repository's "Latest". A dry run asks `gh` only what
//! it reads and says each upload it would make.

use std::path::PathBuf;

use crate::release::{FEED_TAG, REPO, artifact_base, artifact_name, tag};

/// How a program ended.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ran {
    pub ok: bool,
    pub out: String,
    pub err: String,
}

/// Runs programs: the real one spawns them, tests fake it.
pub trait Process {
    /// # Errors
    /// When the program cannot be started.
    fn run(&self, program: &str, args: &[String]) -> Result<Ran, String>;
}

/// A release folder, read: the version, the commit it was built from, and its three files.
pub struct Ready {
    pub version: String,
    pub commit: String,
    pub artifact: PathBuf,
    pub signature: PathBuf,
    pub feed: PathBuf,
    pub feed_text: String,
}

fn words(args: &[&str]) -> Vec<String> {
    args.iter().map(|&arg| arg.to_owned()).collect()
}

fn path(p: &std::path::Path) -> String {
    p.display().to_string()
}

/// Publishes `r`, or with `dry_run` says what it would publish; `say` takes each line for the person.
///
/// # Errors
/// When the feed names another release, `gh` cannot read the feed release, or an upload fails.
pub fn publish(r: &Ready, dry_run: bool, gh: &dyn Process, say: &mut dyn FnMut(String)) -> Result<(), String> {
    let artifact_url = format!("{}/{}", artifact_base(&r.version), artifact_name(&r.version));
    if !r.feed_text.contains(&format!("\"{artifact_url}\"")) {
        return Err(format!("{} does not name {artifact_url}; publish the folder `release --version {}` wrote", path(&r.feed), r.version));
    }
    let viewed = gh.run("gh", &words(&["release", "view", FEED_TAG, "--repo", REPO, "--json", "tagName"]))?;
    let feed_exists = match viewed {
        Ran { ok: true, .. } => true,
        Ran { ok: false, err, .. } if err.contains("release not found") => false,
        Ran { err, .. } => return Err(format!("gh could not read the {FEED_TAG} release: {}", err.trim())),
    };
    let version_tag = tag(&r.version);
    let mut create = words(&["release", "create", &version_tag]);
    create.extend([path(&r.artifact), path(&r.signature), path(&r.feed)]);
    create.extend(words(&["--repo", REPO, "--target", &r.commit, "--title", &format!("Tend {} (Rust)", r.version)]));
    create.extend(words(&["--notes", "The Rust app's release. Its update feed is the rust-latest release.", "--latest=false"]));
    if r.version.contains('-') {
        create.push("--prerelease".to_owned());
    }
    let feed = if feed_exists {
        words(&["release", "upload", FEED_TAG, &path(&r.feed), "--repo", REPO, "--clobber"])
    } else {
        let mut first = words(&["release", "create", FEED_TAG, &path(&r.feed), "--repo", REPO, "--target", &r.commit]);
        first.extend(words(&[
            "--title",
            "Tend (Rust) update feed",
            "--notes",
            "The latest.json every Rust build of Tend checks for updates.",
            "--latest=false",
        ]));
        first
    };
    for args in [create, feed] {
        if dry_run {
            say(format!("would run: gh {}", args.iter().map(|arg| shown(arg)).collect::<Vec<_>>().join(" ")));
        } else {
            let ran = gh.run("gh", &args)?;
            if !ran.ok {
                return Err(format!("gh {} failed: {}", args[..3].join(" "), ran.err.trim()));
            }
        }
    }
    say(if dry_run {
        format!("Dry run: nothing was uploaded or tagged. {version_tag} and the {FEED_TAG} feed would be published.")
    } else {
        format!("Published {version_tag}; the {FEED_TAG} feed now offers it.")
    });
    Ok(())
}

/// An argument as a shell would need it written.
fn shown(arg: &str) -> String {
    if arg.chars().all(|c| c.is_ascii_alphanumeric() || "-_./=:".contains(c)) { arg.to_owned() } else { format!("'{}'", arg.replace('\'', r"'\''")) }
}
