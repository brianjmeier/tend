//! What Home and Settings read of how things stand: Settings › Models from D6 (its ladders, Home's
//! fences and the models every program offers), Home's health (the build, the links, D7's log groups), and the
//! work D3 holds while Home's automations are off. Home's routing settings reach D6 again whenever
//! the person writes one, not only at compose.

use std::collections::{BTreeMap, BTreeSet};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use futures::FutureExt;
use futures::future::BoxFuture;
use tend_diagnostics::{LogGroup, LogKind};
use tend_models::Account;
use tend_models::{Catalog, Catalogs, Crossing, Fence, Ladder, LadderName, LadderRules, Models, OnRefusal};
use tend_programs::{Credential, ModelId, Program, ProgramName, Route};
use tend_registry::Registry;
use tend_sdk::{Answer, ScarfBook, SettingDecl, SettingId, Toolset, ToolsetId};
use tend_settings::Settings;
use tend_wire::r#gen::types::PairedPhoneView;
use tend_wire::next::{
    Control, FenceView, GardenId, Health, HealthFoot, HealthGroup, HealthKind, LadderView, ListedSetting, MachineLink, ModelsView, Refusal, RefusalKind,
    RungUse, ScarfId, WorkingDay,
};
use tend_world::{Instant, World};

use crate::AGENTS;
use crate::sessions::lock;

/// The ladder Home's agents' setting holds.
const AGENTS_LADDER: LadderName = LadderName::from_static("agents");
/// How long a program's model list stands before it is asked again, as the TS discovery's
/// `REFRESH_MS`.
const REFRESH: Duration = Duration::from_hours(1);
/// How long a failed read stands before the program is asked again, as the TS discovery's
/// `RETRY_MS`.
const RETRY: Duration = Duration::from_mins(1);

/// Every program's models, each program asked at most once an hour (once a minute after a
/// failure); between reads, and while one fails, the last list it gave stands. A program that never
/// listed any offers none.
pub(crate) struct ProgramCatalogs {
    w: World,
    cwd: PathBuf,
    programs: Vec<Arc<dyn Program>>,
    read: Mutex<BTreeMap<ProgramName, Read>>,
}

#[derive(Clone)]
/// One program's last read: when, whether it failed, and the last models it listed.
struct Read {
    at: Instant,
    failed: Option<String>,
    models: Vec<ModelId>,
}

impl ProgramCatalogs {
    pub(crate) fn new(w: World, cwd: PathBuf, programs: Vec<Arc<dyn Program>>) -> ProgramCatalogs {
        ProgramCatalogs { w, cwd, programs, read: Mutex::default() }
    }

    /// `program`'s models as they read now, or as they last read while that still stands.
    async fn of(&self, program: &Arc<dyn Program>) -> Read {
        let (name, now) = (program.name(), self.w.clock.now());
        let standing = lock(&self.read).get(&name).filter(|read| now < read.at + if read.failed.is_none() { REFRESH } else { RETRY }).cloned();
        if let Some(read) = standing {
            return read;
        }
        let last = lock(&self.read).get(&name).map(|read| read.models.clone()).unwrap_or_default();
        let read = match program.models(self.cwd.clone()).await {
            Ok(models) => Read { at: now, failed: None, models },
            Err(why) => Read { at: now, failed: Some(why), models: last },
        };
        lock(&self.read).insert(name, read.clone());
        read
    }
}

impl Catalogs for ProgramCatalogs {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async move {
            let reads = futures::future::join_all(self.programs.iter().map(|program| async move { (program.name(), self.of(program).await) })).await;
            let failed: Vec<String> = reads.iter().filter(|(_, read)| read.models.is_empty()).filter_map(|(_, read)| read.failed.clone()).collect();
            let models: Vec<(ProgramName, ModelId)> =
                reads.into_iter().flat_map(|(name, read)| read.models.into_iter().map(move |model| (name.clone(), model))).collect();
            match models.is_empty() && !failed.is_empty() {
                true => Err(failed.join("; ")),
                false => Ok(Catalog { models }),
            }
        }
        .boxed()
    }
}

