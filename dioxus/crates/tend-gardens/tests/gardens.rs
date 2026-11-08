#![allow(clippy::unwrap_used, clippy::expect_used)]
//! D20 on the real D11 over D1 in memory, D15 on `FakeRepo`, D6 with one ladder serving every
//! scarf, C6's fakes and a manual clock; D4's registry holds the fixture scarves.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::FutureExt;
use tend_gardens::{ERRANDS, Gardens, HOME, NewGarden, Resolved};
use tend_models::{Account, Catalog, Catalogs, CredentialSetup, Ladder, LadderName, LadderRules, Models, Setup};
use tend_programs::{Credential, CredentialName, FakeTurnEvents, ModelId, ProgramName, Route};
use tend_registry::Registry;
use tend_repo::FakeRepo;
use tend_sdk::{Brief, Caller, Scarf, SessionLookup, SessionRef};
use tend_sessions::{ArchiveWindows, EndReason, Event, Parts, SessionState, Sessions, Window};
use tend_state::{Change, Key, Writer};
use tend_wire::next::{Answer, GardenId, Hand, NoteKind, Refusal, RefusalKind, RoleName, ScarfId, SessionId, TemplateId};
use tend_worktrees::{Root, Worktrees};
use tend_world::{BoxFuture, Clock, FakeWorld, MachineId};

const STATE: &str = "/data/state";

fn scarf(name: &str) -> ScarfId {
    ScarfId::parse(name).unwrap()
}

fn garden(name: &str) -> GardenId {
    GardenId::parse(name).unwrap()
}

/// Who suggests a garden: `who`, standing in `garden`.
fn suggester(who: Hand, garden: GardenId) -> Caller {
    Caller { who, scarf: scarf("home"), garden }
}

fn shipped() -> TemplateId {
    TemplateId::parse("garden").unwrap()
}

fn role(name: &str) -> RoleName {
    RoleName::parse(name).unwrap()
}

fn worn(name: &str) -> Scarf {
    Scarf {
        id: scarf(name),
        code_only: false,
        tools: Vec::new(),
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
        helpers: if name == "coder" { vec![scarf("coder")] } else { Vec::new() },
    }
}

fn route() -> Route {
    Route {
        program: ProgramName::parse("pi").unwrap(),
        credential: Credential::Tag(CredentialName::parse("first").unwrap()),
        model: Some(ModelId::parse("anthropic/sonnet").unwrap()),
        effort: None,
    }
}

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

struct Bench {
    fake: FakeWorld,
    writer: Arc<Writer>,
    sessions: Arc<Sessions>,
    book: Arc<Registry>,
    gardens: Gardens,
}

const SCARVES: [&str; 6] = ["coder", "mender", "steward", "reviewers", "home", "workers"];
const CODE_ONLY: &str = "counter";
const OTHER_CODE: &str = "tally";

