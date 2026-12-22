use std::path::{Path, PathBuf};
use std::time::Duration;

use super::{ASK_BOUND, NOT_STARTED, answers, asked, done, make_folder_of, within};
use crate::place::{DAEMON_UNIT, Place};
use crate::update_stager::{Run, Shape, main_pid};

const NO_SESSION: &str = "It runs in your systemd user session, and that session did not answer";
const STOP_BOUND: Duration = Duration::from_secs(60);

pub type ProcessExecutable = dyn Fn(u32) -> Result<PathBuf, String>;

pub struct Environment {
    pub path: String,
    pub shell: Option<String>,
}

fn transient(run: &Run, application: &Path, place: &Place, home: &Path, environment: &Environment) -> Result<(), String> {
    let shape = Shape::LinuxDirectory;
    let log = home.join(&place.log);
    make_folder_of(&log)?;
    let mut list = ["--user", "--quiet", "--collect", "--description=Tend daemon", "--property=Restart=always", "--property=RestartSec=2"].map(str::to_owned).to_vec();
    list.push(format!("--unit={DAEMON_UNIT}"));
    list.push(format!("--property=StandardOutput=append:{}", log.display()));
    list.push(format!("--property=StandardError=append:{}", log.display()));
    list.push(format!("--setenv=PATH={}", environment.path));
    list.extend(environment.shell.iter().map(|shell| format!("--setenv=SHELL={shell}")));
    list.extend(["--".to_owned(), shape.daemon(application).display().to_string()]);
    for (flag, folder) in [("--under", home.join(&place.data)), ("--worktrees", home.join(&place.worktrees)), ("--code", shape.sdk(application)), ("--ships", shape.ships(application))] {
        list.extend([flag.to_owned(), folder.display().to_string()]);
    }
    done(run(Path::new("systemd-run"), &list, ASK_BOUND)?)
}

// An older daemon would write to the newer one's data, so a version nobody can read counts as newer.
pub fn outranks(running: Option<&str>, ours: Option<&str>) -> bool {
    let read = |version: Option<&str>| semver::Version::parse(version?).ok();
    match (read(running), read(ours)) {
        (Some(running), Some(ours)) => running.cmp_precedence(&ours).is_gt(),
        _ => true,
    }
}

