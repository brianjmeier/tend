use std::io::{Read, Seek, SeekFrom};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use crate::place::{Place, Told};
use crate::update_stager::{Ran, Run};
use crate::updater::is_newer_build;

pub mod launchd;
pub mod systemd;

const NOT_STARTED: &str = "Tend could not start its daemon";
const REFUSED: &str = "[tend] the daemon did not start: ";
const LOG_END: u64 = 8 * 1024;
const ASK_BOUND: Duration = Duration::from_secs(3);
const DATA_BOUND: Duration = Duration::from_secs(30);

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Stopped {
    Failed(String),
    // The build that last wrote the data is newer than this copy, so its daemon stays off it.
    Behind(String),
}

impl From<String> for Stopped {
    fn from(why: String) -> Self {
        Self::Failed(why)
    }
}

#[derive(Clone, Default)]
pub struct Start {
    stopped: Arc<OnceLock<Stopped>>,
    place: Option<(Place, PathBuf)>,
}

impl Start {
    pub fn begin(place: &Place, told: &Told, start: impl FnOnce(&Place, &Path) -> Result<(), Stopped> + Send + 'static) -> Self {
        let Told::Installed { home } = told else {
            return Self::default();
        };
        let begun = Self { stopped: Arc::default(), place: Some((place.clone(), home.clone())) };
        let (place, home, says) = (place.clone(), home.clone(), Arc::clone(&begun.stopped));
        std::thread::spawn(move || {
            if let Err(why) = start(&place, &home) {
                says.get_or_init(|| why);
            }
        });
        begun
    }

    pub fn why_not(&self) -> Option<String> {
        match self.stopped.get() {
            Some(Stopped::Failed(why)) => Some(why.clone()),
            Some(Stopped::Behind(data)) => Some(format!("Tend {data} last wrote your gardens, and this copy is older.")),
            None => self.place.as_ref().and_then(|(place, home)| refusal(&home.join(&place.log))),
        }
    }

    pub fn behind(&self) -> Option<String> {
        let (place, home) = self.place.as_ref()?;
        match self.stopped.get()? {
            Stopped::Behind(data) if !answers(place, home) => Some(data.clone()),
            _ => None,
        }
    }
}

fn refusal(log: &Path) -> Option<String> {
    let mut file = std::fs::File::open(log).ok()?;
    let length = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(length.saturating_sub(LOG_END))).ok()?;
    let mut end = Vec::new();
    file.read_to_end(&mut end).ok()?;
    let end = String::from_utf8_lossy(&end);
    let why = end.trim_end().lines().last()?.strip_prefix(REFUSED)?;
    Some(format!("Tend's daemon did not start: {why}"))
}

fn answers(place: &Place, home: &Path) -> bool {
    UnixStream::connect(home.join(&place.data).join(&place.socket)).is_ok()
}

pub fn data_ahead(run: &Run, daemon: &Path, data: &Path, ours: Option<&str>) -> Option<String> {
    let asked = run(daemon, &["--data-build".into(), data.display().to_string()], DATA_BOUND)
        .and_then(|ran| if ran.success { Ok(ran.stdout) } else { Err(ran.stderr) })
        .inspect_err(|why| eprintln!("[tend] which build wrote {} is unknown, so the daemon decides: {}", data.display(), why.trim()))
        .ok()?;
    let wrote = asked.trim();
    is_newer_build(ours?, wrote).then(|| wrote.to_owned())
}

fn within(run: &Run, bound: Duration, program: &str, arguments: &[&str]) -> Result<Ran, String> {
    let arguments: Vec<String> = arguments.iter().map(|&word| word.to_owned()).collect();
    run(Path::new(program), &arguments, bound)
}

fn asked(run: &Run, program: &str, arguments: &[&str]) -> Result<Ran, String> {
    within(run, ASK_BOUND, program, arguments)
}

fn done(ran: Ran) -> Result<(), String> {
    if ran.success {
        return Ok(());
    }
    Err(format!("{NOT_STARTED}: {}", ran.stderr.trim()))
}

