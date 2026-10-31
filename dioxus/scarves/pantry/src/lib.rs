//! Pantry's code Tendy in Home. Its rules run the pool's pass (`pool.reclaim`): on every tick, so
//! the pool keeps itself; when a session leaves the roster, so its leases are released then; and when
//! a session rests, so a database whose every holder rests stops, keeping its data. Who is gone or
//! resting is the roster's word, read by the pass: a holder no board shows is still a holder.

use std::sync::Arc;

use serde_json::json;
use tend_sdk::wire::TemplateId;
use tend_sdk::{BoxFuture, Cx, Event, EventKind, Outcome, Rule, RuleId, Scarf, ScarfId, ToolId, WorkState};

const RECLAIM: ToolId = ToolId::from_static("pool.reclaim");
const STATUS: ToolId = ToolId::from_static("pool.status");

#[derive(Clone, Copy)]
enum Which {
    KeepPool,
    ReleaseOnEnd,
    PauseOnRest,
}

struct PantryRule(Which);

/// Whether `event` is one this rule runs the pass on.
fn wakes(which: Which, cx: &Cx, event: &Event) -> bool {
    match (which, event) {
        (Which::KeepPool, Event::Tick { .. }) => true,
        (Which::ReleaseOnEnd, Event::SessionChanged { session, .. }) => cx.roster().get(session).is_none(),
        (Which::PauseOnRest, Event::SessionChanged { state, .. }) => matches!(state, WorkState::Idle | WorkState::Done { .. }),
        _ => false,
    }
}

impl Rule for PantryRule {
    fn id(&self) -> RuleId {
        RuleId::from_static(match self.0 {
            Which::KeepPool => "pantry.keep-pool",
            Which::ReleaseOnEnd => "pantry.release-on-end",
            Which::PauseOnRest => "pantry.pause-on-rest",
        })
    }

    fn wakes_on(&self) -> &[EventKind] {
        match self.0 {
            Which::KeepPool => &[EventKind::Tick],
            Which::ReleaseOnEnd | Which::PauseOnRest => &[EventKind::SessionChanged],
        }
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            match wakes(self.0, cx, &event) {
                true => cx.call(&RECLAIM, json!({})).await.into(),
                false => Outcome::Settled,
            }
        })
    }
}

pub fn scarf() -> Scarf {
    let rule = |which| Arc::new(PantryRule(which)) as Arc<dyn Rule>;
    Scarf {
        id: ScarfId::from_static("pantry"),
        code_only: true,
        tools: vec![STATUS, RECLAIM],
        rules: vec![rule(Which::KeepPool), rule(Which::ReleaseOnEnd), rule(Which::PauseOnRest)],
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("code-tendy"),
    }
}
