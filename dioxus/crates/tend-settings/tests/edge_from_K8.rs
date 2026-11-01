//! K8's edge into D13 settings, across D1 -> D13: what the one state writer needs of the settings
//! store over it. Written from the D1 and D13 cards and both owners' ledgers before reading D13's
//! implementation: the store never opens a writer of its own, keys every record under its own
//! prefix, decides a refusal inside the commit and discards it, answers a write the disk refused as
//! refused, and reads one bad record as that record's failure alone (KI-31).
#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{Value, json};
use tend_sdk::testing::fixture;
use tend_sdk::wire::Setting;
use tend_sdk::{Answer, Control, GardenId, RefusalKind, Scarf, ScarfId, SecretDecl, SettingDecl, SettingId, Toolset};
use tend_settings::{Scope, Settings};
use tend_state::{Change, Doc, Key, Revision, Writer};
use tend_world::{BoxFuture, Bytes, FakeWorld, FileKind, Files, Lock, LockFault, MemFiles, World};

const DIR: &str = "/data/dev.tend/state";

fn setting(text: &str) -> SettingId {
    SettingId::parse(text).unwrap()
}

fn garden(text: &str) -> GardenId {
    GardenId::parse(text).unwrap()
}

fn key(text: &str) -> Key {
    Key::parse(text).unwrap()
}

fn decl(id: &str, default: Value, control: Control) -> SettingDecl {
    SettingDecl { id: setting(id), label: id.to_owned(), default, control }
}

/// One toolset with a toggle, a text field and a sign-in, and one scarf: the fence it gets is the
/// store's own.
fn declared() -> (Vec<Toolset>, Vec<Scarf>) {
    let mut tools = fixture::toolset(Vec::new());
    tools.id = "hours".parse().unwrap();
    tools.settings = vec![decl("hours.weekends", json!(false), Control::Toggle), decl("hours.zone", json!("UTC"), Control::Text)];
    tools.secrets = vec![SecretDecl { id: setting("hours.token"), label: "Hours token".to_owned() }];
    (vec![tools], vec![fixture::scarf("builder", &[], Vec::new())])
}

fn settings(writer: &Arc<Writer>) -> Settings {
    let (toolsets, scarves) = declared();
    Settings::new(writer.clone(), &toolsets, &scarves).expect("the fixture declares valid settings")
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
async fn the_store_works_over_the_writer_it_is_handed_while_that_writer_holds_the_folder() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);

    done(store.write(Scope::Home, &setting("hours.zone"), &[], json!("Europe/Lisbon")).await);

    assert_eq!(store.read::<String>(&garden("g-1"), &setting("hours.zone")).unwrap(), "Europe/Lisbon");
}

#[tokio::test]
async fn a_write_is_read_back_as_soon_as_it_answers_done() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);
    let before = revision(&writer);

    done(store.write(Scope::Garden(garden("g-1")), &setting("hours.weekends"), &[], json!(true)).await);

    assert!(store.read::<bool>(&garden("g-1"), &setting("hours.weekends")).unwrap());
    assert!(revision(&writer) > before);
}

#[tokio::test]
async fn home_and_garden_choices_and_a_secret_survive_a_handover_to_the_next_writer() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);
    done(store.write(Scope::Home, &setting("hours.zone"), &[], json!("Asia/Tokyo")).await);
    done(store.write(Scope::Garden(garden("g-1")), &setting("hours.zone"), &[], json!("Europe/Paris")).await);
    done(store.write(Scope::Home, &setting("hours.token"), &[], json!("t-123")).await);
    drop(store);
    drop(writer);

    let next = settings(&open(&fake.world).await);

    assert_eq!(next.read::<String>(&garden("g-1"), &setting("hours.zone")).unwrap(), "Europe/Paris");
    assert_eq!(next.read::<String>(&garden("g-2"), &setting("hours.zone")).unwrap(), "Asia/Tokyo");
    assert_eq!(next.secret(&"hours".parse().unwrap(), &setting("hours.token")).unwrap().expose(), "t-123");
    assert!(next.signins_needed().is_empty());
}

