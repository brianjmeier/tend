//! Ids of the Gardens model. Each is a newtype built only by `parse`, so an id Tend holds always
//! passes the one grammar every id shares (KI-2): 1 to 128 ASCII letters, digits, `.`, `_`, `:` or
//! `-`, starting with a letter or digit.

use std::fmt;

/// An id that does not pass the grammar, with the kind of id it was meant to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct IdError {
    pub kind: &'static str,
    pub text: String,
}

impl fmt::Display for IdError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "not a {}: {:?} (1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit)", self.kind, self.text)
    }
}

impl std::error::Error for IdError {}

/// Whether `text` passes the id grammar.
pub fn passes(text: &str) -> bool {
    text.len() <= 128
        && text.chars().next().is_some_and(|c| c.is_ascii_alphanumeric())
        && text.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | ':' | '-'))
}

/// Declares id newtypes that share the grammar. Other crates use it for their own ids
/// (`tend_wire::ids! { ToolId }`), so every id in Tend parses the same way.
#[macro_export]
macro_rules! ids {
    ($($(#[$doc:meta])* $name:ident),* $(,)?) => {$(
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, ::serde::Serialize, ::serde::Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(String);

        impl $name {
            /// The id, if `text` passes the id grammar.
            pub fn parse(text: impl Into<String>) -> Result<Self, $crate::next::IdError> {
                let text = text.into();
                if $crate::next::ids::passes(&text) { Ok(Self(text)) } else { Err($crate::next::IdError { kind: stringify!($name), text }) }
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
                id.0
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
    /// A region of a template; an agent fills a drawn region by this id.
    RegionId,
    /// A session: a Tendy wearing a scarf, on one machine.
    SessionId,
    /// One ask a session raised.
    AskId,
    /// A role work is handed to ("reviewer"); a garden's rules resolve who holds it.
    RoleName,
    /// A garden. Stations stand in until gardens exist (D8).
    GardenId,
    /// A code Tendy: rules running as a Tendy, with no model.
    TendyId,
    /// A scarf: tools and rules a Tendy wears.
    ScarfId,
    /// An agent program (Pi, Claude Code, Codex, OpenCode).
    ProgramName,
    /// A model as its program names it.
    ModelId,
    /// One check the safety gate made.
    CheckId,
    /// A board a session draws.
    BoardId,
    /// A page a session draws.
    PageId,
    /// A setting, with one write procedure per id.
    SettingId,
    /// An action a press invokes (`actions.invoke`).
    ActionId,
}

/// A garden as the boards and the daemon's modules name it.
pub type GardenRef = GardenId;

/// A code Tendy as the boards and the daemon's modules name it.
pub type TendyRef = TendyId;
