//! Settings › This Mac's install, as `05-forms-settings#install` draws it: the repository, the data
//! folder and the machine the daemon runs as, from the person's install file
//! (`tend_world::Configured`). Each field is written back when it is left and applies the next
//! time Tend opens; a development build's install is its arguments' and offers no field.

use std::path::{Path, PathBuf};
use std::rc::Rc;
use std::sync::Arc;

use dioxus::prelude::*;
use tend_world::{Configured, Files, MachineId};

use crate::catalog::conversation::composer::Call;

pub const APPLIES_NEXT_LAUNCH: &str = "Applies the next time Tend opens";

/// What the rows show: the person's install file, or the arguments a development build runs on.
#[derive(Debug, Clone, PartialEq)]
pub enum InstallView {
    Configured(Configured),
    Arguments(Vec<String>),
}

/// Writes the person's choice for the next launch.
pub trait InstallChoices {
    fn choose<'a>(&'a self, c: &'a Configured) -> Call<'a, ()>;
}

/// The install file in `home`, through the app's own files.
pub struct FileChoices {
    pub files: Arc<dyn Files>,
    pub home: PathBuf,
}

impl InstallChoices for FileChoices {
    fn choose<'a>(&'a self, c: &'a Configured) -> Call<'a, ()> {
        Box::pin(c.write(self.files.as_ref(), &self.home))
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Field {
    Repository,
    Folder,
    Machine,
}

const FIELDS: [Field; 3] = [Field::Repository, Field::Folder, Field::Machine];

impl Field {
    fn label(self) -> &'static str {
        match self {
            Field::Repository => "Repository",
            Field::Folder => "Data folder",
            Field::Machine => "Runs on",
        }
    }

    fn key(self) -> &'static str {
        match self {
            Field::Repository => "repo",
            Field::Folder => "folder",
            Field::Machine => "machine",
        }
    }

    fn value(self, c: &Configured) -> String {
        match self {
            Field::Repository => c.repo.as_ref().map_or_else(String::new, |repo| repo.display().to_string()),
            Field::Folder => c.folder.display().to_string(),
            Field::Machine => c.machine.to_string(),
        }
    }
}

/// What a row says under its name: what the field is, until it changes.
pub fn note_of(field: Field, changed: bool) -> &'static str {
    match (field, changed) {
        (_, true) => APPLIES_NEXT_LAUNCH,
        (Field::Repository, false) => "The checkout Tend's builds come from",
        (Field::Folder, false) => "Where Tend keeps its data",
        (Field::Machine, false) => "The machine the daemon runs as: local, or a linked machine's id",
    }
}

/// `c` with `field` as typed, or why what was typed is not one.
///
/// # Errors
/// A data folder that is not a full path, or a machine that is not a machine's name.
pub fn chosen_with(field: Field, c: &Configured, typed: &str) -> Result<Configured, String> {
    let typed = typed.trim();
    match field {
        Field::Repository if typed.is_empty() => Ok(Configured { repo: None, ..c.clone() }),
        Field::Repository => Ok(Configured { repo: Some(PathBuf::from(typed)), ..c.clone() }),
        Field::Folder if Path::new(typed).is_absolute() => Ok(Configured { folder: PathBuf::from(typed), ..c.clone() }),
        Field::Folder => Err("The data folder is a full path, like /Users/ana/Tend data".to_owned()),
        Field::Machine => match MachineId::parse(typed) {
            Ok(machine) => Ok(Configured { machine, ..c.clone() }),
            Err(_) => Err("Name the machine: local, or a linked machine's id".to_owned()),
        },
    }
}

/// This Mac's install rows, as the root's `InstallView` has them; a root with none (the phone, the
/// web) draws none.
#[component]
pub fn ThisInstall() -> Element {
    match try_use_context::<InstallView>() {
        Some(view) => rsx! { InstallRows { view } },
        None => rsx! {},
    }
}

/// The install rows of This Mac.
#[component]
pub fn InstallRows(view: InstallView) -> Element {
    match view {
        InstallView::Configured(c) => rsx! { Chosen { c } },
        InstallView::Arguments(args) => rsx! {
            div { "data-setrow": "", "data-install": "arguments",
                div { "data-grow": "",
                    span { "Install" }
                    small { "This build runs on the install its arguments name: {args.join(\" \")}" }
                }
            }
        },
    }
}

#[component]
fn Chosen(c: Configured) -> Element {
    let choices = try_use_context::<Rc<dyn InstallChoices>>();
    let mut chosen = use_signal(|| c.clone());
    let mut changed = use_signal(Vec::<Field>::new);
    let mut refused = use_signal(|| None::<String>);
    let off = choices.is_none();
    let save = move |(field, typed): (Field, String)| {
        let next = match chosen_with(field, &chosen.read(), &typed) {
            Ok(next) => next,
            Err(why) => return refused.set(Some(why)),
        };
        if let Some(choices) = choices.clone().filter(|_| next != *chosen.read()) {
            spawn(async move {
                match choices.choose(&next).await {
                    Ok(()) => {
                        chosen.set(next);
                        changed.write().push(field);
                        refused.set(None);
                    }
                    Err(why) => refused.set(Some(why)),
                }
            });
        }
    };
    let onsave = EventHandler::new(save);
    rsx! {
        for field in FIELDS {
            Row { key: "{field.key()}", field, value: field.value(&chosen.read()), changed: changed.read().contains(&field), off, onsave }
        }
        if let Some(why) = refused() {
            p { role: "alert", "data-refused": "", "{why}" }
        }
    }
}

#[component]
fn Row(field: Field, value: String, changed: bool, off: bool, onsave: EventHandler<(Field, String)>) -> Element {
    rsx! {
        div { "data-setrow": "", "data-install": "{field.key()}",
            div { "data-grow": "",
                span { "{field.label()}" }
                small { "{note_of(field, changed)}" }
            }
            input { r#type: "text", aria_label: "{field.label()}", disabled: off, value: "{value}", onchange: move |event| onsave.call((field, event.value())) }
        }
    }
}
