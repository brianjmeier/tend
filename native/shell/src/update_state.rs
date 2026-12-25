use crate::update_choice::Standing;
use crate::update_port::needs_port;
use crate::updater::{Asked, Backend, Build, Checked, Download, NextCheck, Phase, Port, Snapshot, StageFailure, StagedBuild, commit_in, is_newer_build};
use std::path::PathBuf;
use std::sync::Arc;

fn release_name(version: &str) -> &str {
    version.split_once('-').map_or(version, |(_, prerelease)| prerelease)
}

fn called(version: &str, build: &Build, standing: Standing) -> String {
    match (standing, commit_in(&build.id)) {
        (Standing::Candidate, Some(commit)) => format!("candidate {commit}"),
        _ => release_name(version).to_owned(),
    }
}

pub(crate) struct Candidate<A> {
    pub(crate) version: String,
    pub(crate) notes: Option<String>,
    pub(crate) build: Build,
    pub(crate) standing: Standing,
    pub(crate) page: Option<String>,
    pub(crate) artifact: Arc<A>,
    pub(crate) token: String,
    pub(crate) prepared: Prepared,
}

pub(crate) enum Prepared {
    Fetching,
    Fetched(Download),
    Refused(Download, Refusal),
    Staged(Download),
}

impl Prepared {
    fn download(&self) -> Option<&Download> {
        match self {
            Prepared::Fetching => None,
            Prepared::Fetched(download) | Prepared::Refused(download, _) | Prepared::Staged(download) => Some(download),
        }
    }
    fn settled(&self) -> bool {
        !matches!(self, Prepared::Fetching)
    }
}

impl<A> Candidate<A> {
    fn called(&self) -> String {
        called(&self.version, &self.build, self.standing)
    }
    fn staged(&self) -> Option<StagedBuild> {
        matches!(self.prepared, Prepared::Staged(..)).then(|| StagedBuild {
            build_id: self.build.id.clone(),
            untested: self.build.untested,
        })
    }
}

