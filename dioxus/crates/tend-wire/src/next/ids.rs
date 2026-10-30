//! Ids of the Gardens model. Each is a newtype built only by `parse`, or by `from_static` for one
//! spelled in the source, so an id Tend holds always passes the one grammar every id shares (KI-2):
//! 1 to 128 ASCII letters, digits, `.`, `_`, `:` or `-`, starting with a letter or digit.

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
pub const fn passes(text: &str) -> bool {
    let bytes = text.as_bytes();
    let [first, ..] = bytes else { return false };
    let mut passing = bytes.len() <= 128 && first.is_ascii_alphanumeric();
    let mut at = 0;
    while passing && at < bytes.len() {
        passing = bytes[at].is_ascii_alphanumeric() || matches!(bytes[at], b'.' | b'_' | b':' | b'-');
        at += 1;
    }
    passing
}

/// Declares id newtypes that share the grammar. Other crates use it for their own ids
/// (`tend_wire::ids! { ToolId }`), so every id in Tend parses the same way.
#[macro_export]
macro_rules! ids {
    ($($(#[$doc:meta])* $name:ident),* $(,)?) => {$(
        $(#[$doc])*
        #[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, ::serde::Serialize, ::serde::Deserialize)]
        #[serde(try_from = "String", into = "String")]
        pub struct $name(::std::borrow::Cow<'static, str>);

        impl $name {
            /// The id, if `text` passes the id grammar.
            pub fn parse(text: impl Into<String>) -> Result<Self, $crate::next::IdError> {
                let text = text.into();
                match $crate::next::ids::passes(&text) {
                    true => Ok(Self(::std::borrow::Cow::Owned(text))),
                    false => Err($crate::next::IdError { kind: stringify!($name), text }),
                }
            }

            /// The id spelled in the source, as a constant: one outside the grammar fails to
            /// compile.
            ///
            /// # Panics
            ///
            /// When `text` does not pass the id grammar, in a call made as the program runs.
            pub const fn from_static(text: &'static str) -> Self {
                assert!(
                    $crate::next::ids::passes(text),
                    concat!("not a ", stringify!($name), " (1 to 128 letters, digits, '.', '_', ':' or '-', starting with a letter or digit)")
                );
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