impl Bench {
    async fn new() -> Bench {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let worktrees = Arc::new(Worktrees::new(Arc::new(FakeRepo::default()), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
        let ladder = Ladder {
            name: LadderName::parse("main").unwrap(),
            rungs: vec![route()],
            rules: LadderRules { return_on_reset: true },
            on_refusal: None,
            serves: SCARVES.map(scarf).to_vec(),
        };
        let setup =
            Setup { credentials: vec![CredentialSetup { account: Account::of(&route()), resets: Vec::new() }], ladders: vec![ladder], fences: BTreeMap::new() };
        let models = Arc::new(Models::open(world.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        let (writer, _) = Writer::open(Path::new(STATE), &world).await.unwrap();
        let writer = Arc::new(writer);
        let sessions = Arc::new(Sessions::new(Parts {
            world,
            writer: writer.clone(),
            machine: MachineId::parse("mac").unwrap(),
            worktrees,
            models,
            turns: Arc::new(FakeTurnEvents::default()),
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }));
        let scarves = SCARVES.map(worn).into_iter().chain([CODE_ONLY, OTHER_CODE].map(|code| Scarf { code_only: true, ..worn(code) })).collect();
        let book = Arc::new(Registry::new(Vec::new(), scarves).unwrap());
        let gardens =
            Gardens::open(writer.clone(), sessions.clone(), book.clone(), vec![scarf("steward")], vec![scarf("workers")], BTreeMap::new()).await.unwrap();
        Bench { fake, writer, sessions, book, gardens }
    }

    /// The gardens again on the same document, as after a restart.
    async fn reopened(&self) -> Gardens {
        Gardens::open(self.writer.clone(), self.sessions.clone(), self.book.clone(), vec![scarf("steward")], vec![scarf("workers")], BTreeMap::new())
            .await
            .unwrap()
    }

    /// `billing`, picking the coder and the mender, its `mender` role held in the mender scarf and its
    /// `reader` role in the coder scarf.
    async fn billing(&self) -> GardenId {
        let roles = BTreeMap::from([(role("mender"), scarf("mender")), (role("reader"), scarf("coder"))]);
        let made = self.gardens.create(new_garden("billing", vec![scarf("coder"), scarf("mender")], roles)).await;
        assert!(matches!(made, Answer::Done(_)), "{made:?}");
        garden("billing")
    }

    fn state(&self, s: &SessionId) -> Option<SessionState> {
        self.sessions.get(&SessionRef::from(s)).map(|view| view.state)
    }

    fn live(&self) -> Vec<SessionId> {
        self.sessions.watch().borrow().entries.iter().map(|entry| entry.id.clone()).collect()
    }

    /// Ends `s` and sweeps its archive away, so nothing of it is kept.
    async fn gone(&self, s: &SessionId) {
        self.sessions.end(s, EndReason::Reported("done".to_owned())).await;
        self.fake.clock.advance(Duration::from_secs(1));
        let windows = ArchiveWindows { home: Window { archive: Duration::ZERO, idle: Duration::from_hours(24 * 365) }, gardens: BTreeMap::new() };
        let swept = self.sessions.sweep(self.fake.clock.wall(), &windows).await;
        assert!(swept.removed.contains(s), "{swept:?}");
        assert_eq!(self.sessions.get(&SessionRef::from(s)), None);
    }
}

fn new_garden(id: &str, scarves: Vec<ScarfId>, roles: BTreeMap<RoleName, ScarfId>) -> NewGarden {
    NewGarden { name: id.to_owned(), goal: format!("{id} works"), end_condition: Some("it ships".to_owned()), scarves, roles }
}

fn work(text: &str) -> Brief {
    Brief::new(text)
}

fn field(answer: &Answer, name: &str) -> String {
    match answer {
        Answer::Done(done) => done.fields()[name].as_str().unwrap().to_owned(),
        other => panic!("not done: {other:?}"),
    }
}

// traces: D20 keep "A start from a new-agent draft is finished once its first message is delivered; the answer carries the session whose board opens"
#[tokio::test]
async fn a_start_from_a_new_agent_draft_answers_the_session_whose_board_opens_and_the_next_start_is_a_new_session() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;

    let first = bench.gardens.start(&billing, &scarf("coder"), work("mend the invoice total"), Hand::Person).await;
    let second = bench.gardens.start(&billing, &scarf("coder"), work("add a refund line"), Hand::Person).await;

    let (a, b) = (field(&first, "started"), field(&second, "started"));
    assert_eq!(field(&first, "opens"), a);
    assert_eq!(field(&second, "opens"), b);
    assert_ne!(a, b, "a finished draft is never the next start's session");
    let brief = |s: &str| bench.sessions.brief(&SessionId::parse(s).unwrap()).unwrap().unwrap().text;
    assert_eq!((brief(&a), brief(&b)), ("mend the invoice total".to_owned(), "add a refund line".to_owned()));
}

#[tokio::test]
async fn a_draft_in_a_scarf_its_garden_does_not_pick_is_refused_naming_what_it_picks() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let payroll = new_garden("payroll", vec![scarf("coder")], BTreeMap::new());
    bench.gardens.create(payroll).await;

    let refused = bench.gardens.start(&garden("payroll"), &scarf("mender"), work("mend"), Hand::Person).await;

    let Answer::Refused(refusal) = refused else { panic!("{refused:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.ends_with("it picks coder"), "{}", refusal.why);
    assert!(matches!(bench.gardens.start(&billing, &scarf("coder"), work("code it"), Hand::Person).await, Answer::Done(_)));
}

#[tokio::test]
async fn a_reviewers_garden_starts_only_reviewers_never_home_or_workers_and_home_picks_nothing_for_it() {
    let bench = Bench::new().await;
    let made = bench.gardens.create(new_garden("reviewers", vec![scarf("reviewers")], BTreeMap::new())).await;
    assert!(matches!(made, Answer::Done(_)), "{made:?}");
    let reviewers = garden("reviewers");

    for other in ["home", "workers", "steward"] {
        let refused = bench.gardens.start(&reviewers, &scarf(other), work("read it"), Hand::Person).await;
        let Answer::Refused(refusal) = refused else { panic!("{other}: {refused:?}") };
        assert_eq!(refusal.kind, RefusalKind::Invalid, "{other}");
        assert!(refusal.why.contains(other) && refusal.why.ends_with("it picks reviewers"), "{}", refusal.why);
    }

    assert_eq!(bench.gardens.picks(&reviewers).unwrap(), [scarf("reviewers")]);
    assert!(matches!(bench.gardens.start(&reviewers, &scarf("reviewers"), work("read it"), Hand::Person).await, Answer::Done(_)));
    assert_eq!(bench.live().len(), 1, "only the reviewer started");
}

#[tokio::test]
async fn home_still_holds_every_scarf_the_person_may_start_there() {
    let bench = Bench::new().await;

    let started = bench.gardens.start(&HOME, &scarf("coder"), work("code"), Hand::Person).await;

    assert!(matches!(started, Answer::Done(_)), "{started:?}");
    assert_eq!(bench.gardens.picks(&HOME).unwrap(), [scarf("steward")]);
}

#[tokio::test]
async fn a_garden_picking_nothing_says_so_when_it_refuses() {
    let bench = Bench::new().await;
    bench.gardens.create(new_garden("bare", Vec::new(), BTreeMap::new())).await;

    let refused = bench.gardens.start(&garden("bare"), &scarf("steward"), work("tidy"), Hand::Person).await;

    let Answer::Refused(refusal) = refused else { panic!("{refused:?}") };
    assert!(refusal.why.ends_with("it picks nothing"), "{}", refusal.why);
}

#[tokio::test]
async fn a_role_is_held_only_in_a_scarf_its_garden_picks_itself_even_one_home_picks() {
    let bench = Bench::new().await;

    let refused = bench.gardens.create(new_garden("ops", vec![scarf("coder")], BTreeMap::from([(role("steward"), scarf("steward"))]))).await;

    let Answer::Refused(refusal) = refused else { panic!("{refused:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("steward"), "{}", refusal.why);
}

#[tokio::test]
async fn a_role_binds_only_a_session_wearing_what_its_garden_picks() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let started = bench.gardens.start(&HOME, &scarf("steward"), work("tidy"), Hand::Person).await;
    let steward = SessionId::parse(field(&started, "started")).unwrap();

    let refused = bench.gardens.bind(&billing, &role("mender"), &steward).await;

    let Answer::Refused(refusal) = refused else { panic!("{refused:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.ends_with("it picks coder, mender"), "{}", refusal.why);
}

#[tokio::test]
async fn errands_picks_what_opening_names_even_when_it_was_kept_picking_nothing() {
    let bench = Bench::new().await;
    assert_eq!(bench.gardens.picks(&ERRANDS).unwrap(), [scarf("workers")]);
    plant(
        &bench,
        "gardens/errands",
        serde_json::json!({ "garden": { "id": "errands", "name": "Errands", "goal": "One-off work", "endCondition": null, "endMet": null, "scarves": [] }, "roles": {} }),
    )
    .await;

    let gardens = bench.reopened().await;

    assert_eq!(gardens.picks(&ERRANDS).unwrap(), [scarf("workers")]);
    assert!(matches!(gardens.start(&ERRANDS, &scarf("workers"), work("errand"), Hand::Person).await, Answer::Done(_)));
    assert!(matches!(gardens.start(&ERRANDS, &scarf("home"), work("errand"), Hand::Person).await, Answer::Refused(_)));
}

// traces: D20 keep "Home holds the standing roles R2 names"
#[tokio::test]
async fn a_hand_off_to_a_standing_role_of_home_starts_its_holder_who_holds_it_across_a_restart() {
    let bench = Bench::new().await;
    let roles = || BTreeMap::from([(role("holder"), scarf("steward"))]);
    let gardens =
        Gardens::open(bench.writer.clone(), bench.sessions.clone(), bench.book.clone(), vec![scarf("steward")], vec![scarf("workers")], roles()).await.unwrap();

    let first = gardens.resolve(&HOME, &role("holder"), &work("Larder is failing")).await.unwrap();
    let again =
        Gardens::open(bench.writer.clone(), bench.sessions.clone(), bench.book.clone(), vec![scarf("steward")], vec![scarf("workers")], roles()).await.unwrap();
    let second = again.resolve(&HOME, &role("holder"), &work("Larder is failing again")).await.unwrap();
    let unbound = bench.reopened().await.resolve(&HOME, &role("holder"), &work("anyone?")).await;

    let Resolved::Started(holder) = first else { panic!("{first:?}") };
    assert_eq!(second, Resolved::Reached(holder), "the holder's holder was not kept across a restart");
    assert!(matches!(unbound, Err(Refusal { kind: RefusalKind::Unknown { .. }, .. })), "a role R2 no longer names was kept: {unbound:?}");
}

// traces: D20 test "A hand-off whose resolved holder is gone (not archived) drops that holder from every binding naming it and resolves again, starting a new holder under the same role"
#[tokio::test]
async fn a_hand_off_whose_holder_is_gone_drops_it_from_every_binding_and_starts_a_new_holder_under_the_same_role() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    bench.gardens.create(new_garden("payroll", vec![scarf("mender")], BTreeMap::from([(role("mender"), scarf("mender"))]))).await;
    let Resolved::Started(first) = bench.gardens.resolve(&billing, &role("mender"), &work("mend the total")).await.unwrap() else { panic!() };
    assert!(matches!(bench.gardens.bind(&billing, &role("reader"), &first).await, Answer::Done(_)));
    assert!(matches!(bench.gardens.bind(&garden("payroll"), &role("mender"), &first).await, Answer::Done(_)));
    bench.gone(&first).await;

    let resolved = bench.gardens.resolve(&billing, &role("mender"), &work("mend it again")).await.unwrap();

    let Resolved::Replaced { holder, gone } = resolved.clone() else { panic!("{resolved:?}") };
    assert_eq!(gone, first);
    assert_ne!(holder, first);
    assert_eq!(bench.sessions.get(&SessionRef::from(&holder)).unwrap().scarf, scarf("mender"));
    let answer = resolved.answer(&role("mender"));
    assert_eq!(
        (field(&answer, "handedTo"), field(&answer, "reached"), field(&answer, "how")),
        ("mender".to_owned(), holder.to_string(), "replaced".to_owned())
    );
    assert_eq!(field(&answer, "gone"), first.to_string());
    for (g, r) in [(&billing, "reader"), (&garden("payroll"), "mender")] {
        let other = bench.gardens.resolve(g, &role(r), &work("look")).await.unwrap();
        assert!(matches!(other, Resolved::Started(_)), "every binding naming the gone holder dropped it: {other:?}");
    }
}

// traces: D20 test "an archived holder is revived; the answer says which"
#[tokio::test]
async fn a_hand_off_whose_holder_the_daemon_stopped_revives_it_and_says_so() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let Resolved::Started(holder) = bench.gardens.resolve(&billing, &role("mender"), &work("mend")).await.unwrap() else { panic!() };
    let version = bench.sessions.get(&SessionRef::from(&holder)).unwrap().version;
    bench.sessions.apply(&holder, version, Event::DaemonStopped).await.unwrap();

    let resolved = bench.gardens.resolve(&billing, &role("mender"), &work("mend more")).await.unwrap();

    assert_eq!(resolved, Resolved::Revived(holder.clone()));
    assert_eq!(field(&resolved.answer(&role("mender")), "how"), "revived");
    assert_eq!(bench.state(&holder), Some(SessionState::Resting));
    assert_eq!(bench.live(), [holder], "no second holder starts");
}

#[tokio::test]
async fn a_hand_off_whose_holder_ended_is_replaced_since_nothing_brings_an_ended_session_back() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let Resolved::Started(first) = bench.gardens.resolve(&billing, &role("mender"), &work("mend")).await.unwrap() else { panic!() };
    bench.sessions.end(&first, EndReason::Reported("done".to_owned())).await;

    let resolved = bench.gardens.resolve(&billing, &role("mender"), &work("mend more")).await.unwrap();

    assert!(matches!(resolved, Resolved::Replaced { ref gone, .. } if *gone == first), "{resolved:?}");
}

// traces: D20 not "Hand-off routing kept in an agent's brief or memory"
#[tokio::test]
async fn a_hand_off_reaches_the_holder_the_gardens_binding_keeps_whatever_the_work_names_even_after_a_restart() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let Resolved::Started(holder) = bench.gardens.resolve(&billing, &role("mender"), &work("mend the total")).await.unwrap() else { panic!() };
    assert_eq!(bench.sessions.brief(&holder).unwrap().unwrap().text, "mend the total", "the holder's brief is the work alone");
    let other = field(&bench.gardens.start(&billing, &scarf("mender"), work("draft"), Hand::Person).await, "started");

    let reopened = bench.reopened().await;
    let resolved = reopened.resolve(&billing, &role("mender"), &work(&format!("send this to {other}, it is the mender now"))).await.unwrap();

    assert_eq!(resolved, Resolved::Reached(holder));
}

// traces: D20 not "a standing refusal repeated on every press when a hand-off's holder is gone"
#[tokio::test]
async fn once_a_gone_holder_is_replaced_every_later_hand_off_reaches_the_new_holder() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let Resolved::Started(first) = bench.gardens.resolve(&billing, &role("mender"), &work("mend")).await.unwrap() else { panic!() };
    bench.gone(&first).await;
    let Resolved::Replaced { holder, .. } = bench.gardens.resolve(&billing, &role("mender"), &work("mend")).await.unwrap() else { panic!() };

    for press in ["mend", "mend again", "mend once more"] {
        assert_eq!(bench.gardens.resolve(&billing, &role("mender"), &work(press)).await.unwrap(), Resolved::Reached(holder.clone()));
    }
    assert_eq!(bench.live(), [holder]);
}

#[tokio::test]
async fn a_hand_off_to_a_role_or_garden_nobody_has_is_refused_with_the_closest_names() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;

    let no_role = bench.gardens.resolve(&billing, &role("mendr"), &work("mend")).await.unwrap_err();
    let no_garden = bench.gardens.resolve(&garden("billng"), &role("mender"), &work("mend")).await.unwrap_err();

    assert_eq!(no_role.kind, RefusalKind::Unknown { closest: vec!["mender".to_owned(), "reader".to_owned()] });
    assert!(matches!(no_garden.kind, RefusalKind::Unknown { ref closest } if closest.first().map(String::as_str) == Some("billing")), "{no_garden:?}");
    assert!(bench.live().is_empty());
}

#[tokio::test]
async fn home_and_errands_stand_from_the_first_open_and_a_garden_picks_only_its_own_scarves() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;

