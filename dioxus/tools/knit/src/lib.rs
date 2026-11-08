//! Knitting: any agent proposes a new scarf or tool with `knit.propose`, and only the person locks
//! it in (README "Knitting"; 03 "Knitting"). A proposal grants nothing: it waits in this toolset's
//! store until Knitting, a code Tendy in Home, puts it to the person as an ask and settles it on
//! their answer with `knit.settle`. Locked in, it is source the person owns, written into their
//! library: a scarf as `scarves/<id>/scarf.json` and a `skills/<name>.md` per skill, read by the
//! daemon at its next start and picked by the garden it was proposed for alone; a tool as a crate
//! (`tools/<id>/Cargo.toml` and `src/lib.rs`) that runs once it is built into Tend. Layouts are not
//! knitting: a garden's Tendy saves components and templates with the board tools.

mod source;

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tend_sdk::wire::{Done, TemplateId};
use tend_sdk::world::{FileKind, Files};
use tend_sdk::{
    Answer, At, BoxFuture, Cx, GardenId, Hand, Refusal, RefusalKind, Scarf, ScarfId, Schema, SessionId, Skill, SkillName, Tool, ToolId, Toolset, ToolsetId,
};

pub use source::tool_source;

/// What a proposal may name, and where locked-in source goes: every tool and scarf this daemon is
/// compiled with, the tools an agent may knit into a scarf, and the person's library folder.
#[derive(Debug, Clone)]
pub struct Known {
    pub tools: BTreeSet<ToolId>,
    /// The tools some compiled agent scarf picks: all an agent's proposal may combine, so no knitted
    /// scarf grants a power only a code Tendy holds. The person's own edits in the library are not
    /// held to it.
    pub pickable: BTreeSet<ToolId>,
    pub scarves: BTreeSet<ScarfId>,
    pub library: PathBuf,
}

/// A scarf an agent proposes: a name, why, the tools it combines and the skills it wears.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ScarfPlan {
    pub name: String,
    pub why: String,
    pub tools: Vec<ToolId>,
    #[serde(default)]
    pub skills: Vec<SkillPlan>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SkillPlan {
    pub name: SkillName,
    pub text: String,
}

/// A tool an agent proposes: its id, why, what it does and what it takes, each input named with
/// what it is.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ToolPlan {
    pub name: ToolId,
    pub why: String,
    pub does: String,
    #[serde(default)]
    pub takes: BTreeMap<String, String>,
}

/// What is proposed: `{"scarf": {...}}` or `{"tool": {...}}`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Knit {
    Scarf(ScarfPlan),
    Tool(ToolPlan),
}

/// One proposal as the store keeps it, waiting for the person.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Proposal {
    pub id: String,
    pub by: SessionId,
    /// The garden it is for: the one its proposer works in.
    pub garden: GardenId,
    pub at: At,
    pub knit: Knit,
}

impl Proposal {
    /// The scarf id a scarf proposal takes, from its name.
    #[must_use]
    pub fn scarf_id(&self) -> Option<ScarfId> {
        match &self.knit {
            Knit::Scarf(plan) => id_of(&plan.name),
            Knit::Tool(_) => None,
        }
    }

    /// Where its source goes in `library` once it is locked in.
    #[must_use]
    pub fn folder(&self, library: &Path) -> PathBuf {
        match &self.knit {
            Knit::Scarf(plan) => library.join("scarves").join(id_of(&plan.name).map(|id| id.to_string()).unwrap_or_default()),
            Knit::Tool(plan) => library.join("tools").join(plan.name.as_str().replace('.', "-")),
        }
    }
}

/// What the person's answer does to a proposal.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Act {
    Lock,
    Discard,
}

/// A scarf the person locked in, as the daemon reads it back: the garden that picks it alone.
#[derive(Clone)]
pub struct Knitted {
    pub garden: GardenId,
    pub scarf: Scarf,
}

/// What `scarf.json` holds: the scarf as the person may edit it, its skills beside it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ScarfFile {
    name: String,
    garden: GardenId,
    why: String,
    tools: Vec<ToolId>,
    skills: Vec<SkillName>,
    proposed_by: SessionId,
    locked_at: At,
}

