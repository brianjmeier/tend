//! Templates as `templates.list`, the write procedure and a garden's board read them: the five
//! shipped ones, written ones beside them, Home's locked, and the template each garden names.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::path::Path;
use std::str::FromStr;
use std::sync::{Arc, Mutex};

use serde_json::json;
use tend_state::{Change, Key, Writer};
use tend_templates::Templates;
use tend_view::fixture;
use tend_wire::next::{Answer, Area, Hand, RefusalKind, Region, Source, Template, TemplateId};
use tend_world::{FakeWorld, World};

const DIR: &str = "/data/dev.tend/state";

fn id<T: FromStr<Err = E>, E: Debug>(text: &str) -> T {
    text.parse().unwrap()
}

async fn open(world: &World) -> Templates {
    let (writer, _doc) = Writer::open(Path::new(DIR), world).await.unwrap();
    Templates::new(Arc::new(writer))
}

fn region(name: &str, columns: (u8, u8), stacked: u8) -> Region {
    Region { id: id(name), source: Source::Drawn, area: Area { columns, rows: (1, 2) }, stacked, component: None }
}

/// A board with a plan on the left and notes on the right.
fn billing() -> Template {
    Template { id: id("billing"), locked: false, regions: vec![region("plan", (1, 7), 0), region("notes", (7, 13), 1)], from: None }
}

fn ids(templates: &[Template]) -> Vec<&str> {
    templates.iter().map(|template| template.id.as_str()).collect()
}

fn refusal(answer: Answer) -> RefusalKind {
    match answer {
        Answer::Refused(refusal) => refusal.kind,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

#[tokio::test]
async fn a_fresh_daemon_lists_the_five_shipped_templates_as_the_view_contracts_fixture_has_them() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;

    let listed = templates.list();

    assert_eq!(listed, fixture::templates());
    assert_eq!(ids(&listed), ["home", "garden", "agent", "code-tendy", "settings"]);
    assert_eq!(listed.iter().filter(|template| template.locked).map(|template| template.id.as_str()).collect::<Vec<_>>(), ["home"]);
    assert!(tend_view::Templates::new(listed).is_ok(), "the app opens every board from what the daemon lists");
}

#[tokio::test]
async fn a_written_template_is_listed_after_the_shipped_ones_and_survives_a_restart() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;

    let answer = templates.write(billing(), Hand::Person).await;
    assert!(matches!(&answer, Answer::Done(done) if done.fields()["template"] == "billing"), "{answer:?}");
    drop(templates);

    let listed = open(&fake.world).await.list();
    assert_eq!(ids(&listed), ["home", "garden", "agent", "code-tendy", "settings", "billing"]);
    assert_eq!(listed[5], billing());
}

// traces: D14 keep "`templates.write` never says which garden a template came from"
#[tokio::test]
async fn a_write_drops_the_garden_it_says_a_template_came_from_and_keeps_the_one_a_save_gave_it() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;
    let claimed = || Some(id("elsewhere"));
    let saved = Template { id: id("saved"), from: Some(id("billing")), ..billing() };

    let written = templates.write(Template { from: claimed(), ..billing() }, Hand::Person).await;
    let kept = templates.save(saved.clone(), Hand::Session(id("s-mira"))).await;
    let rewritten = templates.write(Template { from: claimed(), ..saved }, Hand::Person).await;

    assert!([&written, &kept, &rewritten].iter().all(|answer| matches!(answer, Answer::Done(_))), "{written:?} {kept:?} {rewritten:?}");
    let from = |name: &str| templates.list().into_iter().find(|template| template.id.as_str() == name).unwrap().from;
    assert_eq!(from("billing"), None, "a write never says where a template came from");
    assert_eq!(from("saved"), Some(id("billing")), "a write keeps the garden a Tendy's save gave it");
}

#[tokio::test]
async fn an_agent_edits_a_shipped_template_in_its_place_through_the_same_write() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;
    let mut garden = fixture::templates().into_iter().find(|template| template.id.as_str() == "garden").unwrap();
    garden.regions.retain(|region| region.id.as_str() != "notes");

    let answer = templates.write(garden.clone(), Hand::Session(id("s-mira"))).await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    let listed = templates.list();
    assert_eq!(ids(&listed), ["home", "garden", "agent", "code-tendy", "settings"]);
    assert_eq!(listed[1], garden);
}

#[tokio::test]
async fn homes_template_is_locked_against_every_hand() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;
    let mut home = fixture::templates().remove(0);
    home.regions.pop();

    for hand in [Hand::Person, Hand::Session(id("s-mira")), Hand::Tend] {
        assert_eq!(refusal(templates.write(home.clone(), hand).await), RefusalKind::Denied);
    }
    assert_eq!(templates.list(), fixture::templates());
}

