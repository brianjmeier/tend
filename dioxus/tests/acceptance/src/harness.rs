//! The integrator's file: R2's compose behind `Harness`, with the cancel table's test scarves
//! compiled in beside the tracer's (never into `catalog`), and the modules R2 wires so far. A
//! scenario is armed once every module it needs is listed here.

use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use futures::future::{BoxFuture, ready};
use serde_json::{Value, json};
use tend_daemon::tracer;
use tend_link::Pipe;
use tend_sdk::testing::fixture;
use tend_sdk::{
    Answer, Brief, Cx, Done, Event, EventKind, Gated, Hand, MonitorSpec, Outcome, PageBody, PageId, Refusal, RefusalKind, RegionId, Scarf, ScarfId, Settle,
    Then, ThreadId, ToolId, When,
};
use tend_world::{Bytes, Install, World};

use crate::steps::{HOLD, HOLDER, PAGER, REPORT, REVIEW, REVIEWED, REVIEWS};
use crate::{DaemonHandle, Fakes, Harness, ModuleId};

pub const WIRED: &[ModuleId] = &[
    ModuleId("D1"),
    ModuleId("D2"),
    ModuleId("D3"),
    ModuleId("D4"),
    ModuleId("D5"),
    ModuleId("D8"),
    ModuleId("D6"),
    ModuleId("D7"),
    ModuleId("D10"),
    ModuleId("D11"),
    ModuleId("D13"),
    ModuleId("D14"),
    ModuleId("D15"),
    ModuleId("D16"),
    ModuleId("D17"),
    ModuleId("D19"),
    ModuleId("D20"),
    ModuleId("D21"),
    ModuleId("D23"),
    ModuleId("D24"),
    ModuleId("D26"),
    ModuleId("D27"),
    ModuleId("D28"),
    ModuleId("D29"),
    ModuleId("D30"),
    ModuleId("D31"),
    ModuleId("D32"),
    ModuleId("D33"),
    ModuleId("D34"),
    ModuleId("R2"),
    ModuleId("S2"),
    ModuleId("S3"),
    ModuleId("S6"),
    ModuleId("S8"),
    ModuleId("S9"),
    ModuleId("S10"),
    ModuleId("S11"),
    ModuleId("S13"),
    ModuleId("S15"),
    ModuleId("S18"),
    ModuleId("S19"),
    ModuleId("S20"),
    ModuleId("T1"),
    ModuleId("T2"),
    ModuleId("T3"),
    ModuleId("T5"),
    ModuleId("T6"),
    ModuleId("T7"),
    ModuleId("T8"),
    ModuleId("T10"),
    ModuleId("T11"),
    ModuleId("T12"),
    ModuleId("T13"),
    ModuleId("T14"),
];

/// Where every launch finds the helper, as the app bundle ships it. A scenario speaks for a session
/// over the wire the helper relays to, so none runs it.
const HELPER: &str = "/bundle/tend-helper";

pub fn harness() -> Option<Box<dyn Harness>> {
    Some(Box::new(R2))
}

struct R2;

impl Harness for R2 {
    fn compose(&self, w: World, install: Install, fakes: Fakes) -> BoxFuture<'_, DaemonHandle> {
        async move {
            let (pipe, machine) = (fakes.pipe, fakes.machine.clone());
            let machines = fakes.reaches.into_iter().map(|m| (m, Arc::new(pipe.clone()) as Arc<dyn Pipe>)).collect();
            let far: tend_daemon::TakeLanes = Box::new(move || Ok(pipe.serve(&machine)));
            let (repo, terminal) = (Arc::new(fakes.repo), Arc::new(fakes.terminal));
            let mut parts = tracer::parts("acceptance", fakes.machine, vec![fakes.program], PathBuf::from(HELPER), repo, terminal, far)
                .unwrap_or_else(|error| panic!("the tracer's parts: {error}"));
            parts.machines = machines;
            let parts = pages_in(hold_in(parts));
            let credential = tend_daemon::app_credential(&install);
            let daemon = tend_daemon::compose(w.clone(), install, parts).await.unwrap_or_else(|error| panic!("R2 composes: {error}"));
            let app = w.files.read(&credential).await.unwrap_or_else(|error| panic!("R2 wrote no app credential at {}: {error}", credential.display()));
            DaemonHandle { running: Box::new(daemon), app: String::from_utf8_lossy(&app).into_owned() }
        }
        .boxed()
    }
}

/// Holds until dropped, writing a file a second into `/holds/<hook>/` of its daemon's files, so a
/// hook that runs on after its cancel is seen. It holds once per hook and store: a tick or a check
/// that comes again answers at once.
async fn hold(cx: &Cx, hook: &str) -> Answer {
    let held = format!("held:{hook}");
    if cx.store().get(&held).is_none() && cx.store().put(&held, json!(true)).is_ok() {
        let w = cx.world();
        let mut written = 0_u64;
        loop {
            written += 1;
            let _ = w.files.write_atomic(&Path::new("/holds").join(hook).join(written.to_string()), Bytes::new()).await;
            w.timers.sleep_until(w.clock.now() + Duration::from_secs(1)).await;
        }
    }
    Answer::Done(Done::new("held", hook))
}