const KEY: &str = "proposal:";
const PROPOSE: ToolId = ToolId::from_static("knit.propose");
const PROPOSALS: ToolId = ToolId::from_static("knit.proposals");
const SETTLE: ToolId = ToolId::from_static("knit.settle");
/// The longest name a scarf or skill takes.
pub const MAX_NAME: usize = 40;
/// The longest why, skill text or description a proposal holds.
pub const MAX_TEXT: usize = 4_000;
/// The most proposals that wait at once; past it a proposal is refused until the person answers.
pub const MAX_WAITING: usize = 20;
/// The most tools a scarf combines or inputs a tool takes.
pub const MAX_LISTED: usize = 64;
/// The most skills a proposed scarf wears, each shown whole in the person's ask.
pub const MAX_SKILLS: usize = 8;
/// The longest why: one line, said after the lists, so it cannot hide or imitate them.
pub const MAX_WHY: usize = 300;

/// The tool every agent scarf lists.
pub const TOOLS: [ToolId; 1] = [PROPOSE];

fn refused(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

/// The scarf id a name takes: lowercase letters and digits, every other run a `-`.
#[must_use]
pub fn id_of(name: &str) -> Option<ScarfId> {
    let mut id = String::new();
    for c in name.trim().chars() {
        match c.is_ascii_alphanumeric() {
            true => id.push(c.to_ascii_lowercase()),
            false if !id.is_empty() && !id.ends_with('-') => id.push('-'),
            false => {}
        }
    }
    ScarfId::parse(id.trim_end_matches('-')).ok()
}

fn text(field: &str, said: &str) -> Result<String, Refusal> {
    let said = said.trim();
    if said.is_empty() || said.chars().count() > MAX_TEXT {
        return Err(refused(RefusalKind::Invalid, format!("{field} says it in 1 to {MAX_TEXT} characters")));
    }
    if !tool_verdicts::plain(said) {
        return Err(refused(
            RefusalKind::Invalid,
            format!("{field} is plain text the person reads whole: letters, digits, punctuation, spaces and line breaks"),
        ));
    }
    Ok(said.to_owned())
}

fn name(field: &str, said: &str) -> Result<String, Refusal> {
    let said = text(field, said)?;
    match said.chars().count() <= MAX_NAME && !said.contains('\n') {
        true => Ok(said),
        false => Err(refused(RefusalKind::Invalid, format!("{field} is one line of at most {MAX_NAME} characters"))),
    }
}

fn why(said: &str) -> Result<String, Refusal> {
    let said = text("why", said)?;
    match said.chars().count() <= MAX_WHY && !said.contains('\n') {
        true => Ok(said),
        false => Err(refused(RefusalKind::Invalid, format!("why is one line of at most {MAX_WHY} characters"))),
    }
}

fn listed(field: &str, count: usize) -> Result<(), Refusal> {
    match count <= MAX_LISTED {
        true => Ok(()),
        false => Err(refused(RefusalKind::Invalid, format!("{field} lists at most {MAX_LISTED}"))),
    }
}

/// `knit` as the person will read it: trimmed, plain, within its caps, naming only tools that
/// exist and an id no scarf or tool already has.
fn checked(knit: Knit, known: &Known) -> Result<Knit, Refusal> {
    match knit {
        Knit::Scarf(plan) => {
            let name = name("a scarf's name", &plan.name)?;
            let id = id_of(&name).ok_or_else(|| refused(RefusalKind::Invalid, "a scarf's name holds a Latin letter or digit, which its id is made of"))?;
            if known.scarves.contains(&id) {
                return Err(refused(RefusalKind::Denied, format!("a scarf {id} is already compiled in; propose another name")));
            }
            if plan.tools.is_empty() {
                return Err(refused(RefusalKind::Invalid, "a scarf combines at least one tool"));
            }
            listed("a scarf's tools", plan.tools.len())?;
            if plan.skills.len() > MAX_SKILLS {
                return Err(refused(RefusalKind::Invalid, format!("a scarf wears at most {MAX_SKILLS} skills")));
            }
            if let Some(unknown) = plan.tools.iter().find(|tool| !known.pickable.contains(tool)) {
                if known.tools.contains(unknown) {
                    return Err(refused(
                        RefusalKind::Denied,
                        format!("{unknown} is no agent scarf's to pick; a knitted scarf combines tools agent scarves pick"),
                    ));
                }
                let closest = tend_sdk::wire::closest(unknown.as_str(), known.pickable.iter().map(ToolId::as_str));
                return Err(refused(RefusalKind::Unknown { closest }, format!("no tool is called {unknown}; a scarf combines tools Tend has")));
            }
            let mut tools: Vec<ToolId> = Vec::new();
            plan.tools.into_iter().for_each(|tool| {
                if !tools.contains(&tool) {
                    tools.push(tool)
                }
            });
            let mut skills: Vec<SkillPlan> = Vec::new();
            for skill in plan.skills {
                if skills.iter().any(|kept| kept.name == skill.name) {
                    return Err(refused(RefusalKind::Invalid, format!("the skill {} is named twice", skill.name)));
                }
                let text = text(&format!("the skill {}", skill.name), &skill.text)?;
                skills.push(SkillPlan { name: skill.name, text });
            }
            Ok(Knit::Scarf(ScarfPlan { name, why: why(&plan.why)?, tools, skills }))
        }
        Knit::Tool(plan) => {
            if known.tools.contains(&plan.name) {
                return Err(refused(RefusalKind::Denied, format!("a tool {} is already compiled in; propose another name", plan.name)));
            }
            if !plan.name.as_str().contains('.') || plan.name.as_str().contains(':') {
                return Err(refused(RefusalKind::Invalid, "a tool's name is its toolset and its own, as `schema.diff`"));
            }
            listed("a tool's inputs", plan.takes.len())?;
            let mut takes = BTreeMap::new();
            for (input, what) in plan.takes {
                let input = name("an input's name", &input)?;
                if !input.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                    return Err(refused(RefusalKind::Invalid, format!("the input {input} is named with letters, digits and _ only")));
                }
                let what = text(&format!("the input {input}"), &what)?;
                takes.insert(input, what);
            }
            Ok(Knit::Tool(ToolPlan { name: plan.name, why: why(&plan.why)?, does: text("what it does", &plan.does)?, takes }))
        }
    }
}

