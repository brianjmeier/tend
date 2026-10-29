#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::panic::AssertUnwindSafe;

use futures::FutureExt;
use tend_sdk::testing::contract::{self, Bench};
use tend_sdk::testing::{Garden, fixture};
use tend_sdk::{BoxFuture, Cx, Event, Outcome, Refusal, RefusalKind, RuleId, Scarf, ScarfId, Toolset};

// traces: C5 not "KI-3 `{}` success"
// traces: C5 not "KI-15 parks counted as failures"
#[tokio::test]
async fn the_garden_passes_the_calls_contract() {
    contract::calls(Garden::new).await;
}

// traces: C5 not "KI-7 opt-in `ctx.signal`"
// traces: C5 not "KI-B reading another scarf's files"
// traces: C5 not "a budget primitive"
#[tokio::test]
async fn the_garden_passes_the_stores_contract() {
    contract::stores(Garden::new).await;
}

// traces: C5 test "fails when a brief names a tool the receiving session's scarf does not pick"
#[tokio::test]
async fn the_garden_passes_the_briefs_contract() {
    contract::briefs(Garden::new).await;
}

/// How a garden is bent to break one promise.
#[derive(Clone, Copy, PartialEq)]
enum Bend {
    /// Runs each rule on the session's own context instead of one that ends with the run.
    RunsOnTheSession,
    /// Reports a run that parked as failed.
    FailsParks,
    /// Checks a brief against every tool the garden has, not what its receiver picks.
    PicksEverything,
    /// Gives each tool a toolset, and so a store, of its own.
    SplitsToolsets,
    /// Puts every tool in one toolset, and so one store.
    MergesToolsets,
}

struct Bent {
    garden: Garden,
    scarves: Vec<Scarf>,
    bend: Bend,
}

fn bent(bend: Bend) -> impl FnOnce(Vec<Toolset>, Vec<Scarf>) -> Bent {
    move |toolsets, mut scarves| {
        if bend == Bend::PicksEverything {
            let every: Vec<_> = toolsets.iter().flat_map(|set| set.tools.iter().map(|tool| tool.id())).collect();
            scarves.iter_mut().for_each(|scarf| scarf.tools = every.clone());
        }
        let toolsets = match bend {
            Bend::SplitsToolsets => toolsets.into_iter().flat_map(|set| set.tools).map(|tool| fixture::toolset(vec![tool])).collect(),
            Bend::MergesToolsets => vec![fixture::toolset(toolsets.into_iter().flat_map(|set| set.tools).collect())],
            _ => toolsets,
        };
        Bent { garden: Garden::new(toolsets, scarves.clone()), scarves, bend }
    }
}

impl Bench for Bent {
    fn wear(&self, scarf: &ScarfId) -> Result<Cx, Refusal> {
        self.garden.wear(scarf)
    }

    fn emit<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Vec<(RuleId, Outcome)>> {
        async move {
            if self.bend == Bend::RunsOnTheSession {
                let worn = self.scarves.iter().filter(|scarf| scarf.id == cx.caller().scarf).flat_map(|scarf| scarf.rules.iter());
                let mut ran = Vec::new();
                for rule in worn.filter(|rule| rule.wakes_on().contains(&event.kind())) {
                    ran.push((rule.id(), rule.run(cx, event.clone()).await));
                }
                return ran;
            }
            let failing = |(rule, outcome)| match (outcome, self.bend) {
                (Outcome::Parked(condition), Bend::FailsParks) => (rule, Outcome::Failed(Refusal { kind: RefusalKind::Gone, why: condition.waits_for })),
                (outcome, _) => (rule, outcome),
            };
            self.garden.emit(cx, event).await.into_iter().map(failing).collect()
        }
        .boxed()
    }
}

async fn broken(scenario: impl Future<Output = ()>) -> String {
    match AssertUnwindSafe(scenario).catch_unwind().await {
        Ok(()) => panic!("the contract passed a garden that breaks it"),
        Err(payload) => payload.downcast_ref::<String>().cloned().or_else(|| payload.downcast_ref::<&str>().map(|text| (*text).to_owned())).unwrap_or_default(),
    }
}

#[tokio::test]
async fn the_contract_fails_a_garden_whose_rules_run_on_the_sessions_own_context() {
    assert!(broken(contract::stores(bent(Bend::RunsOnTheSession))).await.contains("a run's store took a write after its run ended"));
}

#[tokio::test]
async fn the_contract_fails_a_garden_that_gives_each_tool_a_store_of_its_own() {
    assert!(broken(contract::stores(bent(Bend::SplitsToolsets))).await.contains("two tools of one toolset do not share its store"));
}

#[tokio::test]
async fn the_contract_fails_a_garden_that_shares_one_store_across_toolsets() {
    assert!(broken(contract::stores(bent(Bend::MergesToolsets))).await.contains("a tool read another toolset's store"));
}

#[tokio::test]
async fn the_contract_fails_a_garden_that_counts_a_park_as_a_failure() {
    assert!(broken(contract::calls(bent(Bend::FailsParks))).await.contains("a rule whose call waits did not park"));
}

#[tokio::test]
async fn the_contract_fails_a_garden_that_checks_a_brief_against_tools_its_receiver_does_not_pick() {
    assert!(broken(contract::briefs(bent(Bend::PicksEverything))).await.contains("a brief that names a tool its receiver does not pick went"));
}
