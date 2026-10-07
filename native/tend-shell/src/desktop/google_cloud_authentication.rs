use std::process::{Child, Command, Stdio};
use std::time::Duration;

use tokio::sync::Mutex;

use super::issue::Issue;

#[derive(Default)]
pub struct GoogleCloudAuthentication {
    active: Mutex<()>,
}

impl GoogleCloudAuthentication {
    pub async fn login(&self) -> Result<(), Issue> {
        let _active = self.active.try_lock().map_err(|_| {
            Issue::new(
                "sign-in-in-progress",
                "Google sign-in is already open. Finish signing in in your browser.",
            )
        })?;
        run_login(login_command(), Duration::from_secs(600)).await
    }
}

fn login_command() -> Command {
    let path = std::env::var("PATH").unwrap_or_default();
    let mut command = Command::new("gcloud");
    command
        .args([
            "auth",
            "login",
            "--force",
            "--launch-browser",
            "--brief",
            "--quiet",
        ])
        .env("PATH", format!("{path}:{}", super::daemon::DAEMON_PATH));
    if cfg!(target_os = "macos") {
        command.env("BROWSER", "/usr/bin/open %s");
    }
    command
}

struct LoginChild(Child);

impl Drop for LoginChild {
    fn drop(&mut self) {
        if self.0.try_wait().is_ok_and(|status| status.is_some()) {
            return;
        }
        if let Err(error) = self.0.kill().and_then(|()| self.0.wait().map(|_| ())) {
            eprintln!("[tend shell] Google sign-in cleanup failed: {error}");
        }
    }
}

async fn run_login(mut command: Command, deadline: Duration) -> Result<(), Issue> {
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let child = command.spawn().map_err(|_| {
        Issue::new("sign-in-unavailable", "Google sign-in could not start. Check that gcloud is installed, or run gcloud auth login in your terminal.")
    })?;
    let mut child = LoginChild(child);
    let started = tokio::time::Instant::now();
    loop {
        match child.0.try_wait() {
            Ok(Some(status)) if status.success() => return Ok(()),
            Ok(Some(_)) => return Err(sign_in_failed()),
            Err(_) => return Err(sign_in_failed()),
            Ok(None) => {}
        }
        if started.elapsed() >= deadline {
            child.0.kill().and_then(|()| child.0.wait().map(|_| ())).map_err(|_| {
                Issue::new("sign-in-cleanup-failed", "Google sign-in could not be stopped. Check the gcloud process before signing in again.")
            })?;
            return Err(sign_in_failed());
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
}

fn sign_in_failed() -> Issue {
    Issue::new(
        "sign-in-failed",
        "Google sign-in did not complete. Sign in again, or run gcloud auth login in your terminal.",
    )
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::ffi::OsStr;

    #[test]
    fn login_launches_a_browser_on_this_computer_without_a_shell_command() {
        let command = login_command();
        assert_eq!(command.get_program(), "gcloud");
        assert_eq!(
            command.get_args().collect::<Vec<_>>(),
            [
                "auth",
                "login",
                "--force",
                "--launch-browser",
                "--brief",
                "--quiet"
            ]
        );
        #[cfg(target_os = "macos")]
        assert!(
            command
                .get_envs()
                .any(|(key, value)| key == "BROWSER"
                    && value == Some(OsStr::new("/usr/bin/open %s")))
        );
    }

    fn fixture(script: &str) -> (tempfile::TempDir, Command) {
        use std::os::unix::fs::PermissionsExt;
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("gcloud");
        std::fs::write(&path, format!("#!/bin/sh\n{script}\n")).unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o700)).unwrap();
        let command = Command::new(path.as_os_str());
        (directory, command)
    }

    #[tokio::test]
    async fn waits_for_the_cli_verdict_and_keeps_its_output_private() {
        let (_directory, command) = fixture("echo 'authorization-code=private'; exit 0");
        assert!(run_login(command, Duration::from_secs(2)).await.is_ok());
        let (_directory, command) = fixture("echo 'authorization-code=private' >&2; exit 1");
        let issue = run_login(command, Duration::from_secs(2))
            .await
            .unwrap_err();
        assert_eq!(issue.code, "sign-in-failed");
        assert!(!issue.message.contains("private"));
    }

    #[tokio::test]
    async fn a_missing_cli_is_an_actionable_failure() {
        let command = Command::new(OsStr::new("/no-such-tend-gcloud"));
        let issue = run_login(command, Duration::from_secs(2))
            .await
            .unwrap_err();
        assert_eq!(issue.code, "sign-in-unavailable");
        assert!(issue.message.contains("gcloud auth login"));
    }

    #[tokio::test]
    async fn an_unfinished_sign_in_is_killed_and_reaped() {
        let (directory, mut command) = fixture("echo $$ > \"$PID_RECORD\"; exec sleep 30");
        let record = directory.path().join("pid");
        command.env("PID_RECORD", &record);
        assert!(run_login(command, Duration::from_secs(2)).await.is_err());
        let pid: i32 = std::fs::read_to_string(record)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        assert_eq!(unsafe { libc::kill(pid, 0) }, -1);
    }

    #[tokio::test]
    async fn cancelling_the_native_request_reaps_its_login_process() {
        let (directory, mut command) = fixture("echo $$ > \"$PID_RECORD\"; exec sleep 30");
        let record = directory.path().join("pid");
        command.env("PID_RECORD", &record);
        let job = tokio::spawn(run_login(command, Duration::from_secs(30)));
        for _ in 0..100 {
            if record.exists() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let pid: i32 = std::fs::read_to_string(record)
            .unwrap()
            .trim()
            .parse()
            .unwrap();
        job.abort();
        assert!(job.await.unwrap_err().is_cancelled());
        assert_eq!(unsafe { libc::kill(pid, 0) }, -1);
    }

    #[tokio::test]
    async fn a_second_click_cannot_start_another_login() {
        let authentication = GoogleCloudAuthentication::default();
        let _held = authentication.active.lock().await;
        assert_eq!(
            authentication.login().await.unwrap_err().code,
            "sign-in-in-progress"
        );
    }
}
