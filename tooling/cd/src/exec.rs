//! Async Tokio command execution helpers with log capture, timeouts, and concise failure tails.

use std::ffi::OsStr;
use std::fs::{self, File};
use std::io::Write;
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
            if let Some(parent) = log_path.parent() {
                drop(fs::create_dir_all(parent));
            }
            if let Ok(mut f) = File::create(log_path) {
                drop(writeln!(
                    f,
                    "$ {} {}\n(cwd: {}, exit: {}, elapsed: {:.2}s)\n",
                    self.program.to_string_lossy(),
                    self.args.join(" "),
                    self.cwd.display(),
                    status_code,
                    elapsed.as_secs_f64()
                ));
                if !stdout.is_empty() {
                    drop(writeln!(f, "--- stdout ---\n{stdout}"));
                }
                if !stderr.is_empty() {
                    drop(writeln!(f, "--- stderr ---\n{stderr}"));
                }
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
            let tail = tail_lines(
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