fn make_folder_of(file: &Path) -> Result<(), String> {
    let Some(folder) = file.parent() else {
        return Ok(());
    };
    std::fs::create_dir_all(folder).map_err(|error| format!("{NOT_STARTED}: {} could not be made: {error}", folder.display()))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::*;
    use std::os::unix::net::UnixListener;
    use std::sync::{Mutex, mpsc};

    pub struct Bench {
        folder: tempfile::TempDir,
        ran: Arc<Mutex<Vec<String>>>,
    }

    impl Bench {
        pub fn new() -> Self {
            Self { folder: tempfile::tempdir().unwrap(), ran: Arc::default() }
        }

        pub fn home(&self) -> &Path {
            self.folder.path()
        }

        pub fn place() -> Place {
            Place { data: "data".into(), socket: "daemon.sock".into(), credential: "credentials/app".into(), worktrees: "worktrees".into(), log: "logs/daemon.log".into() }
        }

        pub fn listening(&self) -> UnixListener {
            std::fs::create_dir(self.home().join("data")).unwrap();
            UnixListener::bind(self.home().join("data/daemon.sock")).unwrap()
        }

        pub fn run(&self, answers: impl Fn(&str) -> Result<Ran, String> + Send + Sync + 'static) -> Run {
            let ran = self.ran.clone();
            Arc::new(move |program, arguments, _| {
                let line = format!("{} {}", program.display(), arguments.join(" "));
                ran.lock().unwrap().push(line.clone());
                answers(&line)
            })
        }

        pub fn lines(&self) -> Vec<String> {
            self.ran.lock().unwrap().clone()
        }
    }

    pub fn says(success: bool, stdout: &str, stderr: &str) -> Result<Ran, String> {
        Ok(Ran { success, stdout: stdout.into(), stderr: stderr.into() })
    }

    #[test]
    fn a_start_never_holds_up_the_window_and_its_failure_is_told_once_known() {
        let bench = Bench::new();
        let (fail, wait) = mpsc::channel::<()>();
        let start = Start::begin(&Bench::place(), &Told::Installed { home: bench.home().to_path_buf() }, move |_, _| {
            wait.recv().unwrap();
            Err(Stopped::Failed("no session".into()))
        });
        assert_eq!(start.why_not(), None);
        fail.send(()).unwrap();
        assert_eq!(start.stopped.wait(), &Stopped::Failed("no session".into()));
        assert_eq!(start.why_not(), Some("no session".into()));
    }

    #[test]
    fn a_copy_older_than_the_data_is_behind_until_a_daemon_answers() {
        let bench = Bench::new();
        let start = Start::begin(&Bench::place(), &Told::Installed { home: bench.home().to_path_buf() }, |_, _| Err(Stopped::Behind("0.0.24+aaaaaaaaaaaa".into())));
        start.stopped.wait();
        assert_eq!(start.behind().as_deref(), Some("0.0.24+aaaaaaaaaaaa"));
        let _listening = bench.listening();
        assert_eq!(start.behind(), None);
    }

    #[test]
    fn only_data_a_newer_version_is_known_to_have_written_is_ahead() {
        let bench = Bench::new();
        for (wrote, ours, ahead) in [
            (says(true, "0.0.24+bbbbbbbbbbbb\n", ""), Some("0.0.23+aaaaaaaaaaaa"), true),
            (says(true, "0.0.23+bbbbbbbbbbbb\n", ""), Some("0.0.23+aaaaaaaaaaaa"), false),
            (says(true, "0.0.22+bbbbbbbbbbbb\n", ""), Some("0.0.23+aaaaaaaaaaaa"), false),
            (says(true, "\n", ""), Some("0.0.23+aaaaaaaaaaaa"), false),
            (says(false, "0.0.24+bbbbbbbbbbbb\n", "unreadable"), Some("0.0.23+aaaaaaaaaaaa"), false),
            (says(true, "0.0.24+bbbbbbbbbbbb\n", ""), None, false),
        ] {
            let said = format!("{wrote:?} beside {ours:?}");
            let wrote = Mutex::new(Some(wrote));
            let run = bench.run(move |_| wrote.lock().unwrap().take().unwrap());
            assert_eq!(data_ahead(&run, Path::new("/apps/tend-daemon"), Path::new("/data"), ours).is_some(), ahead, "{said}");
        }
        assert_eq!(bench.lines()[0], "/apps/tend-daemon --data-build /data");
    }

    #[test]
    fn a_folder_given_by_hand_starts_nothing() {
        let start = Start::begin(&Bench::place(), &Told::Under { folder: "/tmp/other".into() }, |_, _| panic!("started"));
        assert_eq!(start.why_not(), None);
    }

    #[test]
    fn a_daemon_that_refused_to_start_is_quoted_until_it_says_anything_else() {
        let bench = Bench::new();
        let log = bench.home().join("daemon.log");
        assert_eq!(refusal(&log), None);
        std::fs::write(&log, format!("{}\n[tend] the daemon did not start: no ssh is on the PATH\n", "x".repeat(9000))).unwrap();
        assert_eq!(refusal(&log), Some("Tend's daemon did not start: no ssh is on the PATH".into()));
        std::fs::write(&log, "[tend] the daemon did not start: no ssh is on the PATH\n[tend] listening\n").unwrap();
        assert_eq!(refusal(&log), None);
    }
}
