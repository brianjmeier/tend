//! Rule matching for the Safety gate, ported from the TS Safety's `stations/safety/rules.ts`: a
//! gated call classified over the shared rules file (Pi's `permissions.json`: its `bash` lists for
//! commands, `tend.<kind>` for a program's own tool calls of that kind and `tend.tend` for Tend's
//! tools), a repository's own rules that only tighten a command, a shell chain judged link by link,
//! `denyAbsolute` first.

mod shell;

/// The links of a shell chain as the rules read them, so another reader splits a line the same way.
pub use shell::links;

use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use serde::Deserialize;
use serde_json::{Map, Value, json};
use tend_sdk::wire::{CheckId, Control, Done};
use tend_sdk::world::Bytes;
use tend_sdk::{Answer, BoxFuture, CallKind, Cx, Gated, GatedCall, Refusal, RefusalKind, Schema, SettingDecl, SettingId, Tool, ToolId, Toolset, ToolsetId};

pub const RULES_FILE: SettingId = SettingId::from_static("safety.rulesFile");
const UNMATCHED: &str = "No allow, deny or check rule matched.";
const UNVOUCHED: &str = "Substitution, redirection or words only the shell can read: a pattern cannot vouch for it.";
/// The rules a fresh install starts on, written once by the daemon that composes it.
pub const STARTER: &str = include_str!("starter-rules.json");
/// Where a fresh install keeps them, under its data folder; the starter refuses an agent's edit of it.
pub const STARTER_AT: &str = "safety/rules.json";
const UNREAD: &str = "The call names what it acts on in a way the rules cannot read.";
/// Where a repository keeps its own rules, under the call's working directory.
const OWN_RULES: &str = ".pi/permissions.json";

/// One kind's pattern lists.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Tiers {
    pub allow: Vec<String>,
    pub deny: Vec<String>,
    pub check: Vec<String>,
    pub deny_absolute: Vec<String>,
}

/// The rules for a program's own commands, for each kind of a program's own tool calls, and for
/// calls to Tend's tools.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Rules {
    pub commands: Tiers,
    pub program: BTreeMap<CallKind, Tiers>,
    pub tools: Tiers,
}

const TIERS: [&str; 4] = ["allow", "deny", "check", "denyAbsolute"];
const PROGRAM_KINDS: [CallKind; 5] = [CallKind::Edit, CallKind::Read, CallKind::Mcp, CallKind::Web, CallKind::Other];
/// A list of non-blank patterns, or `None`.
fn patterns(value: &Value) -> Option<Vec<String>> {
    value.as_array()?.iter().map(|p| p.as_str().filter(|p| !p.trim().is_empty()).map(str::to_owned)).collect()
}

fn tiers(value: Option<&Value>, at: &str) -> Result<Tiers, String> {
    let Some(value) = value else { return Ok(Tiers::default()) };
    let tiers = value.as_object().ok_or_else(|| format!("{at} must be an object of pattern lists"))?;
    if let Some(stray) = tiers.keys().find(|key| !TIERS.contains(&key.as_str())) {
        return Err(format!("{at} takes allow, deny, check and denyAbsolute, not \"{stray}\""));
    }
    let list = |tier: &str| tiers.get(tier).map_or(Ok(Vec::new()), |list| patterns(list).ok_or_else(|| format!("{at}.{tier} must be a list of patterns")));
    Ok(Tiers { allow: list("allow")?, deny: list("deny")?, check: list("check")?, deny_absolute: list("denyAbsolute")? })
}

impl Rules {
    /// Reads the shared rules file whole: its `bash` lists (other `bash` keys are Pi's own) and
    /// every kind under `tend`, of which a Rust gated call is judged by `tend.tend`.
    ///
    /// # Errors
    ///
    /// Words that name where the file is malformed.
    pub fn decode(file: &Value) -> Result<Rules, String> {
        let file = file.as_object().ok_or("The rules file must be a JSON object.")?;
        let bash = match file.get("bash") {
            None => None,
            Some(Value::Object(bash)) => {
                Some(Value::Object(bash.iter().filter(|(key, _)| TIERS.contains(&key.as_str())).map(|(k, v)| (k.clone(), v.clone())).collect()))
            }
            Some(_) => return Err("bash must be an object of pattern lists".to_owned()),
        };
        let commands = tiers(bash.as_ref(), "bash")?;
        let no_kinds = Map::new();
        let tend = match file.get("tend") {
            None => &no_kinds,
            Some(Value::Object(tend)) => tend,
            Some(_) => return Err("tend must be an object of kinds".to_owned()),
        };
        if let Some(stray) = tend.keys().find(|kind| *kind != "tend" && !PROGRAM_KINDS.iter().any(|known| known.key() == kind.as_str())) {
            return Err(format!("tend names no kind \"{stray}\""));
        }
        let program =
            PROGRAM_KINDS.into_iter().map(|kind| Ok((kind, tiers(tend.get(kind.key()), &format!("tend.{}", kind.key()))?))).collect::<Result<_, String>>()?;
        Ok(Rules { commands, program, tools: tiers(tend.get("tend"), "tend.tend")? })
    }

