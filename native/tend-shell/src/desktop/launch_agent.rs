use std::{
    ffi::OsString,
    fs::{self, OpenOptions},
    io::Write,
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

const LABEL: &str = "dev.michiadas.tend.daemon";
use crate::desktop::daemon::{DAEMON_PATH, current_uid};

fn xml_escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

fn document(label: &str, program: &Path, arguments: &[String], log_path: &Path) -> String {
    let label = xml_escape(label);
    let log_path = xml_escape(&log_path.to_string_lossy());
    let values = std::iter::once(program.to_string_lossy().into_owned())
        .chain(arguments.iter().cloned())
        .map(|value| format!("    <string>{}</string>", xml_escape(&value)))
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{label}</string>
  <key>ProgramArguments</key>
  <array>
{values}
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>{DAEMON_PATH}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Background</string>
  <key>StandardOutPath</key>
  <string>{log_path}</string>
  <key>StandardErrorPath</key>
  <string>{log_path}</string>
</dict>
</plist>
"#
    )
}

#[derive(Clone, Debug)]
pub struct LaunchAgent {
    path: PathBuf,
    applied_path: PathBuf,
    label: String,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub(crate) enum LaunchAgentActivation {
    Active,
    ActiveStale,
}

impl LaunchAgent {
    pub fn new(home_directory: &Path) -> Self {
        Self::new_named(home_directory, LABEL)
    }

    fn new_named(home_directory: &Path, label: &str) -> Self {
        let path = home_directory
            .join("Library/LaunchAgents")
            .join(format!("{label}.plist"));
        Self {
            applied_path: path.with_extension("applied"),
            path,
            label: label.to_owned(),
        }
    }

    pub fn install_and_activate(
        &self,
        program: &Path,
        arguments: &[String],
        log_path: &Path,
    ) -> Result<LaunchAgentActivation, ()> {
        self.install_and_activate_with(program, arguments, log_path, |launchctl_arguments| {
            Command::new("/bin/launchctl")
                .args(launchctl_arguments)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status()
                .is_ok_and(|status| status.success())
        })
    }

    fn install_and_activate_with<F>(
        &self,
        program: &Path,
        arguments: &[String],
        log_path: &Path,
        mut run_launchctl: F,
    ) -> Result<LaunchAgentActivation, ()>
    where
        F: FnMut(&[OsString]) -> bool,
    {
        let uid = current_uid();
        let domain = OsString::from(format!("gui/{uid}"));
        let service = OsString::from(format!("gui/{uid}/{}", self.label));
        let print = [OsString::from("print"), service.clone()];
        let desired = document(&self.label, program, arguments, log_path);
        if self.install_document(&desired).is_err() {
            return run_launchctl(&print)
                .then_some(LaunchAgentActivation::ActiveStale)
                .ok_or(());
        };
        let loaded = run_launchctl(&print);
        let applied =
            fs::read_to_string(&self.applied_path).is_ok_and(|current| current == desired);
        if loaded && applied {
            return Ok(LaunchAgentActivation::Active);
        }
        if loaded {
            let bootout = [OsString::from("bootout"), service.clone()];
            let _ = run_launchctl(&bootout);
            if run_launchctl(&print) {
                // launchd still owns the existing job. Its definition could
                // not be refreshed, but a shell spawn would create two owners.
                return Ok(LaunchAgentActivation::ActiveStale);
            }
        }
        let bootstrap = [
            OsString::from("bootstrap"),
            domain,
            self.path.as_os_str().to_owned(),
        ];
        let bootstrapped = run_launchctl(&bootstrap);
        if !run_launchctl(&print) {
            return Err(());
        }
        if !bootstrapped {
            return Ok(LaunchAgentActivation::ActiveStale);
        }
        if Self::replace_private_document(&self.applied_path, &desired).is_err() {
            eprintln!("[tend shell] the applied launch agent document could not be recorded; the next launch reapplies it");
        }
        Ok(LaunchAgentActivation::Active)
    }

    fn install_document(&self, desired: &str) -> Result<(), ()> {
        Self::replace_private_document(&self.path, desired).map(|_| ())
    }

