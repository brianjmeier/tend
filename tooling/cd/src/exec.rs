//! Async Tokio command execution helpers with log capture, timeouts, and concise failure tails.

use std::ffi::OsStr;
use std::fs;
use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use tokio::process::Command;

#[derive(Debug, Clone)]
pub struct CmdResult {
    pub status_code: i32,
    pub stdout: String,
    pub stderr: String,
    pub elapsed: Duration,
}

pub struct CmdSpec {
    pub program: std::ffi::OsString,
    pub args: Vec<String>,
    pub cwd: std::path::PathBuf,
    pub envs: Vec<(String, String)>,
    pub log_file: Option<std::path::PathBuf>,
    pub timeout: Option<Duration>,
}

impl CmdSpec {
    pub fn new(program: impl AsRef<OsStr>, cwd: &Path) -> Self {
        Self {
            program: program.as_ref().to_os_string(),
            args: Vec::new(),
            cwd: cwd.to_path_buf(),
            envs: Vec::new(),
            log_file: None,
            timeout: None,
        }
    }

    pub fn arg(mut self, a: impl Into<String>) -> Self {
        self.args.push(a.into());
        self
    }

    pub fn args<I, S>(mut self, iter: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.args.extend(iter.into_iter().map(Into::into));
        self
    }

    pub fn env(mut self, k: impl Into<String>, v: impl Into<String>) -> Self {
        self.envs.push((k.into(), v.into()));
        self
    }

    pub fn log_file(mut self, path: impl Into<std::path::PathBuf>) -> Self {
        self.log_file = Some(path.into());
        self
    }

    pub fn timeout(mut self, duration: Duration) -> Self {
        self.timeout = Some(duration);
        self
    }

    pub async fn run(self) -> Result<CmdResult> {
        let started = Instant::now();
        let mut cmd = Command::new(&self.program);
        cmd.args(&self.args)
            .current_dir(&self.cwd)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        for (k, v) in &self.envs {
            cmd.env(k, v);
        }

        let child = cmd
            .spawn()
            .with_context(|| format!("spawn {}", self.program.to_string_lossy()))?;

        let output = match self.timeout {
            Some(limit) => tokio::time::timeout(limit, child.wait_with_output())
                .await
                .with_context(|| {
                    format!(
                        "{} timed out after {}s",
                        self.program.to_string_lossy(),
                        limit.as_secs()
                    )
                })?
                .with_context(|| format!("wait on {}", self.program.to_string_lossy()))?,
            None => child
                .wait_with_output()
                .await
                .with_context(|| format!("wait on {}", self.program.to_string_lossy()))?,
        };

        let elapsed = started.elapsed();
        let stdout = String::from_utf8_lossy(&output.stdout).to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).to_string();
        let status_code = output.status.code().unwrap_or(-1);

        if let Some(log_path) = &self.log_file {
            let mut log = format!(
                "$ {} {}\n(cwd: {}, exit: {}, elapsed: {:.2}s)\n\n",
                self.program.to_string_lossy(),
                self.args.join(" "),
                self.cwd.display(),
                status_code,
                elapsed.as_secs_f64()
            );
            if !stdout.is_empty() {
                log.push_str(&format!("--- stdout ---\n{stdout}\n"));
            }
            if !stderr.is_empty() {
                log.push_str(&format!("--- stderr ---\n{stderr}\n"));
            }
            if let Err(err) = write_log(log_path, &log) {
                eprintln!("warning: could not write {}: {err}", log_path.display());
            }
        }

        Ok(CmdResult {
            status_code,
            stdout,
            stderr,
            elapsed,
        })
    }

    pub async fn run_checked(self, label: &str) -> Result<CmdResult> {
        let log_note = self
            .log_file
            .as_ref()
            .map(|p| format!(" (log: {})", p.display()))
            .unwrap_or_default();
        let res = self.run().await?;
        if res.status_code != 0 {
            let tail = failure_summary(
                if !res.stderr.trim().is_empty() {
                    &res.stderr
                } else {
                    &res.stdout
                },
                20,
            );
            bail!("{label} exited with code {}{log_note}:\n{tail}", res.status_code);
        }
        Ok(res)
    }
}

fn write_log(path: &Path, text: &str) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::write(path, text)
}

/// The last `max_lines` lines, led by any earlier line in which a release script
/// named its cause (`<script> failed: …` or `<script> refused: …`), since those
/// scripts print their evidence after the cause.
fn failure_summary(text: &str, max_lines: usize) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    lines[..start]
        .iter()
        .filter(|line| line.contains(" failed: ") || line.contains(" refused: "))
        .chain(&lines[start..])
        .copied()
        .collect::<Vec<_>>()
        .join("\n")
}

pub fn tail_lines(text: &str, max_lines: usize) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let start = lines.len().saturating_sub(max_lines);
    lines[start..].join("\n")
}

/// Format a `Duration` cleanly (e.g. `420ms`, `14.3s`, `2m 18s`).
pub fn fmt_duration(d: Duration) -> String {
    let secs = d.as_secs_f64();
    if secs < 1.0 {
        format!("{}ms", d.as_millis())
    } else if secs < 60.0 {
        format!("{secs:.1}s")
    } else {
        let mins = d.as_secs() / 60;
        let rem = d.as_secs() % 60;
        format!("{mins}m {rem:02}s")
    }
}

#[cfg(test)]
mod tests {
    use super::failure_summary;

    #[test]
    fn failure_summary_keeps_a_cause_printed_before_long_evidence() {
        let evidence: Vec<String> = (0..60).map(|n| format!("t = {n}s step")).collect();
        let text = format!(
            "booting\nmobile-upgrade failed: no space left\n{}",
            evidence.join("\n")
        );

        let summary = failure_summary(&text, 2);

        assert_eq!(
            summary,
            "mobile-upgrade failed: no space left\nt = 58s step\nt = 59s step"
        );
    }

    #[test]
    fn failure_summary_says_a_cause_in_the_tail_once() {
        assert_eq!(
            failure_summary("one\ntwo\nx failed: y", 2),
            "two\nx failed: y"
        );
    }
}
