//! Gardens: each one's goal, end condition, the scarves it picks (Home's shared ones beside its
//! own) and the roles its hand-offs reach. Home and the Errands garden always stand; ending any
//! other garden ends every session in it. A hand-off to a role reaches the session the garden binds
//! to it: a holder the daemon stopped is revived, and one that is gone is dropped from every binding
//! naming it and a new holder starts under the role. Bindings live in the state document (D1),
//! never in an agent's brief.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tend_sdk::{Brief, ScarfBook, SessionLookup, SessionRef};
use tend_sessions::{EndReason, Ended, Event, SessionState, Sessions, SpawnSpec};
use tend_state::{Change, Doc, Key};
pub use tend_wire::next::NewGarden;
use tend_wire::next::{Answer, Done, Garden, GardenId, Hand, Refusal, RefusalKind, RoleName, ScarfId, SessionId, closest};

/// The top garden, whose scarves every garden picks.
pub const HOME: GardenId = GardenId::from_static("home");
/// The standing garden one-off work starts in; it has no end.
pub const ERRANDS: GardenId = GardenId::from_static("errands");

const FOLDER: &str = "gardens";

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

fn key(g: &GardenId) -> Result<Key, Refusal> {
    Key::parse(&format!("{FOLDER}/{g}")).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))
}

/// The id a garden called `name` gets: its letters and digits in lowercase, each run of anything
/// else one `-`. A name with no ASCII letter or digit, or a blank goal, makes no garden.
fn id_of(name: &str, goal: &str) -> Result<GardenId, Refusal> {
    if goal.trim().is_empty() {
        return Err(refused(RefusalKind::Invalid, format!("say what {} is for: a garden has a goal", name.trim())));
    }
    let lowered = name.to_ascii_lowercase();
    let words = lowered.split(|c: char| !c.is_ascii_alphanumeric()).filter(|word| !word.is_empty());
    let slug: String = words.collect::<Vec<_>>().join("-").chars().take(64).collect();
    GardenId::parse(slug.trim_end_matches('-'))
        .map_err(|_| refused(RefusalKind::Invalid, format!("{name:?} makes no garden id: name it with a letter or digit")))
}

fn every(doc: &Doc) -> impl Iterator<Item = (Key, Kept)> + '_ {
    doc.keys(FOLDER).filter_map(|key| Some((key.clone(), (*doc.get::<Kept>(key).ok()??).clone())))
}

fn kept(doc: &Doc, g: &GardenId) -> Result<Kept, Refusal> {
    let unread = |why: String| refused(RefusalKind::Unreachable, format!("the garden {g} does not read: {why}"));
    match doc.get::<Kept>(&key(g)?).map_err(|error| unread(error.to_string()))? {
        Some(kept) => Ok((*kept).clone()),
        None => {
            let closest = closest(g.as_str(), doc.keys(FOLDER).filter_map(|key| key.as_str().strip_prefix("gardens/")));
            Err(refused(RefusalKind::Unknown { closest }, format!("no garden is called {g}")))
        }
    }
}

fn no_role(kept: &Kept, role: &RoleName) -> Refusal {
    let closest = closest(role.as_str(), kept.roles.keys().map(RoleName::as_str));
    refused(RefusalKind::Unknown { closest }, format!("{} has no role {role}", kept.garden.id))
}

fn put(doc: &mut Doc, kept: &Kept) -> Result<(), Refusal> {
    doc.put(key(&kept.garden.id)?, kept).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))
}

fn standing(id: GardenId, name: &str, goal: &str, scarves: Vec<ScarfId>) -> Kept {
    Kept {
        garden: Garden { id, name: name.to_owned(), goal: goal.to_owned(), end_condition: "It never ends".to_owned(), end_met: false, scarves },
        roles: BTreeMap::new(),
    }
}

pub struct Gardens {
    writer: Arc<tend_state::Writer>,
    sessions: Arc<Sessions>,
    book: Arc<dyn ScarfBook>,
}

