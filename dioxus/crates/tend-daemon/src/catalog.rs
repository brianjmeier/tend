//! Every `tools/*` toolset and `scarves/*` scarf the daemon is compiled with: the list R2 builds
//! the registry, the tool table and the rule table from. A new tool or scarf is listed here.

use serde_json::json;
use tend_boards::Boards;
use tend_gardens::Gardens;
use tend_runtime::Runtime;
use tend_sdk::wire::{
    Control, GARDEN_TEMPLATE, Garden, GardenId, GardenPlan, GardenSafety, GardenStart, GardenSuggestion, HOME, NEW_SAFETY, NEW_SCARVES, NEW_TEMPLATE, SAFETY,
    SafetySetting,
};
use tend_sdk::{Caller, Done, Hand, Refusal, RefusalKind, Scarf, ScarfId, SettingDecl, SettingId, Toolset, ToolsetId};
use tend_settings::{Scope, Settings};
use tend_templates::Templates;
use tend_tendies::Tendies;
use tend_world::MachineId;

/// Every compiled toolset; proxied sign-ins are held in memory until the composition root hands
/// the machine's store (`tracer::proxied_secrets`).
pub fn toolsets() -> Vec<Toolset> {
    let mut toolsets = vec![
        plan::toolset(),
        pr::toolset(),
        push::toolset(),
        tickets::toolset(),
        tool_board::toolset(),
        tool_databases::toolset(),
        tool_hours::toolset(),
        tool_messages::toolset(),
        tool_ogidoc::toolset(),
        tool_overseer::toolset(),
        tool_safety_rules::toolset(),
        tool_session::toolset(),
        tool_tunnels::toolset(),
        tool_verdicts::toolset(),
        unblock::toolset(),
    ];
    toolsets.push(proxied(&toolsets, std::sync::Arc::new(tool_proxied::MemorySecrets::default())));
    toolsets
}

/// The proxied MCP servers' toolset over `secrets`, refusing a server named as any of `toolsets`'
/// own tools are.
pub(crate) fn proxied(toolsets: &[Toolset], secrets: std::sync::Arc<dyn tool_proxied::SecretStore>) -> Toolset {
    tool_proxied::toolset(secrets, tool_proxied::namespaces(toolsets.iter().filter(|toolset| toolset.id.as_str() != "proxied")))
}

/// The Safety gate (S17) is not listed: one scarf answers judge events, so `tracer::safety` puts it
/// in place of the tracer's allow-all for the binary, while C9's harness keeps its own judge.
pub fn scarves() -> Vec<Scarf> {
    vec![
        scarf_builder::scarf(),
        scarf_fixer::scarf(),
        scarf_github::scarf(),
        scarf_home::scarf(),
        scarf_plan::no_rules(),
        scarf_pantry::scarf(),
        scarf_plan::scarf(),
        scarf_reviewer::scarf(),
        scarf_safety_reviewer::scarf(),
        scarf_scout::scarf(),
        scarf_spec_writer::scarf(),
        scarf_tunnels::scarf(),
    ]
    .into_iter()
    .chain(scarf_upkeep::scarves())
    .collect()
}

/// What New garden lists: each scarf that does something when a garden picks it. Home's, the
/// standing code Tendies', Upkeep's and the Safety reviewer's, which the gate starts by itself in any
/// garden, are no garden's to pick.
pub(crate) fn pickable(scarf: &ScarfId) -> bool {
    ["builder", "fixer", "plan", "reviewer", "scout", "spec-writer"].contains(&scarf.as_str())
}

/// The code scarves a garden runs as its rules.
const RULES: [&str; 2] = ["plan", "no-rules"];

/// A garden's one code scarf: its rules (`plan`, which plans and lands) when it picks them, else the
/// empty one (Brian, 2026-11-05: "1a").
fn rules_of(picks: &[ScarfId]) -> ScarfId {
    match picks.iter().any(|scarf| scarf.as_str() == "plan") {
        true => ScarfId::from_static("plan"),
        false => ScarfId::from_static("no-rules"),
    }
}