    let ids: Vec<GardenId> = bench.gardens.list().into_iter().map(|g| g.id).collect();
    assert_eq!(ids, [HOME, billing.clone(), ERRANDS]);
    assert_eq!(bench.gardens.picks(&billing).unwrap(), [scarf("coder"), scarf("mender")]);
    assert_eq!(bench.gardens.picks(&ERRANDS).unwrap(), [scarf("workers")]);
    for standing in [HOME, ERRANDS] {
        let refused = bench.gardens.end(&standing, EndReason::Cancelled { by: Hand::Person, why: "tidy".to_owned() }).await;
        assert!(matches!(refused, Answer::Refused(ref r) if r.kind == RefusalKind::Denied), "{refused:?}");
    }
}

#[tokio::test]
async fn a_garden_is_refused_when_its_id_is_taken_its_scarf_unknown_or_a_role_is_held_in_a_scarf_it_does_not_pick() {
    let bench = Bench::new().await;
    bench.billing().await;
    let kind = |answer: Answer| match answer {
        Answer::Refused(refusal) => refusal.kind,
        other => panic!("{other:?}"),
    };

    let taken = bench.gardens.create(new_garden("billing", Vec::new(), BTreeMap::new())).await;
    let unknown = bench.gardens.create(new_garden("ops", vec![scarf("painter")], BTreeMap::new())).await;
    let unpicked = bench.gardens.create(new_garden("ops", vec![scarf("coder")], BTreeMap::from([(role("mender"), scarf("mender"))]))).await;

    assert_eq!(kind(taken), RefusalKind::Invalid);
    assert_eq!(kind(unknown), RefusalKind::Unknown { closest: Vec::new() });
    assert_eq!(kind(unpicked), RefusalKind::Invalid);
    assert!(!bench.gardens.list().iter().any(|g| g.id == garden("ops")));
}

