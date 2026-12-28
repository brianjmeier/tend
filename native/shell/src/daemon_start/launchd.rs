use std::io::Write;
use std::path::{Path, PathBuf};

use super::{NOT_STARTED, Stopped, answers, asked, done, make_folder_of};
use crate::place::Place;
use crate::update_stager::{Run, Shape};

pub const AGENT: &str = "dev.tend.daemon";
pub const IDENTIFIER: &str = "dev.tend.window";
const BELONGS_TO: &str = "AssociatedBundleIdentifiers";
const MOVE_FIRST: &str = "Move Tend to the Applications folder, then open it again.";

pub struct Domain<'a> {
    pub label: &'a str,
    pub uid: u32,
}

fn escaped(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;")
}

fn document(label: &str, application: &Path, data: &Path, log: &Path) -> String {
    let shape = Shape::MacBundle;
    let arguments = [shape.daemon(application), "--under".into(), data.into(), "--code".into(), shape.sdk(application), "--ships".into(), shape.ships(application)]
        .map(|value| format!("    <string>{}</string>\n", escaped(&value.display().to_string())))
        .concat();
    let label = escaped(label);
    let log = escaped(&log.display().to_string());
    format!(
        r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>{label}</string>
  <key>{BELONGS_TO}</key>
  <string>{IDENTIFIER}</string>
  <key>ProgramArguments</key>
  <array>
{arguments}  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>StandardOutPath</key>
  <string>{log}</string>
  <key>StandardErrorPath</key>
  <string>{log}</string>
</dict>
</plist>
"#
    )
}

fn written(plist: &Path, text: &str) -> Result<(), String> {
    make_folder_of(plist)?;
    let next = plist.with_extension("plist.next");
    // On the disk before it takes the old one's place, or a power loss could leave an empty agent.
    let placed = std::fs::File::create(&next).and_then(|mut file| {
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        std::fs::rename(&next, plist)
    });
    placed.map_err(|error| format!("{NOT_STARTED}: {} could not be written: {error}", plist.display()))?;
    if let Some(Err(error)) = plist.parent().map(|folder| std::fs::File::open(folder).and_then(|folder| folder.sync_all())) {
        eprintln!("[tend] {} is written, and may be the earlier one after a power loss: {error}", plist.display());
    }
    Ok(())
}

const PRIORITY: &str = "<key>ProcessType</key>";
const TASKPOLICY: &str = "/usr/sbin/taskpolicy";
const HOLDS: [&str; 2] = ["-c", "utility"];
const STANDARD: &str = "<string>Standard</string>";
const INTERACTIVE: &str = "<string>Interactive</string>";

// The daemon holds its agents at a Standard job's priority with taskpolicy, so without one it stays there itself. No answer is a busy Mac.
fn holds_agents(run: &Run) -> Option<bool> {
    match asked(run, TASKPOLICY, &[HOLDS[0], HOLDS[1], "/usr/bin/true"]) {
        Ok(ran) => Some(ran.success),
        Err(_) => (!Path::new(TASKPOLICY).exists()).then_some(false),
    }
}

fn changed(agent: &str, from: &str, to: &str) -> Option<String> {
    let (before, after) = agent.split_once(PRIORITY)?;
    let value = after.trim_start();
    let gap = &after[..after.len() - value.len()];
    Some([before, PRIORITY, gap, to, value.strip_prefix(from)?].concat())
}

// Login Items shows an agent that names no app under the name on its signing certificate.
fn name_the_app(run: &Run, plist: &Path) {
    if !std::fs::read_to_string(plist).is_ok_and(|agent| !agent.contains(BELONGS_TO)) {
        return;
    }
    let why = match asked(run, "/usr/bin/plutil", &["-insert", BELONGS_TO, "-string", IDENTIFIER, &plist.display().to_string()]) {
        Ok(ran) if ran.success => return,
        Ok(ran) => ran.stderr,
        Err(why) => why,
    };
    eprintln!("[tend] {} could not name its app: {}", plist.display(), why.trim());
}

