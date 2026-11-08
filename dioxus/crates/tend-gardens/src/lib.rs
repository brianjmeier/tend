//! Gardens: each one's goal, end condition, the scarves it picks and the roles its hand-offs reach.
//! A garden inherits no agent scarf: outside Home, a Tendy wears only what its garden picks itself,
//! while the rules of the gardens above it cover it too. Home and the Errands garden always stand; ending any
//! other garden ends every session in it. A hand-off to a role reaches the session the garden binds
//! to it: a holder the daemon stopped is revived, and one that is gone is dropped from every binding
//! naming it and a new holder starts under the role. Bindings live in the state document (D1),
//! never in an agent's brief.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tend_sdk::{Brief, Caller, ScarfBook, SessionLookup, SessionRef};
use tend_sessions::{EndReason, Ended, Event, SessionState, Sessions, SpawnSpec};
use tend_state::{Change, Doc, Key};
use tend_wire::next::{
    Answer, At, Done, EndMet, Garden, GardenId, GardenNote, GardenSuggestion, Hand, NoteKind, Refusal, RefusalKind, RoleName, SafetySetting, ScarfId,
    SessionId, TemplateId, closest,
};
pub use tend_wire::next::{ERRANDS, HOME, NewGarden};

const FOLDER: &str = "gardens";
const SUGGESTED: &str = "garden-suggestions";
/// The colour each agent scarf took, kept so a scarf compiled in later never moves another's.
const SCARF_SLOTS: &str = "scarf-colours";
const NOTES_KEPT: usize = 20;

/// Who a hand-off to a role reached, and how.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Resolved<T> {
    /// The holder the garden binds, live.
    Reached(T),
    /// The holder the daemon stopped, brought back.
    Revived(T),
    /// The role had no holder; this one starts with the work as its brief.
    Started(T),
    /// The holder was gone; this one starts in its place with the work as its brief.
    Replaced { holder: T, gone: T },
}

impl Resolved<SessionId> {
    pub fn holder(&self) -> &SessionId {
        match self {
            Resolved::Reached(s) | Resolved::Revived(s) | Resolved::Started(s) | Resolved::Replaced { holder: s, .. } => s,
        }
    }

