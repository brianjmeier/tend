//! Release version pin reading/writing, mobile build code arithmetic, and baseline resolution.
//! Keeps exact parity with `apps/channel/src/pins.ts` and `tooling/release/upgrade.ts`.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{Context, Result, bail};
use serde::Serialize;

pub const PHONE_BUILD_BASE: u64 = 2_000;
pub const DEFAULT_DISTRIBUTION: &str = "brianjmeier/tend";

/// Exact list of files carrying Tend's version pin (matches `apps/channel/src/pins.ts`).
pub const PIN_PATHS: &[&str] = &[
    "packages/world/src/install.ts",
    "native/shell/Cargo.toml",
    "native/shell/Cargo.lock",
];

/// Exact release tooling paths (matches `RELEASE_TOOLING` in `tooling/release/upgrade.ts`).
pub const RELEASE_TOOLING: &[&str] = &[
    ".github/workflows/update.yml",
    ".github/workflows/mobile-release.yml",
    ".github/workflows/ci.yml",
    ".github/workflows/phone-beta.yml",
    "tooling/release",
];

/// Source folders checked for dirtiness by `apps/pack/src/index.ts`.
pub const SOURCE_FOLDERS: &[&str] = &[
    "apps",
    "packages",
    "native",
    "roles",
    "toolkits",
    "tests",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
pub struct SemVer {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
}

impl SemVer {
    pub fn parse(text: &str) -> Result<Self> {
        let parts: Vec<&str> = text.split('.').collect();
        if parts.len() != 3 {
            bail!("invalid release version '{text}': expected major.minor.patch");
        }
        let parse_part = |part: &str| -> Result<u64> {
            if part.is_empty() || (part.len() > 1 && part.starts_with('0')) {
                bail!("invalid numeric component '{part}' in version '{text}'");
            }
            if !part.bytes().all(|b| b.is_ascii_digit()) {
                bail!("non-digit component '{part}' in version '{text}'");
            }
            part.parse::<u64>()
                .with_context(|| format!("parse version component '{part}'"))
        };
        Ok(Self {
            major: parse_part(parts[0])?,
            minor: parse_part(parts[1])?,
            patch: parse_part(parts[2])?,
        })
    }

    /// Exact parity with `mobileCode` in `tooling/release/mobile-code.ts`.
    pub fn mobile_code(self) -> Result<u64> {
        if self.minor >= 1_000 || self.patch >= 1_000 {
            bail!("minor and patch must each be below 1000 for mobile build code");
        }
        Ok(PHONE_BUILD_BASE + self.major * 1_000_000 + self.minor * 1_000 + self.patch)
    }

    /// Exact parity with `nextVersion` in `tooling/release/upgrade.ts`.
    pub fn next_patch(self) -> Result<Self> {
        let next = self.mobile_code()? + 1;
        let ordinal = next - PHONE_BUILD_BASE;
        let out = Self {
            major: ordinal / 1_000_000,
            minor: (ordinal / 1_000) % 1_000,
            patch: ordinal % 1_000,
        };
        if out.mobile_code()? != next {
            bail!("no next mobile build after {self}");
        }
        Ok(out)
    }
}

impl std::fmt::Display for SemVer {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}.{}.{}", self.major, self.minor, self.patch)
    }
}

/// Read all three version pins from a Tend checkout and ensure they agree.
pub fn read_agreed_pin(repo: &Path) -> Result<SemVer> {
    let install = extract_install_pin(
        &fs::read_to_string(repo.join(PIN_PATHS[0]))
            .with_context(|| format!("read {}", PIN_PATHS[0]))?,
    )
    .context("extract VERSION_PIN from packages/world/src/install.ts")?;
    let cargo_toml = extract_cargo_toml_pin(
        &fs::read_to_string(repo.join(PIN_PATHS[1]))
            .with_context(|| format!("read {}", PIN_PATHS[1]))?,
    )
    .context("extract tend-window version from native/shell/Cargo.toml")?;
    let cargo_lock = extract_cargo_lock_pin(
        &fs::read_to_string(repo.join(PIN_PATHS[2]))
            .with_context(|| format!("read {}", PIN_PATHS[2]))?,
    )
    .context("extract tend-window version from native/shell/Cargo.lock")?;

    if install != cargo_toml || install != cargo_lock {
        bail!(
            "version pins disagree: install.ts={install}, Cargo.toml={cargo_toml}, Cargo.lock={cargo_lock}"
        );
    }
    SemVer::parse(&install)
}