fn holds(hook: &'static str) -> impl for<'a> Fn(&'a Cx, Event) -> BoxFuture<'a, Outcome> + Send + Sync + 'static {
    move |cx, _| async move { hold(cx, hook).await.into() }.boxed()
}

/// Lets every gated call the cancel table does not hold through, as the tracer's gate does, and
/// holds the judging of a call of `hold.judged`.
fn judge<'a>(cx: &'a Cx, event: Event) -> BoxFuture<'a, Outcome> {
    async move {
        let Event::Judge(call) = event else { return Outcome::Settled };
        if matches!(&call.gated, Gated::Tool { tool, .. } if tool.as_str() == "hold.judged") {
            return hold(cx, "judge").await.into();
        }
        let allow = Settle::Allow { reason: "the cancel table allows every call it does not hold".to_owned(), words: None };
        cx.verdict(&call.check, allow).await.into()
    }
    .boxed()
}

/// Adds a monitor for its calling session whose check is `hold.check`, run once at the add.
fn monitor(cx: &Cx, _: Value) -> BoxFuture<'_, Answer> {
    async move {
        let Hand::Session(me) = cx.caller().who.clone() else {
            return Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: "only a session adds the cancel table's monitor".to_owned() });
        };
        let check = When::Check { every: Duration::from_hours(1), tool: ToolId::from_static("hold.check"), input: Value::Null };
        cx.monitor(MonitorSpec { when: check, then: Then::Wake { to: me, body: "the check changed".to_owned() } }).await
    }
    .boxed()
}

/// The `pager` scarf, whose agent draws the report page (`page.report`) on its board's card, so
/// the person has a page to comment on.
fn pages_in(mut parts: tend_daemon::Parts) -> tend_daemon::Parts {
    parts.toolsets.push(fixture::toolset(vec![fixture::tool("page.report", report), fixture::tool("page.reply", reply)]));
    parts.scarves.push(fixture::scarf(PAGER, &["page.report", "page.reply"], Vec::new()));
    parts
}

/// Replies on the thread `{thread, body}` names, as the calling session.
fn reply(cx: &Cx, input: Value) -> BoxFuture<'_, Answer> {
    async move {
        let (Some(thread), Some(body)) = (input["thread"].as_str().and_then(|t| ThreadId::parse(t).ok()), input["body"].as_str()) else {
            return Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: "a reply names its thread and its words".to_owned() });
        };
        cx.reply(thread, body.to_owned()).await
    }
    .boxed()
}

/// Draws the report page on the calling session's card.
fn report(cx: &Cx, _: Value) -> BoxFuture<'_, Answer> {
    async move {
        let (Ok(card), Ok(page)) = (RegionId::parse("card"), PageId::parse("report")) else {
            return Answer::Refused(Refusal { kind: RefusalKind::Invalid, why: "the report's ids are not ids".to_owned() });
        };
        cx.page(card, page, PageBody::Html(REPORT.to_owned())).await
    }
    .boxed()
}

/// The cancel table's scarves, which also answer every judge event. `hold` (code-only) holds a
/// rule pass on `Started`, a health run on `Tick`, an action on `Pressed` and the judging of a
/// call of `hold.judged`. `holder` (an agent's) picks the tools: `hold.call`, `hold.isolate` and
/// `hold.check` hold, `hold.judged` answers at once, and `hold.monitor` adds a monitor on
/// `hold.check`.
fn hold_in(mut parts: tend_daemon::Parts) -> tend_daemon::Parts {
    let rules = vec![
        fixture::rule("pass", &[EventKind::Started], holds("pass")),
        fixture::rule("health", &[EventKind::Tick], holds("health")),
        fixture::rule("action", &[EventKind::Pressed], holds("action")),
        fixture::rule("judge", &[EventKind::Judge], judge),
    ];
    let tools = vec![
        fixture::tool("hold.call", |cx, _| hold(cx, "call").boxed()),
        fixture::tool("hold.judged", |_, _| ready(Answer::Done(Done::new("judged", true))).boxed()),
        fixture::tool("hold.isolate", |cx, _| hold(cx, "isolate").boxed()),
        fixture::tool("hold.check", |cx, _| hold(cx, "check").boxed()),
        fixture::tool("hold.monitor", monitor),
    ];
    let picks = ["hold.call", "hold.judged", "hold.isolate", "hold.check", "hold.monitor"];
    parts.toolsets.push(fixture::toolset(tools));
    parts.scarves.retain(|scarf| scarf.id.as_str() != tracer::GATE);
    parts.scarves.push(Scarf { code_only: true, ..fixture::scarf(HOLD, &[], rules) });
    parts.scarves.push(fixture::scarf(HOLDER, &picks, Vec::new()));
    parts.judging = Some(ScarfId::from_static(HOLD));
    let review = fixture::rule("review", &[EventKind::Tick], |cx, _| {
        async move {
            let answer = cx.start_once("o/r#7", &ScarfId::from_static("tracer"), Brief::new(REVIEW)).await;
            let said = match &answer {
                Answer::Done(_) => "started".to_owned(),
                Answer::Queued(waits) => waits.waits_for.clone(),
                Answer::Refused(refusal) => refusal.why.clone(),
            };
            let _ = cx.world().files.write_atomic(Path::new(REVIEWED), Bytes::from(said)).await;
            answer.into()
        }
        .boxed()
    });
    parts.scarves.push(Scarf { code_only: true, ..fixture::scarf(REVIEWS, &[], vec![review]) });
    parts
}
