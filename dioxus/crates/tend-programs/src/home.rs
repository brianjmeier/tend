//! Account homes: a folder Tend owns for each credential a program runs on by home, which the
//! program takes as its own (Claude Code's `CLAUDE_CONFIG_DIR`, Codex's `CODEX_HOME`, Pi's
//! `PI_CODING_AGENT_DIR`). It keeps the account's own sign-in and links the rest from the program's
//! primary home, so every account runs on the person's setup and resumes the same conversations.

use std::path::{Path, PathBuf};

use tend_world::World;

use crate::{Credential, LaunchRefusal};

/// What an account home links from the program's primary home: every entry but the named ones, or
/// only the named ones. A name ending in `*` names every entry it begins.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Shared {
    AllExcept(&'static [&'static str]),
    Only(&'static [&'static str]),
}

impl Shared {
    fn takes(self, entry: &str) -> bool {
        let named = |names: &[&str]| names.iter().any(|name| name.strip_suffix('*').map_or(entry == *name, |start| entry.starts_with(start)));
        match self {
            Shared::AllExcept(names) => !named(names),
            Shared::Only(names) => named(names),
        }
    }
}

/// How a program takes a home: the variable naming it, where its primary home sits in the
/// person's home folder when that variable is unset, what an account home shares with it, and how
/// one is signed in (none when Tend cannot drive the program's own login).
#[derive(Debug, Clone, Copy)]
pub struct HomeKind {
    pub variable: &'static str,
    pub under: &'static str,
    pub shared: Shared,
    pub sign_in: Option<SignIn>,
}

/// The program's own login and status, run in an account home: `login` prints an address to open
/// and, unless `device`, reads back the code the page shows; `status` prints `signed_out` (spaces
/// aside) for a home that is not signed in.
#[derive(Debug, Clone, Copy)]
pub struct SignIn {
    pub login: &'static [&'static str],
    pub device: bool,
    pub status: &'static [&'static str],
    pub signed_out: &'static str,
}

impl SignIn {
    /// Whether `status` printed that the home is signed out.
    pub fn says_signed_out(&self, printed: &str) -> bool {
        let squeezed = |text: &str| text.split_whitespace().collect::<String>();
        squeezed(printed).contains(&squeezed(self.signed_out))
    }
}

/// An account home made ready for a launch, and the program's primary home it links to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Home {
    pub variable: &'static str,
    pub path: PathBuf,
    pub primary: PathBuf,
    /// Whether the primary home is the one the variable names, not the one in the person's home.
    pub named: bool,
}

impl Home {
    /// The variable that runs the program in this home.
    pub fn env(&self) -> (String, String) {
        (self.variable.to_owned(), self.path.display().to_string())
    }
}

/// The account home `credential` names, `homes/<name>`, made and linked to the program's primary
/// home: each entry `kind` shares that the home does not already hold is linked, so what the
/// account keeps of its own stays its own. Nothing for a credential that names no home.
///
/// # Errors
/// `Missing` when the environment names no primary home or the home cannot be made.
pub async fn prepare(kind: &HomeKind, credential: &Credential, homes: &Path, w: &World) -> Result<Option<Home>, LaunchRefusal> {
    let Credential::Home(name) = credential else { return Ok(None) };
    let path = homes.join(name.as_str());
    let named = w.env.var(kind.variable).map(PathBuf::from).filter(|named| named.is_absolute());
    let is_named = named.is_some();
    let primary = named.or_else(|| w.env.var("HOME").map(|home| Path::new(&home).join(kind.under))).ok_or_else(|| {
        LaunchRefusal::Missing(format!("the primary home is not set: the environment carries neither an absolute {} nor HOME", kind.variable))
    })?;
    let failed = |error: std::io::Error| LaunchRefusal::Missing(format!("the account home {} could not be made: {error}", path.display()));
    w.files.create_dir_all(&path).await.map_err(failed)?;
    let held = w.files.list(&path).await.map_err(failed)?;
    let entries = w.files.list(&primary).await.unwrap_or_default();
    let shared =
        entries.iter().filter_map(|entry| Some((entry, entry.file_name()?))).filter(|(_, name)| name.to_str().is_some_and(|name| kind.shared.takes(name)));
    for (entry, name) in shared.filter(|(_, name)| !held.contains(&path.join(name))) {
        w.files.symlink(entry, &path.join(name)).await.map_err(failed)?;
    }
    Ok(Some(Home { variable: kind.variable, path, primary, named: is_named }))
}