    /// The hand-off's answer: the role it went to, the session it reached, and how.
    pub fn answer(&self, role: &RoleName) -> Answer {
        let how = match self {
            Resolved::Reached(_) => "reached",
            Resolved::Revived(_) => "revived",
            Resolved::Started(_) => "started",
            Resolved::Replaced { .. } => "replaced",
        };
        let done = Done::new("handedTo", role.as_str()).with("reached", self.holder().as_str()).with("how", how);
        Answer::Done(match self {
            Resolved::Replaced { gone, .. } => done.with("gone", gone.as_str()),
            _ => done,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Role {
    scarf: ScarfId,
    holder: Option<SessionId>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Kept {
    garden: Garden,
    roles: BTreeMap<RoleName, Role>,
}

fn refused(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

fn key_in(folder: &str, g: &GardenId) -> Result<Key, Refusal> {
    Key::parse(&format!("{folder}/{g}")).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))
}

fn key(g: &GardenId) -> Result<Key, Refusal> {
    key_in(FOLDER, g)
}

fn suggestion_key(g: &GardenId) -> Result<Key, Refusal> {
    key_in(SUGGESTED, g)
}

/// The answer to a write that names what it wrote under `field`.
fn answered(field: &str, written: Result<GardenId, Refusal>) -> Answer {
    written.map_or_else(Answer::Refused, |id| Answer::Done(Done::new(field, id.as_str())))
}

/// The id a garden called `name` gets: its letters and digits in lowercase, each run of anything
/// else one `-`. A name with no ASCII letter or digit makes no garden.
fn id_of(name: &str) -> Result<GardenId, Refusal> {
    let lowered = name.to_ascii_lowercase();
    let words = lowered.split(|c: char| !c.is_ascii_alphanumeric()).filter(|word| !word.is_empty());
    let slug: String = words.collect::<Vec<_>>().join("-").chars().take(64).collect();
    let id = GardenId::parse(slug.trim_end_matches('-'))
        .map_err(|_| refused(RefusalKind::Invalid, format!("{name:?} makes no garden id: name it with a letter or digit")))?;
    match id.session() {
        Some(_) => Err(refused(RefusalKind::Invalid, format!("{name:?} makes the id {id}, which a session's own garden takes: name it otherwise"))),
        None => Ok(id),
    }
}

fn every(doc: &Doc) -> impl Iterator<Item = (Key, Kept)> + '_ {
    doc.keys(FOLDER).filter_map(|key| Some((key.clone(), (*doc.get::<Kept>(key).ok()??).clone())))
}

/// What `folder` keeps under `g`, or nothing when it keeps none. One that does not read is refused,
/// so that no caller takes it for free and writes over it.
fn found_in<T: Clone + serde::de::DeserializeOwned + Send + Sync + 'static>(doc: &Doc, folder: &str, g: &GardenId) -> Result<Option<T>, Refusal> {
    let read = doc.get::<T>(&key_in(folder, g)?).map_err(|error| refused(RefusalKind::Unreachable, format!("{folder}/{g} does not read: {error}")))?;
    Ok(read.map(|kept| (*kept).clone()))
}

/// `Unknown` for the `g` that `folder` does not keep, naming the closest it does.
fn none_in(doc: &Doc, folder: &str, g: &GardenId, why: String) -> Refusal {
    let prefix = format!("{folder}/");
    let closest = closest(g.as_str(), doc.keys(folder).filter_map(|key| key.as_str().strip_prefix(prefix.as_str())));
    refused(RefusalKind::Unknown { closest }, why)
}

fn found(doc: &Doc, g: &GardenId) -> Result<Option<Kept>, Refusal> {
    found_in(doc, FOLDER, g)
}

fn kept(doc: &Doc, g: &GardenId) -> Result<Kept, Refusal> {
    found(doc, g)?.ok_or_else(|| none_in(doc, FOLDER, g, format!("no garden is called {g}")))
}

fn waiting(doc: &Doc, g: &GardenId) -> Result<Option<GardenSuggestion>, Refusal> {
    found_in(doc, SUGGESTED, g)
}

fn suggestion(doc: &Doc, g: &GardenId) -> Result<GardenSuggestion, Refusal> {
    waiting(doc, g)?.ok_or_else(|| none_in(doc, SUGGESTED, g, format!("nothing suggests a garden {g}")))
}

fn no_role(kept: &Kept, role: &RoleName) -> Refusal {
    let closest = closest(role.as_str(), kept.roles.keys().map(RoleName::as_str));
    refused(RefusalKind::Unknown { closest }, format!("{} has no role {role}", kept.garden.id))
}

fn put(doc: &mut Doc, kept: &Kept) -> Result<(), Refusal> {
    doc.put(key(&kept.garden.id)?, kept).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))
}

/// The colour a garden made now takes: the lowest no garden `doc` keeps holds.
fn next_slot(doc: &Doc) -> u16 {
    let all: Vec<Garden> = every(doc).map(|(_, kept)| kept.garden).collect();
    Garden::next_slot(&all)
}

fn made(id: GardenId, g: NewGarden, within: GardenId, slot: u16) -> Kept {
    Kept {
        garden: Garden {
            id,
            name: g.name,
            goal: Some(g.goal.trim().to_owned()).filter(|goal| !goal.is_empty()),
            end_condition: g.end_condition,
            end_met: None,
            scarves: g.scarves,
            slot,
            machine: String::new(),
            notes: Vec::new(),
            plan: None,
            safety: SafetySetting::Reviewing,
            template: None,
            within: Some(within),
        },
        roles: g.roles.into_iter().map(|(role, scarf)| (role, Role { scarf, holder: None })).collect(),
    }
}

fn standing(id: GardenId, name: &str, goal: &str, scarves: Vec<ScarfId>, slot: u16) -> Kept {
    Kept {
        garden: Garden {
            id,
            name: name.to_owned(),
            goal: Some(goal.to_owned()),
            end_condition: None,
            end_met: None,
            scarves,
            slot,
            machine: String::new(),
            notes: Vec::new(),
            plan: None,
            safety: SafetySetting::Reviewing,
            template: None,
            within: None,
        },
        roles: BTreeMap::new(),
    }
}

