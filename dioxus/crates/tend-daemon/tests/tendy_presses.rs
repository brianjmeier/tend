#![allow(clippy::unwrap_used, clippy::expect_used)]
//! The person's press on a code Tendy's board, through the daemon the app talks to: the rules hear
//! the input the press was drawn with, and only a press the board drew runs.

use std::path::PathBuf;
use std::sync::Arc;

use futures::{FutureExt, StreamExt};
use serde_json::{Value, json};
use tend_client::Client;
use tend_daemon::{Daemon, compose, tracer};
use tend_programs::{Capabilities, FakeProgram};
use tend_repo::FakeRepo;
use tend_sdk::testing::fixture;
use tend_sdk::{Event, EventKind, Outcome, Scarf};
use tend_wire::r#gen::types::NoInput;
use tend_wire::next::{
    ActionId, Answer, GardenId, Press, Prose, RefusalKind, RegionId, ScarfId, TemplateId, TendiesDrawn, TendiesPress, TendiesStart, TendyId, TendyPress,
    TendyStart, View,
};
use tend_world::{Install, MachineId, World};

const BUTTONS: RegionId = RegionId::from_static("buttons");
const STATE: RegionId = RegionId::from_static("state");

fn the_press() -> ActionId {
    ActionId::parse("go").unwrap()
}

fn on_pr_7() -> Value {
    json!({ "repo": "o/r", "number": 7 })
}

/// A code-only scarf that draws one press with an input as it starts, and draws what a press's
/// input was when it hears one.
fn pressing() -> Scarf {
    let rule = fixture::rule("press", &[EventKind::Started, EventKind::Pressed], |cx, event| {
        async move {
            let (region, view) = match event {
                Event::Pressed { input, .. } => (STATE, View::Prose(Prose { markdown: input.to_string() })),
                _ => (BUTTONS, View::Press(Press { label: "Go on o/r#7".to_owned(), action: the_press(), input: on_pr_7(), glyph: None })),
            };
            cx.draw(region, view).await;
            Outcome::Settled
        }
        .boxed()
    });
    Scarf { code_only: true, template: TemplateId::from_static("code-tendy"), ..fixture::scarf("pressing", &[], vec![rule]) }
}

struct Bed {
    _dir: tempfile::TempDir,
    _daemon: Daemon,
    person: Client,
}

async fn bed() -> Bed {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    let program = FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone());
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(futures::stream::empty().boxed()));
    let machine = MachineId::parse("home").unwrap();
    let mut parts = tracer::parts("test", machine, vec![Arc::new(program)], PathBuf::from("/helper"), Arc::new(FakeRepo::default()), far).unwrap();
    parts.scarves.push(pressing());
    let install = Install::under(dir.path());
    let daemon = compose(fake.world.clone(), install.clone(), parts).await.unwrap();
    let app = fake.world.files.read(&tend_daemon::app_credential(&install)).await.unwrap();
    let person = Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap();
    Bed { _dir: dir, _daemon: daemon, person }
}

impl Bed {
    async fn tendy(&self) -> TendyId {
        let start = TendyStart { scarf: ScarfId::from_static("pressing"), garden: GardenId::from_static("home"), machine: "home".to_owned() };
        let Answer::Done(done) = self.person.call::<TendiesStart>(&start).await.unwrap() else { panic!("the Tendy did not start") };
        TendyId::parse(done.fields()["tendy"].as_str().unwrap()).unwrap()
    }

    async fn press(&self, tendy: &TendyId, input: Value) -> Answer {
        self.person.call::<TendiesPress>(&TendyPress { tendy: tendy.clone(), action: the_press(), input }).await.unwrap()
    }

    async fn heard(&self, tendy: &TendyId) -> Option<View> {
        let drawn = self.person.call::<TendiesDrawn>(&NoInput {}).await.unwrap();
        drawn.get(tendy).and_then(|regions| regions.get(&STATE)).cloned()
    }
}

// traces: D24 keep "A press on a code Tendy's board reaches its rules with the input it was drawn with, and a press its board does not draw is refused"
#[tokio::test]
async fn a_press_reaches_the_tendys_rules_with_the_input_it_was_drawn_with() {
    let bed = bed().await;
    let tendy = bed.tendy().await;

    let pressed = bed.press(&tendy, on_pr_7()).await;

    assert!(matches!(pressed, Answer::Done(_)), "{pressed:?}");
    assert_eq!(bed.heard(&tendy).await, Some(View::Prose(Prose { markdown: on_pr_7().to_string() })), "the rules heard another input");
}

// traces: D24 keep "A press on a code Tendy's board reaches its rules with the input it was drawn with, and a press its board does not draw is refused"
#[tokio::test]
async fn a_press_with_an_input_the_tendy_never_drew_is_refused_and_its_rules_hear_nothing() {
    let bed = bed().await;
    let tendy = bed.tendy().await;

    let pressed = bed.press(&tendy, json!({ "repo": "o/r", "number": 8 })).await;

    assert!(matches!(&pressed, Answer::Refused(refusal) if refusal.kind == RefusalKind::Denied), "{pressed:?}");
    assert_eq!(bed.heard(&tendy).await, None, "the rules heard a press the board never drew");
}
