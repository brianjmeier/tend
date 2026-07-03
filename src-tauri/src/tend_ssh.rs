// tend_ssh.rs
//
// `tend_ssh_hosts` — list the host aliases declared in the user's
// `~/.ssh/config` (each with its resolved `HostName`, when present), so the
// Add-remote modal can show a Codex-style picker — pick a host from the list
// instead of retyping a target — and surface the resolved address as a subtitle.
//
// The config parser is ADAPTED (behavior-preserving for the alias list) from the
// Terrarium (biome) package's `src-tauri/src/ssh.rs` host-listing functions, with
// per-block `HostName` capture added on top. It is pure
// std fs/path/string code with no Terrarium types or deps: it reads `Host` lines
// (skipping the `*`/`?`/`!` glob patterns that are not concrete aliases) and
// follows `Include` directives (files, directories, and `*` globs), guarding
// against include cycles via a `visited` set. Order is first-seen; the command
// dedupes while preserving that order.
//
// We deliberately did NOT copy `parse_ssh_g_output` or any connection-specific
// resolution — this module only LISTS config hosts; it never connects.

use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};

#[derive(Debug)]
pub struct SshError {
    pub code: String,
    pub message: String,
}

impl SshError {
    fn new(code: &str, message: impl Into<String>) -> Self {
        Self {
            code: code.to_string(),
            message: message.into(),
        }
    }
}

/// One host alias from `~/.ssh/config`, paired with its block's resolved
/// `HostName` (when the block declares one) so the Add-remote list can show a
/// subtitle — e.g. `orb` with `127.0.0.1` underneath — the way Codex does.
#[derive(Debug, Clone, PartialEq)]
pub struct SshHostEntry {
    pub host: String,
    pub hostname: Option<String>,
}

/// Backend command entrypoint. Resolves the config path (request `configPath`
/// override, else `$HOME/.ssh/config`), lists the host entries, dedupes by alias
/// while preserving first-seen order, and returns
/// `{ "hosts": [{ "host", "hostname"? }, ...] }`.
pub fn ssh_hosts(request: &Value) -> Result<Value, SshError> {
    let config_path = resolve_config_path(request)?;
    let hosts: Vec<Value> = dedupe_preserve_order(list_ssh_config_hosts(&config_path))
        .into_iter()
        .map(|entry| match entry.hostname {
            Some(hostname) => json!({ "host": entry.host, "hostname": hostname }),
            None => json!({ "host": entry.host }),
        })
        .collect();
    Ok(json!({ "hosts": hosts }))
}

/// `configPath` (optional, string) overrides the default for tests; otherwise
/// the default is `$HOME/.ssh/config`. If neither a `configPath` nor `HOME` is
/// available we cannot point at a config file at all.
fn resolve_config_path(request: &Value) -> Result<PathBuf, SshError> {
    if let Some(path) = request
        .get("configPath")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        return Ok(PathBuf::from(path));
    }
    let home = std::env::var("HOME").map_err(|_| {
        SshError::new(
            "HOME_UNAVAILABLE",
            "HOME is not set; cannot locate ~/.ssh/config",
        )
    })?;
    Ok(PathBuf::from(home).join(".ssh").join("config"))
}

/// Dedupe by alias while preserving first-seen order (a host can be declared,
/// then also pulled in via an Include). The first occurrence wins, so an alias
/// keeps the `HostName` from where it was first declared.
fn dedupe_preserve_order(entries: Vec<SshHostEntry>) -> Vec<SshHostEntry> {
    let mut seen = std::collections::HashSet::new();
    entries
        .into_iter()
        .filter(|entry| seen.insert(entry.host.clone()))
        .collect()
}

// --- Copied from Terrarium biome/src-tauri/src/ssh.rs (host LISTING only) ---

pub fn list_ssh_config_hosts(config_path: &Path) -> Vec<SshHostEntry> {
    let Ok(content) = fs::read_to_string(config_path) else {
        return vec![];
    };
    let config_dir = config_path.parent().unwrap_or_else(|| Path::new("."));
    parse_ssh_config_hosts(&content, config_dir, &mut Vec::new())
}

/// Push one entry per alias in the just-finished `Host` block, stamping each with
/// the block's `HostName` (a `HostName` directive applies to every pattern in its
/// block). Called at each block boundary — the next `Host`/`Include` line, or EOF.
fn flush_block(entries: &mut Vec<SshHostEntry>, aliases: &[String], hostname: &Option<String>) {
    for alias in aliases {
        entries.push(SshHostEntry {
            host: alias.clone(),
            hostname: hostname.clone(),
        });
    }
}

