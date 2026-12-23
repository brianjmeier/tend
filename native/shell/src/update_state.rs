use crate::update_choice::Standing;
use crate::updater::{Asked, Backend, Build, Checked, Download, NextCheck, Phase, Snapshot, StageFailure, StagedBuild, commit_in, is_newer_build};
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
    Offered,
    Fetching,
    Fetched(Download),
    Refused(Download, String),
    Staged(Download),
}

impl Prepared {
    fn download(&self) -> Option<&Download> {
        match self {
            Prepared::Offered | Prepared::Fetching => None,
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
    pub(crate) fn rest(&mut self) {
        self.view.waiting = None;
        if !self.candidate.as_ref().is_some_and(|candidate| candidate.prepared.settled()) {
            self.candidate = self.fallback.take();
        }
        if !matches!(self.candidate.as_ref().map(|c| &c.prepared), Some(Prepared::Offered)) {
            self.fallback = None;
        }
        self.view.phase = match self.candidate.as_ref().map(|candidate| &candidate.prepared) {
            Some(Prepared::Offered) => {
                self.view.downloaded = None;
                self.view.total = None;
                Phase::Available
            }
            Some(Prepared::Fetched(_)) => Phase::Downloaded,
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
    pub(crate) fn after_check(&mut self, result: Result<Option<Checked<B::Artifact>>, String>, generation: u64, interactive: bool) -> Next<B::Artifact> {
        let checked = match result {
            Err(message) => {
                self.rest();
                if self.candidate.is_none() {
                    self.fail(message);
                }
                return Next::Rest;
            }
            Ok(None) => {
                if matches!(self.candidate.as_ref().map(|c| &c.prepared), Some(Prepared::Offered)) {
                    self.candidate = self.fallback.take();
                }
                self.rest();
                if self.candidate.is_none() && self.asked == Asked::Person {
                    self.view.message = Some("No newer version is available.".into());
                }
                return Next::Rest;
            }
            Ok(Some(checked)) => checked,
        };
        if let Some(candidate) = &mut self.candidate
            && !is_newer_build(&candidate.build.id, &checked.build.id)
        {
            if candidate.build.id == checked.build.id {
                candidate.standing = checked.standing;
                candidate.page = checked.page;
                match &candidate.prepared {
                    Prepared::Offered if !interactive => {
                        self.view.phase = Phase::Downloading;
                        self.view.downloaded = Some(0);
                        self.view.total = None;
                        return Next::Download(candidate.artifact.clone(), candidate.build.clone());
                    }
                    Prepared::Refused(download, _) | Prepared::Fetched(download)
                        if !interactive || matches!(candidate.prepared, Prepared::Refused(..)) => {
                        self.view.phase = Phase::Staging;
                        return Next::Stage(candidate.build.clone(), download.clone());
                    }
                    _ => {}
                }
            }
            self.rest();
            return Next::Rest;
        }
        let artifact = Arc::new(checked.artifact);
        if !matches!(self.candidate.as_ref().map(|c| &c.prepared), Some(Prepared::Offered)) {
            self.fallback = self.candidate.take();
        }
        self.candidate = Some(Candidate {
            version: checked.version,
            notes: checked.notes,
            build: checked.build.clone(),
            standing: checked.standing,
            page: checked.page,
            artifact: artifact.clone(),
            token: format!("update-{generation}"),
            prepared: if interactive { Prepared::Offered } else { Prepared::Fetching },
        });
        self.describe();
        if interactive {
            self.view.phase = Phase::Available;
            self.view.downloaded = None;
            self.view.total = None;
            return Next::Rest;
        }
        self.view.phase = Phase::Downloading;
        self.view.downloaded = Some(0);
        self.view.total = None;
        Next::Download(artifact, checked.build)
    }
    pub(crate) fn after_download(&mut self, result: Result<Download, String>, interactive: bool) -> Option<Download> {
        match (result, self.candidate.as_mut()) {
            (Ok(download), Some(candidate)) => {
                candidate.prepared = Prepared::Fetched(download.clone());
                self.fallback = None;
                self.view.phase = if interactive { Phase::Downloaded } else { Phase::Staging };
                self.describe();
                (!interactive).then_some(download)
            }
            (Ok(_), None) => {
                self.rest();
                None
            }
            (Err(message), _) if self.fallback.is_some() => {
                let failed = self.candidate.as_ref().map(Candidate::called);
                self.candidate = self.fallback.take();
                self.rest();
                let kept = self.candidate.as_ref().map(Candidate::called);
                if let (Asked::Person, Some(from), Some(to)) = (self.asked, failed, kept) {
                    let reason = self.view.message.as_deref().unwrap_or_default();
                    self.view.message = Some(format!(
                        "Could not download {}. {message} Kept {}.{}",
                        from, to,
                        if reason.is_empty() { String::new() } else { format!(" {reason}") }
                    ));
                }
                None
            }
            (Err(message), _) => {
                let version = self.view.version.take();
                self.discard(message);
                if self.asked == Asked::Person {
                    self.view.version = version;
                }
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
        let name = candidate.called();
        let sentence = |message: String| format!("Could not prepare {name}: {message}");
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