#[tokio::test]
async fn a_write_keys_its_records_under_settings_and_leaves_every_other_stores_records_as_they_were() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    writer
        .commit(|doc| {
            doc.put(key("sessions/s-1"), json!({"scarf": "builder"})).unwrap();
            doc.put(key("templates/draft"), json!({"locked": false})).unwrap();
            Change::Write
        })
        .await
        .unwrap();
    let others = keys(&writer.watch().borrow());
    let store = settings(&writer);

    done(store.write(Scope::Home, &setting("hours.zone"), &[], json!("UTC+1")).await);
    done(store.write(Scope::Garden(garden("g-1")), &setting("hours.weekends"), &[], json!(true)).await);
    done(store.write(Scope::Home, &setting("hours.token"), &[], json!("t-1")).await);
    done(store.write(Scope::Home, &Settings::fence_of(&ScarfId::parse("builder").unwrap()).unwrap(), &[], json!({"paths": ["src"]})).await);

    let doc = writer.watch().borrow().clone();
    assert_eq!(doc.get::<Value>(&key("sessions/s-1")).unwrap().unwrap().as_ref(), &json!({"scarf": "builder"}));
    assert_eq!(doc.get::<Value>(&key("templates/draft")).unwrap().unwrap().as_ref(), &json!({"locked": false}));
    let added: Vec<String> = keys(&doc).into_iter().filter(|k| !others.contains(k)).collect();
    assert_eq!(added.len(), 4, "one record per choice: {added:?}");
    assert!(added.iter().all(|k| k.starts_with("settings/")), "{added:?}");
}

#[tokio::test]
async fn a_refused_write_keeps_the_revision_and_wakes_no_watcher() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);
    let fence = Settings::fence_of(&ScarfId::parse("builder").unwrap()).unwrap();
    let before = revision(&writer);
    let mut watcher = writer.watch();
    watcher.borrow_and_update();

    let unknown = refused(store.write(Scope::Home, &setting("hours.zones"), &[], json!("UTC")).await);
    let cannot = refused(store.write(Scope::Home, &setting("hours.weekends"), &[], json!("yes")).await);
    let no_place = refused(store.write(Scope::Home, &setting("hours.zone"), &["inner".to_owned()], json!("UTC")).await);
    let fence_in_garden = refused(store.write(Scope::Garden(garden("g-1")), &fence, &[], json!({"paths": []})).await);
    let secret_in_garden = refused(store.write(Scope::Garden(garden("g-1")), &setting("hours.token"), &[], json!("t")).await);

    assert!(matches!(unknown, RefusalKind::Unknown { .. }), "{unknown:?}");
    assert_eq!([cannot, no_place, fence_in_garden, secret_in_garden], [RefusalKind::Invalid, RefusalKind::Invalid, RefusalKind::Invalid, RefusalKind::Invalid]);
    assert_eq!(revision(&writer), before);
    assert!(!watcher.has_changed().unwrap());
}

#[tokio::test]
async fn writing_the_choice_a_setting_already_holds_keeps_the_revision() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);
    done(store.write(Scope::Home, &setting("hours.zone"), &[], json!("UTC+2")).await);
    let before = revision(&writer);

    done(store.write(Scope::Home, &setting("hours.zone"), &[], json!("UTC+2")).await);

    assert_eq!(revision(&writer), before);
}

#[tokio::test]
async fn a_write_the_disk_refuses_is_refused_and_the_choice_stays_as_it_was() {
    let fake = FakeWorld::new();
    let (disk, world) = FullDisk::world(&fake);
    let writer = open(&world).await;
    let store = settings(&writer);
    done(store.write(Scope::Home, &setting("hours.zone"), &[], json!("UTC")).await);

    disk.fill(true);
    let answer = store.write(Scope::Home, &setting("hours.zone"), &[], json!("UTC+5")).await;
    disk.fill(false);

    refused(answer);
    assert_eq!(store.read::<String>(&garden("g-1"), &setting("hours.zone")).unwrap(), "UTC");
    done(store.write(Scope::Home, &setting("hours.zone"), &[], json!("UTC+5")).await);
    assert_eq!(store.read::<String>(&garden("g-1"), &setting("hours.zone")).unwrap(), "UTC+5");
}

#[tokio::test]
async fn a_gardens_choice_never_reaches_a_garden_whose_name_continues_it() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);

    done(store.write(Scope::Garden(garden("g-1")), &setting("hours.zone"), &[], json!("UTC+9")).await);

    assert_eq!(store.read::<String>(&garden("g-1"), &setting("hours.zone")).unwrap(), "UTC+9");
    assert_eq!(store.read::<String>(&garden("g-10"), &setting("hours.zone")).unwrap(), "UTC");
}

#[tokio::test]
async fn a_choice_that_does_not_read_fails_only_its_own_setting() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    done(settings(&writer).write(Scope::Home, &setting("hours.zone"), &[], json!("UTC+3")).await);
    let records: Vec<Key> = writer.watch().borrow().keys("settings").cloned().collect();
    writer
        .commit(|doc| {
            doc.put(key("settings/home/hours.weekends"), json!({"not": ["a", "choice"]})).unwrap();
            Change::Write
        })
        .await
        .unwrap();

    let store = settings(&writer);

    assert_eq!(records, [key("settings/home/hours.zone")]);
    assert_eq!(store.read::<String>(&garden("g-1"), &setting("hours.zone")).unwrap(), "UTC+3");
    done(store.write(Scope::Home, &setting("hours.weekends"), &[], json!(true)).await);
    assert!(store.read::<bool>(&garden("g-1"), &setting("hours.weekends")).unwrap());
}

