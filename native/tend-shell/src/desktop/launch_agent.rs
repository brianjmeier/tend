use crate::desktop::atomic_file::replace_private_file;
use crate::desktop::daemon_log;
use std::{
    ffi::OsString,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant},
};

use crate::desktop::daemon::{DAEMON_PATH, current_uid};

/// launchd's own escalation: after a `bootout` it sends SIGTERM and, in its
/// words, schedules "cleanup in 5 sec" — the SIGKILL. Not a tuning knob of
/// ours; the shell only overrides once launchd's promise has visibly lapsed.
const LAUNCHD_SIGKILL_ESCALATION: Duration = Duration::from_secs(5);
const RETIREMENT_POLL_INTERVAL: Duration = Duration::from_millis(50);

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
  <string>Standard</string>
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

/// What `launchctl print` says about the job after a `bootout`.
///
/// `bootout` answers before the job is gone. launchd keeps the service
/// registered while the process it SIGTERMed drains — `print` still succeeds,
/// reporting `state = SIGTERMed` and the pid — and a `bootstrap` of the same
/// label fails with EIO meanwhile. The 2026-09-10 alpha.17 install printed
/// 2 ms after its bootout, read the lingering job as launchd keeping
/// ownership, and never bootstrapped; the daemon exited 40 ms later and
/// nothing owned it at all.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
enum JobAfterBootout {
    /// `print` fails: launchd has let go, and a `bootstrap` may proceed.
    Gone,
    /// launchd accepted the handover and is retiring this process.
    Retiring { pid: Option<i32> },
    /// The job still runs: the bootout was refused, launchd holds the first
    /// owner, and a shell spawn would make two.
    Held { pid: Option<i32> },
}

fn read_job(print_output: Option<&str>) -> JobAfterBootout {
    let Some(output) = print_output else {
        return JobAfterBootout::Gone;
    };
    let mut state = None;
    let mut pid = None;
    for line in output.lines().map(str::trim) {
        if let Some(value) = line.strip_prefix("state = ") {
            state.get_or_insert(value.trim());
        } else if let Some(value) = line.strip_prefix("pid = ") {
            pid = value.trim().parse::<i32>().ok().filter(|pid| *pid > 0);
        }
    }
    match state {
        Some("SIGTERMed") => JobAfterBootout::Retiring { pid },
        _ => JobAfterBootout::Held { pid },
    }
}

