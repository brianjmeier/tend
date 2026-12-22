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
  <string>Standard</string>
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
    std::fs::write(&next, text).and_then(|()| std::fs::rename(&next, plist)).map_err(|error| format!("{NOT_STARTED}: {} could not be written: {error}", plist.display()))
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

fn program_of(run: &Run, plist: &Path) -> Result<Option<PathBuf>, String> {
    if !plist.exists() {
        return Ok(None);
    }
    let program = asked(run, "/usr/bin/plutil", &["-extract", "ProgramArguments.0", "raw", "-o", "-", &plist.display().to_string()])?;
    if !program.success {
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
    if let Some(program) = program_of(run, &plist)? {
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
        written(&plist, &document(domain.label, application, &home.join(&place.data), &log))?;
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
    fn the_first_open_writes_the_agent_and_starts_it() {
        let bench = Bench::new();
        opened(&bench, false, "", false).unwrap();
        assert!(std::fs::read_to_string(plist(&bench)).unwrap().contains("<string>/Applications/Tend.app/Contents/MacOS/tend-daemon</string>"));
        assert!(bench.home().join("logs").is_dir());
        assert_eq!(bench.lines(), ["/bin/launchctl print gui/501/dev.tend.daemon".to_owned(), format!("/bin/launchctl bootstrap gui/501 {}", plist(&bench).display())]);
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
        assert_eq!(bench.lines()[3..], ["/bin/launchctl bootout gui/501/dev.tend.daemon".to_owned(), format!("/bin/launchctl bootstrap gui/501 {}", plist(&bench).display())]);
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

    #[test]
    fn a_temporary_path_macos_runs_a_download_from_is_never_written_into_an_agent() {
        let bench = Bench::new();
        assert_eq!(opened(&bench, false, "", true), Err(Stopped::Failed(MOVE_FIRST.into())));
        assert!(!plist(&bench).exists());
    }
}