/// Starts `garden`'s code Tendy of its rules, standing in the garden it tends, when no code Tendy
/// stands there yet: Home's and Upkeep's are their own, and one the person stopped stays stopped.
/// The garden's end ends it (`end_garden`).
pub(crate) async fn tend(tendies: &Tendies, gardens: &Gardens, garden: &GardenId, here: &MachineId) -> Result<(), Refusal> {
    if *garden == tend_gardens::HOME || tendies.list().iter().any(|tendy| tendy.garden == *garden) {
        return Ok(());
    }
    tendies.start(&rules_of(&gardens.picks(garden)?), garden, here).await.map(drop)
}

/// Ends for good each code Tendy in `garden` that wears rules the garden no longer runs.
async fn retire(tendies: &Tendies, boards: &Boards, gardens: &Gardens, garden: &GardenId) -> Result<(), Refusal> {
    if *garden == tend_gardens::HOME {
        return Ok(());
    }
    let rules = rules_of(&gardens.picks(garden)?);
    let stale = tendies.list().into_iter().filter(|tendy| tendy.garden == *garden && tendy.scarf != rules && RULES.contains(&tendy.scarf.as_str()));
    for tendy in stale.collect::<Vec<_>>() {
        tendies.end(&tendy.id).await;
        boards.forget_tendy(&tendy.id).await;
    }
    Ok(())
}

/// Brings every garden here to one code Tendy of its rules now, as the daemon comes up: one that
/// wears rules its garden no longer runs ends, and a garden with none starts its own.
pub(crate) async fn tend_every(tendies: &Tendies, boards: &Boards, gardens: &Gardens, here: &MachineId) {
    for garden in gardens.list() {
        let tended = match retire(tendies, boards, gardens, &garden.id).await {
            Ok(()) => tend(tendies, gardens, &garden.id, here).await,
            Err(refusal) => Err(refusal),
        };
        if let Err(refusal) = tended {
            tracing::warn!(garden = garden.id.as_str(), why = refusal.why, "a garden's code Tendy does not wear its rules");
        }
    }
}

/// Makes `new` and starts its code Tendy; answers what the making answered, and the garden made.
pub(crate) async fn create(gardens: &Gardens, tendies: &Tendies, here: &MachineId, new: tend_gardens::NewGarden) -> Result<(Done, GardenId), Refusal> {
    let done = crate::reads::done(gardens.create(new).await)?;
    let garden: GardenId = done
        .fields()
        .get("garden")
        .and_then(|id| id.as_str()?.parse().ok())
        .ok_or_else(|| Refusal { kind: RefusalKind::Unreachable, why: "the garden was made under no id".to_owned() })?;
    tend(tendies, gardens, &garden, here).await?;
    Ok((done, garden))
}

/// A setting that picks reviewing or Yolo.
fn safety_decl(id: SettingId) -> SettingDecl {
    let options = vec!["reviewing".to_owned(), "yolo".to_owned()];
    SettingDecl { id, label: "Safety".to_owned(), default: json!(SafetySetting::Reviewing), control: Control::Select { options } }
}

/// The Safety checker's setting, which each garden chooses for itself alone.
pub(crate) fn gate_settings() -> Toolset {
    Toolset { id: ToolsetId::from_static("gate"), tools: Vec::new(), settings: vec![safety_decl(SAFETY)], secrets: Vec::new() }
}

/// What a new garden starts from, chosen in Home: the person's defaults.
pub(crate) fn new_garden_settings() -> Toolset {
    let scarves = SettingDecl { id: NEW_SCARVES, label: "Scarves".to_owned(), default: json!(errands()), control: Control::Json };
    let template = SettingDecl { id: NEW_TEMPLATE, label: "Template".to_owned(), default: json!(GARDEN_TEMPLATE), control: Control::Text };
    Toolset { id: ToolsetId::from_static("gardens"), tools: Vec::new(), settings: vec![scarves, safety_decl(NEW_SAFETY), template], secrets: Vec::new() }
}

