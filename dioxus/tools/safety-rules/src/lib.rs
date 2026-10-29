//! Rule matching for the Safety gate: a gated call classified over the shared rules file (Pi's
//! `permissions.json`: its `bash` lists for commands, `tend.tend` for Tend's tools), a repository's
//! own rules that only tighten, a shell chain judged link by link, `denyAbsolute` first.

mod shell;

use std::path::{Path, PathBuf};
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{Map, Value, json};
use tend_sdk::wire::{CheckId, Control, Done, IdError};
use tend_sdk::{Answer, BoxFuture, Cx, Gated, GatedCall, Refusal, RefusalKind, Schema, SettingDecl, SettingId, Tool, ToolId, Toolset};

pub use shell::links;

const RULES_FILE: &str = "safety.rulesFile";
const UNMATCHED: &str = "No allow, deny or check rule matched.";
const UNVOUCHED: &str = "Substitution or redirection: a pattern cannot vouch for it.";
/// Where a repository keeps its own rules, under the call's working directory.
const OWN_RULES: &str = ".pi/permissions.json";

/// An id from a literal this crate spells; its tests parse every one.
fn id<T: std::str::FromStr<Err = IdError>>(text: &str) -> T {
    text.parse().unwrap_or_else(|error| panic!("{error}"))
}

/// One kind's pattern lists.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Tiers {
    #[serde(default)]
    pub allow: Vec<String>,
    #[serde(default)]
    pub deny: Vec<String>,
    #[serde(default)]
    pub check: Vec<String>,
    #[serde(default)]
    pub deny_absolute: Vec<String>,
}

/// The rules for a program's own commands and for calls to Tend's tools.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Rules {
    pub commands: Tiers,
    pub tools: Tiers,
}

const TIERS: [&str; 4] = ["allow", "deny", "check", "denyAbsolute"];
const OTHER_KINDS: [&str; 6] = ["edit", "read", "mcp", "tend", "web", "other"];

fn tiers(value: Option<&Value>, at: &str) -> Result<Tiers, String> {
    match value {
        None => Ok(Tiers::default()),
        Some(value) => {
            let tiers: Tiers = serde_json::from_value(value.clone()).map_err(|error| format!("{at}: {error}"))?;
            match [&tiers.allow, &tiers.deny, &tiers.check, &tiers.deny_absolute].iter().any(|list| list.iter().any(|p| p.trim().is_empty())) {
                true => Err(format!("{at} holds an empty pattern")),
                false => Ok(tiers),
            }
        }
    }
}

