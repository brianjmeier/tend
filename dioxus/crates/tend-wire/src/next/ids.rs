//! Ids of the Gardens model. Each is a newtype built only by `parse`, or by `from_static` for one
//! spelled in the source, so an id Tend holds always passes the one grammar every id shares (KI-2):
//! 1 to 128 ASCII letters, digits, `.`, `_`, `:` or `-`, starting with a letter or digit. A
//! `ModelId` alone joins such ids by `/`, as Pi and OpenCode name a model (`anthropic/claude-sonnet`),
//! a `SkillName` alone takes no capital letter and no `:`, since a launch writes the skill under it
//! as one path segment, and a `SettingId` alone holds six characters more, so `fence.` and any scarf
//! id name one, as each scarf's fence is named (F9).

use std::fmt;

/// An id that does not pass its grammar, with the kind of id it was meant to be and the grammar in
/// words.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdError {
    pub kind: &'static str,
    pub text: String,
    pub grammar: &'static str,
}

impl fmt::Display for IdError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "not a {}: {:?} ({})", self.kind, self.text, self.grammar)
    }
}

impl std::error::Error for IdError {}

/// The most bytes an id holds.
const LONGEST: usize = 128;

/// Whether `text` passes the id grammar.
pub const fn passes(text: &str) -> bool {
    passes_parts(text, false, LONGEST)
}

/// Whether `text` is ids joined by `/`, 128 bytes at most in all: a model as its program names it.
const fn passes_joined(text: &str) -> bool {
    passes_parts(text, true, LONGEST)
}

/// Whether `text` passes the id grammar with room for `fence.` before the longest scarf id.
const fn passes_setting(text: &str) -> bool {
    passes_parts(text, false, LONGEST + "fence.".len())
}

const fn passes_parts(text: &str, joined: bool, longest: usize) -> bool {
    let bytes = text.as_bytes();
    let mut passing = !bytes.is_empty() && bytes.len() <= longest;
    let mut starts_part = true;
    let mut at = 0;
    while passing && at < bytes.len() {
        let byte = bytes[at];
        passing = byte.is_ascii_alphanumeric() || (!starts_part && (matches!(byte, b'.' | b'_' | b':' | b'-') || (joined && byte == b'/')));
        starts_part = byte == b'/';
        at += 1;
    }
    passing && !starts_part
}

/// Whether `text` is one lowercase path segment: never `.`, `..`, hidden or a path.
const fn passes_segment(text: &str) -> bool {
    let bytes = text.as_bytes();
    let mut passing = passes(text);
    let mut at = 0;
    while passing && at < bytes.len() {
        passing = !bytes[at].is_ascii_uppercase() && bytes[at] != b':';
        at += 1;
    }
    passing
}

/// Declares id newtypes that share the grammar. Other crates use it for their own ids
/// (`tend_wire::ids! { ToolId }`), so every id in Tend parses the same way; `@grammar` declares one
/// with its own, as `ModelId` is.
#[macro_export]
macro_rules! ids {
    ($($(#[$doc:meta])* $name:ident),* $(,)?) => {
        $crate::ids! { @grammar $crate::next::ids::passes, "1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit"; $($(#[$doc])* $name),* }
    };
    (@grammar $passes:path, $grammar:literal; $($(#[$doc:meta])* $name:ident),* $(,)?) => {$(
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, ::serde::Serialize, ::serde::Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(::std::borrow::Cow<'static, str>);

        impl $name {
            /// The id, if `text` passes its grammar.
            pub fn parse(text: impl Into<String>) -> Result<Self, $crate::next::IdError> {
                let text = text.into();
                match $passes(&text) {
                    true => Ok(Self(::std::borrow::Cow::Owned(text))),
                    false => Err($crate::next::IdError { kind: stringify!($name), text, grammar: $grammar }),
                }
            }

            /// The id spelled in the source, as a constant: one outside the grammar fails to
            /// compile.
            ///
            /// # Panics
            ///
            /// When `text` does not pass its grammar, in a call made as the program runs.
            pub const fn from_static(text: &'static str) -> Self {
                assert!($passes(text), concat!("not a ", stringify!($name), " (", $grammar, ")"));
                Self(::std::borrow::Cow::Borrowed(text))
            }

            pub fn as_str(&self) -> &str {
                &self.0
            }
        }

        impl TryFrom<String> for $name {
            type Error = $crate::next::IdError;
            fn try_from(text: String) -> Result<Self, Self::Error> {
                Self::parse(text)
            }
        }

        impl From<$name> for String {
            fn from(id: $name) -> String {
                id.0.into_owned()
            }
        }

        impl ::std::str::FromStr for $name {
            type Err = $crate::next::IdError;
            fn from_str(text: &str) -> Result<Self, Self::Err> {
                Self::parse(text)
            }
        }

        impl ::std::fmt::Display for $name {
            fn fmt(&self, f: &mut ::std::fmt::Formatter<'_>) -> ::std::fmt::Result {
                f.write_str(&self.0)
            }
        }
    )*};
}

crate::ids! {
    /// A board template.
    TemplateId,
    /// A region a garden's Tendy saved into the person's library.
    ComponentId,
    /// A region of a template; an agent fills a drawn region by this id.
    RegionId,
    /// A session: a Tendy wearing a scarf, on one machine.
    SessionId,
    /// One ask a session raised.
    AskId,
    /// A role work is handed to ("reviewer"); a garden's rules resolve who holds it.
    RoleName,
    /// A garden.
    GardenId,
    /// A code Tendy: rules running as a Tendy, with no model.
    TendyId,
    /// A scarf: tools and rules a Tendy wears.
    ScarfId,
    /// An agent program (Pi, Claude Code, Codex, OpenCode).
    ProgramName,
    /// One check the safety gate made.
    CheckId,
    /// A board a session draws.
    BoardId,
    /// A page a session draws.
    PageId,
    /// A comment thread on an element of a page.
    ThreadId,
    /// An action a press invokes (`actions.invoke`).
    ActionId,
}

crate::ids! {
    @grammar passes_setting, "1 to 134 letters, digits, '.', '_', ':' or '-', starting with a letter or digit";
    /// A setting, with one write procedure per id.
    SettingId,
}

crate::ids! {
    @grammar passes_joined, "1 to 128 letters, digits, '.', '_', ':', '-' or '/', each part between slashes starting with a letter or digit";
    /// A model as its program names it, its provider first where it names one
    /// (`anthropic/claude-sonnet`).
    ModelId,
}

crate::ids! {
    @grammar passes_segment, "1 to 128 lowercase letters, digits, '.', '_' or '-', starting with a lowercase letter or digit";
    /// A skill a scarf hands its wearer, by the name a launch writes it under in the conversation's
    /// own folder.
    SkillName,
}

/// What starts a session's id, and so the id of the garden it tends; no garden made from a name
/// takes it.
pub const SESSION_HEAD: &str = "s-";

impl GardenId {
    /// The garden `session` tends, named by its id: its helpers stand there.
    #[must_use]
    pub fn of_session(session: &SessionId) -> GardenId {
        GardenId(session.0.clone())
    }

    /// The session whose own garden this is; none for a garden made from a name.
    #[must_use]
    pub fn session(&self) -> Option<SessionId> {
        self.0.starts_with(SESSION_HEAD).then(|| SessionId(self.0.clone()))
    }
}
