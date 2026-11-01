//! K8's edge into D14 templates, across D1 -> D14: what the one state writer needs of the templates
//! store over it. Written from the D1, D14 and C8 cards and both owners' ledgers before reading
//! D14's implementation: the store never opens a writer of its own, keys every record under its own
//! prefixes, decides a refusal (Home's locked flag, an unknown name) inside the commit and discards
//! it, answers a write the disk refused as refused, and reads one bad record as that record's
//! failure alone (KI-31).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{Value, json};
use tend_state::{Change, Doc, Key, Revision, Writer};
use tend_templates::Templates;
use tend_wire::next::{Answer, GardenId, Hand, RefusalKind, SessionId, Template, TemplateId};
use tend_world::{BoxFuture, Bytes, FakeWorld, FileKind, Files, Lock, LockFault, MemFiles, World};

const DIR: &str = "/data/dev.tend/state";

fn key(text: &str) -> Key {
    Key::parse(text).unwrap()
}

fn garden(text: &str) -> GardenId {
    GardenId::parse(text).unwrap()
}

fn template_id(text: &str) -> TemplateId {
    TemplateId::parse(text).unwrap()
}

fn shipped() -> Vec<Template> {
    tend_view::fixture::templates()
}

fn shipped_one(id: &str) -> Template {
    shipped().into_iter().find(|t| t.id.as_str() == id).unwrap()
}

/// The shipped garden board, written again under a new id.
fn draft() -> Template {
    Template { id: template_id("draft"), ..shipped_one("garden") }
}

async fn open(world: &World) -> Arc<Writer> {
    Arc::new(Writer::open(Path::new(DIR), world).await.unwrap().0)
}

fn revision(writer: &Writer) -> Revision {
    writer.watch().borrow().revision()
}

fn keys(doc: &Doc) -> Vec<String> {
    doc.keys("").map(|k| k.as_str().to_owned()).collect()
}

fn done(answer: Answer) {
    assert!(matches!(answer, Answer::Done(_)), "expected done, got {answer:?}");
}

fn refused(answer: Answer) -> RefusalKind {
    match answer {
        Answer::Refused(refusal) => refusal.kind,
        other => panic!("expected a refusal, got {other:?}"),
    }
}

fn ids(list: &[Template]) -> Vec<&str> {
    list.iter().map(|t| t.id.as_str()).collect()
}

/// Files that refuse every write, rename and removal while `full` is set, as a full disk would.
struct FullDisk {
    inner: Arc<MemFiles>,
    full: AtomicBool,
}

impl FullDisk {
    fn world(fake: &FakeWorld) -> (Arc<FullDisk>, World) {
        let disk = Arc::new(FullDisk { inner: fake.files.clone(), full: AtomicBool::new(false) });
        let mut world = fake.world.clone();
        world.files = disk.clone();
        (disk, world)
    }

    fn fill(&self, full: bool) {
        self.full.store(full, Ordering::SeqCst);
    }

    fn refuse<'a, T: Send + 'a>(&self, then: BoxFuture<'a, io::Result<T>>) -> BoxFuture<'a, io::Result<T>> {
        match self.full.load(Ordering::SeqCst) {
            true => Box::pin(async { Err(io::Error::new(io::ErrorKind::StorageFull, "the disk is full")) }),
            false => then,
        }
    }
}

impl Files for FullDisk {
    fn read(&self, p: &Path) -> BoxFuture<'_, io::Result<Bytes>> {
        self.inner.read(p)
    }

    fn write_atomic(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.refuse(self.inner.write_atomic(p, b))
    }

    fn write_private(&self, p: &Path, b: Bytes) -> BoxFuture<'_, io::Result<()>> {
        self.refuse(self.inner.write_private(p, b))
    }

    fn create_dir_all(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.inner.create_dir_all(p)
    }

    fn symlink(&self, original: &Path, link: &Path) -> BoxFuture<'_, io::Result<()>> {
        Files::symlink(&*self.inner, original, link)
    }

    fn list(&self, p: &Path) -> BoxFuture<'_, io::Result<Vec<PathBuf>>> {
        self.inner.list(p)
    }

    fn rename(&self, from: &Path, to: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.refuse(self.inner.rename(from, to))
    }

    fn remove(&self, p: &Path) -> BoxFuture<'_, io::Result<()>> {
        self.refuse(self.inner.remove(p))
    }

    fn kind(&self, p: &Path) -> BoxFuture<'_, io::Result<FileKind>> {
        self.inner.kind(p)
    }

    fn canonicalize(&self, p: &Path) -> BoxFuture<'_, io::Result<PathBuf>> {
        self.inner.canonicalize(p)
    }

    fn lock(&self, p: &Path, holder: &str) -> BoxFuture<'_, Result<Lock, LockFault>> {
        self.inner.lock(p, holder)
    }
}

