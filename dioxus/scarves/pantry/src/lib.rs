//! Pantry's code Tendy in Home. Its rules run the pool's pass (`pool.reclaim`): on every tick, so
//! the pool keeps itself; when a session leaves the roster, so its leases are released then; and when
//! a session rests, so a database whose every holder rests stops, keeping its data. Who is gone or
//! resting is the roster's word, read by the pass: a holder no board shows is still a holder.

use std::sync::Arc;

use serde_json::{Value, json};
use tend_sdk::wire::{ActionId, Press, PressGlyph, Prose, RegionId, Row, Stack, TemplateId, Tone, View, Word};
use tend_sdk::{Answer, BoxFuture, Cx, Event, EventKind, Outcome, Rule, RuleId, Scarf, ScarfId, ToolId, WorkState};

const RECLAIM: ToolId = ToolId::from_static("pool.reclaim");
const STATUS: ToolId = ToolId::from_static("pool.status");
const CLEAR: ActionId = ActionId::from_static("clear");
const STATE: RegionId = RegionId::from_static("state");
const BUTTONS: RegionId = RegionId::from_static("buttons");

#[derive(Clone, Copy)]
enum Which {
    KeepPool,
    ReleaseOnEnd,
    PauseOnRest,
}

struct PantryRule(Which);

fn fact(name: &str, value: String) -> View {
    View::Row(Row { items: vec![View::Prose(Prose { markdown: name.to_owned() }), View::Prose(Prose { markdown: value })] })
}

/// How the pool stands, from `pool.status`: its word, amber while docker does not answer or a
/// database waits for the disk or the machine, and its facts.
pub fn stands(pool: &Value) -> View {
    let count = |of: &str| pool[of].as_array().map_or(0, Vec::len);
    let of_state = |state: &str| pool["databases"].as_array().map_or(0, |dbs| dbs.iter().filter(|db| db["state"]["state"] == state).count());
    let (databases, leases, running, waiting) = (count("databases"), count("leases"), of_state("running"), of_state("queued"));
    let free = pool["freeKib"].as_u64().map(|kib| format!("{:.1} GB", kib as f64 * 1024.0 / 1e9));
    let word = match (pool["docker"].as_str(), waiting) {
        (Some("notInstalled"), _) => Word { words: "Docker is not installed".to_owned(), tone: Tone::Amber },
        (Some("notRunning"), _) => Word { words: "Docker is not running".to_owned(), tone: Tone::Amber },
        (_, 0) => Word { words: format!("{running} running, {leases} leased"), tone: Tone::Calm },
        _ => Word { words: format!("{waiting} waiting to start, {} free", free.as_deref().unwrap_or("disk unknown")), tone: Tone::Amber },
    };
    let mut items = vec![View::Word(word), fact("Databases", format!("{databases} kept, {running} running")), fact("Leases", format!("{leases} live"))];
    items.extend(free.map(|free| fact("Free disk", free)));
    View::Stack(Stack { items })
}

/// Warns when a board could not be drawn: that is only that, the pass has run.
fn noted(answer: Answer) {
    if let Answer::Refused(refused) = answer {
        tracing::warn!(why = %refused.why, "Pantry's board was not drawn");
    }
}

/// Says how the pool stands.
async fn draw_state(cx: &Cx) {
    let stands = match cx.call(&STATUS, json!({})).await {
        Answer::Done(done) => done.fields().get("pool").map(stands),
        Answer::Refused(refused) => Some(View::Word(Word { words: refused.why, tone: Tone::Amber })),
        Answer::Queued(_) => None,
    };
    if let Some(stands) = stands {
        noted(cx.draw(STATE, stands).await);
    }
}

/// Draws what the person can press, which then stands.
async fn draw_buttons(cx: &Cx) {
    let clear = Press { label: "Clear what nobody holds".to_owned(), action: CLEAR, input: json!({}), glyph: Some(PressGlyph::Trash) };
    noted(cx.draw(BUTTONS, View::Stack(Stack { items: vec![View::Press(clear)] })).await);
}

/// Whether `event` is one this rule runs the pass on.
fn wakes(which: Which, cx: &Cx, event: &Event) -> bool {
    match (which, event) {
        (Which::KeepPool, Event::Tick { .. } | Event::Started) => true,
        (Which::KeepPool, Event::Pressed { action, .. }) => *action == CLEAR,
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

    fn says(&self) -> String {
        match self.0 {
            Which::KeepPool => "Keeps the pool on every tick: starts what waits, clears what nobody holds",
            Which::ReleaseOnEnd => "A lease ends when its holder does",
            Which::PauseOnRest => "A database whose every holder rests stops, keeping its data",
        }
        .to_owned()
    }

    fn wakes_on(&self) -> &[EventKind] {
        match self.0 {
            Which::KeepPool => &[EventKind::Tick, EventKind::Started, EventKind::Pressed],
            Which::ReleaseOnEnd | Which::PauseOnRest => &[EventKind::SessionChanged],
        }
    }

    fn run<'a>(&'a self, cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
        Box::pin(async move {
            if !wakes(self.0, cx, &event) {
                return Outcome::Settled;
            }
            let ran = cx.call(&RECLAIM, json!({})).await;
            if matches!(self.0, Which::KeepPool) {
                if matches!(event, Event::Started) {
                    draw_buttons(cx).await;
                }
                draw_state(cx).await;
            }
            ran.into()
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
        helpers: Vec::new(),
    }
}