// launchd reads the file at the next login, or whenever the agent is loaded again. Only this copy's daemon is known to hold its agents back.
fn fit(run: &Run, plist: &Path, application: &Path) {
    let Ok(agent) = std::fs::read_to_string(plist) else { return };
    let daemon = format!("<string>{}</string>", escaped(&Shape::MacBundle.daemon(application).display().to_string()));
    let (raised, lowered) = (changed(&agent, STANDARD, INTERACTIVE), changed(&agent, INTERACTIVE, STANDARD));
    if !agent.contains(&daemon) || (raised.is_none() && lowered.is_none()) {
        return;
    }
    let Some(fitting) = holds_agents(run).and_then(|holds| if holds { raised } else { lowered }) else { return };
    if let Err(why) = std::fs::canonicalize(plist).map_err(|error| error.to_string()).and_then(|file| written(&file, &fitting)) {
        eprintln!("[tend] the daemon keeps its priority: {why}");
    }
}

fn names_another_copy(agent: &str, application: &Path) -> bool {
    let own = escaped(&Shape::MacBundle.daemon(application).display().to_string());
    let ending = Shape::MacBundle.daemon(Path::new("/")).display().to_string();
    agent.split("<string>").filter_map(|value| value.split("</string>").next()).any(|value| value.ends_with(&ending) && value != own)
}

// What a power loss left of an agent: launchd cannot read it either, so it is written again.
fn is_damaged(run: &Run, plist: &Path, application: &Path) -> Result<bool, String> {
    if asked(run, "/usr/bin/plutil", &["-lint", &plist.display().to_string()])?.success {
        return Ok(false);
    }
    Ok(std::fs::read(plist).is_ok_and(|left| !names_another_copy(&String::from_utf8_lossy(&left), application)))
}

fn program_of(run: &Run, plist: &Path, application: &Path) -> Result<Option<PathBuf>, String> {
    if !plist.exists() {
        return Ok(None);
    }
    let program = asked(run, "/usr/bin/plutil", &["-extract", "ProgramArguments.0", "raw", "-o", "-", &plist.display().to_string()])?;
    if !program.success {
        if is_damaged(run, plist, application)? {
            if let Err(why) = std::fs::copy(plist, plist.with_extension("plist.damaged")) {
                eprintln!("[tend] {} is damaged, and no copy of it could be kept: {why}", plist.display());
            }
            return Ok(None);
        }
        return Err(format!("{NOT_STARTED}: {} names no program to run.", plist.display()));
    }
    Ok(Some(PathBuf::from(program.stdout.trim())).filter(|program| program.is_file()))
}

fn outdated(background: &Path, data: &str) -> String {
    let version = data.split('+').next().unwrap_or(data);
    format!("The Tend at {} runs in the background, and it is older than Tend {version}, which last used your gardens. Replace it with this copy, then open Tend again.", background.display())
}

