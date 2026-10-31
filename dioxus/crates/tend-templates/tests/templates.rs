//! Templates as `templates.list`, the write procedure and a garden's board read them: the five
//! shipped ones, written ones beside them, Home's locked, and the template each garden names.
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::fmt::Debug;
use std::path::Path;
use std::str::FromStr;
use std::sync::Arc;

use tend_state::Writer;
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
    Region { id: id(name), source: Source::Drawn, area: Area { columns, rows: (1, 2) }, stacked }
}

/// A board with a plan on the left and notes on the right.
fn billing() -> Template {
    Template { id: id("billing"), locked: false, regions: vec![region("plan", (1, 7), 0), region("notes", (7, 13), 1)] }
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
