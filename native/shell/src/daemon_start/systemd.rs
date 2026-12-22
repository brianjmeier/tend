use std::path::{Path, PathBuf};
use std::time::Duration;

use super::{ASK_BOUND, NOT_STARTED, Stopped, answers, asked, done, make_folder_of, within};
use crate::place::{DAEMON_UNIT, Place};
use crate::update_stager::{Run, Shape, main_pid};

const NO_SESSION: &str = "It runs in your systemd user session, and that session did not answer";
const STOP_BOUND: Duration = Duration::from_secs(60);

pub struct Facts<'a> {
    pub executable_of: &'a dyn Fn(u32) -> Result<PathBuf, String>,
    pub running_build: &'a dyn Fn() -> Option<String>,
    pub our_build: Option<String>,
    pub data_ahead: &'a dyn Fn() -> Option<String>,
}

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
fn outranks(running: Option<&str>, ours: Option<&str>) -> bool {
    let read = |version: Option<&str>| semver::Version::parse(version?).ok();
    match (read(running), read(ours)) {
        (Some(running), Some(ours)) => running.cmp_precedence(&ours).is_gt(),
        _ => true,
    }
}

pub fn start(run: &Run, facts: &Facts, application: &Path, place: &Place, home: &Path, environment: &Environment) -> Result<(), Stopped> {
    let no_session = |why: String| if answers(place, home) { Ok(()) } else { Err(Stopped::Failed(format!("{NOT_STARTED}. {NO_SESSION}: {}", why.trim()))) };
    let show = || asked(run, "systemctl", &["--user", "show", "--property=LoadState,Transient,MainPID", DAEMON_UNIT]);
    let unit = match show() {
        Ok(unit) if unit.success => unit.stdout,
        Ok(unit) => return no_session(unit.stderr),
        Err(why) => return no_session(why),
    };
    let is = |line: &str| unit.lines().any(|said| said == line);
    let started_by_a_window = is("Transient=yes");
    let running = main_pid(&unit).filter(|_| started_by_a_window);
    if let Some(pid) = running {
        let program = (facts.executable_of)(pid).ok();
        if program.as_deref() == Some(&Shape::LinuxDirectory.daemon(application)) {
            return Ok(());
        }
        // A window can use any daemon of its own build, and replacing one cuts its agents off, so only one whose files are gone is.
        let build = (facts.running_build)();
        let serves_us = build.is_some() && build == facts.our_build && program.is_some_and(|program| program.is_file());
        if serves_us || outranks(build.as_deref(), facts.our_build.as_deref()) {
            return Ok(());
        }
    } else if answers(place, home) {
        return Ok(());
    } else if let Some(data) = (facts.data_ahead)() {
        return Err(Stopped::Behind(data));
    } else if !started_by_a_window && !is("LoadState=not-found") {
        return Ok(done(asked(run, "systemctl", &["--user", "start", DAEMON_UNIT])?)?);
    }
    if started_by_a_window {
        // Another build's daemon makes way, since a window opens a garden only on a daemon of its own build.
        done(within(run, STOP_BOUND, "systemctl", &["--user", "stop", DAEMON_UNIT])?)?;
    }
    // Two windows opened at once both get here, and systemd takes the unit from the first alone.
    let already = || show().is_ok_and(|unit| unit.stdout.lines().any(|said| said == "Transient=yes"));
    transient(run, application, place, home, environment).or_else(|why| if already() { Ok(()) } else { Err(why.into()) })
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

    fn opened(bench: &Bench, answers: impl Fn(&str) -> Result<Ran, String> + Send + Sync + 'static) -> Result<(), Stopped> {
        let environment = Environment { path: "/bin".into(), shell: Some("/bin/fish".into()) };
        let facts = Facts { executable_of: &|_| Ok("/apps/Tend/bin/tend-daemon".into()), running_build: &|| None, our_build: None, data_ahead: &|| None };
        start(&bench.run(answers), &facts, Path::new("/apps/Tend"), &Bench::place(), bench.home(), &environment)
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
    fn a_daemon_another_copy_started_is_replaced_unless_it_is_newer_or_of_this_very_build() {
        const OURS: &str = "0.0.22+aaaaaaaaaaaa";
        let environment = Environment { path: "/bin".into(), shell: None };
        for (running, files_there, stays) in [
            (Some("0.0.21+cccccccccccc"), true, false),
            (Some("0.0.23+cccccccccccc"), true, true),
            (Some("0.0.23+cccccccccccc"), false, true),
            (Some("0.0.22+bbbbbbbbbbbb"), true, false),
            (Some(OURS), true, true),
            (Some(OURS), false, false),
            (None, true, true),
        ] {
            let bench = Bench::new();
            let _listening = bench.listening();
            let program = bench.home().join("other/Tend/bin/tend-daemon");
            if files_there {
                std::fs::create_dir_all(program.parent().unwrap()).unwrap();
                std::fs::write(&program, "").unwrap();
            }
            let facts = Facts {
                executable_of: &|_| Ok(program.clone()),
                running_build: &|| running.map(str::to_owned),
                our_build: Some(OURS.into()),
                data_ahead: &|| panic!("a running daemon wrote its own data"),
            };
            start(&bench.run(|_| says(true, STARTED, "")), &facts, Path::new("/apps/Tend"), &Bench::place(), bench.home(), &environment).unwrap();
            let lines = bench.lines();
            if stays {
                assert_eq!(lines.len(), 1, "{running:?}, files there: {files_there}");
            } else {
                assert_eq!(lines[1], "systemctl --user stop dev.tend.daemon.service", "{running:?}, files there: {files_there}");
                assert!(lines[2].starts_with("systemd-run "), "{}", lines[2]);
            }
        }
    }

    #[test]
    fn nothing_starts_on_data_a_newer_build_wrote() {
        const DOWN: &str = "LoadState=loaded\nTransient=yes\nMainPID=0\n";
        let environment = Environment { path: "/bin".into(), shell: None };
        let facts = Facts { executable_of: &|_| Err("no process".into()), running_build: &|| None, our_build: None, data_ahead: &|| Some("0.0.24+aaaaaaaaaaaa".into()) };
        for unit in [ABSENT, DOWN, INSTALLED] {
            let bench = Bench::new();
            let opened = start(&bench.run(move |_| says(true, unit, "")), &facts, Path::new("/apps/Tend"), &Bench::place(), bench.home(), &environment);
            assert_eq!(opened, Err(Stopped::Behind("0.0.24+aaaaaaaaaaaa".into())));
            assert_eq!(bench.lines().len(), 1, "{unit}");
        }
    }

    #[test]
    fn only_a_daemon_known_to_be_no_newer_makes_way() {
        for (running, ours, stays) in [
            (Some("0.0.22+aaaaaaaaaaaa"), Some("0.0.20"), true),
            (Some("0.0.20+aaaaaaaaaaaa"), Some("0.0.22"), false),
            (Some("0.0.22+aaaaaaaaaaaa"), Some("0.0.22+bbbbbbbbbbbb"), false),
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
        assert_eq!(opened(&bench, |_| says(false, "", "No medium found\n")), Err(Stopped::Failed(format!("{NOT_STARTED}. {NO_SESSION}: No medium found"))));
        assert_eq!(opened(&bench, |_| Err("systemctl could not start: No such file".into())), Err(Stopped::Failed(format!("{NOT_STARTED}. {NO_SESSION}: systemctl could not start: No such file"))));
        assert_eq!(opened(&bench, |line| if line.starts_with("systemd-run") { says(false, "", "Access denied\n") } else { says(true, ABSENT, "") }), Err(Stopped::Failed("Tend could not start its daemon: Access denied".into())));
    }
}
