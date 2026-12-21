//! Local toolchain, repository, container, iOS, and Android environment discovery.

use std::collections::BTreeSet;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{Context, Result, bail};
use serde::Serialize;

use crate::apfs::{available_bytes, probe_apfs_clonefile};

const MIN_BUN: (u64, u64, u64) = (1, 5, 0);

#[derive(Debug, Clone, Serialize)]
pub struct ToolInfo {
    pub path: PathBuf,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct DockerInfo {
    pub path: PathBuf,
    pub server: Option<String>,
    pub arm64: bool,
    pub amd64: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AndroidInfo {
    pub sdk_root: PathBuf,
    pub build_tools: Option<PathBuf>,
    pub emulator: Option<PathBuf>,
    pub adb: Option<PathBuf>,
    pub system_image_arm64: bool,
    pub avds: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct IosInfo {
    pub xcrun: PathBuf,
    pub xcodegen: Option<PathBuf>,
    pub available_iphones: usize,
    pub available_ipads: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct Environment {
    pub repo_root: PathBuf,
    pub home: PathBuf,
    pub cache_dir: PathBuf,
    pub cache_free_bytes: Option<u64>,
    pub apfs_clonefile: bool,
    pub bun: Option<ToolInfo>,
    pub rustc: Option<ToolInfo>,
    pub cargo: Option<PathBuf>,
    pub gh: Option<ToolInfo>,
    pub docker: Option<DockerInfo>,
    pub ios: Option<IosInfo>,
    pub android: Option<AndroidInfo>,
}

impl Environment {
    pub fn discover(repo_override: Option<&Path>) -> Result<Self> {
        let repo_root = match repo_override {
            Some(p) => fs::canonicalize(p)
                .with_context(|| format!("resolve repo root {}", p.display()))?,
            None => find_repo_root()?,
        };
        let home = env::var_os("HOME")
            .map(PathBuf::from)
            .context("HOME is not set")?;
        let cache_dir = env::var_os("TEND_CD_CACHE_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| home.join(".cache").join("tend-cd"));
        fs::create_dir_all(&cache_dir)
            .with_context(|| format!("create cache dir {}", cache_dir.display()))?;

        let cache_free_bytes = available_bytes(&cache_dir);
        let apfs_clonefile = probe_apfs_clonefile(&cache_dir);
        let bun = find_qualifying_bun(&repo_root, &home);
        let rustc = find_rustc(&repo_root);
        let cargo = which("cargo");
        let gh = which("gh").map(|path| ToolInfo {
            version: command_first_line(&path, &["--version"], None),
            path,
        });
        let docker = discover_docker();
        let ios = discover_ios();
        let android = discover_android(&home);

        Ok(Self {
            repo_root,
            home,
            cache_dir,
            cache_free_bytes,
            apfs_clonefile,
            bun,
            rustc,
            cargo,
            gh,
            docker,
            ios,
            android,
        })
    }

    pub fn require_bun(&self) -> Result<&ToolInfo> {
        self.bun
            .as_ref()
            .context("no Bun >= 1.5.0 found; install the pinned toolchain with `mise install`")
    }

    pub fn require_cargo(&self) -> Result<&Path> {
        self.cargo
            .as_deref()
            .context("`cargo` not found on PATH")
    }

    /// Return a PATH string with the qualifying Bun binary directory prepended.
    pub fn augmented_path(&self) -> String {
        let current = env::var("PATH").unwrap_or_default();
        let mut parts: Vec<String> = Vec::new();
        if let Some(bun) = &self.bun
            && let Some(dir) = bun.path.parent()
        {
            parts.push(dir.display().to_string());
        }
        if let Some(android) = &self.android {
            parts.push(android.sdk_root.join("platform-tools").display().to_string());
            parts.push(android.sdk_root.join("emulator").display().to_string());
        }
        for piece in current.split(':').filter(|s| !s.is_empty()) {
            if !parts.iter().any(|existing| existing == piece) {
                parts.push(piece.to_string());
            }
        }
        parts.join(":")
    }
}

pub fn find_repo_root() -> Result<PathBuf> {
    let cwd = env::current_dir().context("read current directory")?;
    let output = Command::new("git")
        .args(["rev-parse", "--show-toplevel"])
        .current_dir(&cwd)
        .output()
        .context("run git rev-parse --show-toplevel")?;
    if !output.status.success() {
        bail!(
            "not inside a git repository ({})",
            String::from_utf8_lossy(&output.stderr).trim()
        );
    }
    let root = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
    fs::canonicalize(&root).with_context(|| format!("canonicalize repo root {}", root.display()))
}

pub fn which(program: &str) -> Option<PathBuf> {
    let path_var = env::var_os("PATH")?;
    for dir in env::split_paths(&path_var) {
        let candidate = dir.join(program);
        if is_executable(&candidate) {
            return Some(candidate);
        }
    }
    None
}

fn is_executable(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    match fs::metadata(path) {
        Ok(meta) => meta.is_file() && (meta.permissions().mode() & 0o111) != 0,
        Err(_) => false,
    }
}

fn command_first_line(program: &Path, args: &[&str], cwd: Option<&Path>) -> Option<String> {
    let mut cmd = Command::new(program);
    cmd.args(args);
    if let Some(dir) = cwd {
        cmd.current_dir(dir);
    }
    let out = cmd.output().ok()?;
    if !out.status.success() {
        return None;
    }
    String::from_utf8_lossy(&out.stdout)
        .lines()
        .next()
        .map(|line| line.trim().to_string())
        .filter(|s| !s.is_empty())
}

fn parse_version_triple(text: &str) -> Option<(u64, u64, u64)> {
    let token = text.split_whitespace().next()?;
    let mut parts = token.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.split('-').next()?.parse().ok()?;
    Some((major, minor, patch))
}

fn read_mise_pinned_bun(repo_root: &Path) -> Option<String> {
    let text = fs::read_to_string(repo_root.join("mise.toml")).ok()?;
    for line in text.lines() {
        let trimmed = line.trim();
        if let Some(rest) = trimmed.strip_prefix("bun")
            && let Some(rhs) = rest.trim_start().strip_prefix('=')
        {
            let value = rhs.trim().trim_matches('"');
            if !value.is_empty() {
                return Some(value.to_string());
            }
        }
    }
    None
}

/// Mirror `tooling/toolchain.ts` Bun >= 1.5.0 discovery order.
pub fn find_qualifying_bun(repo_root: &Path, home: &Path) -> Option<ToolInfo> {
    let pinned = read_mise_pinned_bun(repo_root);
    let bun_platform = if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    };
    let (bun_arch, node_arch) = if cfg!(target_arch = "aarch64") {
        ("aarch64", "arm64")
    } else {
        ("x64", "x64")
    };

    let mut candidates: Vec<PathBuf> = Vec::new();
    let mut seen: BTreeSet<PathBuf> = BTreeSet::new();
    let mut push = |p: PathBuf| {
        if seen.insert(p.clone()) {
            candidates.push(p);
        }
    };

    let mise_base = home.join(".local/share/mise/installs/bun");
    if let Some(ver) = &pinned {
        push(mise_base.join(ver).join("bin/bun"));
    }
    push(mise_base.join("latest/bin/bun"));
    if let Ok(entries) = fs::read_dir(&mise_base) {
        let mut names: Vec<String> = entries
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .collect();
        names.sort();
        names.reverse();
        for name in names {
            if name.chars().next().is_some_and(|c| c.is_ascii_digit()) {
                push(mise_base.join(&name).join("bin/bun"));
            }
        }
    }

    let cache_base = home.join(".cache");
    if let Some(ver) = &pinned {
        push(cache_base.join(format!("bun-{ver}")).join(format!("bun-{bun_platform}-{bun_arch}")).join("bun"));
        push(cache_base.join(format!("bun-{ver}")).join(format!("bun-{bun_platform}-{node_arch}")).join("bun"));
    }
    if let Ok(entries) = fs::read_dir(&cache_base) {
        let mut names: Vec<String> = entries
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
            .filter(|n| n.starts_with("bun-"))
            .collect();
        names.sort();
        names.reverse();
        for name in names {
            push(cache_base.join(&name).join(format!("bun-{bun_platform}-{bun_arch}")).join("bun"));
            push(cache_base.join(&name).join(format!("bun-{bun_platform}-{node_arch}")).join("bun"));
        }
    }

    if let Some(path_bun) = which("bun") {
        push(path_bun);
    }

    let mut fallback: Option<ToolInfo> = None;
    for candidate in candidates {
        if !is_executable(&candidate) {
            continue;
        }
        let Some(ver_str) = command_first_line(&candidate, &["--version"], None) else {
            continue;
        };
        let Some(triple) = parse_version_triple(&ver_str) else {
            continue;
        };
        if triple < MIN_BUN {
            continue;
        }
        if pinned.as_deref() == Some(ver_str.as_str()) {
            return Some(ToolInfo {
                path: candidate,
                version: Some(ver_str),
            });
        }
        if fallback.is_none() {
            fallback = Some(ToolInfo {
                path: candidate,
                version: Some(ver_str),
            });
        }
    }

    if let Some(mise) = which("mise")
        && let Some(mise_bun) = command_first_line(&mise, &["which", "bun"], Some(repo_root))
    {
        let path = PathBuf::from(mise_bun);
        if is_executable(&path)
            && let Some(ver_str) = command_first_line(&path, &["--version"], None)
            && parse_version_triple(&ver_str).is_some_and(|t| t >= MIN_BUN)
        {
            return Some(ToolInfo {
                path,
                version: Some(ver_str),
            });
        }
    }

    fallback
}

fn find_rustc(repo_root: &Path) -> Option<ToolInfo> {
    let path = which("rustc")?;
    let version = command_first_line(&path, &["--version"], Some(repo_root));
    Some(ToolInfo { path, version })
}

fn discover_docker() -> Option<DockerInfo> {
    let path = which("docker")?;
    let out = Command::new(&path)
        .args(["version", "--format", "{{.Server.Platform.Name}}|{{.Server.Arch}}"])
        .output()
        .ok()?;
    if !out.status.success() {
        return None;
    }
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    let server = text.split('|').next().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let arm64 = text.contains("arm64") || text.contains("aarch64");
    // Kiri / OrbStack / Docker Desktop on Apple Silicon support amd64 via Rosetta/binfmt.
    let amd64 = text.contains("amd64")
        || text.contains("x86_64")
        || server.as_deref().is_some_and(|s| s.contains("Kiri") || s.contains("OrbStack") || s.contains("Docker"));
    Some(DockerInfo {
        path,
        server,
        arm64,
        amd64,
    })
}

fn discover_ios() -> Option<IosInfo> {
    if !cfg!(target_os = "macos") {
        return None;
    }
    let xcrun = PathBuf::from("/usr/bin/xcrun");
    if !is_executable(&xcrun) {
        return None;
    }
    let xcodegen = which("xcodegen");
    let mut available_iphones = 0;
    let mut available_ipads = 0;
    if let Ok(out) = Command::new(&xcrun)
        .args(["simctl", "list", "devices", "available", "--json"])
        .output()
        && out.status.success()
        && let Ok(parsed) = serde_json::from_slice::<serde_json::Value>(&out.stdout)
        && let Some(devices) = parsed.get("devices").and_then(|v| v.as_object())
    {
        for (runtime, list) in devices {
            if !runtime.contains("iOS") {
                continue;
            }
            if let Some(arr) = list.as_array() {
                for item in arr {
                    if item.get("isAvailable").and_then(|v| v.as_bool()) != Some(true) {
                        continue;
                    }
                    let name = item.get("name").and_then(|v| v.as_str()).unwrap_or("");
                    if name.contains("iPhone") {
                        available_iphones += 1;
                    } else if name.contains("iPad") {
                        available_ipads += 1;
                    }
                }
            }
        }
    }
    Some(IosInfo {
        xcrun,
        xcodegen,
        available_iphones,
        available_ipads,
    })
}

fn discover_android(home: &Path) -> Option<AndroidInfo> {
    let mut roots: Vec<PathBuf> = Vec::new();
    for var in ["ANDROID_HOME", "ANDROID_SDK_ROOT"] {
        if let Some(val) = env::var_os(var)
            && !val.is_empty()
        {
            roots.push(PathBuf::from(val));
        }
    }
    roots.push(PathBuf::from("/opt/homebrew/share/android-commandlinetools"));
    roots.push(home.join("Library/Android/sdk"));
    roots.push(home.join("Android/Sdk"));

    let sdk_root = roots.into_iter().find(|p| p.is_dir())?;
    let build_tools = {
        let p = sdk_root.join("build-tools/35.0.0");
        p.is_dir().then_some(p)
    };
    let emulator = {
        let p = sdk_root.join("emulator/emulator");
        is_executable(&p).then_some(p)
    };
    let adb = {
        let p = sdk_root.join("platform-tools/adb");
        if is_executable(&p) {
            Some(p)
        } else {
            which("adb")
        }
    };
    let system_image_arm64 = sdk_root
        .join("system-images/android-35/google_apis/arm64-v8a/system.img")
        .is_file();
    let avds = emulator
        .as_ref()
        .and_then(|emu| {
            let out = Command::new(emu).arg("-list-avds").output().ok()?;
            if !out.status.success() {
                return None;
            }
            Some(
                String::from_utf8_lossy(&out.stdout)
                    .lines()
                    .map(|l| l.trim().to_string())
                    .filter(|l| !l.is_empty())
                    .collect(),
            )
        })
        .unwrap_or_default();

    Some(AndroidInfo {
        sdk_root,
        build_tools,
        emulator,
        adb,
        system_image_arm64,
        avds,
    })
}