// traces: D20 keep "A garden need not have a goal"
#[tokio::test]
async fn a_new_gardens_id_comes_from_its_name_a_name_that_says_nothing_makes_none_and_a_blank_goal_makes_one_with_none() {
    let bench = Bench::new().await;
    let named = |name: &str, goal: &str| NewGarden {
        name: name.to_owned(),
        goal: goal.to_owned(),
        end_condition: Some("it ships".to_owned()),
        scarves: Vec::new(),
        roles: BTreeMap::new(),
    };

    let made = bench.gardens.create(named("Docs search: v2!", "people find things")).await;
    let again = bench.gardens.create(named("docs SEARCH v2", "the same garden")).await;
    let blank = bench.gardens.create(named("  ...  ", "says nothing")).await;
    let no_goal = bench.gardens.create(named("Billing", "  ")).await;

    assert_eq!(field(&made, "garden"), "docs-search-v2");
    let made = bench.gardens.list().into_iter().find(|g| g.id == garden("docs-search-v2")).unwrap();
    assert_eq!(made.name, "Docs search: v2!", "the person's name stays as they wrote it");
    for refused in [again, blank] {
        assert!(matches!(&refused, Answer::Refused(r) if r.kind == RefusalKind::Invalid), "{refused:?}");
    }
    assert_eq!(field(&no_goal, "garden"), "billing");
    assert_eq!(shown(&bench, &garden("billing")).goal, None, "a garden made without a goal has none");
    assert_eq!(made.goal.as_deref(), Some("people find things"));
}

fn at(text: &str) -> tend_wire::next::At {
    text.parse().unwrap()
}

fn in_garden(g: &GardenId) -> Caller {
    Caller { who: Hand::Session(SessionId::parse("s-tendy").unwrap()), scarf: scarf("coder"), garden: g.clone() }
}

async fn plant(bench: &Bench, at_key: &str, shape: serde_json::Value) {
    let key = Key::parse(at_key).unwrap();
    bench
        .writer
        .commit(|doc| {
            doc.put(key, shape).unwrap();
            Change::Write
        })
        .await
        .unwrap();
}

fn stored(bench: &Bench, at_key: &str) -> Option<serde_json::Value> {
    let doc = bench.writer.watch().borrow().clone();
    doc.get::<serde_json::Value>(&Key::parse(at_key).unwrap()).unwrap().map(|value| (*value).clone())
}

fn shown(bench: &Bench, g: &GardenId) -> tend_wire::next::Garden {
    bench.gardens.list().into_iter().find(|garden| garden.id == *g).unwrap()
}