/// Repin all three version pin files inside a disposable checkout directory.
pub fn write_pins(repo: &Path, version: SemVer) -> Result<()> {
    let ver = version.to_string();

    let p0 = repo.join(PIN_PATHS[0]);
    let t0 = fs::read_to_string(&p0)?;
    let next0 = replace_install_pin(&t0, &ver)
        .context("repin packages/world/src/install.ts")?;
    fs::write(&p0, next0)?;

    let p1 = repo.join(PIN_PATHS[1]);
    let t1 = fs::read_to_string(&p1)?;
    let next1 = replace_cargo_toml_pin(&t1, &ver)
        .context("repin native/shell/Cargo.toml")?;
    fs::write(&p1, next1)?;

    let p2 = repo.join(PIN_PATHS[2]);
    let t2 = fs::read_to_string(&p2)?;
    let next2 = replace_cargo_lock_pin(&t2, &ver)
        .context("repin native/shell/Cargo.lock")?;
    fs::write(&p2, next2)?;

    Ok(())
}

fn extract_install_pin(text: &str) -> Option<String> {
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("export const VERSION_PIN = \"")
            && let Some(end) = rest.find('"')
        {
            return Some(rest[..end].to_string());
        }
    }
    None
}

fn replace_install_pin(text: &str, version: &str) -> Option<String> {
    let needle = "export const VERSION_PIN = \"";
    let start = text.find(needle)?;
    let val_start = start + needle.len();
    let val_end = val_start + text[val_start..].find('"')?;
    let mut out = String::with_capacity(text.len() + 8);
    out.push_str(&text[..val_start]);
    out.push_str(version);
    out.push_str(&text[val_end..]);
    Some(out)
}

fn extract_cargo_toml_pin(text: &str) -> Option<String> {
    let prefix = "[package]\nname = \"tend-window\"\nversion = \"";
    let start = text.find(prefix)? + prefix.len();
    let end = start + text[start..].find('"')?;
    Some(text[start..end].to_string())
}

fn replace_cargo_toml_pin(text: &str, version: &str) -> Option<String> {
    let prefix = "[package]\nname = \"tend-window\"\nversion = \"";
    let start = text.find(prefix)? + prefix.len();
    let end = start + text[start..].find('"')?;
    let mut out = String::with_capacity(text.len() + 8);
    out.push_str(&text[..start]);
    out.push_str(version);
    out.push_str(&text[end..]);
    Some(out)
}

fn extract_cargo_lock_pin(text: &str) -> Option<String> {
    let prefix = "name = \"tend-window\"\nversion = \"";
    let start = text.find(prefix)? + prefix.len();
    let end = start + text[start..].find('"')?;
    Some(text[start..end].to_string())
}

fn replace_cargo_lock_pin(text: &str, version: &str) -> Option<String> {
    let prefix = "name = \"tend-window\"\nversion = \"";
    let start = text.find(prefix)? + prefix.len();
    let end = start + text[start..].find('"')?;
    let mut out = String::with_capacity(text.len() + 8);
    out.push_str(&text[..start]);
    out.push_str(version);
    out.push_str(&text[end..]);
    Some(out)
}

#[derive(Debug, Clone, Serialize)]
pub struct RehearsalPlan {
    pub distribution: String,
    pub head_sha: String,
    pub pinned: SemVer,
    pub current: SemVer,
    pub baseline_ref: String,
    pub baseline_sha: String,
    pub published: bool,
    pub candidate_version: SemVer,
    pub next_version: SemVer,
    pub repin: bool,
    pub old_number: u64,
    pub build_number: u64,
    pub dirty_source_files: Vec<String>,
}

