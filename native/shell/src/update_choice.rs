use crate::updater::build_order;
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

const CHOICE_FILE: &str = "update-choice";
const RELEASED_FILE: &str = "released-builds";
const CHECKED_FILE: &str = "update-checked-by";
const REFRESHED_FILE: &str = "refreshed-from";
const REFRESH_MARK: Duration = Duration::from_secs(10 * 60);
const REMEMBERED: usize = 8;

/// Which versions this computer is offered. Anything but a clear choice of candidates means released versions.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Offers {
    #[default]
    Released,
    Candidates,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Standing {
    #[default]
    Released,
    Candidate,
    Unknown,
}

/// What the window keeps beside the daemon's data about updates, so it can read it while no daemon runs.
#[derive(Clone, Debug)]
pub struct Choice {
    folder: PathBuf,
}

fn written(path: &Path, text: &str) -> Result<(), String> {
    let partial = path.with_extension("partial");
    std::fs::write(&partial, text).and_then(|()| std::fs::rename(&partial, path)).map_err(|error| format!("{} could not be written: {error}", path.display()))
}

impl Choice {
    pub fn in_folder(folder: &Path) -> Self {
        Self { folder: folder.to_owned() }
    }

    pub fn offers(&self) -> Offers {
        match std::fs::read_to_string(self.folder.join(CHOICE_FILE)) {
            Ok(text) if text.trim() == "candidates" => Offers::Candidates,
            _ => Offers::Released,
        }
    }

    pub fn choose(&self, offers: Offers) -> Result<(), String> {
        let word = match offers {
            Offers::Released => "released\n",
            Offers::Candidates => "candidates\n",
        };
        written(&self.folder.join(CHOICE_FILE), word)
    }

    fn released(&self) -> Vec<String> {
        std::fs::read_to_string(self.folder.join(RELEASED_FILE)).unwrap_or_default().lines().map(str::to_owned).collect()
    }

    /// The released build is the same file as the candidate it was, so only the released feed can say which one this is.
    pub fn heard_released(&self, build: &str, running: &str) {
        self.remember_released(build);
        if let Err(message) = written(&self.folder.join(CHECKED_FILE), running) {
            eprintln!("[tend] {message}");
        }
    }

    fn remember_released(&self, build: &str) {
        let mut known = self.released();
        if known.iter().any(|one| one == build) {
            return;
        }
        known.push(build.to_owned());
        let from = known.len().saturating_sub(REMEMBERED);
        if let Err(message) = written(&self.folder.join(RELEASED_FILE), &format!("{}\n", known[from..].join("\n"))) {
            eprintln!("[tend] {message}");
        }
    }

    pub fn refreshing(&self, from: &str, at: SystemTime) {
        let seconds = at.duration_since(SystemTime::UNIX_EPOCH).map_or(0, |since| since.as_secs());
        if let Err(message) = written(&self.folder.join(REFRESHED_FILE), &format!("{from} {seconds}")) {
            eprintln!("[tend] {message}");
        }
    }

    pub fn refreshed(&self, running: &str, now: SystemTime) -> Option<String> {
        let path = self.folder.join(REFRESHED_FILE);
        let text = std::fs::read_to_string(&path).ok()?;
        if let Err(error) = std::fs::remove_file(&path) {
            eprintln!("[tend] {} could not be removed: {error}", path.display());
        }
        let (from, seconds) = text.trim().split_once(' ')?;
        let at = SystemTime::UNIX_EPOCH + Duration::from_secs(seconds.parse().ok()?);
        let recent = now.duration_since(at).is_ok_and(|since| since <= REFRESH_MARK);
        (recent && from != running && crate::update_stager::is_build_identity(from)).then(|| from.to_owned())
    }

    pub fn standing(&self, build: &str) -> Standing {
        let known = self.released();
        if known.iter().any(|one| one == build) || crate::updater::commits_in(build).is_none() {
            return Standing::Released;
        }
        let version = |build: &str| build.split('+').next().map(str::to_owned);
        if known.iter().any(|one| version(one) == version(build)) {
            return Standing::Candidate;
        }
        // A release made after the last check may be this very build, so only a check by this build tells.
        let checked = std::fs::read_to_string(self.folder.join(CHECKED_FILE)).is_ok_and(|by| by == build);
        let ahead = known.iter().all(|one| build_order(build, one).is_some_and(std::cmp::Ordering::is_gt));
        if checked && ahead { Standing::Candidate } else { Standing::Unknown }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used, reason = "a test stops at the line whose setup failed")]
mod tests {
    use super::*;

    const RUNNING: &str = "0.0.26+872.ab12cd34.0123456789ab";