#[tokio::test]
async fn an_empty_state_document_lists_the_five_shipped_templates_in_order() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;

    let list = Templates::new(writer.clone()).list();

    assert!(writer.watch().borrow().is_empty());
    assert_eq!(list, shipped());
    assert_eq!(ids(&list), ["home", "garden", "agent", "code-tendy", "settings"]);
}

#[tokio::test]
async fn homes_template_refuses_every_hand_and_the_revision_stays() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let templates = Templates::new(writer.clone());
    let before = revision(&writer);
    let mut watcher = writer.watch();
    watcher.borrow_and_update();
    let unlocked = Template { locked: false, ..shipped_one("home") };

    for by in [Hand::Person, Hand::Session(SessionId::parse("s-1").unwrap()), Hand::Tend] {
        assert_eq!(refused(templates.write(unlocked.clone(), by).await), RefusalKind::Denied);
    }

    assert_eq!(revision(&writer), before);
    assert!(!watcher.has_changed().unwrap());
    assert_eq!(templates.list(), shipped());
}

#[tokio::test]
async fn a_template_that_cannot_be_written_or_named_keeps_the_revision() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let templates = Templates::new(writer.clone());
    let before = revision(&writer);
    let locks_itself = Template { locked: true, ..draft() };

    let invalid = refused(templates.write(locks_itself, Hand::Person).await);
    let unknown = refused(templates.name(&garden("g-1"), &template_id("revue")).await);

    assert_eq!(invalid, RefusalKind::Invalid);
    assert!(matches!(unknown, RefusalKind::Unknown { .. }), "{unknown:?}");
    assert_eq!(revision(&writer), before);
}

#[tokio::test]
async fn a_written_template_is_listed_as_soon_as_the_write_answers_done() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let templates = Templates::new(writer.clone());

    done(templates.write(draft(), Hand::Person).await);

    assert_eq!(ids(&templates.list()), ["home", "garden", "agent", "code-tendy", "settings", "draft"]);
}

#[tokio::test]
async fn written_templates_and_a_gardens_choice_survive_a_handover_to_the_next_writer() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let templates = Templates::new(writer.clone());
    let mut garden_board = shipped_one("garden");
    garden_board.regions.pop();
    done(templates.write(draft(), Hand::Person).await);
    done(templates.write(garden_board.clone(), Hand::Session(SessionId::parse("s-1").unwrap())).await);
    done(templates.name(&garden("g-1"), &template_id("draft")).await);
    drop(templates);
    drop(writer);

    let next = Templates::new(open(&fake.world).await);

    let list = next.list();
    assert_eq!(ids(&list), ["home", "garden", "agent", "code-tendy", "settings", "draft"]);
    assert_eq!(list[1], garden_board);
    assert_eq!(list[5], draft());
    assert_eq!(next.of_garden(&garden("g-1")), template_id("draft"));
    assert_eq!(next.of_garden(&garden("g-2")), template_id("garden"));
}

#[tokio::test]
async fn a_gardens_template_never_reaches_a_garden_whose_name_continues_it() {
    let fake = FakeWorld::new();
    let templates = Templates::new(open(&fake.world).await);

    done(templates.name(&garden("g-1"), &template_id("agent")).await);

    assert_eq!(templates.of_garden(&garden("g-1")), template_id("agent"));
    assert_eq!(templates.of_garden(&garden("g-10")), template_id("garden"));
}

#[tokio::test]
async fn writing_the_template_a_hand_already_wrote_keeps_the_revision() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let templates = Templates::new(writer.clone());
    done(templates.write(draft(), Hand::Person).await);
    done(templates.name(&garden("g-1"), &template_id("draft")).await);
    let before = revision(&writer);

    done(templates.write(draft(), Hand::Person).await);
    done(templates.name(&garden("g-1"), &template_id("draft")).await);

    assert_eq!(revision(&writer), before);
}