    /// A repository's own rules, as TS's `withProject` takes them: the deny, check and absolute
    /// deny lists of its `bash`, never an allow and nothing for a tool call. `None` when its `bash`
    /// is not well formed, which leaves the shared rules to decide alone.
    pub fn narrowing(file: &Value) -> Option<Rules> {
        let no_bash = Map::new();
        let bash = match file.as_object()?.get("bash") {
            None => &no_bash,
            Some(Value::Object(bash)) => bash,
            Some(_) => return None,
        };
        let list = |key: &str| bash.get(key).map_or(Some(Vec::new()), patterns);
        list("allow")?;
        list("pushAllowBranches")?;
        Some(Rules {
            commands: Tiers { allow: Vec::new(), deny: list("deny")?, check: list("check")?, deny_absolute: list("denyAbsolute")? },
            ..Rules::default()
        })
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

/// A pattern as it stands for this call: `~/` at its start is the person's home, `{cwd}` the call's
/// working directory, and a `{cwd}` pattern matches nothing when the call has none.
fn matches(pattern: &str, subject: &str, cwd: Option<&Path>, home: &str) -> bool {
    if pattern.contains("{cwd}") && cwd.is_none() {
        return false;
    }
    let rooted = match pattern.strip_prefix('~') {
        Some(rest) if rest.starts_with('/') => format!("{home}{rest}"),
        _ => pattern.to_owned(),
    };
    match cwd {
        Some(cwd) => shell::glob(&rooted.replace("{cwd}", &cwd.to_string_lossy()), subject),
        None => shell::glob(&rooted, subject),
    }
}

/// The absolute deny that matches, when one does.
fn absolute_of(tiers: &Tiers, subject: &str, cwd: Option<&Path>, home: &str) -> Option<Classified> {
    let absolute = tiers.deny_absolute.iter().find(|p| matches(p, subject, cwd, home))?;
    Some(classified(Tier::Deny, format!("Matched absolute deny {absolute}")))
}

/// The most specific pattern that matches (a pattern with no `*` outranks any with one); at equal
/// specificity deny beats check beats allow, then the pattern listed first. An absolute deny that
/// matches outranks them all.
fn match_of(tiers: &Tiers, subject: &str, cwd: Option<&Path>, home: &str) -> Option<Classified> {
    if let Some(absolute) = absolute_of(tiers, subject, cwd, home) {
        return Some(absolute);
    }
    let specificity = |p: &str| p.encode_utf16().filter(|unit| *unit != u16::from(b'*')).count() + if p.contains('*') { 0 } else { 10_000 };
    [(Tier::Allow, &tiers.allow), (Tier::Deny, &tiers.deny), (Tier::Check, &tiers.check)]
        .into_iter()
        .flat_map(|(tier, list)| list.iter().filter(|p| matches(p, subject, cwd, home)).map(move |p| (specificity(p), tier, p)))
        .min_by_key(|(score, tier, _)| Reverse((*score, *tier)))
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

fn unmatched() -> Classified {
    classified(Tier::Check, UNMATCHED)
}

/// Where a path lands, as TS's `landingOf` takes it: made absolute in `cwd`, `~` and `~/` at its
/// start the person's `home`, with `.` and `..` taken as written, so no `..` walks a path out of a
/// pattern that matches it. `None` for `~name`, another account's home, which no rule reads.
fn landing(path: &str, cwd: &Path, home: &str) -> Option<String> {
    let path = match path.strip_prefix('~') {
        Some("") => PathBuf::from(home),
        Some(rest) => PathBuf::from(format!("{home}/{}", rest.strip_prefix('/')?)),
        None => cwd.join(path),
    };
    let mut landed = PathBuf::from("/");
    for part in path.components() {
        match part {
            Component::ParentDir => {
                landed.pop();
            }
            Component::Normal(part) => landed.push(part),
            Component::RootDir | Component::CurDir | Component::Prefix(_) => {}
        }
    }
    Some(landed.to_string_lossy().into_owned())
}

/// What the rules say of `call`. A command is judged link by link: any denied link denies the
/// chain, any checked link checks it, and only a chain whose every link is allowed is allowed; a
/// link a pattern cannot read is never allowed by one. A tool call is judged whole,
/// as `<tool> <input>`, by the shared rules alone. `home` is what `~/` at a pattern's start stands for.
pub fn classify(call: &GatedCall, rules: &Rules, narrow: Option<&Rules>, home: &str) -> Classified {
    match &call.gated {
        Gated::Tool { tool, input } => match_of(&rules.tools, &format!("{tool} {input}"), None, home).unwrap_or_else(unmatched),
        Gated::Program { kind, subject, cwd, .. } => {
            let subject = match kind {
                CallKind::Edit | CallKind::Read => subject.as_deref().and_then(|path| landing(path, cwd, home)),
                _ => subject.clone(),
            };
            let Some(subject) = subject else { return classified(Tier::Check, UNREAD) };
            rules.program.get(kind).and_then(|tiers| match_of(tiers, &subject, Some(cwd), home)).unwrap_or_else(unmatched)
        }
        Gated::Command { line, cwd } => {
            let links = shell::links(line);
            let verdicts: Vec<(&String, Classified)> = links
                .iter()
                .map(|link| {
                    let bare = shell::unquoted(link);
                    let judged =
                        |rules: &Rules| absolute_of(&rules.commands, &bare, Some(cwd), home).or_else(|| match_of(&rules.commands, link, Some(cwd), home));
                    let verdict = stricter(judged(rules), narrow.and_then(judged)).unwrap_or_else(unmatched);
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

/// The file's bytes, or `None` when there is no file.
async fn read(cx: &Cx, path: &Path) -> Result<Option<Bytes>, String> {
    match cx.world().files.read(path).await {
        Ok(bytes) => Ok(Some(bytes)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("{} cannot be read: {error}", path.display())),
    }
}

/// Classifies `call` over the shared rules file and, for a command, the rules of the repository
/// it runs in. A repository file that is not JSON or not well formed narrows nothing.
///
/// # Errors
///
/// `Invalid` when the shared rules file is not set, is gone or cannot be read whole, when the daemon's
/// environment has no `HOME` (as TS's Safety will not start without one), or a repository's file
/// cannot be read.
pub async fn classify_call(cx: &Cx, call: &GatedCall) -> Result<Classified, Refusal> {
    let invalid = |why: String| Refusal { kind: RefusalKind::Invalid, why };
    let path = cx
        .setting::<Option<String>>(&RULES_FILE)?
        .map(PathBuf::from)
        .ok_or_else(|| invalid(format!("set {RULES_FILE} in Home's settings: the shared rules file")))?;
    let home = cx.world().env.var("HOME").filter(|home| !home.is_empty()).ok_or_else(|| invalid("Safety needs HOME to expand ~/ in its rules.".to_owned()))?;
    let Some(bytes) = read(cx, &path).await.map_err(invalid)? else {
        return Err(invalid(format!("{} is gone, so Safety judges nothing: put it back or choose another as {RULES_FILE} in Home's settings", path.display())));
    };
    let file = serde_json::from_slice(&bytes).map_err(|error| invalid(format!("{} is not JSON: {error}", path.display())))?;
    let rules = Rules::decode(&file).map_err(|why| invalid(format!("{}: {why}", path.display())))?;
    let Gated::Command { cwd, .. } = &call.gated else { return Ok(classify(call, &rules, None, &home)) };
    let own = read(cx, &cwd.join(OWN_RULES)).await.map_err(invalid)?;
    let narrow = own.and_then(|bytes| serde_json::from_slice(&bytes).ok()).and_then(|file: Value| Rules::narrowing(&file));
    Ok(classify(call, &rules, narrow.as_ref(), &home))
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
        ToolId::from_static("safety.classify")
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
            let call = GatedCall { check: CheckId::from_static("classify"), caller: cx.caller().clone(), gated, at: cx.world().clock.wall() };
            match classify_call(cx, &call).await {
                Ok(c) => Answer::Done(Done::new("tier", format!("{:?}", c.tier).to_lowercase()).with("reason", c.reason)),
                Err(refusal) => Answer::Refused(refusal),
            }
        })
    }
}

pub fn toolset() -> Toolset {
    Toolset {
        id: ToolsetId::from_static("safety"),
        tools: vec![Arc::new(ClassifyTool)],
        settings: vec![SettingDecl {
            id: RULES_FILE,
            label: "The shared rules file Safety judges by".to_owned(),
            default: Value::Null,
            control: Control::Text,
        }],
        secrets: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use tend_sdk::testing::{input, input_mismatches};

    use super::{ClassifyInput, toolset};

    #[test]
    fn safety_classify_declares_the_input_it_decodes() {
        let inputs = [("safety.classify", input::<ClassifyInput>())];
        assert_eq!(input_mismatches(&toolset(), &inputs), Vec::<String>::new());
    }
}