pub fn parse_ssh_config_hosts(
    content: &str,
    config_dir: &Path,
    visited: &mut Vec<PathBuf>,
) -> Vec<SshHostEntry> {
    let mut entries = Vec::new();
    // Aliases + HostName of the block currently being read, flushed at each
    // boundary so a `HostName` line attaches to the `Host` it belongs to.
    let mut aliases: Vec<String> = Vec::new();
    let mut hostname: Option<String> = None;
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        if let Some(rest) = strip_keyword(trimmed, "Include") {
            flush_block(&mut entries, &aliases, &hostname);
            aliases = Vec::new();
            hostname = None;
            let raw_pattern = strip_inline_comment(rest);
            let mut pattern = expand_home(&raw_pattern, config_dir);
            if !pattern.is_absolute() {
                pattern = config_dir.join(pattern);
            }
            entries.extend(read_include_hosts(&pattern, visited));
            continue;
        }

        if let Some(rest) = strip_keyword(trimmed, "Host") {
            flush_block(&mut entries, &aliases, &hostname);
            aliases = Vec::new();
            hostname = None;
            let value = strip_inline_comment(rest);
            for host in value.split_whitespace() {
                if host.is_empty()
                    || host.contains('*')
                    || host.contains('?')
                    || host.starts_with('!')
                {
                    continue;
                }
                aliases.push(host.to_string());
            }
            continue;
        }

        // A `Match` block opens a new, conditional scope. End the current Host
        // block so a `HostName` inside the Match does not bleed onto the previous
        // Host's aliases. We don't list Match-scoped hosts (no concrete alias),
        // so the block itself contributes nothing.
        if strip_keyword(trimmed, "Match").is_some() {
            flush_block(&mut entries, &aliases, &hostname);
            aliases = Vec::new();
            hostname = None;
            continue;
        }

        if let Some(rest) = strip_keyword(trimmed, "HostName") {
            // Only meaningful inside a concrete (non-glob) Host block.
            if !aliases.is_empty() {
                let value = strip_inline_comment(rest);
                if !value.is_empty() {
                    hostname = Some(value);
                }
            }
        }
    }
    flush_block(&mut entries, &aliases, &hostname);
    entries
}

fn read_include_hosts(pattern: &Path, visited: &mut Vec<PathBuf>) -> Vec<SshHostEntry> {
    if visited.iter().any(|entry| entry == pattern) {
        return vec![];
    }
    visited.push(pattern.to_path_buf());

    let mut hosts = Vec::new();
    if let Ok(metadata) = fs::metadata(pattern) {
        if metadata.is_dir() {
            if let Ok(entries) = fs::read_dir(pattern) {
                for entry in entries.flatten() {
                    if let Ok(content) = fs::read_to_string(entry.path()) {
                        hosts.extend(parse_ssh_config_hosts(&content, pattern, visited));
                    }
                }
            }
        } else if let Ok(content) = fs::read_to_string(pattern) {
            hosts.extend(parse_ssh_config_hosts(
                &content,
                pattern.parent().unwrap_or_else(|| Path::new(".")),
                visited,
            ));
        }
        return hosts;
    }

    let Some(file_name) = pattern.file_name().and_then(|value| value.to_str()) else {
        return hosts;
    };
    if !file_name.contains('*') {
        return hosts;
    }

    let Some(dir) = pattern.parent() else {
        return hosts;
    };
    let prefix_suffix: Vec<&str> = file_name.split('*').collect();
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let Some(name) = entry.file_name().to_str().map(ToString::to_string) else {
                continue;
            };
            if wildcard_match(&name, &prefix_suffix) {
                if let Ok(content) = fs::read_to_string(entry.path()) {
                    hosts.extend(parse_ssh_config_hosts(&content, dir, visited));
                }
            }
        }
    }
    hosts
}

fn wildcard_match(name: &str, parts: &[&str]) -> bool {
    if parts.len() == 1 {
        return name == parts[0];
    }
    let mut rest = name;
    for (index, part) in parts.iter().enumerate() {
        if part.is_empty() {
            continue;
        }
        if index == 0 {
            if !rest.starts_with(part) {
                return false;
            }
            rest = &rest[part.len()..];
        } else if let Some(position) = rest.find(part) {
            rest = &rest[position + part.len()..];
        } else {
            return false;
        }
    }
    parts
        .last()
        .is_none_or(|last| last.is_empty() || name.ends_with(last))
}

fn strip_keyword<'a>(line: &'a str, keyword: &str) -> Option<&'a str> {
    let (first, rest) = line.split_once(char::is_whitespace)?;
    if first.eq_ignore_ascii_case(keyword) {
        Some(rest.trim())
    } else {
        None
    }
}

fn strip_inline_comment(value: &str) -> String {
    value
        .find(" #")
        .map(|index| value[..index].trim().to_string())
        .unwrap_or_else(|| value.trim().to_string())
}

fn expand_home(value: &str, config_dir: &Path) -> PathBuf {
    if let Some(tail) = value.strip_prefix("~/") {
        return home_dir_fallback(config_dir).join(tail);
    }
    PathBuf::from(value)
}