/// The Home setting the app's appearance is chosen in, as the TS Settings › Appearance offered it.
pub const APPEARANCE: SettingId = SettingId::from_static("appearance.mode");

/// What declares the app's appearance: light, dark or the system's, dark until the person chooses
/// (the TS app's default).
pub(crate) fn appearance() -> Toolset {
    let mode = SettingDecl {
        id: APPEARANCE,
        label: "Appearance".to_owned(),
        default: serde_json::json!("dark"),
        control: Control::Select { options: ["light", "dark", "system"].map(str::to_owned).to_vec() },
    };
    Toolset { id: ToolsetId::from_static("appearance"), tools: Vec::new(), settings: vec![mode], secrets: Vec::new() }
}

/// A rung in words: its program, its credential, then its model and effort when it names them.
fn rung(route: &Route) -> String {
    let credential = match &route.credential {
        Credential::Own => "own sign-in".to_owned(),
        Credential::Home(name) => format!("account {}", name.as_str()),
        Credential::Tag(name) => format!("key {}", name.as_str()),
    };
    let model = route.model.as_ref().map(ToString::to_string);
    let effort = route.effort.as_ref().and_then(|effort| serde_json::to_value(effort).ok()).and_then(|effort| effort.as_str().map(str::to_owned));
    [Some(route.program.to_string()), Some(credential), model, effort].into_iter().flatten().collect::<Vec<_>>().join(" · ")
}

/// The scarf whose fence `listed` holds, if it is a fence.
fn fenced(listed: &ListedSetting) -> Option<ScarfId> {
    ScarfId::parse(listed.setting.id.as_str().strip_prefix("fence.")?).ok()
}

/// Settings › Models: D6's ladders, Home's fences as `settings` lists them with D6's crossings of
/// each, and the models on offer.
pub(crate) async fn models(models: &Models, settings: &[ListedSetting]) -> ModelsView {
    let crossings = models.crossings();
    let ladders = models.ladders().into_iter().map(|ladder| LadderView {
        name: ladder.name.as_str().to_owned(),
        rungs: ladder.rungs.iter().map(rung).collect(),
        serves: ladder.serves,
    });
    let fences = settings.iter().filter_map(|listed| {
        let scarf = fenced(listed)?;
        let crossing = crossings.iter().filter(|crossing| crossing.scarf == scarf).map(Crossing::words).collect();
        Some(FenceView { scarf, fence: listed.clone(), crossings: crossing })
    });
    let offered = models.catalog().await.models.into_iter().map(|(program, model)| format!("{program}: {model}")).collect();
    ModelsView { ladders: ladders.collect(), fences: fences.collect(), offered }
}

/// Home's foot: how the agents' ladder's first two rungs stand, with what the daemon's other reads
/// say of its links, phones and the person's hours.
pub(crate) fn foot(models: &Models, links: Vec<MachineLink>, phones: Vec<PairedPhoneView>, settings: &[ListedSetting]) -> HealthFoot {
    let ladder = models.ladders().into_iter().find(|ladder| ladder.name == AGENTS_LADDER);
    let rung = |at: usize| {
        let route = ladder.as_ref()?.rungs.get(at)?;
        let account = Account::of(route);
        Some(if models.is_free(&account) { RungUse::Ready } else { RungUse::Spent { until: models.free_at(&account) } })
    };
    let hours = settings.iter().find(|listed| listed.setting.id.as_str() == "hours.week").and_then(|listed| {
        let hour = |of: &str| u8::try_from(listed.setting.value.get(of)?.as_u64()?).ok();
        Some(WorkingDay { start: hour("start")?, end: hour("end")? })
    });
    HealthFoot { main: rung(0), fallback: rung(1), links, phones, hours }
}

/// Home's agents' ladder, as `AGENTS` holds it in `garden`, serving every scarf in `serves`.
pub(crate) fn agents_ladder(settings: &Settings, garden: &GardenId, serves: BTreeSet<ScarfId>) -> Result<Ladder, Refusal> {
    let rungs = settings.read::<Vec<Route>>(garden, &SettingId::from_static(AGENTS))?;
    Ok(Ladder { name: AGENTS_LADDER, rungs, rules: LadderRules { return_on_reset: false }, on_refusal: None, serves: serves.into_iter().collect() })
}

