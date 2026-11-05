//! Declared settings and secrets: what each toolset and scarf declares, Home's choice of each and a
//! garden's own, and the one write procedure every setting is changed through. A scarf's fence is a
//! setting like any other, kept in Home alone (F9). A secret is a declared setting kept in Home and
//! handed out only by `Settings::secret`, to the toolset that declared it. Every choice lives in the
//! state document (D1).

use std::collections::BTreeMap;
use std::collections::btree_map::Entry;
use std::fmt;
use std::sync::Arc;

use serde::de::DeserializeOwned;
use serde_json::Value;
use tend_sdk::wire::{HOME, ListedSetting, Setting, closest};
use tend_sdk::{Answer, Control, Done, GardenId, Refusal, RefusalKind, Scarf, ScarfId, SettingId, SettingValue, Toolset, ToolsetId};
use tend_state::{Change, Doc, Key, Writer};

/// Where a choice is made: Home's, which every garden reads, or one garden's own.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Scope {
    Home,
    Garden(GardenId),
}

/// A secret's value. It never prints.
#[derive(Clone, PartialEq, Eq)]
pub struct Secret(String);

impl Secret {
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Secret(..)")
    }
}

/// Who a choice reaches.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Reach {
    /// Home's, which a garden reads until it chooses its own.
    Inherited,
    /// Chosen in Home alone: a fence, a secret or the person's defaults.
    HomeOnly,
    /// Chosen by each garden for itself: no garden reads another's, not even Home's.
    GardenAlone,
}

struct Declared {
    label: String,
    default: Value,
    control: Control,
    reach: Reach,
    /// The toolset that declared it, the one reader of its secret.
    toolset: Option<ToolsetId>,
}

/// A garden and those above it, nearest first: the way a garden's reads look upward.
pub type Upward = Arc<dyn Fn(&GardenId) -> Vec<GardenId> + Send + Sync>;

pub struct Settings {
    writer: Arc<Writer>,
    declared: BTreeMap<SettingId, Declared>,
    /// How a garden finds the gardens above it, once the gardens are open; until then each reads
    /// its own choice and Home's.
    upward: std::sync::OnceLock<Upward>,
}

fn refused(kind: RefusalKind, why: String) -> Answer {
    Answer::Refused(Refusal { kind, why })
}

fn key(at: &Scope, id: &SettingId) -> Option<Key> {
    let text = match at {
        Scope::Home => format!("settings/home/{id}"),
        Scope::Garden(garden) => format!("settings/gardens/{garden}/{id}"),
    };
    Key::parse(&text).ok()
}

/// The choice kept at `at`; one that cannot be read is dropped, its one warning given at load (KI-31).
fn chosen(doc: &Doc, at: &Scope, id: &SettingId) -> Option<Value> {
    doc.get::<Value>(&key(at, id)?).ok().flatten().map(|value| (*value).clone())
}

/// The secret `id` as given in Home, if it is.
fn given(doc: &Doc, id: &SettingId) -> Option<Secret> {
    chosen(doc, &Scope::Home, id)?.as_str().map(|text| Secret(text.to_owned()))
}

/// The choice a garden sees, given `path`, that garden and those above it, nearest first: the
/// nearest choice along it, else Home's. A garden alone sees only its own, and a setting chosen in
/// Home alone only Home's. A path starting at Home is Home's; an empty one, a garden whose way up
/// is unknown, reads a setting chosen alone as its default, never Home's.
fn seen(doc: &Doc, path: &[GardenId], id: &SettingId, declared: &Declared) -> Option<Value> {
    let home = || chosen(doc, &Scope::Home, id);
    let own = |garden: &GardenId| chosen(doc, &Scope::Garden(garden.clone()), id);
    let mut below_home = path.iter().take_while(|garden| **garden != HOME);
    match declared.reach {
        Reach::HomeOnly => home(),
        Reach::GardenAlone => match path.first() {
            Some(garden) if *garden == HOME => home(),
            Some(garden) => own(garden),
            None => None,
        },
        Reach::Inherited => below_home.find_map(own).or_else(home),
    }
}

/// Whether `id` names its owner: it is the owner's name, or sits in its `<owner>.` namespace.
fn in_namespace(id: &SettingId, owner: &str) -> bool {
    id.as_str().strip_prefix(owner).is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
}

