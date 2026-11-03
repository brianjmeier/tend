use crate::Subject;

/// How many steps back a path remembers.
const HISTORY: usize = 50;

/// The boards opened one from another, Home first; the last is the board open now. It remembers the
/// paths it has been on, so a walk back and forward retraces them.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BoardPath {
    subjects: Vec<Subject>,
    behind: Vec<Vec<Subject>>,
    ahead: Vec<Vec<Subject>>,
}

impl BoardPath {
    pub fn home() -> BoardPath {
        BoardPath { subjects: vec![Subject::Home], behind: Vec::new(), ahead: Vec::new() }
    }

    /// The path with this history, starting at Home and holding no board twice whatever it is given.
    pub fn restored(subjects: Vec<Subject>, behind: Vec<Vec<Subject>>, ahead: Vec<Vec<Subject>>) -> BoardPath {
        let clean = |subjects: Vec<Subject>| subjects.into_iter().fold(vec![Subject::Home], opened);
        BoardPath { subjects: clean(subjects), behind: behind.into_iter().map(clean).collect(), ahead: ahead.into_iter().map(clean).collect() }
    }

    /// The same boards with nowhere to walk back or forward to.
    #[must_use]
    pub fn without_history(self) -> BoardPath {
        BoardPath { subjects: self.subjects, behind: Vec::new(), ahead: Vec::new() }
    }

    /// Opens `subject` over the open board; a board already on the path is risen to, so the path
    /// never holds a board twice.
    pub fn open(&mut self, subject: Subject) {
        self.step_to(opened(self.subjects.clone(), subject));
    }

    /// Back to the board the open one was opened from; Home stays open.
    pub fn rise(&mut self) {
        self.step_to(risen(self.subjects.clone()));
    }

    /// Leaves the open board for good, for `to`: what was open stays on no path, and no step of the
    /// history comes back to it.
    pub fn leave_for(&mut self, to: Subject) {
        let left = self.open_board();
        self.subjects = opened(risen(std::mem::take(&mut self.subjects)), to);
        self.ahead.clear();
        self.behind.retain(|step| !step.contains(&left));
    }

    /// The board a step back lands on: the nearest behind the open one that `stands`.
    pub fn back_to(&self, stands: impl Fn(&Subject) -> bool) -> Option<&Subject> {
        nearest(&self.behind, &self.subjects, stands)
    }

    /// The board a step forward lands on.
    pub fn forward_to(&self, stands: impl Fn(&Subject) -> bool) -> Option<&Subject> {
        nearest(&self.ahead, &self.subjects, stands)
    }

    /// Steps back to `back_to`'s board; stays put when there is none.
    pub fn go_back(&mut self, stands: impl Fn(&Subject) -> bool) {
        walk(&mut self.subjects, &mut self.behind, &mut self.ahead, stands);
    }

    /// Steps forward to `forward_to`'s board; stays put when there is none.
    pub fn go_forward(&mut self, stands: impl Fn(&Subject) -> bool) {
        walk(&mut self.subjects, &mut self.ahead, &mut self.behind, stands);
    }

    /// The board open now.
    pub fn open_board(&self) -> Subject {
        self.subjects.last().cloned().unwrap_or(Subject::Home)
    }

    pub fn subjects(&self) -> &[Subject] {
        &self.subjects
    }

    /// The paths a walk back retraces, the nearest last.
    pub fn behind(&self) -> &[Vec<Subject>] {
        &self.behind
    }

    /// The paths a walk forward retraces, the nearest last.
    pub fn ahead(&self) -> &[Vec<Subject>] {
        &self.ahead
    }

    fn step_to(&mut self, subjects: Vec<Subject>) {
        if subjects != self.subjects {
            self.behind.push(std::mem::replace(&mut self.subjects, subjects));
            if self.behind.len() > HISTORY {
                self.behind.remove(0);
            }
            self.ahead.clear();
        }
    }
}

fn opened(mut subjects: Vec<Subject>, subject: Subject) -> Vec<Subject> {
    match subjects.iter().position(|open| *open == subject) {
        Some(at) => subjects.truncate(at + 1),
        None => subjects.push(subject),
    }
    subjects
}

fn risen(mut subjects: Vec<Subject>) -> Vec<Subject> {
    if subjects.len() > 1 {
        subjects.pop();
    }
    subjects
}

fn lands(step: &[Subject], from: &[Subject], stands: impl Fn(&Subject) -> bool) -> bool {
    step != from && step.last().is_some_and(stands)
}

fn nearest<'a>(steps: &'a [Vec<Subject>], from: &[Subject], stands: impl Fn(&Subject) -> bool) -> Option<&'a Subject> {
    steps.iter().rev().find(|step| lands(step, from, &stands)).and_then(|step| step.last())
}

/// Moves `open` to the nearest of `from` that stands and what it was onto `to`, dropping those passed
/// over. With none standing, nothing changes.
fn walk(open: &mut Vec<Subject>, from: &mut Vec<Vec<Subject>>, to: &mut Vec<Vec<Subject>>, stands: impl Fn(&Subject) -> bool) {
    if let Some(at) = from.iter().rposition(|step| lands(step, open, &stands)) {
        let step = from.split_off(at).swap_remove(0);
        to.push(std::mem::replace(open, step));
    }
}