pub fn git_stdout(repo: &Path, args: &[&str]) -> Result<String> {
    let out = Command::new("git")
        .args(args)
        .current_dir(repo)
        .output()
        .with_context(|| format!("spawn git {}", args.join(" ")))?;
    if !out.status.success() {
        bail!(
            "git {} failed: {}",
            args.join(" "),
            String::from_utf8_lossy(&out.stderr).trim()
        );
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

pub fn dirty_source_files(repo: &Path) -> Result<Vec<String>> {
    let mut args = vec!["status", "--porcelain", "--untracked-files=all", "--"];
    args.extend_from_slice(SOURCE_FOLDERS);
    let out = git_stdout(repo, &args)?;
    Ok(out
        .lines()
        .filter(|l| !l.trim().is_empty())
        .map(|l| l.get(3..).unwrap_or(l).to_string())
        .collect())
}

/// Resolve the baseline release tag/commit and candidate/next rehearsal versions.
pub fn resolve_plan(
    repo: &Path,
    baseline_override: Option<&str>,
    distribution: Option<&str>,
    gh_path: Option<&Path>,
    force_local_baseline: bool,
) -> Result<RehearsalPlan> {
    let distribution = distribution
        .map(String::from)
        .or_else(|| std::env::var("DISTRIBUTION").ok().filter(|s| !s.is_empty()))
        .unwrap_or_else(|| DEFAULT_DISTRIBUTION.to_string());

    let head_sha = git_stdout(repo, &["rev-parse", "--verify", "HEAD^{commit}"])?;
    let pinned = read_agreed_pin(repo)?;
    let dirty = dirty_source_files(repo)?;

    let (baseline_ref, current, published) = if let Some(over) = baseline_override {
        let sha = git_stdout(repo, &["rev-parse", "--verify", &format!("{over}^{{commit}}")])?;
        let ver = if let Some(stripped) = over.strip_prefix('v') {
            SemVer::parse(stripped).unwrap_or(SemVer {
                major: 0,
                minor: 0,
                patch: 0,
            })
        } else {
            SemVer {
                major: 0,
                minor: 0,
                patch: 0,
            }
        };
        let is_pub = !force_local_baseline && over.starts_with('v') && ver.patch + ver.minor + ver.major > 0;
        (sha, ver, is_pub)
    } else if let Some(tag) = latest_published_tag(&distribution, gh_path).or_else(|| latest_local_tag(repo)) {
        let ver = SemVer::parse(tag.trim_start_matches('v'))?;
        let is_pub = !force_local_baseline && gh_path.is_some();
        (format!("refs/tags/{tag}"), ver, is_pub)
    } else {
        let bootstrap = fs::read_to_string(repo.join("tooling/release/bootstrap.commit"))
            .context("read tooling/release/bootstrap.commit")?
            .trim()
            .to_string();
        (
            bootstrap,
            SemVer {
                major: 0,
                minor: 0,
                patch: 0,
            },
            false,
        )
    };

    let baseline_sha = git_stdout(
        repo,
        &["rev-parse", "--verify", &format!("{baseline_ref}^{{commit}}")],
    )?;

    let repin = pinned <= current;
    let candidate_version = if repin {
        current.next_patch()?
    } else {
        pinned
    };
    let next_version = candidate_version.next_patch()?;
    let old_number = current.mobile_code()?;
    let build_number = candidate_version.mobile_code()?;

    Ok(RehearsalPlan {
        distribution,
        head_sha,
        pinned,
        current,
        baseline_ref,
        baseline_sha,
        published,
        candidate_version,
        next_version,
        repin,
        old_number,
        build_number,
        dirty_source_files: dirty,
    })
}

fn latest_published_tag(distribution: &str, gh_path: Option<&Path>) -> Option<String> {
    let gh = gh_path?;
    let out = Command::new(gh)
        .args([
            "release",
            "view",
            "--repo",
            distribution,
            "--json",
            "tagName",
            "--jq",
            ".tagName",
        ])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let tag = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if tag.starts_with('v') && SemVer::parse(&tag[1..]).is_ok() {
        Some(tag)
    } else {
        None
    }
}

fn latest_local_tag(repo: &Path) -> Option<String> {
    let out = git_stdout(repo, &["tag", "--list", "v*"]).ok()?;
    let mut best: Option<(SemVer, String)> = None;
    for line in out.lines() {
        let tag = line.trim();
        let Some(rest) = tag.strip_prefix('v') else {
            continue;
        };
        let Ok(ver) = SemVer::parse(rest) else {
            continue;
        };
        if best.as_ref().is_none_or(|(b, _)| ver > *b) {
            best = Some((ver, tag.to_string()));
        }
    }
    best.map(|(_, tag)| tag)
}

/// Resolve the production updater public key from env or GitHub repository variables.
pub fn resolve_updater_pubkey(gh_path: Option<&Path>) -> Option<String> {
    if let Ok(val) = std::env::var("TEND_UPDATER_PUBLIC_KEY")
        && !val.trim().is_empty()
    {
        return Some(val.trim().to_string());
    }
    let gh = gh_path?;
    let out = Command::new(gh)
        .args(["variable", "get", "TEND_UPDATER_PUBLIC_KEY"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (!text.is_empty()).then_some(text)
}

/// Parse `tooling/release/runtime-images.json` into `(distro, target) -> ghcr_digest`.
pub fn load_runtime_images(repo: &Path) -> Result<Vec<(String, String, String)>> {
    let path: PathBuf = repo.join("tooling/release/runtime-images.json");
    let raw = fs::read_to_string(&path)
        .with_context(|| format!("read {}", path.display()))?;
    let parsed: serde_json::Value = serde_json::from_str(&raw)?;
    let images = parsed
        .get("images")
        .and_then(|v| v.as_object())
        .context("runtime-images.json missing 'images' map")?;
    let mut out = Vec::new();
    for (key, val) in images {
        let Some(digest) = val.as_str() else {
            continue;
        };
        let mut parts = key.split_whitespace();
        let Some(distro) = parts.next() else {
            continue;
        };
        let Some(target) = parts.next() else {
            continue;
        };
        out.push((distro.to_string(), target.to_string(), digest.to_string()));
    }
    out.sort();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_and_mobile_code_match_upgrade_ts() {
        let v0 = SemVer::parse("0.0.0").unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(v0.mobile_code().unwrap_or_else(|e| panic!("{e}")), 2000);
        assert_eq!(
            v0.next_patch().unwrap_or_else(|e| panic!("{e}")).to_string(),
            "0.0.1"
        );

        let v20 = SemVer::parse("0.0.20").unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(v20.mobile_code().unwrap_or_else(|e| panic!("{e}")), 2020);
        assert_eq!(
            v20.next_patch().unwrap_or_else(|e| panic!("{e}")).to_string(),
            "0.0.21"
        );

        let rollover = SemVer::parse("0.0.999").unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            rollover
                .next_patch()
                .unwrap_or_else(|e| panic!("{e}"))
                .to_string(),
            "0.1.0"
        );

        assert!(SemVer::parse("01.0.0").is_err());
        assert!(SemVer::parse("0.0.1-rc1").is_err());
    }

    #[test]
    fn repinning_roundtrips_all_three_pin_formats() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        fs::create_dir_all(tmp.path().join("packages/world/src"))
            .unwrap_or_else(|e| panic!("{e}"));
        fs::create_dir_all(tmp.path().join("native/shell"))
            .unwrap_or_else(|e| panic!("{e}"));

        fs::write(
            tmp.path().join("packages/world/src/install.ts"),
            "export const VERSION_PIN = \"0.0.20\";\n",
        )
        .unwrap_or_else(|e| panic!("{e}"));
        fs::write(
            tmp.path().join("native/shell/Cargo.toml"),
            "[package]\nname = \"tend-window\"\nversion = \"0.0.20\"\nedition = \"2024\"\n",
        )
        .unwrap_or_else(|e| panic!("{e}"));
        fs::write(
            tmp.path().join("native/shell/Cargo.lock"),
            "[[package]]\nname = \"tend-window\"\nversion = \"0.0.20\"\n",
        )
        .unwrap_or_else(|e| panic!("{e}"));

        assert_eq!(
            read_agreed_pin(tmp.path())
                .unwrap_or_else(|e| panic!("{e}"))
                .to_string(),
            "0.0.20"
        );
        write_pins(tmp.path(), SemVer::parse("0.0.21").unwrap_or_else(|e| panic!("{e}")))
            .unwrap_or_else(|e| panic!("{e}"));
        assert_eq!(
            read_agreed_pin(tmp.path())
                .unwrap_or_else(|e| panic!("{e}"))
                .to_string(),
            "0.0.21"
        );
    }
}
