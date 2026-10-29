use crate::Subject;

/// The boards opened one from another, Home first; the last is the board open now.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BoardPath(Vec<Subject>);

impl BoardPath {
    pub fn home() -> BoardPath {
        BoardPath(vec![Subject::Home])
    }

    pub fn open(&mut self, subject: Subject) {
        self.0.push(subject);
    }

    /// Back to the board the open one was opened from; Home stays open.
    pub fn rise(&mut self) {
        if self.0.len() > 1 {
            self.0.pop();
        }
    }

    pub fn subjects(&self) -> &[Subject] {
        &self.0
    }
}