/// Whether `id` is a fence id (`fence` or `fence.…`), which only Tend declares.
fn is_fence(id: &SettingId) -> bool {
    id.as_str() == "fence" || id.as_str().starts_with("fence.")
}

/// Records one declaration by `owner` (kind and name: `("toolset", "hours")`), refusing a fence id,
/// one outside the owner's namespace, or a second declaration of an id already taken.
fn declare(into: &mut BTreeMap<SettingId, Declared>, id: &SettingId, decl: Declared, owner: (&str, &str)) -> Result<(), Refusal> {
    let refuse = |why| Refusal { kind: RefusalKind::Invalid, why };
    let (kind, name) = owner;
    if is_fence(id) {
        return Err(refuse(format!("the {kind} {name} declares {id}, a fence id, which only Tend declares, one per scarf")));
    }
    if !in_namespace(id, name) {
        return Err(refuse(format!("the {kind} {name} declares {id}, outside its own {name}. namespace")));
    }
    match into.entry(id.clone()) {
        Entry::Vacant(slot) => {
            slot.insert(decl);
            Ok(())
        }
        Entry::Occupied(_) => Err(refuse(format!("the setting {id} is declared twice; one id has one declaration"))),
    }
}

/// What the toolsets and scarves declare, checked, before any writer holds their choices.
pub struct Declarations(BTreeMap<SettingId, Declared>);

impl Declarations {
    /// The settings and secrets `toolsets` and `scarves` declare, and one fence per scarf.
    ///
    /// # Errors
    ///
    /// `Invalid`, naming the id, when a toolset or scarf declares a `fence.` id or an id outside its
    /// own namespace, or one id is declared twice: no declaration quietly takes over
    /// a fence or another owner's setting, and no load is settled by whichever declaration loaded
    /// first.
    pub fn of(toolsets: &[Toolset], scarves: &[Scarf]) -> Result<Declarations, Refusal> {
        let mut declared = BTreeMap::new();
        let owners = toolsets
            .iter()
            .map(|set| (("toolset", set.id.as_str()), Some(&set.id), &set.settings, &set.secrets))
            .chain(scarves.iter().map(|scarf| (("scarf", scarf.id.as_str()), None, &scarf.settings, &scarf.secrets)));
        for (owner, toolset, settings, secrets) in owners {
            for decl in settings {
                let kept = Declared {
                    label: decl.label.clone(),
                    default: decl.default.clone(),
                    control: decl.control.clone(),
                    reach: Reach::Inherited,
                    toolset: None,
                };
                declare(&mut declared, &decl.id, kept, owner)?;
            }
            for decl in secrets {
                let kept =
                    Declared { label: decl.label.clone(), default: Value::Null, control: Control::Secret, reach: Reach::HomeOnly, toolset: toolset.cloned() };
                declare(&mut declared, &decl.id, kept, owner)?;
            }
        }
        for scarf in scarves {
            if let Some(fence) = Settings::fence_of(&scarf.id) {
                declared.entry(fence).or_insert(Declared {
                    label: format!("{}'s fence", scarf.id),
                    default: Value::Null,
                    control: Control::Json,
                    reach: Reach::HomeOnly,
                    toolset: None,
                });
            }
        }
        Ok(Declarations(declared))
    }

    /// These settings too are chosen in Home alone: what Tend reads for all of Home, which no garden
    /// could change for itself.
    #[must_use]
    pub fn home_alone(mut self, ids: &[SettingId]) -> Declarations {
        self.0.iter_mut().filter(|(id, _)| ids.contains(id)).for_each(|(_, declared)| declared.reach = Reach::HomeOnly);
        self
    }

    /// Each garden chooses these for itself alone: a garden reads its own choice or the default, and
    /// never Home's.
    #[must_use]
    pub fn garden_alone(mut self, ids: &[SettingId]) -> Declarations {
        self.0.iter_mut().filter(|(id, _)| ids.contains(id)).for_each(|(_, declared)| declared.reach = Reach::GardenAlone);
        self
    }
}