/// The person's New garden: a template that does not exist makes no garden; then the garden, and
/// what they chose for it. Reviewing until the setting lands, so a write that fails leaves it judged.
pub(crate) async fn start_garden(
    gardens: &Gardens,
    tendies: &Tendies,
    here: &MachineId,
    settings: &Settings,
    templates: &Templates,
    input: GardenStart,
) -> Result<Done, Refusal> {
    let GardenStart { new, safety, template } = input;
    if !templates.list().iter().any(|known| known.id == template) {
        return Err(Refusal { kind: RefusalKind::Unknown { closest: Vec::new() }, why: format!("no template is called {template}") });
    }
    let (done, garden) = create(gardens, tendies, here, new).await?;
    if !safety.is_reviewing() {
        crate::reads::done(settings.write(Scope::Garden(garden.clone()), &SAFETY, &[], json!(safety)).await)?;
    }
    crate::reads::done(templates.name(&garden, &template).await)?;
    Ok(done)
}

/// The person's "Create it": a suggestion whose template has gone makes no garden; then the garden,
/// on the suggestion's own template and its own scarves, Yolo when the garden it was made inside is,
/// else as the person's new-garden defaults say. Reviewing until the setting lands.
pub(crate) async fn accept_suggestion(
    gardens: &Gardens,
    tendies: &Tendies,
    here: &MachineId,
    settings: &Settings,
    templates: &Templates,
    garden: &GardenId,
) -> Result<Done, Refusal> {
    let named = gardens.suggestions().into_iter().find(|waiting| waiting.garden == *garden).map(|waiting| waiting.template);
    if let Some(template) = named.filter(|template| !templates.list().iter().any(|known| known.id == *template)) {
        return Err(Refusal { kind: RefusalKind::Unknown { closest: Vec::new() }, why: format!("{garden} would open on {template}, which is gone") });
    }
    let GardenSuggestion { garden: made, template, within, .. } = gardens.accept(garden).await?;
    let safety = match safety_of(settings, &within) {
        SafetySetting::Yolo => SafetySetting::Yolo,
        SafetySetting::Reviewing => settings.read(&HOME, &NEW_SAFETY).unwrap_or_default(),
    };
    if !safety.is_reviewing() {
        crate::reads::done(settings.write(Scope::Garden(made.clone()), &SAFETY, &[], json!(safety)).await)?;
    }
    crate::reads::done(templates.name(&made, &template).await)?;
    tend(tendies, gardens, &made, here).await?;
    Ok(Done::new("garden", made.as_str()))
}

/// Every garden made inside `garden`, at any depth, whose Safety setting switching it to `to` changes.
pub(crate) fn carried(gardens: &Gardens, settings: &Settings, garden: &GardenId, to: SafetySetting) -> Vec<GardenId> {
    gardens.inside(garden).into_iter().filter(|inside| safety_of(settings, inside) != to).collect()
}

/// A Safety switch through `settings.write` changes one garden alone, so one that would carry
/// gardens made inside it is refused, naming them: `gardens.safety` names them first.
pub(crate) fn alone(gardens: &Gardens, settings: &Settings, garden: &GardenId, id: &SettingId, value: &serde_json::Value) -> Result<(), Refusal> {
    let Ok(to) = serde_json::from_value::<SafetySetting>(value.clone()) else { return Ok(()) };
    let carries = if *id == SAFETY { carried(gardens, settings, garden, to) } else { Vec::new() };
    if carries.is_empty() {
        return Ok(());
    }
    let why = format!("{garden} carries {} with it: switch it with gardens.safety, which names them first", names(&carries));
    Err(Refusal { kind: RefusalKind::Invalid, why })
}

fn names(gardens: &[GardenId]) -> String {
    if gardens.is_empty() {
        return "no other garden".to_owned();
    }
    gardens.iter().map(GardenId::as_str).collect::<Vec<_>>().join(", ")
}