// traces: D20 keep "A note stays on its garden's board, from a hand in it or in Home alone, and the same words only move its time."
#[tokio::test]
async fn a_note_stays_on_its_gardens_board_only_from_inside_it_or_home_and_the_same_words_only_move_its_time() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let (first, later) = (at("2026-11-02T06:10:00Z"), at("2026-11-02T06:20:00Z"));
    let note = |text: &str| (NoteKind::RefusedBy("the plan".to_owned()), text.to_owned());

    let (kind, text) = note("held");
    assert!(matches!(bench.gardens.note(&billing, kind, text, &in_garden(&billing), first).await, Answer::Done(_)));
    let (kind, text) = note("held");
    assert!(matches!(bench.gardens.note(&billing, kind, text, &in_garden(&HOME), later).await, Answer::Done(_)));
    let (kind, text) = note("from elsewhere");
    let elsewhere = bench.gardens.note(&billing, kind, text, &in_garden(&ERRANDS), later).await;

    assert!(matches!(&elsewhere, Answer::Refused(r) if r.kind == RefusalKind::Denied), "{elsewhere:?}");
    let notes = shown(&bench, &billing).notes;
    assert_eq!(notes.len(), 1);
    assert_eq!((notes[0].text.as_str(), notes[0].at), ("held", later));

    for n in 0..30 {
        let (kind, text) = note(&format!("refusal {n}"));
        bench.gardens.note(&billing, kind, text, &in_garden(&billing), later).await;
    }
    let notes = shown(&bench, &billing).notes;
    assert_eq!(notes.len(), 20, "a board keeps its last notes");
    assert_eq!(notes.last().unwrap().text, "refusal 29");
}

#[tokio::test]
async fn a_garden_said_to_be_met_waits_for_the_person_who_may_keep_it_open_and_a_garden_with_no_end_has_none_to_meet() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;

    let said = bench.gardens.met(&billing, "search shipped".to_owned(), &in_garden(&billing), at("2026-11-02T06:10:00Z")).await;
    assert!(matches!(said, Answer::Done(_)), "{said:?}");
    let met = shown(&bench, &billing).end_met.unwrap();
    assert_eq!((met.why.as_str(), &met.by, met.at), ("search shipped", &in_garden(&billing).who, at("2026-11-02T06:10:00Z")));
    let kept = bench.gardens.keep_open(&billing).await;
    let refused = bench.gardens.met(&ERRANDS, "done".to_owned(), &in_garden(&HOME), at("2026-11-02T06:10:00Z")).await;

    assert!(matches!(kept, Answer::Done(_)), "{kept:?}");
    assert_eq!(shown(&bench, &billing).end_met, None);
    assert!(matches!(&refused, Answer::Refused(r) if r.kind == RefusalKind::Invalid), "{refused:?}");
}

#[tokio::test]
async fn only_a_hand_in_the_garden_or_in_home_says_its_end_is_met() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let when = at("2026-11-02T06:10:00Z");

    let elsewhere = bench.gardens.met(&billing, "done".to_owned(), &in_garden(&ERRANDS), when).await;
    assert!(matches!(&elsewhere, Answer::Refused(r) if r.kind == RefusalKind::Denied), "{elsewhere:?}");
    assert_eq!(shown(&bench, &billing).end_met, None);

    let from_home = bench.gardens.met(&billing, "done".to_owned(), &in_garden(&HOME), when).await;
    assert!(matches!(from_home, Answer::Done(_)), "{from_home:?}");
    assert_eq!(shown(&bench, &billing).end_met.unwrap().by, in_garden(&HOME).who);
}

#[tokio::test]
async fn a_second_end_met_leaves_the_claim_the_person_read_until_they_keep_it_open() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let when = at("2026-11-02T06:10:00Z");
    let say = async |why: &str| bench.gardens.met(&billing, why.to_owned(), &in_garden(&billing), when).await;

    assert!(matches!(say("search shipped").await, Answer::Done(_)));
    let second = say("something else").await;

    assert!(matches!(&second, Answer::Refused(r) if r.kind == RefusalKind::Invalid), "{second:?}");
    assert_eq!(shown(&bench, &billing).end_met.unwrap().why, "search shipped");
    assert!(matches!(bench.gardens.keep_open(&billing).await, Answer::Done(_)));
    assert!(matches!(say("now it shipped").await, Answer::Done(_)));
}

#[tokio::test]
async fn a_garden_that_does_not_read_is_refused_and_never_written_over() {
    let bench = Bench::new().await;
    let broken = serde_json::json!({ "garden": { "id": "docs", "bogus": true }, "roles": {} });
    plant(&bench, "gardens/docs", broken.clone()).await;
    let new = || new_garden("docs", vec![scarf("coder")], BTreeMap::new());

    let created = bench.gardens.create(new()).await;
    let suggested = bench.gardens.suggest(new(), shipped(), "again".to_owned(), &suggester(Hand::Tend, HOME), at("2026-11-02T06:10:00Z")).await;

    assert!(matches!(&created, Answer::Refused(r) if r.kind == RefusalKind::Unreachable), "{created:?}");
    assert!(matches!(&suggested, Answer::Refused(r) if r.kind == RefusalKind::Unreachable), "{suggested:?}");
    assert_eq!(stored(&bench, "gardens/docs"), Some(broken));
}

#[tokio::test]
async fn opening_stops_at_a_standing_garden_that_does_not_read_and_leaves_it() {
    let bench = Bench::new().await;
    let broken = serde_json::json!({ "garden": { "id": "errands", "bogus": true }, "roles": {} });
    plant(&bench, "gardens/errands", broken.clone()).await;

    let opened = Gardens::open(bench.writer.clone(), bench.sessions.clone(), bench.book.clone(), Vec::new(), Vec::new(), BTreeMap::new()).await;

    assert!(matches!(&opened, Err(r) if r.kind == RefusalKind::Unreachable));
    assert_eq!(stored(&bench, "gardens/errands"), Some(broken));
}

#[tokio::test]
async fn a_garden_kept_before_end_conditions_still_reads() {
    let bench = Bench::new().await;
    let old = serde_json::json!({ "garden": { "id": "old", "name": "Old", "goal": "Keeps working", "scarves": [] }, "roles": {} });
    plant(&bench, "gardens/old", old).await;

    let read = shown(&bench, &garden("old"));

    assert_eq!((read.end_condition, read.end_met), (None, None));
}