impl Settings {
    /// [`Declarations::of`] `toolsets` and `scarves`, with their choices kept by `writer`.
    ///
    /// # Errors
    ///
    /// As [`Declarations::of`].
    pub fn new(writer: Arc<Writer>, toolsets: &[Toolset], scarves: &[Scarf]) -> Result<Settings, Refusal> {
        Ok(Settings::on(writer, Declarations::of(toolsets, scarves)?))
    }

    /// The `declared` settings, with their choices kept by `writer`.
    pub fn on(writer: Arc<Writer>, declared: Declarations) -> Settings {
        let doc = writer.watch().borrow().clone();
        for (key, error) in doc.keys("settings").filter_map(|key| doc.get::<Value>(key).err().map(|error| (key, error))) {
            tracing::warn!(key = key.as_str(), %error, "a kept choice could not be read; it is dropped");
        }
        Settings { writer, declared: declared.0, upward: std::sync::OnceLock::new() }
    }

    /// The setting that holds `scarf`'s fence: the programs it may run, the credential kinds allowed
    /// per program, and the providers it must never reach. C2's setting grammar holds `fence.` before
    /// every scarf id, so this is `None` for no scarf.
    pub fn fence_of(scarf: &ScarfId) -> Option<SettingId> {
        SettingId::parse(format!("fence.{scarf}")).ok()
    }

    /// From now on a garden reads its settings along `upward`: its own choice, else the nearest
    /// garden's above it, else Home's. Set once, when the gardens open.
    pub fn look_upward(&self, upward: Upward) {
        let _ = self.upward.set(upward);
    }

    /// The gardens `at` reads along, nearest first: Home alone for Home, none for a garden whose way
    /// up is unknown.
    fn path(&self, at: &Scope) -> Vec<GardenId> {
        match (at, self.upward.get()) {
            (Scope::Home, _) => vec![HOME],
            (Scope::Garden(garden), Some(upward)) => upward(garden),
            (Scope::Garden(garden), None) => vec![garden.clone()],
        }
    }

    /// The setting as `garden` sees it: its own choice, else the nearest above it, else Home's,
    /// beside the declared default. `None` when nothing declares it, or when it is a secret: a secret
    /// is handed out only through [`Settings::secret`], never through this read.
    pub fn value(&self, garden: &GardenId, id: &SettingId) -> Option<SettingValue> {
        let declared = self.declared.get(id)?;
        if declared.control == Control::Secret {
            return None;
        }
        let doc = self.writer.watch().borrow().clone();
        Some(SettingValue { chosen: seen(&doc, &self.path(&Scope::Garden(garden.clone())), id, declared), default: declared.default.clone() })
    }

    /// Every declared setting, secret and fence as `at` sees it: the choice made there, else the one
    /// inherited, else the default. A secret's value is always null; whether it is given reads from
    /// `signins_needed`.
    pub fn list(&self, at: &Scope) -> Vec<Setting> {
        let doc = self.writer.watch().borrow().clone();
        let path = self.path(at);
        let value = |id, declared: &Declared| match declared.control {
            Control::Secret => Value::Null,
            _ => seen(&doc, &path, id, declared).unwrap_or_else(|| declared.default.clone()),
        };
        self.declared
            .iter()
            .map(|(id, declared)| Setting {
                id: id.clone(),
                path: Vec::new(),
                label: declared.label.clone(),
                value: value(id, declared),
                control: declared.control.clone(),
            })
            .collect()
    }

    /// What `garden` may choose for itself, each as it reads there, marked `chosen` when the choice
    /// is its own; anything else it reads from Home. What Home alone holds is not among them.
    pub fn own(&self, garden: &GardenId) -> Vec<ListedSetting> {
        let at = Scope::Garden(garden.clone());
        let doc = self.writer.watch().borrow().clone();
        let may = self.list(&at).into_iter().filter(|setting| self.declared.get(&setting.id).is_some_and(|declared| declared.reach != Reach::HomeOnly));
        may.map(|setting| ListedSetting { chosen: chosen(&doc, &at, &setting.id).is_some(), setting }).collect()
    }