fn keep(cx: &Cx, proposal: &Proposal) -> Result<(), Refusal> {
    let value = serde_json::to_value(proposal).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))?;
    cx.store().put(&format!("{KEY}{}", proposal.id), value).map_err(|fault| refused(RefusalKind::Unreachable, format!("the proposal was not kept: {fault:?}")))
}

/// Every proposal that waits, oldest first.
#[must_use]
pub fn waiting(cx: &Cx) -> Vec<Proposal> {
    let keys = cx.store().keys().into_iter().filter(|key| key.starts_with(KEY));
    let mut kept: Vec<Proposal> = keys.filter_map(|key| serde_json::from_value(cx.store().get(&key)?).ok()).collect();
    kept.sort_by_key(|proposal| proposal.at);
    kept
}

/// An agent's proposal: kept for the person, granting nothing.
fn propose(cx: &Cx, known: &Known, input: Value) -> Result<Answer, Refusal> {
    let Hand::Session(by) = &cx.caller().who else {
        return Err(refused(RefusalKind::Denied, "an agent proposes a scarf or tool; the person locks it in"));
    };
    let knit: Knit = serde_json::from_value(input).map_err(|error| {
        refused(
            RefusalKind::Invalid,
            format!(
                "{error}: a proposal is {{\"scarf\": {{\"name\", \"why\", \"tools\", \"skills\"}}}} or {{\"tool\": {{\"name\", \"why\", \"does\", \"takes\"}}}}"
            ),
        )
    })?;
    let knit = checked(knit, known)?;
    let waiting = waiting(cx);
    if waiting.len() >= MAX_WAITING {
        return Err(refused(RefusalKind::Denied, format!("{MAX_WAITING} proposals already wait for the person; propose again once they answer")));
    }
    let proposal = Proposal { id: format!("knit-{}", cx.world().ids.mint()), by: by.clone(), garden: cx.garden_worked(), at: cx.world().clock.wall(), knit };
    let folder = proposal.folder(&known.library);
    if waiting.iter().any(|other| other.folder(&known.library) == folder) {
        return Err(refused(RefusalKind::Denied, "the same scarf or tool is already proposed; it waits for the person"));
    }
    keep(cx, &proposal)?;
    Ok(Answer::Done(Done::new("proposal", proposal.id).with("says", "It waits for the person, who locks it in or discards it; you hear which.")))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SettleInput {
    proposal: String,
    act: Act,
}

async fn write(files: &dyn Files, path: &Path, body: String) -> Result<(), Refusal> {
    let unwritten = |error: std::io::Error| refused(RefusalKind::Unreachable, format!("{} could not be written: {error}", path.display()));
    if let Some(parent) = path.parent() {
        files.create_dir_all(parent).await.map_err(unwritten)?;
    }
    files.write_atomic(path, tend_sdk::world::Bytes::from(body)).await.map_err(unwritten)
}

/// Writes `proposal` into the library as source the person owns; refused, writing nothing, when
/// something is already there.
async fn lock_in(cx: &Cx, known: &Known, proposal: &Proposal) -> Result<PathBuf, Refusal> {
    let files = cx.world().files.clone();
    let folder = proposal.folder(&known.library);
    if !matches!(files.kind(&folder).await, Ok(FileKind::Missing) | Err(_)) {
        return Err(refused(RefusalKind::Denied, format!("{} is already in your library; nothing was written", folder.display())));
    }
    let callsign = cx.roster().get(&proposal.by).map_or_else(|| proposal.by.to_string(), |entry| entry.callsign.clone());
    let now = cx.world().clock.wall();
    match &proposal.knit {
        Knit::Scarf(plan) => {
            let file = ScarfFile {
                name: plan.name.clone(),
                garden: proposal.garden.clone(),
                why: plan.why.clone(),
                tools: plan.tools.clone(),
                skills: plan.skills.iter().map(|skill| skill.name.clone()).collect(),
                proposed_by: proposal.by.clone(),
                locked_at: now,
            };
            let json = serde_json::to_string_pretty(&file).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))?;
            for skill in &plan.skills {
                write(files.as_ref(), &folder.join("skills").join(format!("{}.md", skill.name)), format!("{}\n", skill.text)).await?;
            }
            write(files.as_ref(), &folder.join("scarf.json"), format!("{json}\n")).await?;
        }
        Knit::Tool(plan) => {
            let crate_name = format!("tool-{}", plan.name.as_str().replace(['.', '_'], "-").to_ascii_lowercase());
            write(files.as_ref(), &folder.join("Cargo.toml"), source::manifest(&crate_name)).await?;
            write(files.as_ref(), &folder.join("src").join("lib.rs"), tool_source(plan, &callsign, now)).await?;
        }
    }
    Ok(folder)
}