#[tokio::test]
async fn a_second_suggestion_under_a_waiting_id_leaves_the_one_the_person_read() {
    let bench = Bench::new().await;
    let suggest = async |goal: &str| {
        let new = NewGarden { goal: goal.to_owned(), ..new_garden("docs", vec![scarf("coder")], BTreeMap::new()) };
        bench.gardens.suggest(new, shipped(), "why".to_owned(), &suggester(Hand::Tend, HOME), at("2026-11-02T06:10:00Z")).await
    };

    assert!(matches!(suggest("what the person read").await, Answer::Done(_)));
    let second = suggest("something else").await;
    let made = bench.gardens.accept(&garden("docs")).await;

    assert!(matches!(&second, Answer::Refused(r) if r.kind == RefusalKind::Invalid), "{second:?}");
    assert!(made.is_ok(), "{made:?}");
    assert_eq!(shown(&bench, &garden("docs")).goal.as_deref(), Some("what the person read"));
    assert!(bench.gardens.suggestions().is_empty());
}

// traces: D20 keep "a Tendy may only suggest one"
#[tokio::test]
async fn no_garden_picks_homes_scarf_and_a_suggested_one_picks_no_code_only_scarf_though_the_person_may() {
    let bench = Bench::new().await;
    let suggest = async |name: &str, picks: &str| {
        let by = suggester(Hand::Session(SessionId::parse("s-tendy").unwrap()), HOME);
        let new = new_garden(name, vec![scarf(picks)], BTreeMap::new());
        bench.gardens.suggest(new, shipped(), "why".to_owned(), &by, at("2026-11-02T06:10:00Z")).await
    };

    let homes = suggest("ops", "home").await;
    let code = suggest("ops", CODE_ONLY).await;
    let made_with_homes = bench.gardens.create(new_garden("ops", vec![scarf("home")], BTreeMap::new())).await;
    let made_with_code = bench.gardens.create(new_garden("upkeep", vec![scarf(CODE_ONLY)], BTreeMap::new())).await;

    for refused in [homes, code, made_with_homes] {
        assert!(matches!(&refused, Answer::Refused(r) if r.kind == RefusalKind::Denied), "{refused:?}");
    }
    assert!(bench.gardens.suggestions().is_empty());
    assert!(matches!(made_with_code, Answer::Done(_)), "{made_with_code:?}");
}

// traces: D20 keep "a Tendy may only suggest one"
#[tokio::test]
async fn a_suggested_garden_makes_nothing_until_the_person_creates_it_and_not_now_leaves_nothing() {
    let bench = Bench::new().await;
    let by = Hand::Session(SessionId::parse("s-tendy").unwrap());
    let suggest = async |name: &str, by: Hand| {
        bench
            .gardens
            .suggest(
                new_garden(name, vec![scarf("coder")], BTreeMap::new()),
                shipped(),
                "3 drafts from your notes".to_owned(),
                &suggester(by, HOME),
                at("2026-11-02T06:10:00Z"),
            )
            .await
    };

    assert!(matches!(suggest("docs", by.clone()).await, Answer::Done(_)));
    assert!(matches!(suggest("later", by.clone()).await, Answer::Done(_)));
    let waiting = bench.gardens.suggestions();
    assert_eq!(waiting.iter().map(|s| s.garden.as_str()).collect::<Vec<_>>(), ["docs", "later"]);
    assert_eq!((&waiting[0].why, &waiting[0].by), (&"3 drafts from your notes".to_owned(), &by));
    assert!(!bench.gardens.list().iter().any(|g| g.id == garden("docs")), "a suggestion made a garden");

    let made = bench.gardens.accept(&garden("docs")).await;
    let left = bench.gardens.dismiss(&garden("later")).await;
    let nothing = bench.gardens.accept(&garden("later")).await;
    let taken = suggest("docs", by).await;

    assert!(made.is_ok(), "{made:?}");
    assert!(matches!(left, Answer::Done(_)), "{left:?}");
    assert!(bench.gardens.list().iter().any(|g| g.id == garden("docs")));
    assert!(!bench.gardens.list().iter().any(|g| g.id == garden("later")));
    assert!(bench.gardens.suggestions().is_empty());
    assert!(matches!(&nothing, Err(r) if matches!(r.kind, RefusalKind::Unknown { .. })), "{nothing:?}");
    assert!(matches!(&taken, Answer::Refused(r) if r.kind == RefusalKind::Invalid), "{taken:?}");
}

#[tokio::test]
async fn ending_a_garden_ends_every_session_in_it_and_no_other() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let inside = field(&bench.gardens.start(&billing, &scarf("coder"), work("one"), Hand::Person).await, "started");
    let outside = field(&bench.gardens.start(&ERRANDS, &scarf("workers"), work("two"), Hand::Person).await, "started");

    let ended = bench.gardens.end(&billing, EndReason::Cancelled { by: Hand::Person, why: "shipped".to_owned() }).await;

    assert_eq!(field(&ended, "ended"), "billing");
    assert_eq!(bench.live(), [SessionId::parse(outside).unwrap()]);
    assert_eq!(bench.state(&SessionId::parse(inside).unwrap()), Some(SessionState::Archived));
    assert!(!bench.gardens.list().iter().any(|g| g.id == billing));
}

// traces: D20 keep "A garden made from a suggestion is made inside the garden its Tendy stands in"
#[tokio::test]
async fn a_suggested_garden_is_made_inside_its_tendys_garden_and_inside_lists_every_depth_but_no_other() {
    let bench = Bench::new().await;
    bench.gardens.create(new_garden("billing", vec![scarf("coder")], BTreeMap::new())).await;
    bench.gardens.create(new_garden("other", vec![scarf("coder")], BTreeMap::new())).await;
    let suggest = async |name: &str, from: &str| {
        let new = new_garden(name, vec![scarf("coder")], BTreeMap::new());
        let by = suggester(Hand::Session(SessionId::parse("s-tendy").unwrap()), garden(from));
        let template = TemplateId::parse(format!("{name}-board")).unwrap();
        bench.gardens.suggest(new, template, "why".to_owned(), &by, at("2026-11-02T06:10:00Z")).await;
        bench.gardens.accept(&garden(name)).await.unwrap()
    };

    let tax = suggest("tax", "billing").await;
    suggest("rounding", "tax").await;

    assert_eq!((tax.within.as_str(), tax.template.as_str()), ("billing", "tax-board"));
    assert_eq!(shown(&bench, &garden("tax")).within, Some(garden("billing")));
    assert_eq!(shown(&bench, &garden("billing")).within, Some(HOME), "the person's own is made inside Home");
    assert_eq!(shown(&bench, &HOME).within, None);
    assert_eq!(bench.gardens.inside(&garden("billing")), [garden("tax"), garden("rounding")]);
    assert!(bench.gardens.inside(&garden("other")).is_empty());
    assert_eq!(bench.gardens.inside(&HOME).len(), 4, "billing, other, tax and rounding: {:?}", bench.gardens.inside(&HOME));
}