    /// Forgets every choice `garden` made, so a later garden of its name starts with Home's.
    ///
    /// # Errors
    ///
    /// `Unreachable` when the write fails; the choices stay.
    pub async fn forget(&self, garden: &GardenId) -> Result<(), Refusal> {
        let folder = format!("settings/gardens/{garden}");
        let forgot = self.writer.commit(|doc| {
            for key in doc.keys(&folder).cloned().collect::<Vec<_>>() {
                doc.remove(&key);
            }
            Change::Write
        });
        forgot.await.map(|_| ()).map_err(|fault| Refusal { kind: RefusalKind::Unreachable, why: fault.to_string() })
    }

    /// The setting as `garden` reads it, as `T`.
    ///
    /// # Errors
    ///
    /// `Unknown` when nothing declares `id`; `Invalid` when `id` is a secret (a secret is read only
    /// through [`Settings::secret`]) or, naming the setting and never repeating a text choice, when
    /// the value does not read as `T`.
    pub fn read<T: DeserializeOwned>(&self, garden: &GardenId, id: &SettingId) -> Result<T, Refusal> {
        if self.declared.get(id).is_some_and(|declared| declared.control == Control::Secret) {
            return Err(Refusal { kind: RefusalKind::Invalid, why: format!("{id} is a secret; read it through secret()") });
        }
        let Some(value) = self.value(garden, id) else {
            return Err(Refusal { kind: RefusalKind::Unknown { closest: self.closest(id) }, why: format!("nothing declares the setting {id}") });
        };
        serde_json::from_value(value.chosen.unwrap_or(value.default)).map_err(|_| Refusal {
            kind: RefusalKind::Invalid,
            why: format!("the value chosen for {id} does not read as that setting; choose it again in settings"),
        })
    }

    /// Writes `v` at `path` inside the setting `id`, as chosen at `at`: the whole setting when `path`
    /// is empty, where null clears the choice. A place the setting does not hold, or a value its
    /// field cannot write, is refused `Invalid`; so is a garden's choice of a setting Home alone
    /// holds.
    pub async fn write(&self, at: Scope, id: &SettingId, path: &[String], v: Value) -> Answer {
        let Some(declared) = self.declared.get(id) else {
            return refused(RefusalKind::Unknown { closest: self.closest(id) }, format!("nothing declares the setting {id}"));
        };
        if declared.reach == Reach::HomeOnly && at != Scope::Home {
            return refused(RefusalKind::Invalid, format!("{id} is chosen once, in Home's settings, for every garden"));
        }
        let Some(at_key) = key(&at, id) else {
            return refused(RefusalKind::Invalid, format!("{id} cannot be kept under that garden"));
        };
        let up = self.path(&at);
        let mut answer = Answer::Done(Done::new("written", id.as_str()));
        let committed = self
            .writer
            .commit(|doc| {
                if path.is_empty() && v.is_null() {
                    doc.remove(&at_key);
                    answer = Answer::Done(Done::new("cleared", id.as_str()));
                    return Change::Write;
                }
                let now = seen(doc, &up, id, declared).unwrap_or_else(|| declared.default.clone());
                let Some(whole) = Setting::write(now, path, v) else {
                    answer = refused(RefusalKind::Invalid, format!("{id} holds no place at {}", path.join(".")));
                    return Change::Discard;
                };
                if !declared.control.can_write(&whole) {
                    answer = refused(RefusalKind::Invalid, format!("{id} cannot take that value"));
                    return Change::Discard;
                }
                match doc.put(at_key, whole) {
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

    /// The secret `id`, once the person has given it, for the toolset `by` that declared it; any
    /// other reader gets none.
    pub fn secret(&self, by: &ToolsetId, id: &SettingId) -> Option<Secret> {
        self.declared.get(id).filter(|declared| declared.control == Control::Secret && declared.toolset.as_ref() == Some(by))?;
        let doc = self.writer.watch().borrow().clone();
        given(&doc, id)
    }

    /// The declared secrets nobody has given yet: the sign-ins a tool still needs.
    pub fn signins_needed(&self) -> Vec<SettingId> {
        let doc = self.writer.watch().borrow().clone();
        self.declared.iter().filter(|(id, declared)| declared.control == Control::Secret && given(&doc, id).is_none()).map(|(id, _)| id.clone()).collect()
    }

    fn closest(&self, id: &SettingId) -> Vec<String> {
        closest(id.as_str(), self.declared.keys().map(SettingId::as_str))
    }
}