/// The person's switch of `garden`'s Safety setting: every garden made inside it follows, and the
/// switch goes ahead only when `carries` names exactly those it changes, so nothing changes that the
/// person was not shown. The garden is written first, then each it carries.
pub(crate) async fn switch_safety(gardens: &Gardens, settings: &Settings, input: GardenSafety) -> Result<Done, Refusal> {
    let GardenSafety { garden, safety, carries } = input;
    gardens.picks(&garden)?;
    let changes = carried(gardens, settings, &garden, safety);
    let mut shown = carries.clone();
    shown.sort();
    let mut sorted = changes.clone();
    sorted.sort();
    if shown != sorted {
        let why = format!("switching {garden} changes {}, not {}: confirm what it changes", names(&changes), names(&carries));
        return Err(Refusal { kind: RefusalKind::Invalid, why });
    }
    for each in std::iter::once(&garden).chain(&changes) {
        let at = if *each == HOME { Scope::Home } else { Scope::Garden(each.clone()) };
        crate::reads::done(settings.write(at, &SAFETY, &[], json!(safety)).await)?;
    }
    Ok(Done::new("safety", garden.as_str()).with("carried", changes.iter().map(GardenId::as_str).collect::<Vec<_>>()))
}

/// What the Errands garden picks: the scarves one-off work wears.
pub fn errands() -> Vec<ScarfId> {
    ["builder", "reviewer", "scout", "spec-writer"].map(ScarfId::from_static).to_vec()
}

/// The caller a read of `garden`'s plan acts for.
fn plan_reader(garden: &GardenId) -> Caller {
    Caller { who: Hand::Tend, scarf: ScarfId::from_static("plan"), garden: garden.clone() }
}

/// What is kept of `garden`'s plan, when it `picks` the plan's rules.
pub(crate) fn plan_of(runtime: &Runtime, garden: &GardenId, picks: &[ScarfId]) -> Option<GardenPlan> {
    let picks_it = picks.iter().any(|scarf| scarf.as_str() == "plan");
    picks_it.then(|| plan::view(&runtime.reading(plan_reader(garden), &ToolsetId::from_static("plan"))).ok()).flatten()
}

/// `gardens` as their machine says them: each that picks the plan's rules with what is kept of its
/// plan, each with its Safety setting and the template it opens on.
pub(crate) fn listed(runtime: &Runtime, settings: &Settings, templates: &Templates, gardens: Vec<Garden>) -> Vec<Garden> {
    let told = |garden: Garden| Garden {
        plan: plan_of(runtime, &garden.id, &garden.scarves),
        safety: safety_of(settings, &garden.id),
        template: templates.named(&garden.id),
        ..garden
    };
    gardens.into_iter().map(told).collect()
}

/// How the Safety checker stands in `garden`; a choice that does not read leaves it reviewing.
pub(crate) fn safety_of(settings: &Settings, garden: &GardenId) -> SafetySetting {
    settings.read(garden, &SAFETY).unwrap_or_default()
}

/// `garden`'s plan goes with it.
pub(crate) async fn forget_plan(runtime: &Runtime, garden: &GardenId) -> Result<(), Refusal> {
    let toolset = ToolsetId::from_static("plan");
    plan::forget(&runtime.reading(plan_reader(garden), &toolset))?;
    runtime.keep(&toolset).await;
    Ok(())
}

#[cfg(test)]
mod tests {
    #![allow(clippy::unwrap_used, clippy::expect_used)]

    use tend_registry::Registry;
    use tend_sdk::{ScarfBook, ToolId};

    use super::*;