#[tokio::test]
async fn a_write_keys_its_records_under_its_own_prefixes_and_leaves_every_other_stores_records_as_they_were() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    writer
        .commit(|doc| {
            doc.put(key("sessions/s-1"), json!({"scarf": "builder"})).unwrap();
            doc.put(key("settings/home/hours.zone"), json!("UTC")).unwrap();
            Change::Write
        })
        .await
        .unwrap();
    let others = keys(&writer.watch().borrow());
    let templates = Templates::new(writer.clone());

    done(templates.write(draft(), Hand::Person).await);
    done(templates.name(&garden("g-1"), &template_id("draft")).await);

    let doc = writer.watch().borrow().clone();
    assert_eq!(doc.get::<Value>(&key("sessions/s-1")).unwrap().unwrap().as_ref(), &json!({"scarf": "builder"}));
    assert_eq!(doc.get::<Value>(&key("settings/home/hours.zone")).unwrap().unwrap().as_ref(), &json!("UTC"));
    let mut added: Vec<String> = keys(&doc).into_iter().filter(|k| !others.contains(k)).collect();
    added.sort();
    assert_eq!(added, ["garden-templates/g-1", "templates/draft"]);
}

#[tokio::test]
async fn a_write_the_disk_refuses_is_refused_and_the_list_stays_as_it_was() {
    let fake = FakeWorld::new();
    let (disk, world) = FullDisk::world(&fake);
    let templates = Templates::new(open(&world).await);

    disk.fill(true);
    let write = templates.write(draft(), Hand::Person).await;
    let name = templates.name(&garden("g-1"), &template_id("agent")).await;
    disk.fill(false);

    refused(write);
    refused(name);
    assert_eq!(templates.list(), shipped());
    assert_eq!(templates.of_garden(&garden("g-1")), template_id("garden"));
    done(templates.write(draft(), Hand::Person).await);
    assert_eq!(templates.list().len(), 6);
}

#[tokio::test]
async fn a_written_template_that_does_not_read_fails_only_itself() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    done(Templates::new(writer.clone()).write(draft(), Hand::Person).await);
    writer
        .commit(|doc| {
            doc.put(key("templates/broken"), json!({"not": ["a", "template"]})).unwrap();
            doc.put(key("garden-templates/g-2"), json!(["not", "a", "name"])).unwrap();
            Change::Write
        })
        .await
        .unwrap();

    let templates = Templates::new(writer.clone());

    assert_eq!(ids(&templates.list()), ["home", "garden", "agent", "code-tendy", "settings", "draft"]);
    assert_eq!(templates.of_garden(&garden("g-2")), template_id("garden"));
}

#[tokio::test]
async fn a_template_write_and_another_stores_commit_at_once_both_land() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let templates = Templates::new(writer.clone());

    let (answer, other) = tokio::join!(
        templates.write(draft(), Hand::Person),
        writer.commit(|doc| {
            doc.put(key("sessions/s-2"), json!({"scarf": "builder"})).unwrap();
            Change::Write
        })
    );

    done(answer);
    other.unwrap();
    assert_eq!(templates.list().len(), 6);
    assert!(writer.watch().borrow().get::<Value>(&key("sessions/s-2")).unwrap().is_some());
}

#[tokio::test]
async fn naming_a_template_again_repairs_a_gardens_choice_that_does_not_read() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    writer
        .commit(|doc| {
            doc.put(key("garden-templates/g-2"), json!(["not", "a", "name"])).unwrap();
            Change::Write
        })
        .await
        .unwrap();
    let templates = Templates::new(writer.clone());

    done(templates.name(&garden("g-2"), &template_id("agent")).await);

    assert_eq!(templates.of_garden(&garden("g-2")), template_id("agent"));
}

#[tokio::test]
async fn a_garden_with_the_longest_id_keeps_the_template_it_names_across_a_handover() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let far = garden(&"g".repeat(128));
    done(Templates::new(writer.clone()).name(&far, &template_id("agent")).await);
    drop(writer);

    let next = Templates::new(open(&fake.world).await);

    assert_eq!(next.of_garden(&far), template_id("agent"));
}