#[tokio::test]
async fn a_written_template_cannot_lock_itself_so_only_homes_is_ever_locked() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;

    let locked = Template { locked: true, ..billing() };

    assert_eq!(refusal(templates.write(locked, Hand::Person).await), RefusalKind::Invalid);
    assert_eq!(templates.list(), fixture::templates());
}

#[tokio::test]
async fn a_template_with_two_regions_of_one_id_or_an_empty_area_is_refused_and_not_kept() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;
    let mut twice = billing();
    twice.regions[1].id = id("plan");
    let mut empty = billing();
    empty.regions[0].area.columns = (7, 7);

    assert_eq!(refusal(templates.write(twice, Hand::Person).await), RefusalKind::Invalid);
    assert_eq!(refusal(templates.write(empty, Hand::Person).await), RefusalKind::Invalid);
    assert_eq!(templates.list(), fixture::templates());
}

#[tokio::test]
async fn a_new_garden_starts_on_the_shipped_garden_template_until_it_names_another() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;
    assert_eq!(templates.of_garden(&id("billing")), id::<TemplateId, _>("garden"));
    templates.write(billing(), Hand::Person).await;

    let answer = templates.name(&id("billing"), &id("billing")).await;

    assert!(matches!(answer, Answer::Done(_)), "{answer:?}");
    assert_eq!(templates.of_garden(&id("billing")), id::<TemplateId, _>("billing"));
    assert_eq!(templates.of_garden(&id("ops")), id::<TemplateId, _>("garden"), "another garden keeps the shipped one");
    drop(templates);
    assert_eq!(open(&fake.world).await.of_garden(&id("billing")), id::<TemplateId, _>("billing"));
}

#[tokio::test]
async fn a_garden_naming_a_template_nobody_has_is_refused_with_the_closest_names() {
    let fake = FakeWorld::new();
    let templates = open(&fake.world).await;

    let kind = refusal(templates.name(&id("billing"), &id("gardn")).await);

    assert!(matches!(&kind, RefusalKind::Unknown { closest } if closest.first().map(String::as_str) == Some("garden")), "{kind:?}");
    assert_eq!(templates.of_garden(&id("billing")), id::<TemplateId, _>("garden"));
}

#[tokio::test]
async fn each_record_that_does_not_read_is_warned_of_once_however_often_it_is_read() {
    let logs = Logs::default();
    let _guard = tracing::subscriber::set_default(logs.subscriber());
    let fake = FakeWorld::new();
    let (writer, _doc) = Writer::open(Path::new(DIR), &fake.world).await.unwrap();
    writer
        .commit(|doc| {
            doc.put(Key::parse("templates/broken").unwrap(), json!({"not": "a template"})).unwrap();
            doc.put(Key::parse("garden-templates/billing").unwrap(), json!(["not", "an", "id"])).unwrap();
            Change::Write
        })
        .await
        .unwrap();

    let templates = Templates::new(Arc::new(writer));
    for _ in 0..3 {
        assert_eq!(ids(&templates.list()), ["home", "garden", "agent", "code-tendy", "settings"]);
        assert_eq!(templates.of_garden(&id("billing")), id::<TemplateId, _>("garden"));
    }
    assert!(matches!(templates.name(&id("ops"), &id("agent")).await, Answer::Done(_)));
    assert!(matches!(refusal(templates.name(&id("ops"), &id("broken")).await), RefusalKind::Unknown { .. }));

    let warnings: Vec<String> = logs.lines().into_iter().filter(|line| line.starts_with("WARN")).collect();
    assert_eq!(warnings.len(), 2, "{warnings:?}");
    assert!(warnings.iter().any(|line| line.contains("templates/broken")), "{warnings:?}");
    assert!(warnings.iter().any(|line| line.contains("garden-templates/billing")), "{warnings:?}");
}

#[derive(Clone, Default)]
struct Logs(Arc<Mutex<Vec<u8>>>);

impl std::io::Write for Logs {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

impl Logs {
    fn subscriber(&self) -> impl tracing::Subscriber + Send + Sync {
        let to = self.clone();
        tracing_subscriber::fmt().with_writer(move || to.clone()).with_ansi(false).without_time().with_target(false).finish()
    }

    fn lines(&self) -> Vec<String> {
        String::from_utf8_lossy(&self.0.lock().unwrap()).lines().map(|line| line.trim().to_owned()).collect()
    }
}