fn home_dir_fallback(config_dir: &Path) -> PathBuf {
    std::env::var("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| config_dir.to_path_buf())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_root(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("contexts-ssh-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    // Copied + adapted from Terrarium's `parses_ssh_config_hosts_and_includes`.
    // Glob/negation patterns drop; concrete aliases survive, in first-seen order.
    #[test]
    fn parses_ssh_config_hosts_and_includes() {
        let root = temp_root("ssh-config");
        fs::create_dir_all(root.join("conf.d")).unwrap();
        fs::write(
            root.join("conf.d/extra.conf"),
            "Host included !skip *.wild maybe?\n",
        )
        .unwrap();
        let entries = parse_ssh_config_hosts(
            "Host devbox prod # comment\nInclude conf.d/*\nHost *.ignored\n",
            &root,
            &mut Vec::new(),
        );

        let names: Vec<&str> = entries.iter().map(|entry| entry.host.as_str()).collect();
        assert_eq!(names, vec!["devbox", "prod", "included"]);
        // No HostName directives here, so every entry's subtitle is absent.
        assert!(entries.iter().all(|entry| entry.hostname.is_none()));
        fs::remove_dir_all(root).ok();
    }

    // A `HostName` directive applies to every alias in its `Host` block and is
    // surfaced as the entry's subtitle.
    #[test]
    fn captures_hostname_per_block() {
        let root = temp_root("hostname");
        let entries = parse_ssh_config_hosts(
            "Host orb gateway\n\tHostName 127.0.0.1\n\tUser brian\nHost bare\n",
            &root,
            &mut Vec::new(),
        );
        assert_eq!(
            entries,
            vec![
                SshHostEntry { host: "orb".into(), hostname: Some("127.0.0.1".into()) },
                SshHostEntry { host: "gateway".into(), hostname: Some("127.0.0.1".into()) },
                SshHostEntry { host: "bare".into(), hostname: None },
            ]
        );
        fs::remove_dir_all(root).ok();
    }

    // A `Match` block opens a conditional scope; its `HostName` must NOT bleed
    // onto the preceding `Host`, and Match contributes no listable host.
    #[test]
    fn match_block_hostname_does_not_bleed_into_prior_host() {
        let root = temp_root("match");
        let entries = parse_ssh_config_hosts(
            "Host alpha\n\tHostName 1.1.1.1\nMatch host beta\n\tHostName 9.9.9.9\nHost gamma\n",
            &root,
            &mut Vec::new(),
        );
        assert_eq!(
            entries,
            vec![
                SshHostEntry { host: "alpha".into(), hostname: Some("1.1.1.1".into()) },
                SshHostEntry { host: "gamma".into(), hostname: None },
            ],
            "alpha keeps its own HostName; the Match-scoped HostName is discarded"
        );
        fs::remove_dir_all(root).ok();
    }

    // Dedupe keeps the FIRST occurrence even when a later duplicate carries a
    // HostName the first lacked — matching ssh's "first value wins" semantics.
    #[test]
    fn dedupe_keeps_first_occurrence_even_when_bare() {
        let entries = dedupe_preserve_order(vec![
            SshHostEntry { host: "box".into(), hostname: None },
            SshHostEntry { host: "box".into(), hostname: Some("5.5.5.5".into()) },
            SshHostEntry { host: "other".into(), hostname: Some("6.6.6.6".into()) },
        ]);
        assert_eq!(
            entries,
            vec![
                SshHostEntry { host: "box".into(), hostname: None },
                SshHostEntry { host: "other".into(), hostname: Some("6.6.6.6".into()) },
            ]
        );
    }

    // The command contract: reads a `configPath` override, returns
    // `{ "hosts": [{ host, hostname? }] }`, carries each block's HostName, and
    // dedupes by alias while preserving first-seen order.
    #[test]
    fn ssh_hosts_command_lists_and_dedupes_from_config_path() {
        let root = temp_root("command");
        let config = root.join("config");
        // `devbox` is declared directly (with a HostName) AND again in an include,
        // so the dedupe must collapse it — keeping the first, hostname-bearing
        // occurrence — while preserving first-seen order. `*` patterns drop.
        fs::create_dir_all(root.join("conf.d")).unwrap();
        fs::write(root.join("conf.d/extra.conf"), "Host devbox staging\n").unwrap();
        fs::write(
            &config,
            "Host devbox prod\n\tHostName 10.0.0.5\nInclude conf.d/*\nHost *.glob\n",
        )
        .unwrap();

        let result = ssh_hosts(&json!({ "configPath": config.to_string_lossy() }))
            .expect("ssh_hosts succeeds");
        assert_eq!(
            result["hosts"],
            json!([
                { "host": "devbox", "hostname": "10.0.0.5" },
                { "host": "prod", "hostname": "10.0.0.5" },
                { "host": "staging" },
            ]),
            "dedupes devbox (keeping its HostName), drops glob, preserves order"
        );
        fs::remove_dir_all(root).ok();
    }

    // A missing config file degrades to an empty list (not an error), so the UI
    // can show "no hosts" rather than break.
    #[test]
    fn ssh_hosts_command_returns_empty_for_missing_config() {
        let root = temp_root("missing");
        let config = root.join("does-not-exist");
        let result = ssh_hosts(&json!({ "configPath": config.to_string_lossy() }))
            .expect("ssh_hosts succeeds for missing config");
        assert_eq!(result["hosts"], json!([]));
        fs::remove_dir_all(root).ok();
    }
}
