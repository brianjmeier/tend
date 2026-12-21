//! Async Tokio command execution helpers with log capture, timeouts, and concise failure tails.

use std::ffi::OsStr;
use std::fs;
use std::path::Path;
use std::process::Stdio;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::{Child, Command};
use tokio::sync::watch;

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

        let program = self.program.to_string_lossy().to_string();
        let mut child = cmd.spawn().with_context(|| format!("spawn {program}"))?;
        let stdout = Captured::from(child.stdout.take());
        let stderr = Captured::from(child.stderr.take());

        let finished = match self.timeout {
            Some(limit) => tokio::time::timeout(limit, child.wait()).await.ok(),
            None => Some(child.wait().await),
        };
        let ran_for = started.elapsed();
        if finished.is_none() {
            stop_tree(&mut child, STOP_GRACE).await;
        }
        let last_words = async {
            stdout.ended().await;
            stderr.ended().await;
        };
        drop(tokio::time::timeout(PIPE_GRACE, last_words).await);

        let status_code = match &finished {
            Some(status) => status
                .as_ref()
                .map_err(|err| anyhow::anyhow!("wait on {program}: {err}"))?
                .code()
                .unwrap_or(-1),
            None => -1,
        };
        let result = CmdResult {
            status_code,
            stdout: stdout.text(),
            stderr: stderr.text(),
            elapsed: ran_for,
        };
        self.write_log(&result, finished.is_none());

        if finished.is_none() {
            bail!(
                "{program} timed out after {}{}:\n{}",
                fmt_duration(ran_for),
                self.log_note(),
                result.failure_summary()
            );
        }
        Ok(result)
    }

    fn log_note(&self) -> String {
        self.log_file
            .as_ref()
            .map(|p| format!(" (log: {})", p.display()))
            .unwrap_or_default()
    }

    fn write_log(&self, result: &CmdResult, timed_out: bool) {
        let Some(path) = &self.log_file else {
            return;
        };
        let outcome = if timed_out {
            "timed out".to_string()
        } else {
            format!("exit: {}", result.status_code)
        };
        let mut log = format!(
            "$ {} {}\n(cwd: {}, {outcome}, elapsed: {:.2}s)\n\n",
            self.program.to_string_lossy(),
            self.args.join(" "),
            self.cwd.display(),
            result.elapsed.as_secs_f64()
        );
        if !result.stdout.is_empty() {
            log.push_str(&format!("--- stdout ---\n{}\n", result.stdout));
        }
        if !result.stderr.is_empty() {
            log.push_str(&format!("--- stderr ---\n{}\n", result.stderr));
        }
        let written = path
            .parent()
            .map_or(Ok(()), fs::create_dir_all)
            .and_then(|()| fs::write(path, log));
        if let Err(err) = written {
            eprintln!("warning: could not write {}: {err}", path.display());
        }
    }

    pub async fn run_checked(self, label: &str) -> Result<CmdResult> {
        let log_note = self.log_note();
        let res = self.run().await.with_context(|| label.to_string())?;
        if res.status_code != 0 {
            bail!(
                "{label} exited with code {}{log_note}:\n{}",
                res.status_code,
                res.failure_summary()
            );
        }
        Ok(res)
    }
}

impl CmdResult {
    fn failure_summary(&self) -> String {
        let said = if self.stderr.trim().is_empty() {
            &self.stdout
        } else {
            &self.stderr
        };
        failure_summary(said, 20)
    }
}

/// How long a timed-out command gets to clean up. The mobile scripts delete
/// their simulator or emulator on SIGTERM, which takes several seconds.
const STOP_GRACE: Duration = Duration::from_secs(90);

/// How long to read on once a command has ended. A process it left running can
/// hold the pipe open for good, so waiting for the end would never finish.
const PIPE_GRACE: Duration = Duration::from_secs(1);

/// One output pipe, readable at any time, so a timed-out command keeps what it said.
struct Captured {
    bytes: Arc<Mutex<Vec<u8>>>,
    ended: watch::Receiver<bool>,
}

impl Captured {
    fn from(pipe: Option<impl AsyncRead + Unpin + Send + 'static>) -> Self {
        let bytes = Arc::new(Mutex::new(Vec::new()));
        let (end, ended) = watch::channel(false);
        let into = bytes.clone();
        tokio::spawn(async move {
            if let Some(mut pipe) = pipe {
                let mut chunk = vec![0u8; 64 * 1024];
                while let Ok(read @ 1..) = pipe.read(&mut chunk).await {
                    into.lock()
                        .unwrap_or_else(PoisonError::into_inner)
                        .extend_from_slice(&chunk[..read]);
                }
            }
            end.send_replace(true);
        });
        Self { bytes, ended }
    }