#[tokio::test]
async fn a_fence_is_chosen_once_in_home_and_every_garden_reads_it() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);
    let fence = Settings::fence_of(&ScarfId::parse("builder").unwrap()).unwrap();

    done(store.write(Scope::Home, &fence, &[], json!({"paths": ["src", "docs"]})).await);

    for g in ["g-1", "g-2"] {
        let value = store.value(&garden(g), &fence).unwrap();
        assert_eq!(value.chosen, Some(json!({"paths": ["src", "docs"]})));
    }
}

#[tokio::test]
async fn a_settings_write_and_another_stores_commit_at_once_both_land() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);
    let zone = setting("hours.zone");

    let (answer, other) = tokio::join!(
        store.write(Scope::Home, &zone, &[], json!("UTC-4")),
        writer.commit(|doc| {
            doc.put(key("sessions/s-2"), json!({"scarf": "builder"})).unwrap();
            Change::Write
        })
    );

    done(answer);
    other.unwrap();
    assert_eq!(store.read::<String>(&garden("g-1"), &setting("hours.zone")).unwrap(), "UTC-4");
    assert!(writer.watch().borrow().get::<Value>(&key("sessions/s-2")).unwrap().is_some());
}

fn listed(list: Vec<Setting>, id: &str) -> Value {
    list.into_iter().find(|s| s.id.as_str() == id).unwrap_or_else(|| panic!("{id} is not listed")).value
}

#[tokio::test]
async fn a_gardens_choice_of_a_setting_with_the_longest_ids_lands_and_reads_back() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let long = setting(&format!("hours.{}", "z".repeat(128)));
    let (mut toolsets, scarves) = declared();
    toolsets[0].settings.push(decl(long.as_str(), json!("UTC"), Control::Text));
    let store = Settings::new(writer.clone(), &toolsets, &scarves).expect("the id is the toolset's own");
    let far = garden(&"g".repeat(128));

    done(store.write(Scope::Garden(far.clone()), &long, &[], json!("UTC+12")).await);

    assert_eq!(store.read::<String>(&far, &long).unwrap(), "UTC+12");
    assert_eq!(store.read::<String>(&garden("g-1"), &long).unwrap(), "UTC");
}

#[tokio::test]
async fn the_list_at_a_scope_shows_each_write_once_it_answers_done_and_after_a_handover_and_never_a_secrets_text() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    let store = settings(&writer);
    done(store.write(Scope::Home, &setting("hours.zone"), &[], json!("Asia/Tokyo")).await);
    done(store.write(Scope::Garden(garden("g-1")), &setting("hours.zone"), &[], json!("Europe/Paris")).await);
    done(store.write(Scope::Home, &setting("hours.token"), &[], json!("t-123")).await);

    assert_eq!(listed(store.list(&Scope::Garden(garden("g-1"))), "hours.zone"), json!("Europe/Paris"));
    assert_eq!(listed(store.list(&Scope::Home), "hours.zone"), json!("Asia/Tokyo"));
    drop(store);
    drop(writer);

    let next = settings(&open(&fake.world).await);

    assert_eq!(listed(next.list(&Scope::Garden(garden("g-1"))), "hours.zone"), json!("Europe/Paris"));
    assert_eq!(listed(next.list(&Scope::Garden(garden("g-2"))), "hours.zone"), json!("Asia/Tokyo"));
    assert_eq!(listed(next.list(&Scope::Home), "hours.token"), Value::Null);
}

#[tokio::test]
async fn a_choice_that_does_not_read_leaves_every_other_row_of_the_list_as_chosen() {
    let fake = FakeWorld::new();
    let writer = open(&fake.world).await;
    done(settings(&writer).write(Scope::Home, &setting("hours.zone"), &[], json!("UTC+3")).await);
    writer
        .commit(|doc| {
            doc.put(key("settings/home/hours.weekends"), json!({"not": ["a", "choice"]})).unwrap();
            Change::Write
        })
        .await
        .unwrap();

    let list = settings(&writer).list(&Scope::Home);

    let mut ids: Vec<&str> = list.iter().map(|s| s.id.as_str()).collect();
    ids.sort_unstable();
    assert_eq!(ids, ["fence.builder", "hours.token", "hours.weekends", "hours.zone"]);
    assert_eq!(listed(list, "hours.zone"), json!("UTC+3"));
}