/// One of `LADDERS`: its name, the scarves it serves and its routes.
#[derive(serde::Deserialize)]
struct NamedLadder {
    name: LadderName,
    serves: Vec<ScarfId>,
    rungs: Vec<Route>,
    #[serde(default, rename = "onRefusal")]
    on_refusal: Option<OnRefusal>,
}

/// Hands D6 Home's ladders as written now: the agents' ladder takes every agent scarf, then each
/// named ladder takes the scarves it serves from it, and a ladder no longer named goes.
pub(crate) fn write_ladders(models: &Models, settings: &Settings, garden: &GardenId, agents: BTreeSet<ScarfId>) -> Result<(), Refusal> {
    let named = settings.read::<Vec<NamedLadder>>(garden, &SettingId::from_static(crate::LADDERS))?;
    let keep = |ladder: Ladder| match models.write_ladder(ladder) {
        Answer::Refused(refusal) => Err(refusal),
        Answer::Done(_) | Answer::Queued(_) => Ok(()),
    };
    let names: Vec<LadderName> = std::iter::once(AGENTS_LADDER).chain(named.iter().map(|ladder| ladder.name.clone())).collect();
    keep(agents_ladder(settings, garden, agents)?)?;
    for ladder in named {
        keep(Ladder {
            name: ladder.name,
            rungs: ladder.rungs,
            rules: LadderRules { return_on_reset: false },
            on_refusal: ladder.on_refusal,
            serves: ladder.serves,
        })?;
    }
    models.keep_only_ladders(&names);
    Ok(())
}

/// Every fence Home's settings hold now, a fence no one chose left out.
fn fences(settings: &Settings, garden: &GardenId) -> Result<BTreeMap<ScarfId, Fence>, Refusal> {
    let mut fences = BTreeMap::new();
    for listed in crate::reads::settings(settings, garden) {
        let (Some(scarf), true) = (fenced(&listed), listed.chosen) else { continue };
        let fence = serde_json::from_value(listed.setting.value)
            .map_err(|error| Refusal { kind: RefusalKind::Invalid, why: format!("{} is not a fence: {error}", listed.setting.id) })?;
        fences.insert(scarf, fence);
    }
    Ok(fences)
}

/// Hands D6 Home's fences and agents' ladder as written now, so a write reaches it without a
/// restart; the fences first, so the ladder is checked against them. A fence that cannot be read,
/// or a ladder D6 refuses, is refused in D6's words, and D6 keeps what it had.
pub(crate) fn reread(models: &Models, settings: &Settings, garden: &GardenId, book: &Registry) -> Result<(), Refusal> {
    models.write_fences(fences(settings, garden)?);
    let agents = book.scarves().into_iter().filter_map(|id| book.scarf(id)).filter(|scarf| !scarf.code_only).map(|scarf| scarf.id.clone()).collect();
    write_ladders(models, settings, garden, agents)
}

