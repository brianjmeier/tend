//! Upkeep as an ordinary garden's code Tendy. On every tick its watcher files each report group
//! whose errors are still happening to its garden's `keeper` role, once, hands that role each new
//! outage of a code Tendy on any machine, once, and tells the reporters of a landed fix when the
//! running build holds its commit. Each tick is one short run: what it cannot read now it names and
//! leaves for the next tick, so nothing of Upkeep's runs on past its run. Its reach over every
//! machine is `overseer.machines`, the tool its scarf picks.
//!
//! What it reads lives under the `upkeep.root` folder: `reports/*.json` (one report group each),
//! `fixes.json` (the fixes that landed, with whom they answer) and `build.json` (the commits the
//! running build holds).

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use tend_sdk::wire::{Control, MachineRead, TemplateId, TendyState};
use tend_sdk::{
    Answer, At, BoxFuture, Brief, Cx, Event, EventKind, Outcome, Refusal, RefusalKind, Report as Failure, RoleName, Rule, RuleId, Scarf, ScarfId, SessionId,
    SettingDecl, SettingId, ToolId, Work,
};

const ROOT: SettingId = SettingId::from_static("upkeep.root");
const MACHINES: ToolId = ToolId::from_static("overseer.machines");
/// The role its garden binds, which Upkeep hands what it finds to.
pub const ROLE: RoleName = RoleName::from_static("keeper");
/// How recently a group's last error must have happened for it to count as still happening.
const LIVE: Duration = Duration::from_secs(15 * 60);

fn unreachable(why: String) -> Refusal {
    Refusal { kind: RefusalKind::Unreachable, why }
}

/// One log or report group: keyed by kind, reason and subject, with when it was first and last seen.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Report {
    group: String,
    level: Level,
    summary: String,
    first_seen: At,
    last_seen: At,
    count: u64,
}

