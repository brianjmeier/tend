//! Templates as daemon data: the five shipped ones (C8's), the ones Brian or an agent wrote through
//! the one write procedure, Home's locked against every write, and the template each garden names.
//! The person's library is the templates and components a garden's Tendy saved from its own board.
//! Written templates, components and each garden's choice live in the state document (D1).

use std::collections::BTreeSet;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tend_state::{Change, Doc, Key, Writer};
use tend_wire::next::{Answer, Component, ComponentId, Done, GARDEN_TEMPLATE, GardenId, Hand, Refusal, RefusalKind, Template, TemplateId, closest};

/// A written template and whose hand wrote it.
#[derive(Serialize, Deserialize)]
struct Kept {
    template: Template,
    by: Hand,
}

pub struct Templates {
    writer: Arc<Writer>,
    shipped: Vec<Template>,
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

fn kept_key(id: &TemplateId) -> Option<Key> {
    Key::parse(&format!("templates/{id}")).ok()
}

fn component_key(id: &ComponentId) -> Option<Key> {
    Key::parse(&format!("components/{id}")).ok()
}

fn named_key(garden: &GardenId) -> Option<Key> {
    Key::parse(&format!("garden-templates/{garden}")).ok()
}

/// The shipped templates, each replaced by its written version, then the other written ones. A
/// written one that cannot be read is dropped, its one warning given at load (KI-31).
fn listed(shipped: &[Template], doc: &Doc) -> Vec<Template> {
    let mut all = shipped.to_vec();
    for key in doc.keys("templates") {
        let Ok(Some(kept)) = doc.get::<Kept>(key) else { continue };
        let template = kept.template.clone();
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
    /// The shipped templates beside what `writer` keeps. Each written template or garden's choice
    /// that cannot be read is warned of once, here, and dropped wherever it is read (KI-31).
    pub fn new(writer: Arc<Writer>) -> Templates {
        let doc = writer.watch().borrow().clone();
        let unreadable = doc
            .keys("templates")
            .filter_map(|key| doc.get::<Kept>(key).err().map(|error| (key, error)))
            .chain(doc.keys("garden-templates").filter_map(|key| doc.get::<TemplateId>(key).err().map(|error| (key, error))));
        for (key, error) in unreadable {
            tracing::warn!(key = key.as_str(), %error, "a kept template record could not be read; it is dropped");
        }
        Templates { writer, shipped: tend_view::fixture::templates() }
    }

    /// What `templates.list` answers.
    pub fn list(&self) -> Vec<Template> {
        let doc = self.writer.watch().borrow().clone();
        listed(&self.shipped, &doc)
    }

    /// Keeps `t` as written by `by`, in place of the template with its id. The garden it came from is
    /// never written: only a Tendy's save says it, and a write keeps what the template held. A locked
    /// template refuses every hand `Denied`; a template that locks itself, names one region twice or
    /// places one on no grid cell is refused `Invalid`.
    pub async fn write(&self, t: Template, by: Hand) -> Answer {
        self.keep(Template { from: None, ..t }, by).await
    }

    /// Keeps `t` as `write` says; one that names no garden it came from keeps the one its id held.
    async fn keep(&self, mut t: Template, by: Hand) -> Answer {
        let Some(key) = kept_key(&t.id) else {
            return refused(RefusalKind::Invalid, format!("{} cannot be kept under that id", t.id));
        };
        if self.shipped.iter().any(|shipped| shipped.id == t.id && shipped.locked) {
            return refused(RefusalKind::Denied, format!("the template {} is locked", t.id));
        }
        if let Some(why) = malformed(&t) {
            return refused(RefusalKind::Invalid, why);
        }
        let id = t.id.clone();
        let mut answer = Answer::Done(Done::new("template", id.as_str()));
        let committed = self
            .writer
            .commit(|doc| {
                if t.from.is_none()
                    && let Ok(Some(held)) = doc.get::<Kept>(&key)
                {
                    t.from.clone_from(&held.template.from);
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

    /// Keeps `t`, which a garden's Tendy saved from its own board, in the person's library. An id any
    /// template has, shipped or written, is refused `Invalid`, so a save never replaces one; then as
    /// `write`, keeping the garden `t` says it came from.
    pub async fn save(&self, t: Template, by: Hand) -> Answer {
        if self.list().iter().any(|known| known.id == t.id) {
            return refused(RefusalKind::Invalid, format!("a template is already called {}: save it under another name", t.id));
        }
        self.keep(t, by).await
    }

    /// Keeps `t` in place of the template of its id that a garden's Tendy saved, keeping the garden
    /// it came from. A template no save made, one Tend ships among them, is refused `Denied`.
    pub async fn update(&self, t: Template, by: Hand) -> Answer {
        if !self.list().iter().any(|known| known.id == t.id && known.from.is_some()) {
            return refused(RefusalKind::Denied, format!("{} is not in the person's library", t.id));
        }
        self.keep(t, by).await
    }

    /// Keeps `c` in the person's library; an id a component has is refused `Invalid`.
    pub async fn save_component(&self, c: Component) -> Answer {
        let Some(key) = component_key(&c.id) else {
            return refused(RefusalKind::Invalid, format!("{} cannot be kept under that id", c.id));
        };
        let id = c.id.clone();
        let mut answer = Answer::Done(Done::new("component", id.as_str()));
        let committed = self
            .writer
            .commit(|doc| {
                if matches!(doc.get::<Component>(&key), Ok(Some(_))) {
                    answer = refused(RefusalKind::Invalid, format!("a component is already called {id}: save it under another name"));
                    return Change::Discard;
                }
                match doc.put(key, c) {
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

    /// The components in the person's library, by id; one that cannot be read is dropped.
    pub fn components(&self) -> Vec<Component> {
        let doc = self.writer.watch().borrow().clone();
        doc.keys("components").filter_map(|key| Some((*doc.get::<Component>(key).ok()??).clone())).collect()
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
                let written = kept_key(template).is_some_and(|kept| matches!(doc.get::<Kept>(&kept), Ok(Some(_))));
                if !written && !self.shipped.iter().any(|shipped| &shipped.id == template) {
                    let all = listed(&self.shipped, doc);
                    let closest = closest(template.as_str(), all.iter().map(|known| known.id.as_str()));
                    answer = refused(RefusalKind::Unknown { closest }, format!("no template is called {template}"));
                    return Change::Discard;
                }
                match doc.put(key, template) {
                    Ok(()) => Change::Write,
                    Err(error) => {
                        answer = refused(RefusalKind::Invalid, format!("{garden} could not keep its template: {error}"));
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

    /// Forgets the template `garden` named, so a later garden of its name starts on the one it is given.
    ///
    /// # Errors
    ///
    /// `Unreachable` when the write fails; the choice stays.
    pub async fn forget(&self, garden: &GardenId) -> Result<(), Refusal> {
        let Some(key) = named_key(garden) else { return Ok(()) };
        let forgot = self.writer.commit(|doc| {
            doc.remove(&key);
            Change::Write
        });
        forgot.await.map(|_| ()).map_err(|fault| Refusal { kind: RefusalKind::Unreachable, why: fault.to_string() })
    }

    /// The template `garden` named, if it named one.
    pub fn named(&self, garden: &GardenId) -> Option<TemplateId> {
        let doc = self.writer.watch().borrow().clone();
        named_key(garden).and_then(|key| doc.get::<TemplateId>(&key).ok().flatten()).map(|named| (*named).clone())
    }

    /// The template `garden` opens on: the one it named, else the shipped Garden template.
    pub fn of_garden(&self, garden: &GardenId) -> TemplateId {
        self.named(garden).unwrap_or(GARDEN_TEMPLATE)
    }
}