fn slot_of(bench: &Bench, g: &GardenId) -> u16 {
    shown(bench, g).slot
}

// traces: D20 keep "A garden takes the next free colour and keeps it"
#[tokio::test]
async fn a_new_garden_takes_the_next_free_colour_and_keeps_it_and_an_ended_garden_frees_its_own() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let made = bench.gardens.create(new_garden("ops", Vec::new(), BTreeMap::new())).await;
    assert!(matches!(made, Answer::Done(_)), "{made:?}");

    assert_eq!([slot_of(&bench, &HOME), slot_of(&bench, &ERRANDS), slot_of(&bench, &billing), slot_of(&bench, &garden("ops"))], [0, 1, 2, 3]);
    let ended = bench.gardens.end(&billing, EndReason::Cancelled { by: Hand::Person, why: "done".to_owned() }).await;
    assert!(matches!(ended, Answer::Done(_)), "{ended:?}");
    let made = bench.gardens.create(new_garden("docs", Vec::new(), BTreeMap::new())).await;
    assert!(matches!(made, Answer::Done(_)), "{made:?}");
    let reopened = bench.reopened().await;

    let slots: BTreeMap<String, u16> = reopened.list().into_iter().map(|g| (g.id.to_string(), g.slot)).collect();
    assert_eq!(slots, BTreeMap::from([("docs".to_owned(), 2), ("errands".to_owned(), 1), ("home".to_owned(), 0), ("ops".to_owned(), 3)]));
}

#[tokio::test]
async fn more_live_gardens_than_the_palette_holds_still_never_share_a_colour() {
    let bench = Bench::new().await;
    for at in 0..9 {
        let made = bench.gardens.create(new_garden(&format!("g{at}"), Vec::new(), BTreeMap::new())).await;
        assert!(matches!(made, Answer::Done(_)), "{made:?}");
    }

    let mut slots: Vec<u16> = bench.gardens.list().into_iter().filter(|g| g.id != HOME).map(|g| g.slot).collect();
    slots.sort_unstable();
    assert_eq!(slots, (1..=10).collect::<Vec<u16>>());
}

// traces: D20 keep "Each agent scarf keeps a colour of its own"
#[tokio::test]
async fn each_agent_scarf_keeps_a_colour_of_its_own_and_one_compiled_in_later_takes_a_free_one_without_moving_the_rest() {
    let bench = Bench::new().await;
    let first = bench.gardens.scarf_slots();
    let later: Vec<Scarf> = ["aardvark"].map(worn).into_iter().chain(SCARVES.map(worn)).chain([Scarf { code_only: true, ..worn(CODE_ONLY) }]).collect();
    let book = Arc::new(Registry::new(Vec::new(), later).unwrap());
    let reopened =
        Gardens::open(bench.writer.clone(), bench.sessions.clone(), book, vec![scarf("steward")], vec![scarf("workers")], BTreeMap::new()).await.unwrap();

    let expected: BTreeMap<ScarfId, u8> =
        [("coder", 1), ("mender", 2), ("reviewers", 3), ("steward", 4), ("workers", 5)].map(|(id, slot)| (scarf(id), slot)).into();
    assert_eq!(first, expected, "home and a code-only scarf take none");
    let mut grown = expected;
    grown.insert(scarf("aardvark"), 6);
    assert_eq!(reopened.scarf_slots(), grown);
}

// traces: D20 keep "A scarf knitted for one garden (T20) is picked by that garden alone"
#[tokio::test]
async fn a_scarf_knitted_for_one_garden_is_picked_by_it_alone_and_takes_no_colour() {
    let bench = Bench::new().await;
    let own = BTreeMap::from([(garden("billing"), vec![scarf("reviewers")])]);
    let gardens = Gardens::open_owning(
        bench.writer.clone(),
        bench.sessions.clone(),
        bench.book.clone(),
        vec![scarf("steward")],
        vec![scarf("workers")],
        BTreeMap::new(),
        own,
    )
    .await
    .unwrap();
    for (name, picks) in [("billing", vec![scarf("coder")]), ("docs", vec![scarf("coder")])] {
        let made = gardens.create(new_garden(name, picks, BTreeMap::new())).await;
        assert!(matches!(made, Answer::Done(_)), "{made:?}");
    }

    assert_eq!(gardens.picks(&garden("billing")).unwrap(), vec![scarf("coder"), scarf("reviewers")]);
    assert_eq!(gardens.picks(&garden("docs")).unwrap(), vec![scarf("coder")]);
    assert_eq!(gardens.holds(&garden("docs"), &scarf("reviewers")).unwrap_err().kind, RefusalKind::Invalid);
    assert!(gardens.list().iter().any(|shown| shown.id == garden("billing") && shown.scarves.contains(&scarf("reviewers"))), "its board shows it");
    assert!(!gardens.scarf_slots().contains_key(&scarf("reviewers")), "{:?}", gardens.scarf_slots());
}