pub(crate) enum Next<A> {
    Rest,
    Download(Arc<A>, Build),
    Stage(Build, Download, Port),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Until {
    Later,
    Retry { ports: bool },
}

#[derive(Clone, Debug)]
pub(crate) struct Refusal {
    said: String,
    until: Until,
}

pub(crate) struct Tries {
    build: String,
    name: String,
    failures: u32,
    skipped: u32,
    until: Until,
    said: Option<String>,
    version: Option<String>,
    kept: Option<String>,
}

pub(crate) const MOST_CHECKS_BETWEEN_TRIES: u32 = 72;

fn checks_between(failures: u32) -> u32 {
    1u32.checked_shl(failures.saturating_sub(1)).unwrap_or(u32::MAX).min(MOST_CHECKS_BETWEEN_TRIES)
}

pub(crate) struct State<B: Backend> {
    pub(crate) view: Snapshot,
    pub(crate) generation: u64,
    pub(crate) asked: Asked,
    pub(crate) candidate: Option<Candidate<B::Artifact>>,
    pub(crate) fallback: Option<Candidate<B::Artifact>>,
    pub(crate) tries: Option<Tries>,
    pub(crate) closed: bool,
    pub(crate) install_entered: bool,
    pub(crate) installed_permit: Option<B::InstallPermit>,
    pub(crate) next_check: NextCheck,
}

impl<B: Backend> State<B> {
    pub(crate) fn advance(&mut self) -> Result<(), String> {
        if self.view.revision >= 9_007_199_254_740_991 {
            self.closed = true;
            return Err("The update status counter is exhausted. Restart Tend.".into());
        }
        self.view.revision += 1;
        Ok(())
    }
    pub(crate) fn describe(&mut self) {
        self.view.staged = self
            .candidate
            .as_ref()
            .and_then(Candidate::staged)
            .or_else(|| self.fallback.as_ref().and_then(Candidate::staged));
        let Some(candidate) = &self.candidate else {
            self.view.version = None;
            self.view.offered = None;
            self.view.page = None;
            self.view.token = None;
            self.view.downloaded = None;
            self.view.total = None;
            self.view.notes = None;
            return;
        };
        self.view.version = Some(candidate.version.clone());
        self.view.offered = Some(candidate.standing);
        self.view.page = candidate.page.clone();
        self.view.token = Some(candidate.token.clone());
        self.view.notes = candidate.notes.clone();
        if let Some(download) = candidate.prepared.download() {
            self.view.downloaded = Some(download.bytes);
            self.view.total = Some(download.bytes);
        }
    }
    pub(crate) fn forget(&mut self) {
        self.candidate = None;
        self.fallback = None;
        self.describe();
    }
    fn tail(&self, tries: &Tries, kept: Option<&String>) -> String {
        match (tries.until, kept) {
            (Until::Later, _) => (self.next_check)(checks_between(tries.failures).saturating_sub(tries.skipped).max(1)).map_or_else(String::new, |at| format!("Trying again at {at}.")),
            (Until::Retry { .. }, Some(_)) => format!("Refresh first, and {} is prepared again after.", tries.name),
            (Until::Retry { ports: true }, None) => "Retry checks again, and can start an agent to port your folder to the new SDK.".into(),
            (Until::Retry { ports: false }, None) => "Retry tries again.".into(),
        }
    }
    fn shown(&self) -> Option<(String, Option<String>)> {
        let tries = self.tries.as_ref()?;
        let ready = self.candidate.as_ref().filter(|candidate| matches!(candidate.prepared, Prepared::Staged(..))).map(Candidate::called);
        let kept = tries.kept.as_ref().filter(|name| ready.as_ref() == Some(*name));
        let concerned = match &self.candidate {
            None => true,
            Some(candidate) => kept.is_some() || candidate.build.id == tries.build,
        };
        let said = tries.said.clone().filter(|_| concerned)?;
        let said = match kept {
            Some(name) => format!("{said} Kept {name}."),
            None => said,
        };
        let tail = self.tail(tries, kept);
        let words = if tail.is_empty() { said } else { format!("{said} {tail}") };
        Some((words, tries.version.clone()))
    }
    pub(crate) fn rest(&mut self) {
        self.view.waiting = None;
        if !self.candidate.as_ref().is_some_and(|candidate| candidate.prepared.settled()) {
            self.candidate = self.fallback.take();
        }
        self.fallback = None;
        let mut shown = self.shown();
        self.view.phase = match self.candidate.as_ref().map(|candidate| &candidate.prepared) {
            Some(Prepared::Staged(..)) => Phase::Staged,
            Some(Prepared::Refused(_, refusal)) => {
                shown = shown.or_else(|| Some((refusal.said.clone(), None)));
                Phase::Ready
            }
            _ if shown.is_some() => Phase::Failed,
            _ => Phase::Idle,
        };
        self.describe();
        if let Some((words, version)) = shown {
            self.view.message = Some(words);
            if self.candidate.is_none() {
                self.view.version = version;
            }
        }
    }
    fn record(&mut self, said: Option<String>, until: Until, kept: Option<String>) {
        let Some((build, name)) = self.candidate.as_ref().map(|candidate| (candidate.build.id.clone(), candidate.called())) else {
            return;
        };
        let failures = self.tries.as_ref().filter(|tries| tries.build == build).map_or(1, |tries| tries.failures.saturating_add(1));
        let version = self.view.version.clone();
        self.tries = Some(Tries { build, name, failures, skipped: 0, until, said, version, kept });
    }
    pub(crate) fn held_back(&mut self) {
        if self.candidate.as_ref().is_some_and(|candidate| !candidate.prepared.settled()) {
            self.record(None, Until::Retry { ports: false }, None);
        }
    }
    fn waits(&mut self, build: &str) -> bool {
        if self.asked == Asked::Person {
            return false;
        }
        let Some(tries) = self.tries.as_mut().filter(|tries| tries.build == build) else {
            return false;
        };
        match tries.until {
            Until::Retry { .. } => true,
            Until::Later => {
                tries.skipped = tries.skipped.saturating_add(1);
                tries.skipped < checks_between(tries.failures)
            }
        }
    }
    fn port(&self, build: &str, refused: Option<Until>) -> Port {
        let sdk = Until::Retry { ports: true };
        let refused_for_sdk = refused == Some(sdk) || self.tries.as_ref().is_some_and(|tries| tries.build == build && tries.until == sdk);
        if self.asked == Asked::Person && refused_for_sdk { Port::OnSdkRefusal } else { Port::Never }
    }
    fn set_back(&mut self, sentence: String, until: Until, refused: Option<Download>) {
        if self.candidate.is_none() {
            self.rest();
            return;
        }
        let ready = self.fallback.as_ref().filter(|fallback| matches!(fallback.prepared, Prepared::Staged(..))).map(Candidate::called);
        if let Some(kept) = ready {
            self.record(Some(sentence), until, Some(kept));
            self.candidate = self.fallback.take();
        } else {
            self.record(Some(sentence), until, None);
            let said = self.shown().map_or_else(String::new, |(words, _)| words);
            match (refused, self.candidate.as_mut()) {
                (Some(download), Some(candidate)) => candidate.prepared = Prepared::Refused(download, Refusal { said, until }),
                _ => self.forget(),
            }
        }
        self.rest();
    }
    pub(crate) fn after_check(&mut self, result: Result<Option<Checked<B::Artifact>>, String>, generation: u64) -> Next<B::Artifact> {
        let checked = match result {
            Err(message) => {
                self.rest();
                if self.candidate.is_none() && self.asked == Asked::Person {
                    self.view.phase = Phase::Failed;
                    self.view.message = Some(message);
                    self.view.version = None;
                }
                return Next::Rest;
            }
            Ok(None) => {
                self.tries = None;
                self.rest();
                if self.candidate.is_none() && self.asked == Asked::Person {
                    self.view.message = Some("No newer version is available.".into());
                }
                return Next::Rest;
            }
            Ok(Some(checked)) => checked,
        };
        if self.waits(&checked.build.id) {
            self.rest();
            return Next::Rest;
        }
        if let Some(candidate) = &mut self.candidate
            && !is_newer_build(&candidate.build.id, &checked.build.id)
        {
            if candidate.build.id != checked.build.id {
                self.rest();
                return Next::Rest;
            }
            candidate.standing = checked.standing;
            candidate.page = checked.page;
            let again = match &candidate.prepared {
                Prepared::Refused(download, refusal) => Some((candidate.build.clone(), download.clone(), Some(refusal.until))),
                Prepared::Fetched(download) => Some((candidate.build.clone(), download.clone(), None)),
                Prepared::Fetching | Prepared::Staged(..) => None,
            };
            let Some((build, download, refused)) = again else {
                self.rest();
                return Next::Rest;
            };
            if self.asked == Asked::Schedule && matches!(refused, Some(Until::Retry { .. })) {
                self.rest();
                return Next::Rest;
            }
            let port = self.port(&build.id, refused);
            self.view.phase = Phase::Staging;
            return Next::Stage(build, download, port);
        }
        let artifact = Arc::new(checked.artifact);
        self.fallback = self.candidate.take();
        self.candidate = Some(Candidate {
            version: checked.version,
            notes: checked.notes,
            build: checked.build.clone(),
            standing: checked.standing,
            page: checked.page,
            artifact: artifact.clone(),
            token: format!("update-{generation}"),
            prepared: Prepared::Fetching,
        });
        self.describe();
        self.view.phase = Phase::Downloading;
        self.view.downloaded = Some(0);
        self.view.total = None;
        Next::Download(artifact, checked.build)
    }
    pub(crate) fn after_download(&mut self, result: Result<Download, String>) -> Option<Download> {
        match (result, self.candidate.as_mut()) {
            (Ok(download), Some(candidate)) => {
                candidate.prepared = Prepared::Fetched(download.clone());
                self.view.phase = Phase::Staging;
                self.describe();
                Some(download)
            }
            (Ok(_), None) => {
                self.rest();
                None
            }
            (Err(message), _) => {
                let name = self.candidate.as_ref().map_or_else(|| "the update".to_owned(), Candidate::called);
                self.set_back(format!("Could not download {name}. {message}"), Until::Later, None);
                None
            }
        }
    }
    pub(crate) fn after_stage(&mut self, result: Result<PathBuf, StageFailure>) {
        let Some(candidate) = self.candidate.as_mut() else {
            self.rest();
            return;
        };
        let Some(download) = candidate.prepared.download().cloned() else {
            self.rest();
            return;
        };
        let sentence = format!("Could not prepare {}: ", candidate.called());
        match result {
            Ok(_) => {
                candidate.prepared = Prepared::Staged(download);
                self.tries = None;
                self.fallback = None;
                self.view.message = None;
                self.rest();
            }
            Err(StageFailure::Refused(message)) => self.set_back(sentence + &message, Until::Later, Some(download)),
            Err(StageFailure::DryRun(message)) => {
                let ports = needs_port(&message);
                self.set_back(sentence + &message, Until::Retry { ports }, Some(download));
            }
            Err(StageFailure::Discarded(message)) => self.set_back(sentence + &message, Until::Later, None),
        }
    }
}