    fn replace_private_document(path: &Path, desired: &str) -> Result<bool, ()> {
        if fs::read_to_string(path).is_ok_and(|current| current == desired) {
            return Ok(false);
        }
        let parent = path.parent().ok_or(())?;
        fs::create_dir_all(parent).map_err(|_| ())?;
        let mut temporary = path.as_os_str().to_owned();
        temporary.push(format!(".tmp-{}", std::process::id()));
        let temporary = PathBuf::from(temporary);
        let result = (|| {
            #[cfg(unix)]
            use std::os::unix::fs::OpenOptionsExt;

            let mut options = OpenOptions::new();
            options.write(true).create(true).truncate(true);
            #[cfg(unix)]
            options.mode(0o600);
            let mut file = options.open(&temporary).map_err(|_| ())?;
            file.write_all(desired.as_bytes())
                .and_then(|()| file.sync_all())
                .map_err(|_| ())?;
            fs::rename(&temporary, path).map_err(|_| ())?;
            Ok(true)
        })();
        if result.is_err() {
            #[allow(clippy::let_underscore_must_use, reason = "the write already failed and its error is returned; the temporary file is best-effort cleanup")]
            let _ = fs::remove_file(temporary);
        }
        result
    }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::let_underscore_must_use, reason = "fixture cleanup, reaping and channel sends in tests are best effort")]
    use std::{
        ffi::OsString,
        path::Path,
        process::Command as StdCommand,
        time::{Duration, SystemTime},
    };

    use super::{LaunchAgent, document};

    #[derive(Default)]
    struct LaunchdModel {
        loaded: bool,
        bootout_succeeds: bool,
        bootstrap_succeeds: bool,
        bootstrap_registers_job: bool,
        process_generation: usize,
        installed_document: Option<String>,
    }

    impl LaunchdModel {
        fn run(&mut self, arguments: &[OsString]) -> bool {
            match arguments.first().and_then(|value| value.to_str()) {
                Some("print") => self.loaded,
                Some("bootout") => {
                    if self.bootout_succeeds {
                        self.loaded = false;
                    }
                    self.bootout_succeeds
                }
                Some("bootstrap") => {
                    let path = arguments
                        .get(2)
                        .map(Path::new)
                        .expect("bootstrap plist path");
                    self.installed_document =
                        Some(std::fs::read_to_string(path).expect("read installed plist"));
                    if self.bootstrap_succeeds && self.bootstrap_registers_job {
                        self.loaded = true;
                        self.process_generation += 1;
                    }
                    self.bootstrap_succeeds
                }
                command => panic!("unexpected launchctl command: {command:?}"),
            }
        }
    }

    fn fixture_directory(name: &str) -> std::path::PathBuf {
        let directory =
            std::env::temp_dir().join(format!("tend-launch-agent-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&directory);
        std::fs::create_dir_all(&directory).expect("create launch-agent fixture directory");
        directory
    }

    #[cfg(target_os = "macos")]
    struct DisposableLaunchAgent {
        service: String,
    }

    #[cfg(target_os = "macos")]
    impl Drop for DisposableLaunchAgent {
        fn drop(&mut self) {
            let _ = StdCommand::new("/bin/launchctl")
                .args(["bootout", &self.service])
                .status();
        }
    }

    #[cfg(target_os = "macos")]
    fn loaded_pid(service: &str) -> Option<i32> {
        let output = StdCommand::new("/bin/launchctl")
            .args(["print", service])
            .output()
            .ok()?;
        output.status.success().then_some(())?;
        String::from_utf8(output.stdout)
            .ok()?
            .lines()
            .find_map(|line| line.trim().strip_prefix("pid = "))?
            .parse()
            .ok()
    }

    #[cfg(target_os = "macos")]
    fn wait_for_different_pid(service: &str, previous: Option<i32>) -> i32 {
        // launchd throttles a job that exits immediately. Its normal default
        // can hold the replacement for roughly ten seconds.
        for _ in 0..400 {
            if let Some(pid) = loaded_pid(service)
                && Some(pid) != previous
            {
                return pid;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        panic!("launchd did not publish a replacement process for {service}");
    }

    #[test]
    fn launch_agent_runs_the_daemon_directly_and_escapes_configured_paths() {
        let plist = document(
            super::LABEL,
            Path::new("/Applications/Tend & Tools/tend-daemon"),
            &["--repository-path".into(), "/Users/test/<repo>".into()],
            Path::new("/Users/test/Library/Application Support/dev.michiadas.tend/daemon.log"),
        );

        assert!(plist.contains("<key>RunAtLoad</key>"));
        assert!(plist.contains(
            "<key>StandardErrorPath</key>\n  <string>/Users/test/Library/Application Support/dev.michiadas.tend/daemon.log</string>"
        ));
        assert!(plist.contains("<key>StandardOutPath</key>"));
        assert!(plist.contains("<key>KeepAlive</key>"));
        assert!(plist.contains("/Applications/Tend &amp; Tools/tend-daemon"));
        assert!(plist.contains("/Users/test/&lt;repo&gt;"));
        assert!(!plist.contains("Tend.app/Contents/MacOS/tend-native"));
        assert!(plist.contains(super::DAEMON_PATH));
    }

    #[test]
    fn a_new_launch_agent_is_owned_only_after_launchd_reports_it_loaded() {
        let home = fixture_directory("newly-loaded");
        let agent = LaunchAgent::new_named(&home, "dev.michiadas.tend.test.newly-loaded");
        let mut launchd = LaunchdModel {
            bootstrap_succeeds: true,
            bootstrap_registers_job: true,
            ..Default::default()
        };

        let outcome = agent.install_and_activate_with(
            Path::new("/Applications/Tend.app/Contents/MacOS/tend-daemon"),
            &["--socket-path".into(), "/private/tend.sock".into()],
            Path::new("/private/daemon.log"),
            |arguments| launchd.run(arguments),
        );

        assert_eq!(outcome, Ok(super::LaunchAgentActivation::Active));
        assert!(launchd.loaded);
        assert_eq!(launchd.process_generation, 1);
        let installed = launchd
            .installed_document
            .expect("launchd saw the installed definition");
        assert!(installed.contains("<key>KeepAlive</key>"));
        assert!(installed.contains("/private/tend.sock"));

        std::fs::remove_dir_all(home).expect("remove launch-agent fixture directory");
    }

    #[test]
    fn a_bootstrap_command_without_a_loaded_job_does_not_transfer_ownership() {
        let home = fixture_directory("not-loaded");
        let agent = LaunchAgent::new_named(&home, "dev.michiadas.tend.test.not-loaded");
        let mut launchd = LaunchdModel {
            bootstrap_succeeds: true,
            bootstrap_registers_job: false,
            ..Default::default()
        };

        let outcome = agent.install_and_activate_with(
            Path::new("/Applications/Tend.app/Contents/MacOS/tend-daemon"),
            &[],
            Path::new("/private/daemon.log"),
            |arguments| launchd.run(arguments),
        );

        assert_eq!(outcome, Err(()));
        assert!(!launchd.loaded);

        std::fs::remove_dir_all(home).expect("remove launch-agent fixture directory");
    }

    #[test]
    fn an_already_loaded_agent_keeps_ownership_when_its_definition_cannot_be_refreshed() {
        let home = fixture_directory("loaded-refresh-failure");
        std::fs::write(home.join("Library"), "not a directory")
            .expect("block the launch-agent directory");
        let agent = LaunchAgent::new_named(&home, "dev.michiadas.tend.test.refresh-failure");
        let mut launchd = LaunchdModel {
            loaded: true,
            ..Default::default()
        };

        let outcome = agent.install_and_activate_with(
            Path::new("/Applications/Tend.app/Contents/MacOS/tend-daemon"),
            &[],
            Path::new("/private/daemon.log"),
            |arguments| launchd.run(arguments),
        );

        assert_eq!(outcome, Ok(super::LaunchAgentActivation::ActiveStale),);
        assert!(launchd.loaded);

        std::fs::remove_dir_all(home).expect("remove launch-agent fixture directory");
    }

    #[test]
    fn reopening_tend_does_not_restart_an_unchanged_loaded_agent() {
        let home = fixture_directory("unchanged");
        let agent = LaunchAgent::new_named(&home, "dev.michiadas.tend.test.unchanged");
        let mut launchd = LaunchdModel {
            bootstrap_succeeds: true,
            bootstrap_registers_job: true,
            ..Default::default()
        };
        let program = Path::new("/Applications/Tend.app/Contents/MacOS/tend-daemon");
        let arguments = ["--socket-path".into(), "/private/tend.sock".into()];

        agent
            .install_and_activate_with(program, &arguments, Path::new("/private/daemon.log"), |command| launchd.run(command))
            .expect("initial activation");
        let generation = launchd.process_generation;

        agent
            .install_and_activate_with(program, &arguments, Path::new("/private/daemon.log"), |command| launchd.run(command))
            .expect("unchanged activation");

        assert!(launchd.loaded);
        assert_eq!(launchd.process_generation, generation);

        std::fs::remove_dir_all(home).expect("remove launch-agent fixture directory");
    }

    #[test]
    fn a_refused_reload_stays_pending_and_is_applied_by_the_next_attempt() {
        let home = fixture_directory("pending-reload");
        let agent = LaunchAgent::new_named(&home, "dev.michiadas.tend.test.pending-reload");
        let mut launchd = LaunchdModel {
            bootstrap_succeeds: true,
            bootstrap_registers_job: true,
            ..Default::default()
        };
        let program = Path::new("/Applications/Tend.app/Contents/MacOS/tend-daemon");

        assert_eq!(
            agent.install_and_activate_with(
                program,
                &["--contexts-directory".into(), "/contexts/old".into()],
                Path::new("/private/daemon.log"),
                |command| launchd.run(command),
            ),
            Ok(super::LaunchAgentActivation::Active),
        );
        let original_generation = launchd.process_generation;

        assert_eq!(
            agent.install_and_activate_with(
                program,
                &["--contexts-directory".into(), "/contexts/new".into()],
                Path::new("/private/daemon.log"),
                |command| launchd.run(command),
            ),
            Ok(super::LaunchAgentActivation::ActiveStale),
        );
        assert_eq!(launchd.process_generation, original_generation);

        launchd.bootout_succeeds = true;
        assert_eq!(
            agent.install_and_activate_with(
                program,
                &["--contexts-directory".into(), "/contexts/new".into()],
                Path::new("/private/daemon.log"),
                |command| launchd.run(command),
            ),
            Ok(super::LaunchAgentActivation::Active),
        );
        assert_eq!(launchd.process_generation, original_generation + 1);
        assert!(
            launchd
                .installed_document
                .as_deref()
                .is_some_and(|document| document.contains("/contexts/new")),
        );

        std::fs::remove_dir_all(home).expect("remove launch-agent fixture directory");
    }

    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "uses a disposable job in the current macOS launchd GUI domain"]
    fn macos_launchd_loads_and_restarts_a_disposable_agent() {
        let nonce = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .expect("wall clock after epoch")
            .as_nanos();
        let label = format!("dev.michiadas.tend.test.{}.{}", std::process::id(), nonce);
        assert_ne!(label, super::LABEL);
        let home = fixture_directory("launchctl-integration");
        let agent = LaunchAgent::new_named(&home, &label);
        let service = format!("gui/{}/{label}", crate::desktop::daemon::current_uid());
        let cleanup = DisposableLaunchAgent {
            service: service.clone(),
        };

        agent
            .install_and_activate(Path::new("/bin/sleep"), &["30".into()], &home.join("daemon.log"))
            .expect("load disposable launch agent");
        let first_pid = wait_for_different_pid(&service, None);

        let killed = StdCommand::new("/bin/launchctl")
            .args(["kill", "SIGKILL", &service])
            .status()
            .expect("ask launchd to kill disposable process");
        assert!(
            killed.success(),
            "launchd refused to kill disposable pid {first_pid}",
        );

        let restarted_pid = wait_for_different_pid(&service, Some(first_pid));
        assert_ne!(restarted_pid, first_pid);

        drop(cleanup);
        std::fs::remove_dir_all(home).expect("remove launch-agent fixture directory");
    }
}