    fn choice() -> (tempfile::TempDir, Choice) {
        let folder = tempfile::tempdir().unwrap();
        let choice = Choice::in_folder(folder.path());
        (folder, choice)
    }

    #[test]
    fn a_missing_empty_or_broken_choice_means_released_versions() {
        let (folder, choice) = choice();
        assert_eq!(choice.offers(), Offers::Released);
        for broken in [&b""[..], b"candidate", b"{\"offers\":\"candidates\"}", b"\xff\xfe"] {
            std::fs::write(folder.path().join(CHOICE_FILE), broken).unwrap();
            assert_eq!(choice.offers(), Offers::Released);
        }
        std::fs::remove_file(folder.path().join(CHOICE_FILE)).unwrap();
        std::fs::create_dir(folder.path().join(CHOICE_FILE)).unwrap();
        assert_eq!(choice.offers(), Offers::Released);
    }

    #[test]
    fn a_choice_is_kept_until_it_is_changed() {
        let (_folder, choice) = choice();
        choice.choose(Offers::Candidates).unwrap();
        assert_eq!(choice.offers(), Offers::Candidates);
        choice.choose(Offers::Released).unwrap();
        assert_eq!(choice.offers(), Offers::Released);
    }

    #[test]
    fn a_candidate_becomes_the_release_once_the_released_feed_names_it() {
        let (_folder, choice) = choice();
        choice.choose(Offers::Candidates).unwrap();
        choice.heard_released("0.0.25+31efaa674eee", RUNNING);
        assert_eq!(choice.standing(RUNNING), Standing::Candidate);
        choice.heard_released(RUNNING, RUNNING);
        assert_eq!(choice.standing(RUNNING), Standing::Released);
        choice.heard_released("0.0.27+901.cccccccc.0123456789ab", RUNNING);
        assert_eq!(choice.standing(RUNNING), Standing::Released);
    }

    #[test]
    fn switching_back_does_not_turn_a_candidate_into_a_release() {
        let (_folder, choice) = choice();
        choice.heard_released("0.0.25+31efaa674eee", RUNNING);
        assert_eq!(choice.offers(), Offers::Released);
        assert_eq!(choice.standing(RUNNING), Standing::Candidate);
    }

    #[test]
    fn a_candidate_stays_one_when_another_build_of_its_number_is_released() {
        let (_folder, choice) = choice();
        choice.heard_released("0.0.26+880.bbbbbbbb.0123456789ab", RUNNING);
        assert_eq!(choice.standing(RUNNING), Standing::Candidate);
    }

    #[test]
    fn a_build_no_check_was_made_from_is_not_called_a_candidate() {
        let (_folder, choice) = choice();
        choice.choose(Offers::Candidates).unwrap();
        assert_eq!(choice.standing(RUNNING), Standing::Unknown);
        choice.heard_released("0.0.25+31efaa674eee", RUNNING);
        assert_eq!(choice.standing("0.0.27+901.cccccccc.0123456789ab"), Standing::Unknown);
    }

    #[test]
    fn a_window_opened_by_a_refresh_names_the_build_it_replaced_once_and_only_soon_after() {
        let (folder, choice) = choice();
        let at = SystemTime::UNIX_EPOCH + Duration::from_secs(1_800_000_000);
        let (old, new) = ("0.0.26+872.ab12cd34.0123456789ab", "0.0.26+880.bbbbbbbb.0123456789ab");
        assert_eq!(choice.refreshed(new, at), None);
        choice.refreshing(old, at);
        assert_eq!(choice.refreshed(new, at + Duration::from_secs(20)), Some(old.to_owned()));
        assert_eq!(choice.refreshed(new, at + Duration::from_secs(21)), None, "a second opening is an ordinary one");
        choice.refreshing(old, at);
        assert_eq!(choice.refreshed(new, at + REFRESH_MARK + Duration::from_secs(1)), None, "a refresh that never reopened is forgotten");
        choice.refreshing(new, at);
        assert_eq!(choice.refreshed(new, at), None, "a refresh that reopened the same build moved nowhere");
        std::fs::write(folder.path().join(REFRESHED_FILE), "broken").unwrap();
        assert_eq!(choice.refreshed(new, at), None);
        assert!(!folder.path().join(REFRESHED_FILE).exists());
    }

    #[test]
    fn before_any_check_nobody_can_say_which_it_is() {
        let (_folder, choice) = choice();
        for offers in [Offers::Released, Offers::Candidates] {
            choice.choose(offers).unwrap();
            assert_eq!(choice.standing(RUNNING), Standing::Unknown);
            assert_eq!(choice.standing("0.0.26+0123456789ab"), Standing::Released);
        }
    }
}