    async fn ended(&self) {
        drop(self.ended.clone().wait_for(|ended| *ended).await);
    }

    fn text(&self) -> String {
        let bytes = self.bytes.lock().unwrap_or_else(PoisonError::into_inner);
        String::from_utf8_lossy(&bytes).into_owned()
    }
}

/// Ask a command and everything it started to stop, parents first so a script's
/// own cleanup runs, then kill whatever is left after `grace`.
async fn stop_tree(child: &mut Child, grace: Duration) {
    let Some(root) = child.id() else {
        return;
    };
    let mut left = tree_of(root, &running_processes().await);
    for pid in &left {
        signal(*pid, libc::SIGTERM);
    }
    let deadline = Instant::now() + grace;
    while !left.is_empty() && Instant::now() < deadline {
        tokio::time::sleep(Duration::from_millis(50)).await;
        drop(child.try_wait());
        left.retain(|pid| signal(*pid, 0));
    }
    for pid in &left {
        signal(*pid, libc::SIGKILL);
    }
    drop(child.wait().await);
}

/// Send `number` to `pid`, returning whether the process was there to receive it.
fn signal(pid: u32, number: libc::c_int) -> bool {
    // SAFETY: kill(2) takes no pointers; the pid came from a process we started.
    unsafe { libc::kill(pid as libc::pid_t, number) == 0 }
}

async fn running_processes() -> String {
    Command::new("ps")
        .args(["-axo", "pid=,ppid="])
        .output()
        .await
        .map(|out| String::from_utf8_lossy(&out.stdout).into_owned())
        .unwrap_or_default()
}

/// `root` and its descendants, parents before children, from `ps -o pid=,ppid=` text.
fn tree_of(root: u32, processes: &str) -> Vec<u32> {
    let pairs: Vec<(u32, u32)> = processes
        .lines()
        .filter_map(|line| {
            let mut fields = line.split_whitespace().map(str::parse);
            Some((fields.next()?.ok()?, fields.next()?.ok()?))
        })
        .collect();
    let mut tree = vec![root];
    let mut at = 0;
    while at < tree.len() {
        let parent = tree[at];
        tree.extend(
            pairs
                .iter()
                .filter(|(pid, ppid)| *ppid == parent && *pid != parent)
                .map(|(pid, _)| *pid),
        );
        at += 1;
    }
    tree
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
    use std::fs;
    use std::time::Duration;

    use super::{CmdSpec, failure_summary, tree_of};

    #[tokio::test]
    async fn a_timed_out_script_and_the_script_it_runs_clean_up_and_keep_their_log() {
        let tmp = tempfile::tempdir().unwrap_or_else(|e| panic!("{e}"));
        let inner = tmp.path().join("inner.sh");
        fs::write(
            &inner,
            "trap 'echo cleaned > cleaned' EXIT\ntrap 'exit 130' TERM\necho booted\nsleep 30 &\nwait $!\n",
        )
        .unwrap_or_else(|e| panic!("{e}"));
        let log = tmp.path().join("logs/upgrade.log");

        let err = match CmdSpec::new("bash", tmp.path())
            .args(["-c", "bash inner.sh; echo after"])
            .log_file(&log)
            .timeout(Duration::from_millis(700))
            .run_checked("iOS upgrade")
            .await
        {
            Ok(_) => panic!("the command should have timed out"),
            Err(err) => format!("{err:#}"),
        };

        let cleaned = fs::read_to_string(tmp.path().join("cleaned")).unwrap_or_default();
        let logged = fs::read_to_string(&log).unwrap_or_default();
        assert_eq!(cleaned, "cleaned\n");
        assert!(logged.contains("timed out") && logged.contains("booted"), "{logged}");
        assert!(err.contains("iOS upgrade") && err.contains("timed out"), "{err}");
    }

    #[tokio::test]
    async fn a_command_ends_with_its_own_status_though_a_child_holds_the_pipe() {
        let ran = CmdSpec::new("bash", &std::env::temp_dir())
            .args(["-c", "echo done; sleep 4 & exit 3"])
            .timeout(Duration::from_secs(3))
            .run()
            .await
            .unwrap_or_else(|e| panic!("{e:#}"));
        assert_eq!((ran.status_code, ran.stdout.as_str()), (3, "done\n"));
    }

    #[test]
    fn a_process_tree_lists_parents_before_children_and_no_strangers() {
        let processes = "  10 1\n  30 20\n  20 10\n  99 1\n  40 30\n";
        assert_eq!(tree_of(10, processes), [10, 20, 30, 40]);
    }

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
