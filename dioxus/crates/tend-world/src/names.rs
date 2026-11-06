//! The names more than one port shares: a machine, a branch, a full ref, a commit, a push and a
//! checkout. The SDK's `Cx::push` and the repository port both take a `Push`, both answer a
//! `Checkout`, and the roster and the machine link both name a `MachineId`, so they live here,
//! where both sides already depend.

use std::fmt;

/// A name refused by its grammar.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NameError {
    pub kind: &'static str,
    pub text: String,
}

impl fmt::Display for NameError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{:?} is not a {}", self.text, self.kind)
    }
}

impl std::error::Error for NameError {}

macro_rules! names {
    ($($(#[$doc:meta])* $name:ident: $kind:literal, $passes:path;)*) => {$(
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
        pub struct $name(String);

        impl $name {
            pub fn parse(text: &str) -> Result<$name, NameError> {
                if $passes(text) { Ok($name(text.to_owned())) } else { Err(NameError { kind: $kind, text: text.to_owned() }) }
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl fmt::Display for $name {
            fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str(&self.0)
            }
        }
    )*};
}

names! {
    /// A machine as its link knows it: letters, digits, `-` and `.`, starting and ending with a
    /// letter or digit, at most 64 long (`devbox`, `mac-mini.local`).
    MachineId: "machine name", is_machine;
    /// A branch as `git check-ref-format --branch` takes it.
    Branch: "branch name", is_branch;
    /// A full ref under `refs/` (`refs/heads/main`, `refs/tend/archive/…`).
    RefName: "full ref name", is_ref;
    /// A commit: 40 lowercase hex digits, or 64 in a SHA-256 repository.
    CommitId: "commit id", is_commit;
}

impl MachineId {
    /// The machine a daemon runs on when nothing names another.
    pub fn local() -> MachineId {
        MachineId("local".to_owned())
    }
}

fn is_machine(text: &str) -> bool {
    let ends_well = |c: Option<char>| c.is_some_and(|c| c.is_ascii_alphanumeric());
    text.len() <= 64
        && ends_well(text.chars().next())
        && ends_well(text.chars().last())
        && text.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.')
}

fn is_ref_path(path: &str) -> bool {
    let forbidden = |c: char| c.is_ascii_control() || " ~^:?*[\\".contains(c);
    let component_passes = |part: &str| !part.is_empty() && !part.starts_with('.') && !part.ends_with(".lock");
    !path.contains("..") && !path.contains("@{") && path != "@" && !path.ends_with('.') && !path.chars().any(forbidden) && path.split('/').all(component_passes)
}

fn is_branch(text: &str) -> bool {
    !text.starts_with('-') && text != "HEAD" && is_ref_path(text)
}

fn is_ref(text: &str) -> bool {
    text.strip_prefix("refs/").is_some_and(is_ref_path)
}

fn is_commit(text: &str) -> bool {
    matches!(text.len(), 40 | 64) && text.chars().all(|c| c.is_ascii_digit() || ('a'..='f').contains(&c))
}

impl Branch {
    /// The branch's full ref, `refs/heads/<branch>`.
    pub fn refname(&self) -> RefName {
        RefName(format!("refs/heads/{}", self.0))
    }
}

/// What a push sends: the pusher's worktree head to `to`. With a `lease`, the remote ref must
/// still be at that commit (a force-with-lease); without one, only a fast-forward is sent.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Push {
    pub to: RefName,
    pub lease: Option<CommitId>,
}

/// What a worktree holds outside its remote, read from what its clone last fetched, never reaching
/// the remote.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Checkout {
    /// The remote's address, as the clone records it.
    pub remote: String,
    pub branch: Branch,
    /// Whether it holds changes no commit holds, new files included.
    pub changed: bool,
    /// How many of its commits no ref of the remote held.
    pub unpushed: usize,
    /// How many of its commits the remote's default branch lacked.
    pub ahead: usize,
}
