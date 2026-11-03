use crate::Subject;

/// The boards opened one from another, Home first; the last is the board open now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BoardPath(Vec<Subject>);

impl BoardPath {
    pub fn home() -> BoardPath {
        BoardPath(vec![Subject::Home])
    }

    /// Opens `subject` over the open board; a board already on the path is risen to, so the path
    /// never holds a board twice.
    pub fn open(&mut self, subject: Subject) {
        match self.0.iter().position(|open| *open == subject) {
            Some(at) => self.0.truncate(at + 1),
            None => self.0.push(subject),
        }
    }

    /// Back to the board the open one was opened from; Home stays open.
    pub fn rise(&mut self) {
        if self.0.len() > 1 {
            self.0.pop();
        }
    }

    /// Leaves the open board for good, for `to`: what was open stays on no path.
    pub fn leave_for(&mut self, to: Subject) {
        self.rise();
        self.open(to);
    }

    /// The board open now.
    pub fn open_board(&self) -> Subject {
        self.0.last().cloned().unwrap_or(Subject::Home)
    }

    pub fn subjects(&self) -> &[Subject] {
        &self.0
    }
}
