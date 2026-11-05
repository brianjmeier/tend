//! The templates the daemon serves, one for each kind of board. Home's is found the same way as
//! every other: by its id, never by a branch on Home.

use std::fmt;

use crate::{Data, Subject, Template};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Templates {
    home: Template,
    garden: Template,
    agent: Template,
    code_tendy: Template,
    settings: Template,
    /// What the person wrote, each a board a garden may open on.
    written: Vec<Template>,
}

/// A set of templates that lacks one a board needs.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct MissingTemplate(pub &'static str);

impl fmt::Display for MissingTemplate {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "no `{}` template", self.0)
    }
}

impl std::error::Error for MissingTemplate {}

impl Templates {
    /// Takes the template for each kind of board from `templates` (`templates.list`, or the
    /// shipped fixture until the daemon serves it).
    pub fn new(mut templates: Vec<Template>) -> Result<Templates, MissingTemplate> {
        let mut take = |id: &'static str| {
            let at = templates.iter().position(|template| template.id.as_str() == id).ok_or(MissingTemplate(id))?;
            Ok(templates.swap_remove(at))
        };
        let (home, garden, agent, code_tendy, settings) = (take("home")?, take("garden")?, take("agent")?, take("code-tendy")?, take("settings")?);
        templates.sort_by(|one, other| one.id.as_str().cmp(other.id.as_str()));
        Ok(Templates { home, garden, agent, code_tendy, settings, written: templates })
    }

    /// The template `subject`'s board opens on: a garden's own when it names one that exists.
    pub fn opening(&self, subject: &Subject, data: &Data) -> &Template {
        let Subject::Garden(id) = subject else { return self.for_subject(subject) };
        let named = data.garden(id).and_then(|garden| garden.template.as_ref());
        self.written.iter().find(|written| Some(&written.id) == named).unwrap_or(&self.garden)
    }

    /// The templates a garden can open on, the shipped Garden template first, then the person's
    /// library: what they wrote and what a garden's Tendy saved.
    pub fn for_gardens(&self) -> impl Iterator<Item = &Template> {
        std::iter::once(&self.garden).chain(self.written.iter())
    }

    pub fn for_subject(&self, subject: &Subject) -> &Template {
        match subject {
            Subject::Home => &self.home,
            Subject::Garden(_) => &self.garden,
            Subject::Agent(_) => &self.agent,
            Subject::CodeTendy(_) => &self.code_tendy,
            Subject::Settings => &self.settings,
        }
    }
}
