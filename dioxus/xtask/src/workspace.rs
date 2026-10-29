//! The workspace as its manifests declare it: every member, what kind of crate it is, and what each
//! of its dependencies points at.

use std::fs;
use std::path::{Component, Path, PathBuf};

use toml::{Table, Value};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Core,
    /// A composition root: R1 (the app), R2 (the daemon) and the helper.
    Root,
    Adapter,
    Tool,
    Scarf,
    /// The checks and the acceptance crate.
    Other,
}

pub const ROOTS: &[&str] = &["crates/tend-app", "crates/tend-daemon", "crates/tend-helper"];

/// What a member is, from where it lives.
pub fn kind_of(dir: &str) -> Kind {
    if ROOTS.contains(&dir) {
        Kind::Root
    } else if dir.starts_with("crates/") {
        Kind::Core
    } else if dir.starts_with("adapters/") {
        Kind::Adapter
    } else if dir.starts_with("tools/") {
        Kind::Tool
    } else if dir.starts_with("scarves/") {
        Kind::Scarf
    } else {
        Kind::Other
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum On {
    /// Another member, by its folder relative to the workspace.
    Member(String),
    /// A third-party crate; `declared` when it comes from `[workspace.dependencies]`.
    ThirdParty { declared: bool },
}

#[derive(Debug, Clone)]
pub struct Dep {
    pub key: String,
    /// Named under `[dev-dependencies]`: only the member's own tests build it.
    pub dev: bool,
    pub on: On,
}

#[derive(Debug, Clone)]
pub struct Member {
    pub name: String,
    /// Relative to the workspace, with `/` separators (`crates/tend-sdk`).
    pub dir: String,
    pub kind: Kind,
    pub deps: Vec<Dep>,
}

#[derive(Debug, Clone)]
pub struct Workspace {
    pub root: PathBuf,
    pub members: Vec<Member>,
}

/// Every `.rs` file under `dir`, sorted, skipping build output and fixture workspaces.
pub fn rust_files(dir: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let mut folders = vec![dir.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in fs::read_dir(&folder).into_iter().flatten().flatten() {
            let path = entry.path();
            if path.is_dir() {
                if !matches!(entry.file_name().to_str(), Some("target" | ".cache" | "fixtures")) {
                    folders.push(path);
                }
            } else if path.extension().is_some_and(|e| e == "rs") {
                found.push(path);
            }
        }
    }
    found.sort();
    found
}

fn read_table(path: &Path) -> Result<Table, String> {
    let text = fs::read_to_string(path).map_err(|error| format!("{}: {error}", path.display()))?;
    text.parse::<Table>().map_err(|error| format!("{}: {error}", path.display()))
}

/// `dir` relative to `root`, with `..` resolved and `/` separators.
fn relative(root: &Path, dir: &Path) -> String {
    let mut parts: Vec<String> = Vec::new();
    for component in dir.strip_prefix(root).unwrap_or(dir).components() {
        match component {
            Component::ParentDir => {
                parts.pop();
            }
            Component::Normal(part) => parts.push(part.to_string_lossy().into_owned()),
            _ => {}
        }
    }
    parts.join("/")
}

fn member_dirs(root: &Path, patterns: &[Value]) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    for pattern in patterns.iter().filter_map(Value::as_str) {
        match pattern.strip_suffix("/*") {
            Some(parent) => {
                let mut found: Vec<PathBuf> = fs::read_dir(root.join(parent))
                    .into_iter()
                    .flatten()
                    .flatten()
                    .map(|entry| entry.path())
                    .filter(|path| path.join("Cargo.toml").is_file())
                    .collect();
                found.sort();
                dirs.extend(found);
            }
            None => dirs.push(root.join(pattern)),
        }
    }
    dirs
}

/// Each dependency table, with whether it is `[dev-dependencies]`.
fn dependency_tables(manifest: &Table) -> Vec<(bool, &Table)> {
    const SECTIONS: [(&str, bool); 3] = [("dependencies", false), ("dev-dependencies", true), ("build-dependencies", false)];
    let mut tables: Vec<(bool, &Table)> = SECTIONS.iter().filter_map(|&(s, dev)| manifest.get(s).and_then(Value::as_table).map(|t| (dev, t))).collect();
    for target in manifest.get("target").and_then(Value::as_table).into_iter().flat_map(Table::values) {
        tables.extend(SECTIONS.iter().filter_map(|&(s, dev)| target.get(s).and_then(Value::as_table).map(|t| (dev, t))));
    }
    tables
}

/// Reads the workspace at `root`.
pub fn load(root: &Path) -> Result<Workspace, String> {
    let manifest = read_table(&root.join("Cargo.toml"))?;
    let workspace = manifest.get("workspace").and_then(Value::as_table).ok_or("the root manifest has no [workspace]")?;
    let shared = workspace.get("dependencies").and_then(Value::as_table).cloned().unwrap_or_default();
    let patterns = workspace.get("members").and_then(Value::as_array).cloned().unwrap_or_default();
    let mut members = Vec::new();
    for dir in member_dirs(root, &patterns) {
        let member = read_table(&dir.join("Cargo.toml"))?;
        let name = member.get("package").and_then(|p| p.get("name")).and_then(Value::as_str).unwrap_or_default().to_owned();
        let deps = dependency_tables(&member)
            .into_iter()
            .flat_map(|(dev, table)| table.iter().map(move |(key, spec)| (dev, key, spec)))
            .map(|(dev, key, spec)| Dep { key: key.clone(), dev, on: resolve(root, &dir, key, spec, &shared) })
            .collect();
        let dir = relative(root, &dir);
        members.push(Member { name, kind: kind_of(&dir), dir, deps });
    }
    Ok(Workspace { root: root.to_path_buf(), members })
}

fn resolve(root: &Path, dir: &Path, key: &str, spec: &Value, shared: &Table) -> On {
    let path_of = |base: &Path, spec: &Value| spec.get("path").and_then(Value::as_str).map(|p| On::Member(relative(root, &base.join(p))));
    if spec.get("workspace").and_then(Value::as_bool) == Some(true) {
        return match shared.get(key) {
            Some(declared) => path_of(root, declared).unwrap_or(On::ThirdParty { declared: true }),
            None => On::ThirdParty { declared: false },
        };
    }
    path_of(dir, spec).unwrap_or(On::ThirdParty { declared: false })
}