impl Rules {
    /// Reads the shared rules file whole: its `bash` lists (other `bash` keys are Pi's own) and
    /// `tend.tend`; any other key of `tend` must be a kind Pi knows.
    ///
    /// # Errors
    ///
    /// Words that name where the file is malformed.
    pub fn decode(file: &Value) -> Result<Rules, String> {
        let file = file.as_object().ok_or("the rules file must be a JSON object")?;
        let bash = match file.get("bash") {
            None => None,
            Some(Value::Object(bash)) => {
                Some(Value::Object(bash.iter().filter(|(key, _)| TIERS.contains(&key.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect::<Map<_, _>>()))
            }
            Some(_) => return Err("bash must be an object of pattern lists".to_owned()),
        };
        let tend = match file.get("tend") {
            None => Map::new(),
            Some(Value::Object(tend)) => tend.clone(),
            Some(_) => return Err("tend must be an object of kinds".to_owned()),
        };
        if let Some(stray) = tend.keys().find(|kind| !OTHER_KINDS.contains(&kind.as_str())) {
            return Err(format!("tend names no kind \"{stray}\""));
        }
        Ok(Rules { commands: tiers(bash.as_ref(), "bash")?, tools: tiers(tend.get("tend"), "tend.tend")? })
    }

    /// The rules a repository's own file adds: its deny, check and absolute deny lists. It never
    /// allows, so it can only tighten.
    ///
    /// # Errors
    ///
    /// As `decode`.
    pub fn narrowing(file: &Value) -> Result<Rules, String> {
        let own = Rules::decode(file)?;
        let tighten = |tiers: Tiers| Tiers { allow: Vec::new(), ..tiers };
        Ok(Rules { commands: tighten(own.commands), tools: tighten(own.tools) })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Tier {
    Allow,
    Check,
    Deny,
}

/// What the rules say of a call, and why.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Classified {
    pub tier: Tier,
    pub reason: String,
}

fn classified(tier: Tier, reason: impl Into<String>) -> Classified {
    Classified { tier, reason: reason.into() }
}

fn matches(pattern: &str, subject: &str, cwd: Option<&Path>) -> bool {
    match (pattern.contains("{cwd}"), cwd) {
        (true, None) => false,
        (true, Some(cwd)) => shell::glob(&pattern.replace("{cwd}", &cwd.to_string_lossy()), subject),
        (false, _) => shell::glob(pattern, subject),
    }
}

/// The most specific pattern that matches (a pattern with no `*` outranks any with one); at equal
/// specificity deny beats check beats allow. An absolute deny that matches outranks them all.
fn match_of(tiers: &Tiers, subject: &str, cwd: Option<&Path>) -> Option<Classified> {
    if let Some(absolute) = tiers.deny_absolute.iter().find(|p| matches(p, subject, cwd)) {
        return Some(classified(Tier::Deny, format!("Matched absolute deny {absolute}")));
    }
    let specificity = |p: &str| p.chars().filter(|c| *c != '*').count() + if p.contains('*') { 0 } else { 10_000 };
    [(Tier::Allow, &tiers.allow), (Tier::Deny, &tiers.deny), (Tier::Check, &tiers.check)]
        .into_iter()
        .flat_map(|(tier, list)| list.iter().filter(|p| matches(p, subject, cwd)).map(move |p| (specificity(p), tier, p)))
        .max_by_key(|(score, tier, _)| (*score, *tier))
        .map(|(_, tier, p)| classified(tier, format!("Matched {p}")))
}

/// The shared verdict, unless the narrowing one is stricter; a narrowing allow counts for nothing.
fn stricter(shared: Option<Classified>, narrow: Option<Classified>) -> Option<Classified> {
    match (shared, narrow.filter(|n| n.tier != Tier::Allow)) {
        (shared, None) => shared,
        (None, narrow) => narrow,
        (Some(shared), Some(narrow)) => Some(if narrow.tier > shared.tier { narrow } else { shared }),
    }
}

fn judged(tiers: &Tiers, narrow: Option<&Tiers>, subject: &str, cwd: Option<&Path>) -> Classified {
    stricter(match_of(tiers, subject, cwd), narrow.and_then(|n| match_of(n, subject, cwd))).unwrap_or_else(|| classified(Tier::Check, UNMATCHED))
}

/// What the rules say of `call`. A command is judged link by link: any denied link denies the
/// chain, any checked link checks it, and only a chain whose every link is allowed is allowed; a
/// link that substitutes or redirects is never allowed by a pattern. A tool call is judged whole,
/// as `<tool> <input>`.
pub fn classify(call: &GatedCall, rules: &Rules, narrow: Option<&Rules>) -> Classified {
    match &call.gated {
        Gated::Tool { tool, input } => judged(&rules.tools, narrow.map(|n| &n.tools), &format!("{tool} {input}"), None),
        Gated::Command { line, cwd } => {
            let links = shell::links(line);
            let verdicts: Vec<(&String, Classified)> = links
                .iter()
                .map(|link| {
                    let verdict = judged(&rules.commands, narrow.map(|n| &n.commands), link, Some(cwd));
                    match verdict.tier == Tier::Allow && shell::unvouchable(link) {
                        true => (link, classified(Tier::Check, UNVOUCHED)),
                        false => (link, verdict),
                    }
                })
                .collect();
            let chained = links.len() > 1;
            if let Some((link, denied)) = verdicts.iter().find(|(_, v)| v.tier == Tier::Deny) {
                return match chained {
                    true => classified(Tier::Deny, format!("{} (segment: {link})", denied.reason)),
                    false => denied.clone(),
                };
            }
            if let Some((_, checked)) = verdicts.iter().find(|(_, v)| v.tier == Tier::Check) {
                return checked.clone();
            }
            match (chained, verdicts.into_iter().next()) {
                (false, Some((_, only))) => only,
                _ => classified(Tier::Allow, "Every link of the chain is allowed."),
            }
        }
    }
}

async fn read_json(cx: &Cx, path: &Path) -> Result<Option<Value>, String> {
    match cx.world().files.read(path).await {
        Ok(bytes) => serde_json::from_slice(&bytes).map(Some).map_err(|error| format!("{} is not JSON: {error}", path.display())),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("{} cannot be read: {error}", path.display())),
    }
}

/// Classifies `call` over the shared rules file and, for a command, the rules of the repository
/// it runs in. A repository file that cannot be read checks every call made in it.
///
/// # Errors
///
/// `Invalid` when the shared rules file is not set, or cannot be read whole.
pub async fn classify_call(cx: &Cx, call: &GatedCall) -> Result<Classified, Refusal> {
    let invalid = |why: String| Refusal { kind: RefusalKind::Invalid, why };
    let path = cx
        .setting::<Option<String>>(&id(RULES_FILE))
        .map(PathBuf::from)
        .ok_or_else(|| invalid(format!("set {RULES_FILE} in Home's settings: the shared rules file")))?;
    let file = read_json(cx, &path).await.map_err(invalid)?.unwrap_or_else(|| json!({}));
    let rules = Rules::decode(&file).map_err(|why| invalid(format!("{}: {why}", path.display())))?;
    let Gated::Command { cwd, .. } = &call.gated else { return Ok(classify(call, &rules, None)) };
    let own = cwd.join(OWN_RULES);
    match read_json(cx, &own).await.and_then(|file| file.map(|file| Rules::narrowing(&file)).transpose()) {
        Ok(narrow) => Ok(classify(call, &rules, narrow.as_ref())),
        Err(why) => Ok(classified(Tier::Check, format!("The repository's own rules cannot be read ({why}), so every call in it is checked."))),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, untagged)]
enum ClassifyInput {
    Command { command: String, cwd: PathBuf },
    Tool { tool: String, input: Value },
}

struct ClassifyTool;

impl Tool for ClassifyTool {
    fn id(&self) -> ToolId {
        id("safety.classify")
    }

    fn input(&self) -> Schema {
        Schema(json!({
            "description": "What the shared rules say of a command ({command, cwd}) or a tool call ({tool, input}): allow, check or deny, and the rule that decided.",
            "oneOf": [
                { "type": "object", "required": ["command", "cwd"], "additionalProperties": false, "properties": { "command": { "type": "string" }, "cwd": { "type": "string" } } },
                { "type": "object", "required": ["tool", "input"], "additionalProperties": false, "properties": { "tool": { "type": "string" }, "input": {} } }
            ]
        }))
    }

    fn call<'a>(&'a self, cx: &'a Cx, input: Value) -> BoxFuture<'a, Answer> {
        Box::pin(async move {
            let refused = |why: String| Answer::Refused(Refusal { kind: RefusalKind::Invalid, why });
            let gated = match serde_json::from_value(input) {
                Ok(ClassifyInput::Command { command, cwd }) => Gated::Command { line: command, cwd },
                Ok(ClassifyInput::Tool { tool, input }) => match tool.parse() {
                    Ok(tool) => Gated::Tool { tool, input },
                    Err(error) => return refused(format!("{error}")),
                },
                Err(error) => return refused(error.to_string()),
            };
            let call = GatedCall { check: id::<CheckId>("classify"), caller: cx.caller().clone(), gated, at: cx.world().clock.wall() };
            match classify_call(cx, &call).await {
                Ok(c) => Answer::Done(Done::new("tier", format!("{:?}", c.tier).to_lowercase()).with("reason", c.reason)),
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

pub fn toolset() -> Toolset {
    Toolset {
        tools: vec![Arc::new(ClassifyTool)],
        settings: vec![SettingDecl {
            id: id::<SettingId>(RULES_FILE),
            label: "The shared rules file Safety judges by (Pi's permissions.json)".to_owned(),
            default: Value::Null,
            control: Control::Text,
        }],
        secrets: Vec::new(),
    }
}