pub fn start(run: &Run, domain: &Domain, application: &Path, translocated: bool, data_ahead: &dyn Fn(&Path) -> Option<String>, place: &Place, home: &Path) -> Result<(), Stopped> {
    let plist = home.join("Library").join("LaunchAgents").join(format!("{}.plist", domain.label));
    name_the_app(run, &plist);
    fit(run, &plist, application);
    if answers(place, home) {
        return Ok(());
    }
    if let Some(data) = data_ahead(application) {
        return Err(Stopped::Behind(data));
    }
    let launchctl = |arguments: &[&str]| asked(run, "/bin/launchctl", arguments);
    let gui = format!("gui/{}", domain.uid);
    let service = format!("{gui}/{}", domain.label);
    let loaded = launchctl(&["print", &service])?.success;
    if let Some(program) = program_of(run, &plist, application)? {
        let background = Shape::MacBundle.application_of(&program).unwrap_or(program);
        if background != application && let Some(data) = data_ahead(&background) {
            return Err(outdated(&background, &data).into());
        }
        if loaded {
            return Ok(done(launchctl(&["kickstart", &service])?)?);
        }
    } else {
        if translocated {
            return Err(MOVE_FIRST.to_owned().into());
        }
        let log = home.join(&place.log);
        make_folder_of(&log)?;
        let agent = document(domain.label, application, &home.join(&place.data), &log);
        written(&plist, &if holds_agents(run) == Some(true) { agent } else { agent.replace(INTERACTIVE, STANDARD) })?;
        if loaded {
            done(launchctl(&["bootout", &service])?)?;
        }
    }
    Ok(done(launchctl(&["bootstrap", &gui, &plist.display().to_string()])?)?)
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::super::tests::{Bench, says};
    use super::*;
    use crate::update_stager::Ran;

    const TRIAL: &str = "/usr/sbin/taskpolicy -c utility /usr/bin/true";
    const DOMAIN: Domain = Domain { label: AGENT, uid: 501 };

    fn plist(bench: &Bench) -> PathBuf {
        bench.home().join("Library/LaunchAgents/dev.tend.daemon.plist")
    }

    fn opened(bench: &Bench, loaded: bool, program: &str, translocated: bool) -> Result<(), Stopped> {
        let program = program.to_owned();
        let run = bench.run(move |line| if line.contains(" print ") { says(loaded, "", "") } else if line.contains("plutil") { says(true, &program, "") } else { says(true, "", "") });
        start(&run, &DOMAIN, Path::new("/Applications/Tend.app"), translocated, &|_| None, &Bench::place(), bench.home())
    }

    #[test]
    fn the_agent_is_the_one_the_installer_writes() {
        let home = Path::new("/Users/someone/Library");
        let written = document(AGENT, Path::new("/Applications/Tend.app"), &home.join("Application Support/dev.tend"), &home.join("Logs/dev.tend/daemon.log"));
        assert_eq!(written, include_str!("../../../../packages/world/src/launch-agent.plist"));
        assert_eq!(escaped(r#"<a & "b's">"#), "&lt;a &amp; &quot;b&apos;s&quot;&gt;");
    }

    #[test]
    fn whether_agents_can_be_held_back_is_tried_as_the_daemon_holds_them() {
        assert!(include_str!("../../../../packages/world/src/install.ts").contains(&format!("UTILITY = {:?} as const", [TASKPOLICY, HOLDS[0], HOLDS[1]])));
    }

    #[test]
    fn the_first_open_writes_the_agent_and_starts_it() {
        let bench = Bench::new();
        opened(&bench, false, "", false).unwrap();
        assert!(std::fs::read_to_string(plist(&bench)).unwrap().contains("<string>/Applications/Tend.app/Contents/MacOS/tend-daemon</string>"));
        assert!(bench.home().join("logs").is_dir());
        assert_eq!(bench.lines(), ["/bin/launchctl print gui/501/dev.tend.daemon".to_owned(), TRIAL.to_owned(), format!("/bin/launchctl bootstrap gui/501 {}", plist(&bench).display())]);
    }

    #[test]
    fn an_agent_that_is_there_is_started_as_it_is_even_from_a_temporary_path() {
        for (loaded, verb) in [(true, "kickstart"), (false, "bootstrap")] {
            let bench = Bench::new();
            let program = bench.home().join("tend-daemon");
            std::fs::write(&program, "").unwrap();
            std::fs::create_dir_all(plist(&bench).parent().unwrap()).unwrap();
            std::fs::write(plist(&bench), "installed").unwrap();
            opened(&bench, loaded, &program.display().to_string(), true).unwrap();
            assert_eq!(std::fs::read_to_string(plist(&bench)).unwrap(), "installed");
            assert!(bench.lines()[3].starts_with(&format!("/bin/launchctl {verb} gui/501")), "{:?}", bench.lines());
        }
    }

    #[test]
    fn an_agent_whose_program_is_gone_is_written_again() {
        let bench = Bench::new();
        std::fs::create_dir_all(plist(&bench).parent().unwrap()).unwrap();
        std::fs::write(plist(&bench), "installed").unwrap();
        opened(&bench, true, "/nowhere/tend-daemon", false).unwrap();
        assert!(std::fs::read_to_string(plist(&bench)).unwrap().contains("/Applications/Tend.app/"));
        assert_eq!(bench.lines()[3..], [TRIAL.to_owned(), "/bin/launchctl bootout gui/501/dev.tend.daemon".to_owned(), format!("/bin/launchctl bootstrap gui/501 {}", plist(&bench).display())]);
    }

    #[test]
    fn data_a_newer_build_wrote_leaves_the_agent_as_it_is_unless_a_daemon_already_answers() {
        let bench = Bench::new();
        std::fs::create_dir_all(plist(&bench).parent().unwrap()).unwrap();
        let installed = format!("installed for {BELONGS_TO}");
        std::fs::write(plist(&bench), &installed).unwrap();
        let open = |ahead: &dyn Fn(&Path) -> Option<String>| start(&bench.run(|_| says(true, "", "")), &DOMAIN, Path::new("/Applications/Tend.app"), false, ahead, &Bench::place(), bench.home());
        assert_eq!(open(&|_| Some("0.0.24+aaaaaaaaaaaa".into())), Err(Stopped::Behind("0.0.24+aaaaaaaaaaaa".into())));
        assert_eq!(std::fs::read_to_string(plist(&bench)).unwrap(), installed);
        let _listening = bench.listening();
        assert_eq!(open(&|_| panic!("a running daemon wrote its own data")), Ok(()));
        assert_eq!(bench.lines(), Vec::<String>::new());
    }

    #[test]
    fn an_agent_that_runs_an_older_app_than_the_data_is_named_and_left_as_it_is() {
        let bench = Bench::new();
        let older = bench.home().join("Applications/Tend.app");
        let program = Shape::MacBundle.daemon(&older);
        std::fs::create_dir_all(program.parent().unwrap()).unwrap();
        std::fs::write(&program, "").unwrap();
        std::fs::create_dir_all(plist(&bench).parent().unwrap()).unwrap();
        std::fs::write(plist(&bench), "installed").unwrap();
        for loaded in [true, false] {
            let extracted = program.display().to_string();
            let run = bench.run(move |line| if line.contains(" print ") { says(loaded, "", "") } else { says(true, &extracted, "") });
            let ahead = |application: &Path| (application == older).then(|| "0.0.24+aaaaaaaaaaaa".to_owned());
            let opened = start(&run, &DOMAIN, Path::new("/Downloads/Tend.app"), false, &ahead, &Bench::place(), bench.home());
            assert_eq!(opened, Err(Stopped::Failed(format!("The Tend at {} runs in the background, and it is older than Tend 0.0.24, which last used your gardens. Replace it with this copy, then open Tend again.", older.display()))));
        }
        assert_eq!(std::fs::read_to_string(plist(&bench)).unwrap(), "installed");
        assert!(!bench.lines().iter().any(|line| ["kickstart", "bootstrap", "bootout"].iter().any(|verb| line.contains(verb))), "{:?}", bench.lines());
    }

    #[cfg(target_os = "macos")]
    fn corrected(bench: &Bench, before: &str) -> String {
        let system: Run = std::sync::Arc::new(crate::update_stager::run_bounded);
        std::fs::create_dir_all(plist(bench).parent().unwrap()).unwrap();
        std::fs::write(plist(bench), before).unwrap();
        name_the_app(&system, &plist(bench));
        fit(&system, &plist(bench), Path::new("/Applications/Tend.app"));
        std::fs::read_to_string(plist(bench)).unwrap()
    }

    #[cfg(target_os = "macos")]
    fn agent(application: &str) -> String {
        document(AGENT, Path::new(application), Path::new("/data"), Path::new("/log"))
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn an_agent_an_earlier_tend_wrote_gets_the_priority_of_an_app_and_keeps_the_rest_of_itself() {
        let throttled = agent("/Applications/Tend.app").replace("Interactive", "Standard");
        let edited = throttled.replace("  <key>RunAtLoad</key>", "  <key>Nice</key>\n  <integer>3</integer>\n  <key>RunAtLoad</key>");
        let unnamed = throttled.replace(&format!("  <key>{BELONGS_TO}</key>\n  <string>{IDENTIFIER}</string>\n"), "");
        let words = |text: &str| {
            let mut words: Vec<String> = text.lines().map(|line| line.trim().to_owned()).collect();
            words.sort();
            words
        };
        for (before, after) in [
            (&throttled, agent("/Applications/Tend.app")),
            (&edited, edited.replace("<string>Standard</string>", "<string>Interactive</string>")),
            (&unnamed, agent("/Applications/Tend.app")),
        ] {
            let bench = Bench::new();
            assert_eq!(words(&corrected(&bench, before)), words(&after));
            let once = std::fs::read_to_string(plist(&bench)).unwrap();
            assert_eq!(corrected(&bench, &once), once);
        }
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn a_priority_a_person_or_another_tend_set_stays_and_so_does_an_agent_that_runs_another_copy() {
        let own = agent("/Applications/Tend.app");
        let without = own.replace("  <key>ProcessType</key>\n  <string>Interactive</string>\n", "");
        for before in [
            own.clone(),
            own.replace("Interactive", "Background"),
            own.replace("Interactive", "Adaptive"),
            without,
            agent("/Users/someone/Applications/Tend.app").replace("Interactive", "Standard"),
            format!("not a property list {BELONGS_TO}"),
        ] {
            assert_eq!(corrected(&Bench::new(), &before), before);
        }
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn only_the_priority_changes_in_a_file_a_person_edited_also_behind_a_link() {
        let bench = Bench::new();
        let edited = agent("/Applications/Tend.app").replace(INTERACTIVE, STANDARD).replace("<dict>", "<dict>\n\t<!-- mine: Standard -->");
        let kept = bench.home().join("kept.plist");
        std::fs::write(&kept, &edited).unwrap();
        std::fs::create_dir_all(plist(&bench).parent().unwrap()).unwrap();
        std::os::unix::fs::symlink(&kept, plist(&bench)).unwrap();
        fit(&bench.run(|_| says(true, "", "")), &plist(&bench), Path::new("/Applications/Tend.app"));
        assert_eq!(std::fs::read_to_string(&kept).unwrap(), edited.replace(STANDARD, INTERACTIVE));
        assert!(std::fs::symlink_metadata(plist(&bench)).unwrap().is_symlink());
    }

    #[test]
    fn a_mac_that_cannot_hold_agents_back_keeps_the_daemon_where_it_is() {
        for missing in [false, true] {
            let bench = Bench::new();
            let run = bench.run(move |line| if line == TRIAL && missing { Err("no such file".to_owned()) } else if line == TRIAL { says(false, "", "illegal option") } else { says(!line.contains(" print "), "", "") });
            let application = Path::new("/Applications/Tend.app");
            assert_eq!(start(&run, &DOMAIN, application, false, &|_| None, &Bench::place(), bench.home()), Ok(()));
            let first = std::fs::read_to_string(plist(&bench)).unwrap();
            assert!(first.contains(STANDARD) && !first.contains(INTERACTIVE));
            fit(&run, &plist(&bench), application);
            assert_eq!(std::fs::read_to_string(plist(&bench)).unwrap(), first);
        }
    }

    #[test]
    fn an_agent_is_lowered_again_once_this_mac_refuses_to_hold_agents_back_and_not_while_it_only_is_busy() {
        let application = Path::new("/Applications/Tend.app");
        let raised = document(AGENT, application, Path::new("/data"), Path::new("/log"));
        let after = |before: &str, answer: fn() -> Result<Ran, String>| {
            let bench = Bench::new();
            std::fs::create_dir_all(plist(&bench).parent().unwrap()).unwrap();
            std::fs::write(plist(&bench), before).unwrap();
            fit(&bench.run(move |_| answer()), &plist(&bench), application);
            std::fs::read_to_string(plist(&bench)).unwrap()
        };
        assert_eq!(after(&raised, || says(false, "", "illegal option")), raised.replace(INTERACTIVE, STANDARD));
        assert_eq!(after(&raised, || says(true, "", "")), raised);
        #[cfg(target_os = "macos")]
        assert_eq!(after(&raised, || Err("taskpolicy did not finish within 3 seconds.".into())), raised);
        let elsewhere = raised.replace("/Applications/", "/Users/someone/Applications/");
        assert_eq!(after(&elsewhere, || says(false, "", "illegal option")), elsewhere);
    }

    #[cfg(target_os = "macos")]
    fn opened_over(bench: &Bench, left: &[u8]) -> Result<(), Stopped> {
        std::fs::create_dir_all(plist(bench).parent().unwrap()).unwrap();
        std::fs::write(plist(bench), left).unwrap();
        let run = bench.run(|line| {
            let words: Vec<String> = line.split(' ').map(str::to_owned).collect();
            if line.contains("plutil") { crate::update_stager::run_bounded(Path::new(&words[0]), &words[1..], std::time::Duration::from_secs(3)) } else { says(!line.contains(" print "), "", "") }
        });
        start(&run, &DOMAIN, Path::new("/Applications/Tend.app"), false, &|_| None, &Bench::place(), bench.home())
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn what_a_power_loss_left_of_an_agent_is_written_again_and_started() {
        let whole = agent("/Applications/Tend.app");
        for left in [&b""[..], &[0; 900], &whole.as_bytes()[..whole.len() / 2]] {
            let bench = Bench::new();
            assert_eq!(opened_over(&bench, left), Ok(()));
            let place = Bench::place();
            assert_eq!(std::fs::read_to_string(plist(&bench)).unwrap(), document(AGENT, Path::new("/Applications/Tend.app"), &bench.home().join(&place.data), &bench.home().join(&place.log)));
            assert_eq!(std::fs::read(plist(&bench).with_extension("plist.damaged")).unwrap(), left);
            assert!(bench.lines().last().unwrap().starts_with("/bin/launchctl bootstrap gui/501"), "{:?}", bench.lines());
        }
    }

    #[test]
    #[cfg(target_os = "macos")]
    fn a_damaged_agent_that_runs_another_copy_and_a_whole_one_that_names_no_program_are_left_as_they_are() {
        let another = agent("/Users/someone/Applications/Tend.app");
        let nameless = "<?xml version=\"1.0\"?><plist version=\"1.0\"><dict><key>Label</key><string>mine</string></dict></plist>";
        for left in [&another[..another.len() - 20], nameless] {
            let bench = Bench::new();
            assert!(matches!(opened_over(&bench, left.as_bytes()), Err(Stopped::Failed(why)) if why.contains("names no program to run")));
            let kept = std::fs::read_to_string(plist(&bench)).unwrap();
            assert!(kept.contains(if left == nameless { "<string>mine</string>" } else { left }));
            assert!(!plist(&bench).with_extension("plist.damaged").exists());
        }
    }

    #[test]
    fn an_agent_that_cannot_be_changed_still_starts() {
        let bench = Bench::new();
        let application = bench.home().join("Tend.app");
        let program = Shape::MacBundle.daemon(&application);
        std::fs::create_dir_all(program.parent().unwrap()).unwrap();
        std::fs::write(&program, "").unwrap();
        // A folder where the new text would be written stops the write, as a read-only disk does.
        std::fs::create_dir_all(plist(&bench).with_extension("plist.next")).unwrap();
        let installed = document(AGENT, &application, Path::new("/data"), Path::new("/log")).replace(INTERACTIVE, STANDARD);
        std::fs::write(plist(&bench), &installed).unwrap();
        let extracted = program.display().to_string();
        let run = bench.run(move |line| if line.contains("plutil") { says(true, &extracted, "") } else { says(!line.contains(" print "), "", "") });
        assert_eq!(start(&run, &DOMAIN, &application, false, &|_| None, &Bench::place(), bench.home()), Ok(()));
        assert_eq!(std::fs::read_to_string(plist(&bench)).unwrap(), installed);
        assert!(bench.lines().last().unwrap().starts_with("/bin/launchctl bootstrap gui/501"), "{:?}", bench.lines());
    }

    #[test]
    fn a_temporary_path_macos_runs_a_download_from_is_never_written_into_an_agent() {
        let bench = Bench::new();
        assert_eq!(opened(&bench, false, "", true), Err(Stopped::Failed(MOVE_FIRST.into())));
        assert!(!plist(&bench).exists());
    }
}