    #[test]
    fn every_compiled_tool_and_scarf_is_in_the_registry_without_a_clash() {
        let registry = Registry::new(toolsets(), scarves()).unwrap();

        for tool in [
            "pool.status",
            "pool.reclaim",
            "database",
            "releaseDatabase",
            "hours.now",
            "board.page",
            "board.reply",
            "board.resolve",
            "board.read",
            "reports.file",
            "session.compact",
            "proxied.search",
            "proxied.describe",
            "proxied.call",
            "proxied.servers",
            "proxied.signIn",
            "proxied.signedIn",
            "proxied.signOut",
            "monitors.add",
            "monitors.list",
            "monitors.remove",
            "files.give",
            "files.reveal",
            "workflows.run",
            "peers.list",
            "peers.transcript",
            "messages.mail",
            "messages.ask",
            "overseer.stalls",
            "overseer.press",
            "overseer.cross_garden",
            "overseer.note",
            "overseer.raise_expired",
            "overseer.suggest_garden",
            "overseer.end_met",
            "overseer.garden",
            "safety.classify",
            "tunnel",
            "closeTunnel",
            "tunnels.list",
            "ogidoc.start",
            "ogidoc.stop",
            "ogidoc.sync",
            "ogidoc.reply",
            "ogidoc.hand",
            "ogidoc.undo",
            "ogidoc.finish",
            "ogidoc.choose",
            "ogidoc.settle",
            "ogidoc.comment",
            "safety.verdict",
            "safety.askBrianSaid",
            "safety.brianSaid",
            "github.pulls",
            "plan.start",
            "plan.rail",
            "plan.claim",
            "plan.settle",
            "plan.board",
            "plan.rows",
            "plan.draft",
            "push",
            "squash",
            "tickets.rows",
            "tickets.led",
            "tickets.file",
            "unblock.step",
            "unblock.clear",
        ]
        .into_iter()
        .chain(pr::VERBS)
        {
            assert!(registry.input(&ToolId::parse(tool).unwrap()).is_some(), "{tool} is not in the registry");
        }
        for scarf in
            ["builder", "fixer", "github", "home", "no-rules", "pantry", "plan", "reviewer", "safety-reviewer", "scout", "spec-writer", "tunnels", "upkeep"]
        {
            assert!(ScarfBook::scarf(&registry, &ScarfId::parse(scarf).unwrap()).is_some(), "the {scarf} scarf is not in the registry");
        }
    }

    // traces: D20 keep "Each agent scarf keeps a colour of its own"
    #[test]
    fn every_agent_scarf_compiled_in_gets_a_colour_the_sprite_has_an_edition_of() {
        const EDITIONS: usize = 7;
        let agents: Vec<ScarfId> = scarves().into_iter().filter(|scarf| !scarf.code_only && scarf.id.as_str() != "home").map(|scarf| scarf.id).collect();

        assert!(agents.len() <= EDITIONS, "{agents:?}: draw another edition of the Tendy sprite before a scarf past the seventh ships, or it wears grey");
    }

    #[test]
    fn new_garden_lists_only_scarves_compiled_in_and_a_fresh_install_starts_from_those_it_lists() {
        let compiled: Vec<ScarfId> = scarves().into_iter().map(|scarf| scarf.id).collect();
        for pick in ["builder", "fixer", "plan", "reviewer", "scout", "spec-writer"].map(ScarfId::from_static) {
            assert!(pickable(&pick) && compiled.contains(&pick), "{pick}");
        }
        for never in ["home", "safety-reviewer", "safety-gate", "tracer", "pantry", "no-rules"].map(ScarfId::from_static) {
            assert!(!pickable(&never), "{never} is no garden's to pick");
        }
        assert!(errands().iter().all(pickable), "a fresh install's defaults are all listed");
    }

    #[test]
    fn errands_picks_only_scarves_an_agent_can_wear_and_never_homes_or_the_safety_reviewers() {
        let compiled = scarves();

        for pick in errands() {
            let scarf = compiled.iter().find(|scarf| scarf.id == pick);
            assert!(scarf.is_some_and(|scarf| !scarf.code_only), "{pick} is no agent scarf");
            assert!(pick.as_str() != "home" && pick.as_str() != "safety-reviewer", "{pick} is not one-off work");
        }
    }

    #[test]
    fn every_agent_scarf_picks_an_agents_mail_and_ask_and_no_code_only_scarf_does() {
        let messages = [ToolId::from_static("messages.mail"), ToolId::from_static("messages.ask")];

        for scarf in scarves() {
            let picks = messages.iter().filter(|tool| scarf.tools.contains(tool)).count();
            let expected = if scarf.code_only { 0 } else { messages.len() };
            assert_eq!(picks, expected, "the {} scarf picks {picks} of the messages tools", scarf.id);
        }
    }

    #[test]
    fn every_compiled_setting_and_secret_is_declared_once_inside_its_owners_namespace() {
        let declared = tend_settings::Declarations::of(&toolsets(), &scarves());

        assert!(declared.is_ok(), "{:?}", declared.err());
    }
}
