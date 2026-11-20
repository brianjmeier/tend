use crate::updater::{Asked, Backend, Build, Checked, Download, NextCheck, Phase, Snapshot, StageFailure, StagedBuild, is_newer_build};
use std::path::PathBuf;
use std::sync::Arc;

fn release_name(version: &str) -> &str {
    version.split_once('-').map_or(version, |(_, prerelease)| prerelease)
}

pub(crate) struct Candidate<A> {
    pub(crate) version: String,
    pub(crate) notes: Option<String>,
    pub(crate) build: Build,
    pub(crate) artifact: Arc<A>,
    pub(crate) token: String,
    pub(crate) prepared: Prepared,
}

pub(crate) enum Prepared {
    Fetching,
    Fetched(Download),
    Refused(Download, String),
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
        matches!(self, Prepared::Refused(..) | Prepared::Staged(..))
    }
}

impl<A> Candidate<A> {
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
    Stage(Build, Download),
}

pub(crate) struct State<B: Backend> {
    pub(crate) view: Snapshot,
    pub(crate) generation: u64,
    pub(crate) asked: Asked,
    pub(crate) candidate: Option<Candidate<B::Artifact>>,
    pub(crate) fallback: Option<Candidate<B::Artifact>>,
    pub(crate) closed: bool,
    pub(crate) install_entered: bool,
    pub(crate) installed_permit: Option<B::InstallPermit>,
    pub(crate) next_check: NextCheck,
}

impl<B: Backend> State<B> {
    pub(crate) fn advance(&mut self) -> Result<(), String> {
        if self.view.revision >= 9_007_199_254_740_991 {
            self.closed = true;
            return Err("The update status counter is exhausted. Restart Tend Gardens.".into());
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
            self.view.token = None;
            self.view.downloaded = None;
            self.view.total = None;
            self.view.notes = None;
            return;
        };
        self.view.version = Some(candidate.version.clone());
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
    pub(crate) fn rest(&mut self) {
        self.view.waiting = None;
        if !self.candidate.as_ref().is_some_and(|candidate| candidate.prepared.settled()) {
            self.candidate = self.fallback.take();
        }
        self.fallback = None;
        self.view.phase = match self.candidate.as_ref().map(|candidate| &candidate.prepared) {
            Some(Prepared::Staged(..)) => Phase::Staged,
            Some(Prepared::Refused(_, sentence)) => {
                self.view.message = Some(sentence.clone());
                Phase::Ready
            }
            _ => Phase::Idle,
        };
        self.describe();
    }
    fn fail(&mut self, message: String) {
        if self.asked == Asked::Person {
            self.view.phase = Phase::Failed;
            self.view.message = Some(message);
        }
    }
    fn discard(&mut self, message: String) {
        self.forget();
        self.view.phase = Phase::Idle;
        self.fail(message);
    }
    pub(crate) fn after_check(&mut self, result: Result<Option<Checked<B::Artifact>>, String>, generation: u64) -> Next<B::Artifact> {
        let checked = match result {
            Err(message) => {
                self.rest();
                if self.candidate.is_none() {
                    self.fail(message);
                }
                return Next::Rest;
            }
            Ok(None) => {
                self.rest();
                if self.candidate.is_none() && self.asked == Asked::Person {
                    self.view.message = Some("No newer version is available.".into());
                }
                return Next::Rest;
            }
            Ok(Some(checked)) => checked,
        };
        if let Some(candidate) = &self.candidate {
            if !is_newer_build(&candidate.build.id, &checked.build.id) {
                if let (true, Prepared::Refused(download, _)) = (candidate.build.id == checked.build.id, &candidate.prepared) {
                    self.view.phase = Phase::Staging;
                    return Next::Stage(candidate.build.clone(), download.clone());
                }
                self.rest();
                return Next::Rest;
            }
        }
        let artifact = Arc::new(checked.artifact);
        self.fallback = self.candidate.take();
        self.candidate = Some(Candidate {
            version: checked.version,
            notes: checked.notes,
            build: checked.build.clone(),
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
                self.fallback = None;
                self.view.phase = Phase::Staging;
                self.describe();
                Some(download)
            }
            (Ok(_), None) => {
                self.rest();
                None
            }
            (Err(_), _) if self.fallback.is_some() => {
                self.rest();
                None
            }
            (Err(message), _) => {
                self.discard(message);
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
        let sentence = |message: String| format!("Could not prepare {}: {message}", release_name(&candidate.version));
        let retried = |sentence: String| match (self.next_check)() {
            Some(at) => format!("{sentence} Trying again at {at}."),
            None => sentence,
        };
        candidate.prepared = match result {
            Ok(_) => {
                self.view.message = None;
                Prepared::Staged(download)
            }
            Err(StageFailure::Refused(message)) => Prepared::Refused(download, retried(sentence(message))),
            Err(StageFailure::Discarded(message)) => {
                let message = sentence(message);
                self.discard(message);
                return;
            }
        };
        self.rest();
    }
}