impl Gardens {
    /// The gardens the state document keeps, Home picking `shared` and holding `roles` (each in its
    /// scarf, a holder kept while its scarf stays the same), and the Errands garden made the first
    /// time.
    ///
    /// # Errors
    /// When the standing gardens cannot be written.
    pub async fn open(
        writer: Arc<tend_state::Writer>,
        sessions: Arc<Sessions>,
        book: Arc<dyn ScarfBook>,
        shared: Vec<ScarfId>,
        roles: BTreeMap<RoleName, ScarfId>,
    ) -> Result<Gardens, Refusal> {
        let gardens = Gardens { writer, sessions, book };
        gardens
            .write(|doc| {
                let mut home = kept(doc, &HOME).unwrap_or_else(|_| standing(HOME, "Home", "Everything Tend tends", Vec::new()));
                home.garden.scarves = shared;
                let held = std::mem::take(&mut home.roles);
                home.roles = roles
                    .into_iter()
                    .map(|(role, scarf)| {
                        let holder = held.get(&role).filter(|was| was.scarf == scarf).and_then(|was| was.holder.clone());
                        (role, Role { scarf, holder })
                    })
                    .collect();
                put(doc, &home)?;
                match kept(doc, &ERRANDS) {
                    Ok(_) => Ok(()),
                    Err(_) => put(doc, &standing(ERRANDS, "Errands", "One-off work that needs no garden of its own", Vec::new())),
                }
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

    /// Every garden, Home first.
    pub fn list(&self) -> Vec<Garden> {
        let mut all: Vec<Garden> = every(&self.doc()).map(|(_, kept)| kept.garden).collect();
        all.sort_by_key(|garden| garden.id != HOME);
        all
    }

    /// The scarves `g` picks: its own, then Home's shared ones.
    ///
    /// # Errors
    /// `Unknown` when no garden is called `g`.
    pub fn picks(&self, g: &GardenId) -> Result<Vec<ScarfId>, Refusal> {
        let doc = self.doc();
        let mut picks = kept(&doc, g)?.garden.scarves;
        for shared in kept(&doc, &HOME)?.garden.scarves {
            if !picks.contains(&shared) {
                picks.push(shared);
            }
        }
        Ok(picks)
    }

    /// Makes a garden under the id its name gives. A name another garden's id takes or that gives no
    /// id, or a blank goal, is refused `Invalid`, a scarf the registry does not hold `Unknown`, and a
    /// role held in a scarf the garden does not pick `Invalid`.
    pub async fn create(&self, g: NewGarden) -> Answer {
        let id = match id_of(&g.name, &g.goal) {
            Ok(id) => id,
            Err(refusal) => return Answer::Refused(refusal),
        };
        if let Some(unknown) = g.scarves.iter().find(|scarf| self.book.scarf(scarf).is_none()) {
            return Answer::Refused(refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no scarf is called {unknown}")));
        }
        let home = match kept(&self.doc(), &HOME) {
            Ok(home) => home.garden.scarves,
            Err(refusal) => return Answer::Refused(refusal),
        };
        if let Some((role, scarf)) = g.roles.iter().find(|(_, scarf)| !g.scarves.contains(scarf) && !home.contains(scarf)) {
            return Answer::Refused(refused(RefusalKind::Invalid, format!("the role {role} is held in {scarf}, which {id} does not pick")));
        }
        let made = Kept {
            garden: Garden { id: id.clone(), name: g.name, goal: g.goal, end_condition: g.end_condition, end_met: false, scarves: g.scarves },
            roles: g.roles.into_iter().map(|(role, scarf)| (role, Role { scarf, holder: None })).collect(),
        };
        let written = self
            .write(|doc| match kept(doc, &id) {
                Ok(_) => Err(refused(RefusalKind::Invalid, format!("a garden is already called {id}"))),
                Err(_) => put(doc, &made),
            })
            .await;
        written.map_or_else(Answer::Refused, |()| Answer::Done(Done::new("garden", id.as_str())))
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

    /// Puts the live session `holder` in `role` of `g`, in place of any holder before it. One that
    /// ended is refused `Gone`; one nobody has `Unknown`, naming the closest live sessions.
    pub async fn bind(&self, g: &GardenId, role: &RoleName, holder: &SessionId) -> Answer {
        match self.sessions.get(&SessionRef::from(holder)) {
            Some(view) if view.state != SessionState::Archived => {}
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
        let picks = match self.picks(g) {
            Ok(picks) => picks,
            Err(refusal) => return Answer::Refused(refusal),
        };
        if !picks.contains(scarf) {
            let names: Vec<&str> = picks.iter().map(ScarfId::as_str).collect();
            return Answer::Refused(refused(RefusalKind::Invalid, format!("{g} does not pick {scarf}; it picks {}", names.join(", "))));
        }
        let spec = SpawnSpec { scarf: scarf.clone(), garden: g.clone(), by, program: None, credential: None, brief: Some(first), skills: Vec::new() };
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
        let garden = kept(&self.doc(), g)?;
        let bound = garden.roles.get(role).ok_or_else(|| no_role(&garden, role))?;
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