/// A refusal is an answer a station gave, and a warning is work a shutdown cut off: neither is
/// filed (KI-10).
#[derive(Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum Level {
    Error,
    Warning,
    Refusal,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Fix {
    report: String,
    commit: String,
    reporters: Vec<SessionId>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Build {
    commits: Vec<String>,
}

fn root(cx: &Cx) -> Result<PathBuf, Refusal> {
    cx.setting::<Option<String>>(&ROOT)?
        .map(PathBuf::from)
        .ok_or_else(|| Refusal { kind: RefusalKind::Invalid, why: format!("set {ROOT} in the garden's settings: the folder Upkeep reads reports from") })
}

/// The file at `path`, or `None` when there is none.
async fn read<T: DeserializeOwned>(cx: &Cx, path: &Path) -> Result<Option<T>, Refusal> {
    let bytes = match cx.world().files.read(path).await {
        Ok(bytes) => bytes,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(unreachable(format!("Upkeep cannot read {}: {error}", path.display()))),
    };
    serde_json::from_slice(&bytes).map(Some).map_err(|error| unreachable(format!("{} is not what Upkeep reads: {error}", path.display())))
}

fn keep(cx: &Cx, key: &str, value: Value) -> Result<(), Refusal> {
    cx.store().put(key, value).map_err(|fault| unreachable(format!("Upkeep could not keep {key}: {fault:?}")))
}

fn ended(result: Result<(), Refusal>) -> Outcome {
    result.map_or_else(Outcome::Failed, |()| Outcome::Settled)
}

fn is_live(report: &Report, now: At) -> bool {
    report.level == Level::Error && report.last_seen.checked_add(LIVE).is_ok_and(|until| now <= until)
}

/// Files every group still erroring that it has not filed yet. A group that cannot be read is
/// left for the next tick; the rest are filed now.
async fn watch(cx: &Cx, at: At) -> Result<(), Refusal> {
    let folder = root(cx)?.join("reports");
    let mut paths = cx.world().files.list(&folder).await.map_err(|error| unreachable(format!("Upkeep cannot list {}: {error}", folder.display())))?;
    paths.sort();
    let mut unread = Vec::new();
    for path in paths.iter().filter(|path| path.extension().is_some_and(|ext| ext == "json")) {
        let report: Report = match read(cx, path).await {
            Ok(Some(report)) => report,
            Ok(None) => continue,
            Err(refusal) => {
                unread.push(refusal.why);
                continue;
            }
        };
        let key = format!("filed:{}", report.group);
        if !is_live(&report, at) || cx.store().get(&key).is_some() {
            continue;
        }
        let brief = Brief::new(format!(
            "{} ({} times, first {}, last {}). Group: {}. Write it up in the backlog and keep it until its fix lands.",
            report.summary, report.count, report.first_seen, report.last_seen, report.group
        ));
        if let Answer::Refused(refused) = cx.hand_off(cx.caller().garden.clone(), ROLE, Work { title: report.summary.clone(), brief, report: None }).await {
            return Err(refused);
        }
        keep(cx, &key, json!(at.to_string()))?;
    }
    match unread.is_empty() {
        true => Ok(()),
        false => Err(unreachable(unread.join("; "))),
    }
}

/// Tells the reporters of each landed fix the running build holds, once; a reporter whose session
/// has gone is skipped. A build that cannot be read is named, and the next tick tries again.
async fn installed(cx: &Cx) -> Result<(), Refusal> {
    let root = root(cx)?;
    let fixes: Vec<Fix> = read(cx, &root.join("fixes.json")).await?.unwrap_or_default();
    let waiting: Vec<&Fix> = fixes.iter().filter(|fix| cx.store().get(&format!("installed:{}", fix.report)).is_none()).collect();
    if waiting.is_empty() {
        return Ok(());
    }
    let path = root.join("build.json");
    let build: Build = read(cx, &path)
        .await
        .and_then(|build| build.ok_or_else(|| unreachable(format!("Upkeep cannot read {}: there is none.", path.display()))))
        .map_err(|refusal| unreachable(format!("{} Upkeep tries again at the next check.", refusal.why)))?;
    for fix in waiting.into_iter().filter(|fix| build.commits.contains(&fix.commit)) {
        for reporter in &fix.reporters {
            let body = format!("The fix for your report {} is installed: the running build holds {}.", fix.report, fix.commit);
            if let Answer::Refused(refused) = cx.mail(reporter.clone(), body).await
                && !matches!(refused.kind, RefusalKind::Unknown { .. } | RefusalKind::Gone)
            {
                return Err(refused);
            }
        }
        keep(cx, &format!("installed:{}", fix.report), json!(fix.commit))?;
    }
    Ok(())
}

/// Hands each code Tendy's new outage, on any machine, to the garden's keeper, once per outage. A
/// machine that does not answer, or a read still waiting, is left for the next tick.
async fn outages(cx: &Cx) -> Result<(), Refusal> {
    let done = match cx.call(&MACHINES, json!({})).await {
        Answer::Done(done) => done,
        Answer::Refused(refused) => return Err(refused),
        Answer::Queued(_) => return Ok(()),
    };
    let machines = done.fields().get("machines").unwrap_or(&Value::Null);
    let machines = Vec::<MachineRead>::deserialize(machines).map_err(|error| unreachable(format!("every machine read as something else: {error}")))?;
    for read in machines {
        let MachineRead::Read { machine, tendies, .. } = read else { continue };
        for tendy in tendies {
            let TendyState::Outage { cause, since, .. } = tendy.state else { continue };
            let key = format!("outage:{machine}/{}/{since}", tendy.id);
            if cx.store().get(&key).is_some() {
                continue;
            }
            let brief = Brief::new(format!(
                "The code Tendy {}, wearing {} on {machine}, started failing in its own code. Its failure is the report beside this brief, as data. Find why, and make its rules run cleanly again.",
                tendy.id, tendy.scarf
            ));
            let work = Work { title: format!("{} Tendy {} is failing", tendy.scarf, tendy.id), brief, report: Some(Failure::new(cause)) };
            if let Answer::Refused(refused) = cx.hand_off(cx.caller().garden.clone(), ROLE, work).await {
                return Err(refused);
            }
            keep(cx, &key, json!(since.to_string()))?;
        }
    }
    Ok(())
}

#[derive(Clone, Copy)]
enum Which {
    Watch,
    Installed,
    Outages,
}

struct UpkeepRule(Which);

impl Rule for UpkeepRule {
    fn id(&self) -> RuleId {
        RuleId::from_static(match self.0 {
            Which::Watch => "upkeep.watch",
            Which::Installed => "upkeep.installed",
            Which::Outages => "upkeep.outages",
        })
    }

    fn wakes_on(&self) -> &[EventKind] {
        &[EventKind::Tick]
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            let Event::Tick { at } = event else { return Outcome::Settled };
            ended(match self.0 {
                Which::Watch => watch(cx, at).await,
                Which::Installed => installed(cx).await,
                Which::Outages => outages(cx).await,
            })
        })
    }
}

/// The scarf Upkeep's keeper wears: the agent holding its garden's `keeper` role, to which Upkeep's
/// filed reports and every machine's failing Tendies are handed. It reaches sessions and the person
/// through Tend's mail and asks.
pub fn keeper() -> Scarf {
    Scarf {
        id: ScarfId::from_static("keeper"),
        code_only: false,
        tools: vec![ToolId::from_static("messages.mail"), ToolId::from_static("messages.ask"), ToolId::from_static("messages.withdraw"), MACHINES],
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
        helpers: Vec::new(),
    }
}

/// Both of Upkeep's scarves, for a catalog.
pub fn scarves() -> [Scarf; 2] {
    [scarf(), keeper()]
}

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("upkeep"),
        code_only: true,
        tools: vec![MACHINES],
        rules: vec![Arc::new(UpkeepRule(Which::Watch)), Arc::new(UpkeepRule(Which::Installed)), Arc::new(UpkeepRule(Which::Outages))],
        skills: Vec::new(),
        settings: vec![SettingDecl {
            id: ROOT,
            label: "The folder Upkeep reads reports, landed fixes and the running build from".to_owned(),
            default: Value::Null,
            control: Control::Text,
        }],
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
        helpers: Vec::new(),
    }
}