pub struct Gardens {
    writer: Arc<tend_state::Writer>,
    sessions: Arc<Sessions>,
    book: Arc<dyn ScarfBook>,
    /// The scarves the person knitted for one garden alone, by that garden: each picks its own,
    /// beside what its record picks, and takes no colour slot.
    own: BTreeMap<GardenId, Vec<ScarfId>>,
}

impl Gardens {
    /// The gardens the state document keeps, Home picking `home` and holding `roles` (each in its
    /// scarf, a holder kept while its scarf stays the same), and the Errands garden picking `errands`.
    ///
    /// # Errors
    /// When a standing garden does not read, or they cannot be written.
    pub async fn open(
        writer: Arc<tend_state::Writer>,
        sessions: Arc<Sessions>,
        book: Arc<dyn ScarfBook>,
        home: Vec<ScarfId>,
        errands: Vec<ScarfId>,
        roles: BTreeMap<RoleName, ScarfId>,
    ) -> Result<Gardens, Refusal> {
        Gardens::open_owning(writer, sessions, book, home, errands, roles, BTreeMap::new()).await
    }

    /// As `open`, each garden in `own` also picking the scarves knitted for it alone.
    ///
    /// # Errors
    /// As `open`.
    pub async fn open_owning(
        writer: Arc<tend_state::Writer>,
        sessions: Arc<Sessions>,
        book: Arc<dyn ScarfBook>,
        home: Vec<ScarfId>,
        errands: Vec<ScarfId>,
        roles: BTreeMap<RoleName, ScarfId>,
        own: BTreeMap<GardenId, Vec<ScarfId>>,
    ) -> Result<Gardens, Refusal> {
        let gardens = Gardens { writer, sessions, book, own };
        gardens
            .write(|doc| {
                let mut top = found(doc, &HOME)?.unwrap_or_else(|| standing(HOME, "Home", "Everything Tend tends", Vec::new(), 0));
                top.garden.scarves = home;
                let held = std::mem::take(&mut top.roles);
                top.roles = roles
                    .into_iter()
                    .map(|(role, scarf)| {
                        let holder = held.get(&role).filter(|was| was.scarf == scarf).and_then(|was| was.holder.clone());
                        (role, Role { scarf, holder })
                    })
                    .collect();
                put(doc, &top)?;
                let mut one_offs = match found(doc, &ERRANDS)? {
                    Some(kept) => kept,
                    None => standing(ERRANDS, "Errands", "One-off work that needs no garden of its own", Vec::new(), next_slot(doc)),
                };
                one_offs.garden.scarves = errands;
                put(doc, &one_offs)?;
                gardens.colour_scarves(doc)
            })
            .await?;
        Ok(gardens)
    }

    async fn write<T>(&self, change: impl FnOnce(&mut Doc) -> Result<T, Refusal>) -> Result<T, Refusal> {
        let mut answer = None;
        let committed = self
            .writer
            .commit(|doc| {
                let changed = change(doc);
                let write = if changed.is_ok() { Change::Write } else { Change::Discard };
                answer = Some(changed);
                write
            })
            .await;
        committed.map_err(|fault| refused(RefusalKind::Unreachable, fault.to_string()))?;
        answer.unwrap_or_else(|| Err(refused(RefusalKind::Unreachable, "the commit never ran")))
    }

    fn doc(&self) -> Arc<Doc> {
        self.writer.watch().borrow().clone()
    }