/// Locks in or discards a proposal on the person's answer: Knitting's own call, never an agent's.
async fn settle(cx: &Cx, known: &Known, input: Value) -> Result<Answer, Refusal> {
    if !matches!(cx.caller().who, Hand::Tendy(_) | Hand::Tend) {
        return Err(refused(RefusalKind::Denied, "only the person's answer to Knitting's ask locks in or discards a proposal"));
    }
    let asked: SettleInput = serde_json::from_value(input).map_err(|error| refused(RefusalKind::Invalid, error.to_string()))?;
    let key = format!("{KEY}{}", asked.proposal);
    let proposal: Proposal = cx
        .store()
        .get(&key)
        .and_then(|kept| serde_json::from_value(kept).ok())
        .ok_or_else(|| refused(RefusalKind::Unknown { closest: Vec::new() }, format!("no proposal {} waits", asked.proposal)))?;
    let written = match asked.act {
        Act::Lock => Some(lock_in(cx, known, &proposal).await?),
        Act::Discard => None,
    };
    cx.store().remove(&key).map_err(|fault| refused(RefusalKind::Unreachable, format!("{fault:?}")))?;
    let done = Done::new("proposal", json!(proposal));
    Ok(Answer::Done(match written {
        Some(folder) => done.with("locked", folder.display().to_string()),
        None => done.with("discarded", true),
    }))
}

#[derive(Clone, Copy)]
enum Which {
    Propose,
    Proposals,
    Settle,
}

struct KnitTool {
    which: Which,
    known: Arc<Known>,
}

impl Tool for KnitTool {
    fn id(&self) -> ToolId {
        match self.which {
            Which::Propose => PROPOSE,
            Which::Proposals => PROPOSALS,
            Which::Settle => SETTLE,
        }
    }

