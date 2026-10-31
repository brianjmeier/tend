//! Templates as daemon data: the five shipped ones (C8's), the ones Brian or an agent wrote through
//! the one write procedure, Home's locked against every write, and the template each garden names.
//! Written templates and each garden's choice live in the state document (D1).

use std::collections::BTreeSet;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tend_state::{Change, Doc, Key, Writer};
use tend_wire::next::{Answer, Done, GardenId, Hand, Refusal, RefusalKind, Template, TemplateId};

/// The template every garden opens on until it names another.
const GARDEN: TemplateId = TemplateId::from_static("garden");

/// A written template and whose hand wrote it.
#[derive(Serialize, Deserialize)]
struct Kept {
    template: Template,
    by: Hand,
}

pub struct Templates {
    writer: Arc<Writer>,
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

fn kept_key(id: &TemplateId) -> Option<Key> {
    Key::parse(&format!("templates/{id}")).ok()
}

fn named_key(garden: &GardenId) -> Option<Key> {
    Key::parse(&format!("garden-templates/{garden}")).ok()
}

/// The shipped templates, each replaced by its written version, then the other written ones. A
/// written one that cannot be read is dropped with a warning (KI-31).
fn listed(doc: &Doc) -> Vec<Template> {
    let mut all = tend_view::fixture::templates();
    for key in doc.keys("templates") {
        let template = match doc.get::<Kept>(key) {
            Ok(Some(kept)) => kept.template.clone(),
            Ok(None) => continue,
            Err(error) => {
                tracing::warn!(key = key.as_str(), %error, "a written template could not be read; it is dropped");
                continue;
            }
        };
        match all.iter_mut().find(|shipped| shipped.id == template.id) {
            Some(shipped) => *shipped = template,
            None => all.push(template),
        }
    }
    all
}

/// Why `t` cannot be kept, if it cannot.
fn malformed(t: &Template) -> Option<String> {
    let mut seen = BTreeSet::new();
    if t.locked {
        return Some(format!("{} cannot lock itself: only Home's template is locked", t.id));
    }
    if let Some(twice) = t.regions.iter().find(|region| !seen.insert(&region.id)) {
        return Some(format!("{} has two regions called {}", t.id, twice.id));
    }
    let empty = |(start, end): (u8, u8)| start >= end;
    t.regions
        .iter()
        .find(|region| empty(region.area.columns) || empty(region.area.rows))
        .map(|region| format!("the region {} of {} spans no grid cell", region.id, t.id))
}

impl Templates {
    pub fn new(writer: Arc<Writer>) -> Templates {
        Templates { writer }
    }

    /// What `templates.list` answers.
    pub fn list(&self) -> Vec<Template> {
        listed(&self.writer.watch().borrow())
    }

    /// Keeps `t` as written by `by`, in place of the template with its id. A locked template refuses
    /// every hand `Denied`; a template that locks itself, names one region twice or places one on no
    /// grid cell is refused `Invalid`.
    pub async fn write(&self, t: Template, by: Hand) -> Answer {
        let Some(key) = kept_key(&t.id) else {
            return refused(RefusalKind::Invalid, format!("{} cannot be kept under that id", t.id));
        };
        let id = t.id.clone();
        let mut answer = Answer::Done(Done::new("template", id.as_str()));
        let committed = self
            .writer
            .commit(|doc| {
                if listed(doc).iter().any(|known| known.id == id && known.locked) {
                    answer = refused(RefusalKind::Denied, format!("the template {id} is locked"));
                    return Change::Discard;
                }
                if let Some(why) = malformed(&t) {
                    answer = refused(RefusalKind::Invalid, why);
                    return Change::Discard;
                }
                match doc.put(key, Kept { template: t, by }) {
                    Ok(()) => Change::Write,
                    Err(error) => {
                        answer = refused(RefusalKind::Invalid, format!("{id} could not be kept: {error}"));
                        Change::Discard
                    }
                }
            })
            .await;
        match committed {
            Ok(_) => answer,
            Err(fault) => refused(RefusalKind::Unreachable, fault.to_string()),
        }
    }

    /// Opens `garden` on `template` from now on. A template nobody has is refused `Unknown`, with the
    /// closest names.
    pub async fn name(&self, garden: &GardenId, template: &TemplateId) -> Answer {
        let Some(key) = named_key(garden) else {
            return refused(RefusalKind::Invalid, format!("{garden} cannot name a template"));
        };
        let mut answer = Answer::Done(Done::new("garden", garden.as_str()).with("template", template.as_str()));
        let committed = self
            .writer
            .commit(|doc| {
                let all = listed(doc);
                if all.iter().any(|known| &known.id == template) {
                    return match doc.put(key, template) {
                        Ok(()) => Change::Write,
                        Err(error) => {
                            answer = refused(RefusalKind::Invalid, format!("{garden} could not keep its template: {error}"));
                            Change::Discard
                        }
                    };
                }
                let shared = |other: &str| template.as_str().chars().zip(other.chars()).take_while(|(a, b)| a == b).count();
                let mut closest: Vec<String> = all.into_iter().map(|known| known.id.to_string()).collect();
                closest.sort_by_key(|other| std::cmp::Reverse(shared(other)));
                closest.truncate(3);
                answer = refused(RefusalKind::Unknown { closest }, format!("no template is called {template}"));
                Change::Discard
            })
            .await;
        match committed {
            Ok(_) => answer,
            Err(fault) => refused(RefusalKind::Unreachable, fault.to_string()),
        }
    }

    /// The template `garden` opens on: the one it named, else the shipped Garden template.
    pub fn of_garden(&self, garden: &GardenId) -> TemplateId {
        let doc = self.writer.watch().borrow().clone();
        named_key(garden).and_then(|key| doc.get::<TemplateId>(&key).ok().flatten()).map_or(GARDEN, |named| (*named).clone())
    }
}