    /// Gives each agent scarf the book holds that has no colour yet the lowest free one, in id
    /// order; a scarf no longer compiled in lets its colour go. Home's scarf and a code-only one take
    /// none, nor does a scarf knitted for one garden, which wears grey. A scarf past the palette
    /// takes a slot no edition draws: the catalogue's test keeps that from shipping.
    fn colour_scarves(&self, doc: &mut Doc) -> Result<(), Refusal> {
        let agents: Vec<ScarfId> = self
            .book
            .scarves()
            .into_iter()
            .filter(|id| id.as_str() != HOME.as_str() && self.book.scarf(id).is_some_and(|worn| !worn.code_only))
            .filter(|id| !self.own.values().flatten().any(|knitted| knitted == *id))
            .cloned()
            .collect();
        let key = Key::parse(SCARF_SLOTS).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))?;
        let kept: BTreeMap<ScarfId, u8> = doc.get::<BTreeMap<ScarfId, u8>>(&key).ok().flatten().map(|kept| (*kept).clone()).unwrap_or_default();
        let mut slots: BTreeMap<ScarfId, u8> = kept.into_iter().filter(|(id, _)| agents.contains(id)).collect();
        for scarf in agents {
            if !slots.contains_key(&scarf) {
                let free = (1..=u8::MAX).find(|slot| !slots.values().any(|taken| taken == slot)).unwrap_or(u8::MAX);
                slots.insert(scarf, free);
            }
        }
        doc.put(key, slots).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))
    }

    /// The colour each agent scarf keeps; Home's and a code-only scarf have none.
    pub fn scarf_slots(&self) -> BTreeMap<ScarfId, u8> {
        let doc = self.doc();
        let kept = Key::parse(SCARF_SLOTS).ok().and_then(|key| doc.get::<BTreeMap<ScarfId, u8>>(&key).ok().flatten());
        kept.map(|kept| (*kept).clone()).unwrap_or_default()
    }

    /// Every garden, Home first.
    pub fn list(&self) -> Vec<Garden> {
        let doc = self.doc();
        let mut all: Vec<Garden> = every(&doc).map(|(_, kept)| Garden { scarves: self.with_rules_above(&doc, &kept.garden), ..kept.garden }).collect();
        all.sort_by_key(|garden| garden.id != HOME);
        all
    }

    /// The scarves `g` picks itself, those knitted for it alone, then the code scarves of the
    /// gardens above it: no garden inherits another's agent scarves, but its rules cover it.
    ///
    /// # Errors
    /// `Unknown` when no garden is called `g`.
    pub fn picks(&self, g: &GardenId) -> Result<Vec<ScarfId>, Refusal> {
        match g.session() {
            Some(session) => self.helpers_of(&session),
            None => {
                let doc = self.doc();
                Ok(self.with_rules_above(&doc, &kept(&doc, g)?.garden))
            }
        }
    }

    fn code_only(&self, scarf: &ScarfId) -> bool {
        self.book.scarf(scarf).is_some_and(|worn| worn.code_only)
    }

    /// What `garden` picks, with the code scarves the gardens above it pick, Home's left out: a
    /// garden's rules cover everything below it, so a lower garden can only add rules (Brian,
    /// 2026-11-02).
    fn with_rules_above(&self, doc: &Doc, garden: &Garden) -> Vec<ScarfId> {
        let mut picks = garden.scarves.clone();
        for knitted in self.own.get(&garden.id).into_iter().flatten() {
            if !picks.contains(knitted) {
                picks.push(knitted.clone());
            }
        }
        let above = self.kept_path(&garden.id).into_iter().skip(1).filter(|up| *up != HOME).filter_map(|up| found(doc, &up).ok().flatten());
        for scarf in above.flat_map(|kept| kept.garden.scarves).filter(|scarf| self.code_only(scarf)) {
            if !picks.contains(&scarf) {
                picks.push(scarf);
            }
        }
        picks
    }

    /// The code scarf that runs `g`'s rules: the one code-only scarf it picks, if it picks one.
    ///
    /// # Errors
    /// What `picks` refuses.
    pub fn rules(&self, g: &GardenId) -> Result<Option<ScarfId>, Refusal> {
        Ok(self.picks(g)?.into_iter().find(|scarf| self.code_only(scarf)))
    }

    /// What a session's own garden picks: the scarves its scarf lets its helpers wear. Its garden
    /// ends with it, so one that has ended picks nothing (`Gone`), and one nobody has is `Unknown`.
    fn helpers_of(&self, session: &SessionId) -> Result<Vec<ScarfId>, Refusal> {
        match self.sessions.get(&SessionRef::from(session)) {
            Some(view) if view.state != SessionState::Archived => Ok(self.book.scarf(&view.scarf).map(|worn| worn.helpers.clone()).unwrap_or_default()),
            Some(_) => Err(refused(RefusalKind::Gone, format!("{session} has ended, and its garden with it"))),
            None => Err(refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no session {session} tends a garden here"))),
        }
    }

    /// Whether `scarf` may be worn in `g`: Home holds every scarf; another garden those it picks.
    ///
    /// # Errors
    /// `Unknown` when no garden is called `g`; `Invalid`, naming what it picks, when it does not pick
    /// `scarf`.
    pub fn holds(&self, g: &GardenId, scarf: &ScarfId) -> Result<(), Refusal> {
        let picks = self.picks(g)?;
        if *g == HOME || picks.contains(scarf) {
            return Ok(());
        }
        let names: Vec<&str> = picks.iter().map(ScarfId::as_str).collect();
        let picked = if names.is_empty() { "nothing".to_owned() } else { names.join(", ") };
        let why = match g.session() {
            Some(session) => format!("{session}'s helpers may not wear {scarf}; its scarf lets them wear {picked}"),
            None => format!("{g} does not pick {scarf}; it picks {picked}"),
        };
        Err(refused(RefusalKind::Invalid, why))
    }

    /// The id `g` would take, once its name, scarves and roles make a garden: a name another
    /// garden's id takes or that gives no id is refused `Invalid`, a scarf the
    /// registry does not hold `Unknown`, and a role held in a scarf the garden does not pick `Invalid`, as
    /// is a second code scarf: a garden runs one code scarf of rules.
    fn checked(&self, doc: &Doc, g: &NewGarden) -> Result<GardenId, Refusal> {
        let id = id_of(&g.name)?;
        if let Some(unknown) = g.scarves.iter().find(|scarf| self.book.scarf(scarf).is_none()) {
            return Err(refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no scarf is called {unknown}")));
        }
        if g.scarves.iter().any(|scarf| scarf.as_str() == HOME.as_str()) {
            return Err(refused(RefusalKind::Denied, format!("{} cannot pick the {HOME} scarf: only Home wears it", g.name.trim())));
        }
        if let Some((role, scarf)) = g.roles.iter().find(|(_, scarf)| !g.scarves.contains(scarf)) {
            return Err(refused(RefusalKind::Invalid, format!("the role {role} is held in {scarf}, which {id} does not pick")));
        }
        if found(doc, &id)?.is_some() {
            return Err(refused(RefusalKind::Invalid, format!("a garden is already called {id}")));
        }
        let mut code = g.scarves.iter().filter(|scarf| self.code_only(scarf));
        if let (Some(first), Some(second)) = (code.next(), code.next()) {
            return Err(refused(RefusalKind::Invalid, format!("{id} cannot pick both {first} and {second}: a garden runs one code scarf of rules")));
        }
        Ok(id)
    }

    /// Makes a garden under the id its name gives, inside Home; what `checked` refuses is refused.
    /// Only the person's app reaches this: an agent suggests instead.
    pub async fn create(&self, g: NewGarden) -> Answer {
        let written = self.write(|doc| {
            let id = self.checked(doc, &g)?;
            put(doc, &made(id.clone(), g, HOME, next_slot(doc)))?;
            Ok(id)
        });
        answered("garden", written.await)
    }

    /// Says `g`'s end condition holds, naming why and who, and it waits for the person. Only a hand
    /// in `g` or in Home says so: any other is refused `Denied`. A garden with no end to meet, or one
    /// already waiting on the person, is refused `Invalid`, so the claim they read stays.
    pub async fn met(&self, g: &GardenId, why: String, by: &Caller, at: At) -> Answer {
        if by.garden != *g && by.garden != HOME {
            return Answer::Refused(refused(RefusalKind::Denied, format!("{} cannot say {g} is done: only {g} or Home can", by.garden)));
        }
        let said = self.write(|doc| {
            let mut garden = kept(doc, g)?;
            if garden.garden.end_condition.is_none() {
                return Err(refused(RefusalKind::Invalid, format!("{g} has no end condition to meet")));
            }
            if garden.garden.end_met.is_some() {
                return Err(refused(RefusalKind::Invalid, format!("{g} already waits for the person to confirm its end")));
            }
            garden.garden.end_met = Some(EndMet { why, by: by.who.clone(), at });
            put(doc, &garden)?;
            Ok(g.clone())
        });
        answered("endMet", said.await)
    }

    /// The person's "Keep it open": `g` runs on, no longer shown as met.
    pub async fn keep_open(&self, g: &GardenId) -> Answer {
        let kept_open = self.write(|doc| {
            let mut garden = kept(doc, g)?;
            garden.garden.end_met = None;
            put(doc, &garden)?;
            Ok(g.clone())
        });
        answered("keptOpen", kept_open.await)
    }

    /// Keeps a suggested garden for the person, under the id it would take. While one waits under
    /// that id another is refused `Invalid`, so the person confirms what they read; what `checked`
    /// refuses is refused now, not at "Create it". A Tendy suggests only what the person's New garden
    /// offers: a code-only scarf is refused `Denied`, and only the person's own create picks one. It
    /// opens on `template` and is made inside the garden `by` stands in.
    pub async fn suggest(&self, new: NewGarden, template: TemplateId, why: String, by: &Caller, at: At) -> Answer {
        let kept = self.write(|doc| {
            let garden = self.checked(doc, &new)?;
            if let Some(code) = new.scarves.iter().find(|scarf| self.code_only(scarf)) {
                return Err(refused(RefusalKind::Denied, format!("a suggested garden cannot pick {code}: it is code-only, so only the person picks it")));
            }
            if waiting(doc, &garden)?.is_some() {
                return Err(refused(RefusalKind::Invalid, format!("a suggestion of {garden} already waits for the person")));
            }
            let id = garden.clone();
            let suggestion = GardenSuggestion { garden, new, template, within: by.garden.clone(), why, by: by.who.clone(), at };
            doc.put(suggestion_key(&id)?, suggestion).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))?;
            Ok(id)
        });
        answered("suggested", kept.await)
    }

    /// The suggestions waiting for the person, oldest first.
    pub fn suggestions(&self) -> Vec<GardenSuggestion> {
        let doc = self.doc();
        let mut all: Vec<GardenSuggestion> = doc.keys(SUGGESTED).filter_map(|key| Some((*doc.get::<GardenSuggestion>(key).ok()??).clone())).collect();
        all.sort_by_key(|suggestion| suggestion.at);
        all
    }

    /// The person's "Create it": in one write the suggested garden is made, inside the garden its
    /// Tendy stands in, and the suggestion goes, answered whole so what it names can follow.
    /// One that no longer makes a garden stays, refused in `create`'s words.
    ///
    /// # Errors
    /// What `create` refuses; `Unknown` when nothing suggests `g`.
    pub async fn accept(&self, g: &GardenId) -> Result<GardenSuggestion, Refusal> {
        self.write(|doc| {
            let suggested = suggestion(doc, g)?;
            let id = self.checked(doc, &suggested.new)?;
            put(doc, &made(id, suggested.new.clone(), suggested.within.clone(), next_slot(doc)))?;
            doc.remove(&suggestion_key(g)?);
            Ok(suggested)
        })
        .await
    }

    /// The garden `g` sits inside: a session's own garden sits in the one the session stands in,
    /// another garden in the one it was made inside, else Home; Home sits in none, nor does a
    /// garden this machine does not know.
    fn above(&self, g: &GardenId) -> Option<GardenId> {
        if *g == HOME {
            return None;
        }
        match g.session() {
            Some(session) => self.sessions.get(&SessionRef::from(&session)).map(|view| view.garden),
            None => found(&self.doc(), g).ok().flatten().map(|kept| kept.garden.within.unwrap_or(HOME)),
        }
    }

    /// `g` and every garden above it, nearest first and Home last when the way reaches it; each
    /// once, even where a bad record makes them loop.
    pub fn path(&self, g: &GardenId) -> Vec<GardenId> {
        let mut path = vec![g.clone()];
        while let Some(up) = path.last().and_then(|at| self.above(at)) {
            if path.contains(&up) {
                break;
            }
            path.push(up);
        }
        path
    }

    /// `path` without the sessions' own gardens, which keep no settings and no stores: where `g`
    /// reads its settings, nearest first.
    pub fn kept_path(&self, g: &GardenId) -> Vec<GardenId> {
        self.path(g).into_iter().filter(|garden| garden.session().is_none()).collect()
    }

    /// The garden whose store `scarf` keeps for a Tendy standing in `g`: the nearest kept garden at
    /// or above `g` that picks it, else Home, which holds every scarf.
    pub fn stores_in(&self, g: &GardenId, scarf: &ScarfId) -> GardenId {
        let doc = self.doc();
        let path: Vec<GardenId> = self.kept_path(g).into_iter().filter(|garden| *garden != HOME).collect();
        let own = |garden: &&GardenId| found(&doc, garden).ok().flatten().is_some_and(|kept| kept.garden.scarves.contains(scarf));
        let picker = path.iter().find(own);
        let covered = picker.filter(|_| self.code_only(scarf)).and(path.first());
        covered.or(picker).cloned().unwrap_or(HOME)
    }

    /// Every garden made inside `g`, at any depth, nearest first.
    pub fn inside(&self, g: &GardenId) -> Vec<GardenId> {
        let all: Vec<Garden> = every(&self.doc()).map(|(_, kept)| kept.garden).collect();
        Garden::inside(&all, g).into_iter().map(|garden| garden.id.clone()).collect()
    }

    /// The person's "Not now": the suggestion goes.
    pub async fn dismiss(&self, g: &GardenId) -> Answer {
        let gone = self.write(|doc| {
            suggestion(doc, g)?;
            doc.remove(&suggestion_key(g)?);
            Ok(g.clone())
        });
        answered("dismissed", gone.await)
    }

    /// Deletes `g` and ends every session in it, each for `why`. Home and the Errands garden stand:
    /// ending either is refused `Denied`. While a session D11 could not end is still live in `g`, `g`
    /// stands too, refused `Unreachable` naming it.
    pub async fn end(&self, g: &GardenId, why: EndReason) -> Answer {
        if *g == HOME || *g == ERRANDS {
            return Answer::Refused(refused(RefusalKind::Denied, format!("{g} always stands")));
        }
        if let Err(refusal) = kept(&self.doc(), g) {
            return Answer::Refused(refusal);
        }
        let inside: Vec<SessionId> = self.sessions.watch().borrow().entries.iter().filter(|entry| entry.garden == *g).map(|entry| entry.id.clone()).collect();
        let mut live = Vec::new();
        for session in &inside {
            if let Ended::Unwritten(stays) = self.sessions.end(session, why.clone()).await {
                live.push(format!("{session} ({stays})"));
            }
        }
        if !live.is_empty() {
            return Answer::Refused(refused(RefusalKind::Unreachable, format!("{g} stands while {} could not end", live.join(", "))));
        }
        match self.write(|doc| key(g).map(|key| doc.remove(&key))).await {
            Ok(()) => Answer::Done(Done::new("ended", g.as_str()).with("sessions", inside.iter().map(SessionId::as_str).collect::<Vec<_>>())),
            Err(refusal) => Answer::Refused(refusal),
        }
    }

    /// Keeps a note on `g`'s board. Only a hand in `g` or in Home notes there: any other is refused
    /// `Denied`. The same words as the last note only move its time, so a rule refusing over and
    /// over fills no board; a board keeps its last `NOTES_KEPT`.
    pub async fn note(&self, g: &GardenId, kind: NoteKind, text: String, by: &Caller, at: At) -> Answer {
        if by.garden != *g && by.garden != HOME {
            return Answer::Refused(refused(RefusalKind::Denied, format!("{} cannot note on {g}: only {g} or Home can", by.garden)));
        }
        let noted = self.write(|doc| {
            let mut garden = kept(doc, g)?;
            let notes = &mut garden.garden.notes;
            match notes.last_mut().filter(|last| last.kind == kind && last.text == text) {
                Some(last) => last.at = at,
                None => notes.push(GardenNote { kind, at, text }),
            }
            notes.drain(..notes.len().saturating_sub(NOTES_KEPT));
            put(doc, &garden)?;
            Ok(g.clone())
        });
        answered("noted", noted.await)
    }

    /// Puts the live session `holder` in `role` of `g`, in place of any holder before it. One that
    /// ended is refused `Gone`; one nobody has `Unknown`, naming the closest live sessions; one
    /// wearing what `g` does not pick `Invalid`, naming what it picks.
    pub async fn bind(&self, g: &GardenId, role: &RoleName, holder: &SessionId) -> Answer {
        match self.sessions.get(&SessionRef::from(holder)) {
            Some(view) if view.state != SessionState::Archived => {
                if let Err(refusal) = self.holds(g, &view.scarf) {
                    return Answer::Refused(refusal);
                }
            }
            Some(_) => return Answer::Refused(refused(RefusalKind::Gone, format!("{holder} has ended, so it holds no role"))),
            None => {
                let closest = closest(holder.as_str(), self.sessions.watch().borrow().entries.iter().map(|entry| entry.id.as_str()));
                return Answer::Refused(refused(RefusalKind::Unknown { closest }, format!("no session {holder} is live")));
            }
        }
        let bound = self.write(|doc| {
            let mut garden = kept(doc, g)?;
            let unknown = no_role(&garden, role);
            garden.roles.get_mut(role).ok_or(unknown)?.holder = Some(holder.clone());
            put(doc, &garden)
        });
        bound.await.map_or_else(Answer::Refused, |()| Answer::Done(Done::new("bound", holder.as_str()).with("role", role.as_str())))
    }

    /// Starts a new agent wearing `scarf` in `g` from a draft whose first message is `first`; the
    /// session records it as its brief in the commit that starts it, so the draft is finished when
    /// this answers. The answer names the session whose board opens.
    pub async fn start(&self, g: &GardenId, scarf: &ScarfId, first: Brief, by: Hand) -> Answer {
        if let Err(refusal) = self.holds(g, scarf) {
            return Answer::Refused(refusal);
        }
        let spec =
            SpawnSpec { scarf: scarf.clone(), garden: g.clone(), by, program: None, credential: None, model: None, brief: Some(first), skills: Vec::new() };
        match self.sessions.spawn(spec).await {
            Ok(session) => Answer::Done(Done::new("started", session.as_str()).with("opens", session.as_str())),
            Err(r) => Answer::Refused(r.into()),
        }
    }

    /// The session a hand-off to `role` in `g` reaches, by the binding `g` keeps: its holder; the
    /// holder revived when the daemon stopped it; else a new holder started with `brief`, in place
    /// of a holder that is gone, which every binding naming it drops first.
    ///
    /// # Errors
    /// `Unknown` for a garden or role nobody has; a start D11 refuses, in its words.
    pub async fn resolve(&self, g: &GardenId, role: &RoleName, brief: &Brief) -> Result<Resolved<SessionId>, Refusal> {
        let doc = self.doc();
        let up = self.kept_path(g);
        let binding = up.iter().find_map(|at| {
            let garden = found(&doc, at).ok().flatten()?;
            let bound = garden.roles.get(role)?.clone();
            Some((garden, bound))
        });
        let Some((garden, bound)) = binding else {
            return Err(match up.first().map(|nearest| kept(&doc, nearest)) {
                Some(Ok(nearest)) => no_role(&nearest, role),
                Some(Err(refused)) => refused,
                None => none_in(&doc, FOLDER, g, format!("no garden is called {g}")),
            });
        };
        let g = &garden.garden.id;
        let bound = &bound;
        let gone = match &bound.holder {
            None => None,
            Some(holder) => match self.sessions.get(&SessionRef::from(holder)) {
                Some(view) if view.state == SessionState::StoppedByDaemon => {
                    self.sessions.apply(holder, view.version, Event::Revived).await.map_err(Refusal::from)?;
                    return Ok(Resolved::Revived(holder.clone()));
                }
                Some(view) if view.state != SessionState::Archived => return Ok(Resolved::Reached(holder.clone())),
                _ => Some(holder.clone()),
            },
        };
        if let Some(gone) = &gone {
            self.write(|doc| {
                for (_, mut each) in every(doc).collect::<Vec<_>>() {
                    let before = each.roles.clone();
                    each.roles.values_mut().filter(|bound| bound.holder.as_ref() == Some(gone)).for_each(|bound| bound.holder = None);
                    if each.roles != before {
                        put(doc, &each)?;
                    }
                }
                Ok(())
            })
            .await?;
        }
        let spec = SpawnSpec {
            scarf: bound.scarf.clone(),
            garden: g.clone(),
            by: Hand::Tend,
            program: None,
            credential: None,
            model: None,
            brief: Some(brief.clone()),
            skills: Vec::new(),
        };
        let holder = self.sessions.spawn(spec).await.map_err(Refusal::from)?;
        // shortcut: two hand-offs racing to an empty role each start a holder and the later binding wins; single-flight per role when that shows up.
        self.write(|doc| {
            let mut garden = kept(doc, g)?;
            if let Some(bound) = garden.roles.get_mut(role) {
                bound.holder = Some(holder.clone());
            }
            put(doc, &garden)
        })
        .await?;
        Ok(match gone {
            Some(gone) => Resolved::Replaced { holder, gone },
            None => Resolved::Started(holder),
        })
    }
}