pub fn start(run: &Run, executable_of: &ProcessExecutable, running_outranks: &dyn Fn() -> bool, application: &Path, place: &Place, home: &Path, environment: &Environment) -> Result<(), String> {
    let no_session = |why: String| if answers(place, home) { Ok(()) } else { Err(format!("{NOT_STARTED}. {NO_SESSION}: {}", why.trim())) };
    let show = || asked(run, "systemctl", &["--user", "show", "--property=LoadState,Transient,MainPID", DAEMON_UNIT]);
    let unit = match show() {
        Ok(unit) if unit.success => unit.stdout,
        Ok(unit) => return no_session(unit.stderr),
        Err(why) => return no_session(why),
    };
    let is = |line: &str| unit.lines().any(|said| said == line);
    if is("Transient=yes") {
        // Another copy's daemon makes way, since a window opens a garden only on a daemon of its own build.
        if let Some(pid) = main_pid(&unit)
            && (executable_of(pid).is_ok_and(|running| running == Shape::LinuxDirectory.daemon(application)) || running_outranks())
        {
            return Ok(());
        }
        done(within(run, STOP_BOUND, "systemctl", &["--user", "stop", DAEMON_UNIT])?)?;
    } else if answers(place, home) {
        return Ok(());
    } else if !is("LoadState=not-found") {
        return done(asked(run, "systemctl", &["--user", "start", DAEMON_UNIT])?);
    }
    // Two windows opened at once both get here, and systemd takes the unit from the first alone.
    let already = || show().is_ok_and(|unit| unit.stdout.lines().any(|said| said == "Transient=yes"));
    transient(run, application, place, home, environment).or_else(|why| if already() { Ok(()) } else { Err(why) })
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::super::tests::{Bench, says};
    use super::*;
    use crate::update_stager::Ran;

    const ABSENT: &str = "LoadState=not-found\nTransient=no\nMainPID=0\n";
    const INSTALLED: &str = "LoadState=loaded\nTransient=no\nMainPID=0\n";
    const STARTED: &str = "LoadState=loaded\nTransient=yes\nMainPID=7\n";

    fn opened(bench: &Bench, answers: impl Fn(&str) -> Result<Ran, String> + Send + Sync + 'static) -> Result<(), String> {
        let environment = Environment { path: "/bin".into(), shell: Some("/bin/fish".into()) };
        start(&bench.run(answers), &|_| Ok("/apps/Tend/bin/tend-daemon".into()), &|| false, Path::new("/apps/Tend"), &Bench::place(), bench.home(), &environment)
    }

    #[test]
    fn the_first_open_runs_the_daemon_beside_the_window_as_the_service_updates_look_for() {
        let bench = Bench::new();
        opened(&bench, |_| says(true, ABSENT, "")).unwrap();
        let home = bench.home().display().to_string();
        let lines = bench.lines();
        assert_eq!(lines.len(), 2);
        assert!(lines[1].starts_with("systemd-run --user "), "{}", lines[1]);
        for part in ["--unit=dev.tend.daemon.service", "--property=Restart=always", "--setenv=PATH=/bin", "--setenv=SHELL=/bin/fish"] {
            assert!(lines[1].contains(part), "{part} in {}", lines[1]);
        }
        assert!(lines[1].ends_with(&format!("-- /apps/Tend/bin/tend-daemon --under {home}/data --worktrees {home}/worktrees --code /apps/Tend/share/tend/code --ships /apps/Tend/share/tend/ships")), "{}", lines[1]);
        assert!(bench.home().join("logs").is_dir());
    }

    #[test]
    fn this_copys_daemon_and_any_that_was_not_started_by_a_window_are_left_running() {
        for unit in [STARTED, ABSENT, INSTALLED] {
            let bench = Bench::new();
            let _listening = bench.listening();
            opened(&bench, move |_| says(true, unit, "")).unwrap();
            assert_eq!(bench.lines().len(), 1, "{unit}");
        }
        let bench = Bench::new();
        let _listening = bench.listening();
        opened(&bench, |_| says(false, "", "No medium found")).unwrap();
    }

    #[test]
    fn a_daemon_another_copy_started_is_replaced_unless_it_is_newer() {
        let environment = Environment { path: "/bin".into(), shell: None };
        for newer in [false, true] {
            let bench = Bench::new();
            let _listening = bench.listening();
            start(&bench.run(|_| says(true, STARTED, "")), &|_| Ok("/old/Tend/bin/tend-daemon".into()), &|| newer, Path::new("/apps/Tend"), &Bench::place(), bench.home(), &environment).unwrap();
            let lines = bench.lines();
            if newer {
                assert_eq!(lines.len(), 1, "{lines:?}");
            } else {
                assert_eq!(lines[1], "systemctl --user stop dev.tend.daemon.service");
                assert!(lines[2].starts_with("systemd-run "), "{}", lines[2]);
            }
        }
    }

    #[test]
    fn only_a_daemon_known_to_be_no_newer_makes_way() {
        for (running, ours, stays) in [
            (Some("0.0.22+aaaaaaaaaaaa"), Some("0.0.20"), true),
            (Some("0.0.20+aaaaaaaaaaaa"), Some("0.0.22"), false),
            (Some("0.0.22+aaaaaaaaaaaa"), Some("0.0.22"), false),
            (None, Some("0.0.22"), true),
            (Some("abc1234"), Some("0.0.22"), true),
            (Some("0.0.22+aaaaaaaaaaaa"), None, true),
        ] {
            assert_eq!(outranks(running, ours), stays, "{running:?} beside {ours:?}");
        }
    }

    #[test]
    fn a_window_that_lost_the_race_to_start_the_daemon_has_nothing_to_report() {
        let bench = Bench::new();
        let taken = std::sync::atomic::AtomicBool::new(false);
        let opened = opened(&bench, move |line| {
            if line.starts_with("systemd-run") {
                taken.store(true, std::sync::atomic::Ordering::SeqCst);
                return says(false, "", "Unit dev.tend.daemon.service was already loaded");
            }
            says(true, if taken.load(std::sync::atomic::Ordering::SeqCst) { STARTED } else { ABSENT }, "")
        });
        assert_eq!(opened, Ok(()));
    }

    #[test]
    fn an_installed_service_that_is_stopped_is_started_never_replaced() {
        let bench = Bench::new();
        opened(&bench, |_| says(true, INSTALLED, "")).unwrap();
        assert_eq!(bench.lines()[1..], ["systemctl --user start dev.tend.daemon.service"]);
    }

    #[test]
    fn a_computer_without_a_user_session_and_a_service_that_fails_are_said_in_words() {
        let bench = Bench::new();
        assert_eq!(opened(&bench, |_| says(false, "", "No medium found\n")), Err(format!("{NOT_STARTED}. {NO_SESSION}: No medium found")));
        assert_eq!(opened(&bench, |_| Err("systemctl could not start: No such file".into())), Err(format!("{NOT_STARTED}. {NO_SESSION}: systemctl could not start: No such file")));
        assert_eq!(opened(&bench, |line| if line.starts_with("systemd-run") { says(false, "", "Access denied\n") } else { says(true, ABSENT, "") }), Err("Tend could not start its daemon: Access denied".into()));
    }
}