/// Home's health: this build, each link, and D7's groups, a cut-off a warning.
pub(crate) fn health(build: String, links: Vec<MachineLink>, groups: Vec<LogGroup>) -> Health {
    let groups = groups.into_iter().map(|group| HealthGroup {
        kind: match group.kind {
            LogKind::Fault => HealthKind::Fault,
            LogKind::Refused(_) => HealthKind::Refused,
            LogKind::Stall => HealthKind::Stall,
            LogKind::Busy => HealthKind::Busy,
            LogKind::CutOff => HealthKind::Warning,
        },
        reason: group.reason.to_owned(),
        subject: group.subject,
        count: u32::try_from(group.count).unwrap_or(u32::MAX),
        first: group.first,
        last: group.last,
        words: group.words,
    });
    Health { build, links, groups: groups.collect() }
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use std::sync::Arc;

    use serde_json::{Value, json};
    use tend_registry::Registry;
    use tend_sdk::{Answer, SettingId};
    use tend_settings::{Scope, Settings};
    use tend_state::Writer;
    use tend_wire::next::GardenId;
    use tend_world::{Install, World};

    use super::{ProgramCatalogs, models, reread};

    /// A program whose model list answers what the test sets, counting each time it is asked.
    struct Lists {
        name: &'static str,
        answer: std::sync::Mutex<Result<Vec<&'static str>, &'static str>>,
        asked: std::sync::atomic::AtomicUsize,
    }

    impl Lists {
        fn new(name: &'static str, answer: Result<Vec<&'static str>, &'static str>) -> Arc<Lists> {
            Arc::new(Lists { name, answer: std::sync::Mutex::new(answer), asked: std::sync::atomic::AtomicUsize::new(0) })
        }

        fn asked(&self) -> usize {
            self.asked.load(std::sync::atomic::Ordering::SeqCst)
        }
    }

    impl tend_programs::Program for Lists {
        fn name(&self) -> tend_programs::ProgramName {
            tend_programs::ProgramName::parse(self.name).unwrap()
        }
        fn can(&self) -> tend_programs::Capabilities {
            tend_programs::Capabilities::default()
        }
        fn launch(
            &self,
            _plan: tend_programs::LaunchPlan,
        ) -> futures::future::BoxFuture<'_, Result<Box<dyn tend_programs::Running>, tend_programs::LaunchRefusal>> {
            Box::pin(async { Err(tend_programs::LaunchRefusal::Missing("never launched here".to_owned())) })
        }
        fn translate(&self, _message: &str) -> Vec<tend_programs::ProgramEvent> {
            Vec::new()
        }
        fn models(&self, _cwd: std::path::PathBuf) -> futures::future::BoxFuture<'_, Result<Vec<tend_programs::ModelId>, String>> {
            self.asked.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let answer = self.answer.lock().unwrap().clone();
            Box::pin(async move { answer.map(|ids| ids.into_iter().map(|id| tend_programs::ModelId::parse(id).unwrap()).collect()).map_err(str::to_owned) })
        }
    }

    fn offered(catalog: &tend_models::Catalog) -> Vec<String> {
        catalog.models.iter().map(|(program, model)| format!("{program}: {model}")).collect()
    }

    #[tokio::test]
    async fn every_programs_models_are_on_offer_and_a_programs_last_list_stands_while_it_fails() {
        use tend_models::Catalogs;
        let fake = World::fake();
        let claude = Lists::new("claude-code", Ok(vec!["sonnet", "opus"]));
        let pi = Lists::new("pi", Ok(vec!["anthropic/claude-sonnet"]));
        let codex = Lists::new("codex", Err("Codex would not start"));
        let programs: Vec<Arc<dyn tend_programs::Program>> = vec![claude.clone(), pi.clone(), codex.clone()];
        let catalogs = ProgramCatalogs::new(fake.world.clone(), "/data".into(), programs);
        let every = ["claude-code: sonnet", "claude-code: opus", "pi: anthropic/claude-sonnet"];

        assert_eq!(offered(&catalogs.read().await.unwrap()), every);

        *claude.answer.lock().unwrap() = Err("Claude Code did not list its models within 15s");
        catalogs.read().await.unwrap();
        assert_eq!(claude.asked(), 1, "a list stands for an hour");
        fake.clock.advance(std::time::Duration::from_secs(3_601));
        let read = catalogs.read().await.unwrap();
        assert_eq!(claude.asked(), 2);
        assert_eq!(offered(&read), every, "a failing program keeps its last list");

        let none = ProgramCatalogs::new(fake.world.clone(), "/data".into(), vec![codex as Arc<dyn tend_programs::Program>]);
        assert_eq!(none.read().await.unwrap_err(), "Codex would not start");
    }

    struct Bed {
        _dir: tempfile::TempDir,
        settings: Settings,
        models: tend_models::Models,
        book: Registry,
        home: GardenId,
    }

    async fn bed() -> Bed {
        let dir = tempfile::tempdir().unwrap();
        let w = World::fake().world;
        let install = Install::under(dir.path());
        let (state, _) = Writer::open(&install.state_dir(), &w).await.unwrap();
        let builder = tend_sdk::Scarf { tools: Vec::new(), rules: Vec::new(), settings: Vec::new(), secrets: Vec::new(), ..scarf_builder::scarf() };
        let (toolsets, scarves) = (vec![crate::routing().unwrap()], vec![builder]);
        let settings = Settings::new(Arc::new(state), &toolsets, &scarves).unwrap();
        let catalog = Arc::new(ProgramCatalogs::new(w.clone(), install.data_dir.clone(), Vec::new()));
        let models = tend_models::Models::open(w, install.data_dir.join("models.json"), tend_models::Setup::default(), catalog).await.unwrap();
        Bed { _dir: dir, settings, models, book: Registry::new(toolsets, scarves).unwrap(), home: GardenId::from_static("home") }
    }

    async fn write(bed: &Bed, id: &str, value: Value) {
        let written = bed.settings.write(Scope::Home, &SettingId::parse(id).unwrap(), &[], value).await;
        assert!(matches!(written, Answer::Done(_)), "{written:?}");
    }

    // traces: A20 keep "Settings › Models edits each scarf's fence beside the ladders"
    #[tokio::test]
    async fn a_written_ladder_reaches_d6_at_once_and_a_fence_written_across_it_shows_its_crossing_beside_the_fence() {
        let bed = bed().await;
        write(&bed, crate::AGENTS, json!([{ "program": "pi", "credential": "own", "model": "anthropic/claude-sonnet" }])).await;

        reread(&bed.models, &bed.settings, &bed.home, &bed.book).unwrap();
        let shown = models(&bed.models, &crate::reads::settings(&bed.settings, &bed.home)).await;
        assert_eq!(shown.ladders.len(), 1);
        assert_eq!(shown.ladders[0].rungs, ["pi · own sign-in · anthropic/claude-sonnet"]);
        assert_eq!(shown.ladders[0].serves, [scarf_builder::scarf().id]);
        assert!(shown.offered.is_empty(), "no program on this machine offers a model");

        write(&bed, "fence.builder", json!({ "denyProviders": ["anthropic"] })).await;
        let refused = reread(&bed.models, &bed.settings, &bed.home, &bed.book).unwrap_err();
        let shown = models(&bed.models, &crate::reads::settings(&bed.settings, &bed.home)).await;
        let fence = shown.fences.iter().find(|fence| fence.scarf.as_str() == "builder").unwrap();
        assert_eq!(fence.crossings, [refused.why], "the crossing shows beside the fence it crosses, in D6's words");
    }

    #[tokio::test]
    async fn a_ladder_for_a_set_of_scarves_takes_them_from_the_agents_ladder_and_gives_them_back_when_it_goes() {
        let bed = bed().await;
        write(&bed, crate::AGENTS, json!([{ "program": "claude-code", "credential": "own" }])).await;
        write(
            &bed,
            crate::LADDERS,
            json!([{ "name": "builders", "serves": ["builder"], "rungs": [{ "program": "pi", "credential": "own", "model": "deepseek/flash" }] }]),
        )
        .await;

        reread(&bed.models, &bed.settings, &bed.home, &bed.book).unwrap();

        let shown = models(&bed.models, &crate::reads::settings(&bed.settings, &bed.home)).await;
        let builders = shown.ladders.iter().find(|ladder| ladder.name == "builders").unwrap();
        let agents = shown.ladders.iter().find(|ladder| ladder.name == "agents").unwrap();
        assert_eq!(builders.serves, [scarf_builder::scarf().id]);
        assert!(agents.serves.is_empty(), "a scarf is served by one ladder at most");
        assert_eq!(builders.rungs, ["pi · own sign-in · deepseek/flash"]);

        write(&bed, crate::LADDERS, json!([])).await;
        reread(&bed.models, &bed.settings, &bed.home, &bed.book).unwrap();

        let shown = models(&bed.models, &crate::reads::settings(&bed.settings, &bed.home)).await;
        assert_eq!(shown.ladders.iter().map(|ladder| ladder.name.as_str()).collect::<Vec<_>>(), ["agents"]);
        assert_eq!(shown.ladders[0].serves, [scarf_builder::scarf().id]);
    }
}