impl LaunchAgent {
    pub fn new(home_directory: &Path, bundle_identifier: &str) -> Self {
        Self::new_named(home_directory, &format!("{bundle_identifier}.daemon"))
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
            let output = Command::new("/bin/launchctl")
                .args(launchctl_arguments)
                .stdin(Stdio::null())
                .stderr(Stdio::null())
                .output()
                .ok()?;
            output
                .status
                .success()
                .then(|| String::from_utf8_lossy(&output.stdout).into_owned())
        })
    }

    /// `run_launchctl` answers a successful command's stdout, or `None` when
    /// the command failed to run or exited non-zero.
    fn install_and_activate_with<F>(
        &self,
        program: &Path,
        arguments: &[String],
        log_path: &Path,
        mut run_launchctl: F,
    ) -> Result<LaunchAgentActivation, ()>
    where
        F: FnMut(&[OsString]) -> Option<String>,
    {
        let uid = current_uid();
        let domain = OsString::from(format!("gui/{uid}"));
        let service = OsString::from(format!("gui/{uid}/{}", self.label));
        let print = [OsString::from("print"), service.clone()];
        let desired = document(&self.label, program, arguments, log_path);
        if self.install_document(&desired).is_err() {
            return run_launchctl(&print)
                .map(|_| LaunchAgentActivation::ActiveStale)
                .ok_or(());
        };
        let loaded = run_launchctl(&print).is_some();
        let applied =
            fs::read_to_string(&self.applied_path).is_ok_and(|current| current == desired);
        if loaded && applied {
            return Ok(LaunchAgentActivation::Active);
        }
        if loaded {
            let bootout = [OsString::from("bootout"), service.clone()];
            #[allow(clippy::let_underscore_must_use, reason = "the bootout's outcome is read back from `print`, which names the state and the pid; its exit status says less")]
            let _ = run_launchctl(&bootout);
            if let Err(held) = Self::retire_previous_job(&mut run_launchctl, &print, &service) {
                // launchd still owns the existing job. Its definition could
                // not be refreshed, but a shell spawn would create two owners.
                let pid = held.map_or_else(|| "an unknown pid".to_owned(), |pid| format!("pid {pid}"));
                daemon_log::note(
                    state_directory_of_log(log_path),
                    "warn",
                    &format!("launchd refused to boot out the previous daemon ({pid}); its definition was not refreshed and the shell joined it instead"),
                );
                return Ok(LaunchAgentActivation::ActiveStale);
            }
        }
        let bootstrap = [
            OsString::from("bootstrap"),
            domain,
            self.path.as_os_str().to_owned(),
        ];
        let bootstrapped = run_launchctl(&bootstrap).is_some();
        if run_launchctl(&print).is_none() {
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

    /// After a `bootout`, wait for launchd to let go of the previous job.
    ///
    /// The wait is driven by what launchd reports, never by a clock of ours:
    /// it ends the moment `print` no longer finds the job. launchd promised
    /// a SIGKILL of its own; the shell, as the second owner, overrides with
    /// one `launchctl kill SIGKILL` of the service only once that promise
    /// has lapsed and the job is still there, and gives launchd one more
    /// escalation to notice before treating the job as held. The signal goes
    /// through launchd, which resolves the process it owns: a pid read from
    /// an earlier `print` could belong to someone else by the time it is
    /// signalled. `Err` carries the held pid, when known.
    fn retire_previous_job<F>(
        run_launchctl: &mut F,
        print: &[OsString],
        service: &OsString,
    ) -> Result<(), Option<i32>>
    where
        F: FnMut(&[OsString]) -> Option<String>,
    {
        let started = Instant::now();
        let mut overrode: Option<Instant> = None;
        loop {
            match read_job(run_launchctl(print).as_deref()) {
                JobAfterBootout::Gone => return Ok(()),
                JobAfterBootout::Held { pid } => return Err(pid),
                JobAfterBootout::Retiring { pid } => match overrode {
                    None if started.elapsed() > LAUNCHD_SIGKILL_ESCALATION => {
                        let kill = [OsString::from("kill"), OsString::from("SIGKILL"), service.clone()];
                        #[allow(clippy::let_underscore_must_use, reason = "a refused or moot signal changes nothing: the loop keeps reading launchd's answer")]
                        let _ = run_launchctl(&kill);
                        overrode = Some(Instant::now());
                    }
                    Some(at) if at.elapsed() > LAUNCHD_SIGKILL_ESCALATION => return Err(pid),
                    _ => {}
                },
            }
            std::thread::sleep(RETIREMENT_POLL_INTERVAL);
        }
    }

    fn install_document(&self, desired: &str) -> Result<(), ()> {
        Self::replace_private_document(&self.path, desired).map(|_| ())
    }

    fn replace_private_document(path: &Path, desired: &str) -> Result<bool, ()> {
        if fs::read_to_string(path).is_ok_and(|current| current == desired) {
            return Ok(false);
        }
        replace_private_file(path, desired.as_bytes()).map_err(|_| ())?;
        Ok(true)
    }
}

/// The daemon's state directory is where its log lives.
fn state_directory_of_log(log_path: &Path) -> &Path {
    log_path.parent().unwrap_or(log_path)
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

    use super::{JobAfterBootout, LaunchAgent, document, read_job};

    #[derive(Default)]
    struct LaunchdModel {
        loaded: bool,
        bootout_succeeds: bool,
        bootstrap_succeeds: bool,
        bootstrap_registers_job: bool,
        /// How many `print` calls after a `bootout` still find the job.
        /// launchd keeps a SIGTERMed service registered until it exits, and
        /// refuses a `bootstrap` of the same label (EIO) meanwhile.
        prints_while_draining: usize,
        draining: usize,
        process_generation: usize,
        installed_document: Option<String>,
    }

    impl LaunchdModel {
        fn run(&mut self, arguments: &[OsString]) -> Option<String> {
            match arguments.first().and_then(|value| value.to_str()) {
                Some("print") => {
                    if self.draining > 0 {
                        self.draining -= 1;
                        return Some("\tstate = SIGTERMed\n\tpid = 4242\n".to_owned());
                    }
                    self.loaded.then(|| "\tstate = running\n\tpid = 4242\n".to_owned())
                }
                Some("kill") => self.loaded.then(String::new),
                Some("bootout") => {
                    if self.bootout_succeeds {
                        self.loaded = false;
                        self.draining = self.prints_while_draining;
                    }
                    self.bootout_succeeds.then(String::new)
                }
                Some("bootstrap") => {
                    let path = arguments
                        .get(2)
                        .map(Path::new)
                        .expect("bootstrap plist path");
                    self.installed_document =
                        Some(std::fs::read_to_string(path).expect("read installed plist"));
                    if self.draining > 0 {
                        // Bootstrap failed: 5: Input/output error
                        return None;
                    }
                    if self.bootstrap_succeeds && self.bootstrap_registers_job {
                        self.loaded = true;
                        self.process_generation += 1;
                    }
                    self.bootstrap_succeeds.then(String::new)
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
    fn each_bundle_identifier_owns_a_distinct_daemon_job() {
        let home = Path::new("/Users/test");
        let daily = LaunchAgent::new(home, "dev.michiadas.tend");
        let preview = LaunchAgent::new(home, "dev.michiadas.tend.daypreview44baa1");
        assert_eq!(daily.label, "dev.michiadas.tend.daemon");
        assert_eq!(preview.label, "dev.michiadas.tend.daypreview44baa1.daemon");
        assert_ne!(daily.path, preview.path);
    }

    #[test]
    fn launch_agent_runs_the_daemon_directly_and_escapes_configured_paths() {
        let plist = document(
            "dev.michiadas.tend.daemon",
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
        assert!(plist.contains("<key>ProcessType</key>\n  <string>Standard</string>"));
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
    fn launchctl_print_names_a_retiring_job_by_state_and_pid() {
        assert_eq!(read_job(None), JobAfterBootout::Gone);
        assert_eq!(
            read_job(Some("\tstate = SIGTERMed\n\tdomain = gui/501\n\tpid = 62943\n\t\tstate = active\n")),
            JobAfterBootout::Retiring { pid: Some(62943) },
        );
        assert_eq!(
            read_job(Some("\tstate = running\n\tpid = 62943\n")),
            JobAfterBootout::Held { pid: Some(62943) },
        );
        // A job loaded but not running has no pid to wait on or to signal.
        assert_eq!(read_job(Some("\tstate = not running\n")), JobAfterBootout::Held { pid: None });
        assert_eq!(read_job(Some("\tstate = SIGTERMed\n\tpid = 0\n")), JobAfterBootout::Retiring { pid: None });
    }

    /// The 2026-09-10 alpha.16 → alpha.17 install: `bootout` answers before
    /// the SIGTERMed daemon has gone, `print` still finds the job while it
    /// drains (42 ms for the real daemon; a `bootstrap` in that window fails
    /// with EIO), and reading that as "launchd kept ownership" left nothing
    /// owning the daemon once launchd finished removing it.
    #[test]
    fn a_job_still_draining_after_bootout_is_replaced_once_launchd_lets_go() {
        let home = fixture_directory("draining-bootout");
        let agent = LaunchAgent::new_named(&home, "dev.michiadas.tend.test.draining-bootout");
        let mut launchd = LaunchdModel {
            loaded: true,
            bootout_succeeds: true,
            bootstrap_succeeds: true,
            bootstrap_registers_job: true,
            prints_while_draining: 3,
            ..Default::default()
        };
        let program = Path::new("/Applications/Tend.app/Contents/MacOS/tend-daemon");
        let arguments = ["--socket-path".into(), "/private/tend.sock".into()];

        let outcome = agent.install_and_activate_with(
            program,
            &arguments,
            Path::new("/private/daemon.log"),
            |command| launchd.run(command),
        );

        assert_eq!(outcome, Ok(super::LaunchAgentActivation::Active));
        assert!(launchd.loaded, "nothing owns the daemon once launchd finished the bootout");
        assert_eq!(launchd.process_generation, 1, "the refreshed definition was never bootstrapped");
        assert!(
            launchd
                .installed_document
                .as_deref()
                .is_some_and(|document| document.contains("/private/daemon.log")),
        );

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
                &["--stations-directory".into(), "/stations/old".into()],
                Path::new("/private/daemon.log"),
                |command| launchd.run(command),
            ),
            Ok(super::LaunchAgentActivation::Active),
        );
        let original_generation = launchd.process_generation;

        assert_eq!(
            agent.install_and_activate_with(
                program,
                &["--stations-directory".into(), "/stations/new".into()],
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
                &["--stations-directory".into(), "/stations/new".into()],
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
                .is_some_and(|document| document.contains("/stations/new")),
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
        assert_ne!(label, "dev.michiadas.tend.daemon");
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

    /// The transition the alpha.17 install failed: a loaded job whose
    /// definition changes is booted out and bootstrapped again, through the
    /// real launchd, whose `print` still finds the job for the milliseconds
    /// its SIGTERMed process takes to leave.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore = "uses a disposable job in the current macOS launchd GUI domain"]
    fn macos_launchd_replaces_a_loaded_agent_whose_definition_changed() {
        let nonce = SystemTime::now()
            .duration_since(SystemTime::UNIX_EPOCH)
            .expect("wall clock after epoch")
            .as_nanos();
        let label = format!("dev.michiadas.tend.test.replace.{}.{}", std::process::id(), nonce);
        let home = fixture_directory("launchctl-replace");
        let agent = LaunchAgent::new_named(&home, &label);
        let service = format!("gui/{}/{label}", crate::desktop::daemon::current_uid());
        let cleanup = DisposableLaunchAgent {
            service: service.clone(),
        };
        let log = home.join("daemon.log");

        assert_eq!(
            agent.install_and_activate(Path::new("/bin/sleep"), &["30".into()], &log),
            Ok(super::LaunchAgentActivation::Active),
        );
        let first_pid = wait_for_different_pid(&service, None);

        assert_eq!(
            agent.install_and_activate(Path::new("/bin/sleep"), &["31".into()], &log),
            Ok(super::LaunchAgentActivation::Active),
            "the changed definition was not bootstrapped after the bootout",
        );
        let replaced_pid = wait_for_different_pid(&service, Some(first_pid));
        assert_ne!(replaced_pid, first_pid);
        let applied = std::fs::read_to_string(home.join("Library/LaunchAgents").join(format!("{label}.applied")))
            .expect("the applied document was recorded");
        assert!(applied.contains("<string>31</string>"));

        drop(cleanup);
        std::fs::remove_dir_all(home).expect("remove launch-agent fixture directory");
    }
}
