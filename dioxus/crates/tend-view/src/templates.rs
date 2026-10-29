//! The templates the daemon serves, one for each kind of board. Home's is found the same way as
//! every other: by its id, never by a branch on Home.

use std::fmt;

use crate::{Subject, Template};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Templates {
    home: Template,
    garden: Template,
    agent: Template,
    code_tendy: Template,
    settings: Template,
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
        Ok(Templates { home: take("home")?, garden: take("garden")?, agent: take("agent")?, code_tendy: take("code-tendy")?, settings: take("settings")? })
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