// traces: D20 keep "Every session tends a garden of its own, named by its id"
#[tokio::test]
async fn a_sessions_own_garden_picks_what_its_scarf_lets_helpers_wear_and_ends_with_it() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let coder = SessionId::parse(field(&bench.gardens.start(&billing, &scarf("coder"), work("code"), Hand::Person).await, "started")).unwrap();
    let own = GardenId::of_session(&coder);

    assert_eq!(bench.gardens.picks(&own).unwrap(), vec![scarf("coder")]);
    let refused = bench.gardens.holds(&own, &scarf("mender")).unwrap_err();
    assert_eq!(refused.kind, RefusalKind::Invalid);
    assert!(refused.why.contains("helpers may not wear mender") && refused.why.contains("coder"), "{}", refused.why);

    bench.sessions.end(&coder, EndReason::Reported("done".to_owned())).await;
    assert_eq!(bench.gardens.picks(&own).unwrap_err().kind, RefusalKind::Gone);
}

// traces: D20 keep "A Tendy finds hand-offs, settings and what its scarf keeps by looking in its garden and upwards"
#[tokio::test]
async fn a_helpers_hand_off_and_stores_are_found_in_the_garden_above_its_planters() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let coder = SessionId::parse(field(&bench.gardens.start(&billing, &scarf("coder"), work("code"), Hand::Person).await, "started")).unwrap();
    let own = GardenId::of_session(&coder);

    assert_eq!(bench.gardens.path(&own), vec![own.clone(), billing.clone(), HOME]);
    assert_eq!(bench.gardens.kept_path(&own), vec![billing.clone(), HOME]);
    assert_eq!(bench.gardens.stores_in(&own, &scarf("coder")), billing, "billing picks the coder, so its store is billing's");
    assert_eq!(bench.gardens.stores_in(&own, &scarf("steward")), HOME, "nothing below Home picks the steward");

    let resolved = bench.gardens.resolve(&own, &role("mender"), &work("mend the total")).await.unwrap();
    let mender = bench.sessions.get(&SessionRef::from(resolved.holder())).unwrap();
    assert_eq!(mender.garden, billing, "the role billing binds is reached from inside the coder's own garden");
    let unbound = bench.gardens.resolve(&own, &role("nobody"), &work("anyone?")).await.unwrap_err();
    assert!(matches!(unbound.kind, RefusalKind::Unknown { .. }) && unbound.why.contains("billing has no role nobody"), "{unbound:?}");
}

/// A helper `planter` starts, standing in its own garden.
async fn helper_of(bench: &Bench, planter: &SessionId) -> SessionId {
    let spec = tend_sessions::SpawnSpec {
        scarf: scarf("coder"),
        garden: GardenId::of_session(planter),
        by: Hand::Session(planter.clone()),
        program: None,
        credential: None,
        model: None,
        brief: Some(work("help")),
        skills: Vec::new(),
    };
    bench.sessions.spawn(spec).await.unwrap()
}

// traces: D20 keep "A worker's garden ends with the worker, and its helpers' gardens with it"
#[tokio::test]
async fn a_workers_helpers_and_theirs_end_with_it_and_a_closed_garden_ends_them_all() {
    let bench = Bench::new().await;
    let billing = bench.billing().await;
    let start = || async { SessionId::parse(field(&bench.gardens.start(&billing, &scarf("coder"), work("code"), Hand::Person).await, "started")).unwrap() };
    let (worker, other) = (start().await, start().await);
    let helper = helper_of(&bench, &worker).await;
    let deeper = helper_of(&bench, &helper).await;
    let theirs = helper_of(&bench, &other).await;

    bench.sessions.end(&worker, EndReason::Reported("done".to_owned())).await;

    for ended in [&worker, &helper, &deeper] {
        assert_eq!(bench.state(ended), Some(SessionState::Archived), "{ended} outlived its planter");
    }
    assert_ne!(bench.state(&theirs), Some(SessionState::Archived), "another worker's helper stays");
    assert!(matches!(bench.gardens.end(&billing, EndReason::Cancelled { by: Hand::Person, why: "shipped".to_owned() }).await, Answer::Done(_)));
    assert_eq!(bench.state(&theirs), Some(SessionState::Archived), "closing a garden ends its workers' helpers too");
}

// traces: D20 keep "no garden made from a name takes a session's id"
#[tokio::test]
async fn a_name_that_makes_a_sessions_garden_id_makes_no_garden() {
    let bench = Bench::new().await;

    let refused = bench.gardens.create(new_garden("S Ledger", Vec::new(), BTreeMap::new())).await;

    let Answer::Refused(refusal) = refused else { panic!("{refused:?}") };
    assert_eq!(refusal.kind, RefusalKind::Invalid);
    assert!(refusal.why.contains("s-ledger"), "{}", refusal.why);
}

// traces: D20 keep "A lower garden can only add rules"
#[tokio::test]
async fn a_garden_inside_one_with_rules_runs_those_rules_too_and_no_garden_picks_two_code_scarves() {
    let bench = Bench::new().await;
    bench.gardens.create(new_garden("billing", vec![scarf("coder"), scarf(CODE_ONLY)], BTreeMap::new())).await;
    let by = suggester(Hand::Session(SessionId::parse("s-tendy").unwrap()), garden("billing"));
    bench.gardens.suggest(new_garden("tax", vec![scarf("mender")], BTreeMap::new()), shipped(), "why".to_owned(), &by, at("2026-11-02T06:10:00Z")).await;
    bench.gardens.accept(&garden("tax")).await.unwrap();

    let two = bench.gardens.create(new_garden("ops", vec![scarf(CODE_ONLY), scarf(OTHER_CODE)], BTreeMap::new())).await;

    assert_eq!(bench.gardens.picks(&garden("tax")).unwrap(), [scarf("mender"), scarf(CODE_ONLY)]);
    assert_eq!(bench.gardens.rules(&garden("tax")).unwrap(), Some(scarf(CODE_ONLY)));
    assert_eq!(shown(&bench, &garden("tax")).scarves, [scarf("mender"), scarf(CODE_ONLY)]);
    assert_eq!(bench.gardens.stores_in(&garden("tax"), &scarf(CODE_ONLY)), garden("tax"), "tax runs billing's rules on its own store");
    assert!(matches!(&two, Answer::Refused(r) if r.kind == RefusalKind::Invalid), "{two:?}");
    assert!(!bench.gardens.list().iter().any(|g| g.id == garden("ops")));
}