    fn input(&self) -> Schema {
        let text = json!({ "type": "string" });
        let list = |items: Value| json!({ "type": "array", "items": items });
        let (description, properties, required) = match self.which {
            Which::Propose => (
                "Proposes a new scarf, for the garden you work in alone, or a new tool, for the person to lock in. A scarf names the tools it combines (tools Tend has) and the skills it wears; a tool says what it does and the inputs it takes. Nothing runs it: the person is asked, and you hear by mail whether they locked it in or discarded it. Not for layouts: save those with the board tools.",
                json!({
                    "scarf": {
                        "type": "object",
                        "properties": { "name": text, "why": text, "tools": list(text.clone()), "skills": list(json!({ "type": "object", "properties": { "name": text, "text": text }, "required": ["name", "text"], "additionalProperties": false })) },
                        "required": ["name", "why", "tools"],
                        "additionalProperties": false,
                    },
                    "tool": {
                        "type": "object",
                        "properties": { "name": text, "why": text, "does": text, "takes": { "type": "object", "additionalProperties": text } },
                        "required": ["name", "why", "does"],
                        "additionalProperties": false,
                    },
                }),
                json!([]),
            ),
            Which::Proposals => ("Lists the scarves and tools proposed that wait for the person, oldest first.", json!({}), json!([])),
            Which::Settle => (
                "Locks in or discards a proposal on the person's own answer to Knitting's ask.",
                json!({ "proposal": text, "act": { "type": "string", "enum": ["lock", "discard"] } }),
                json!(["proposal", "act"]),
            ),
        };
        Schema(json!({ "type": "object", "description": description, "properties": properties, "required": required, "additionalProperties": false }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            let answered = match self.which {
                Which::Propose => propose(cx, &self.known, input),
                Which::Proposals => Ok(Answer::Done(Done::new("proposals", json!(waiting(cx))))),
                Which::Settle => settle(cx, &self.known, input).await,
            };
            answered.unwrap_or_else(Answer::Refused)
        })
    }

    fn only_reads(&self) -> bool {
        matches!(self.which, Which::Proposals)
    }
}

/// The knitting toolset over `known`.
#[must_use]
pub fn toolset(known: Known) -> Toolset {
    let known = Arc::new(known);
    let tools = [Which::Propose, Which::Proposals, Which::Settle].map(|which| Arc::new(KnitTool { which, known: known.clone() }) as Arc<dyn Tool>);
    Toolset { id: ToolsetId::from_static("knit"), tools: tools.to_vec(), settings: Vec::new(), secrets: Vec::new() }
}

/// Every scarf the person locked into `known.library`, each for the garden that picks it alone; and
/// why each folder that does not make one was left out: unreadable, naming a tool this build lacks,
/// or taking the id of a compiled scarf. The person's edits stand, read as they are.
pub async fn knitted(files: &dyn Files, known: &Known) -> (Vec<Knitted>, Vec<String>) {
    let (mut made, mut left) = (Vec::new(), Vec::new());
    let Ok(folders) = files.list(&known.library.join("scarves")).await else { return (made, left) };
    for folder in folders {
        match scarf_in(files, known, &folder).await {
            Ok(knitted) if made.iter().any(|other: &Knitted| other.scarf.id == knitted.scarf.id) => {
                left.push(format!("{}: another folder already makes {}", folder.display(), knitted.scarf.id));
            }
            Ok(knitted) => made.push(knitted),
            Err(why) => left.push(format!("{}: {why}", folder.display())),
        }
    }
    (made, left)
}

async fn scarf_in(files: &dyn Files, known: &Known, folder: &Path) -> Result<Knitted, String> {
    let bytes = files.read(&folder.join("scarf.json")).await.map_err(|error| format!("scarf.json does not read: {error}"))?;
    let file: ScarfFile = serde_json::from_slice(&bytes).map_err(|error| format!("scarf.json does not read: {error}"))?;
    let id = id_of(&file.name).ok_or_else(|| format!("the name {} makes no id", file.name))?;
    if known.scarves.contains(&id) {
        return Err(format!("{id} is a compiled scarf's id"));
    }
    if let Some(unknown) = file.tools.iter().find(|tool| !known.tools.contains(tool)) {
        return Err(format!("it names {unknown}, which this build has no tool for"));
    }
    let mut skills = Vec::new();
    for skill in &file.skills {
        let body = files.read(&folder.join("skills").join(format!("{skill}.md"))).await.map_err(|error| format!("the skill {skill} does not read: {error}"))?;
        skills.push(Skill { name: skill.clone(), body: String::from_utf8_lossy(&body).trim_end().to_owned() });
    }
    let scarf = Scarf {
        id: id.clone(),
        code_only: false,
        tools: file.tools,
        rules: Vec::new(),
        skills,
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
        helpers: vec![id],
    };
    Ok(Knitted { garden: file.garden, scarf })
}
