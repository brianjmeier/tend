#![allow(clippy::unwrap_used, clippy::expect_used)]
//! K12's edges into D11 (S8 builder, S9 reviewer, S10 scout, S11 spec writer): what the scarves'
//! sessions need from the sessions module. A scarf meets D11 only through C5: the brief it was
//! started with (`Words`), the hand that started it ending it (`Verb::End`), the tree its delegates
//! make (`Roster`) and the worktree its pushes go from (`SessionLookup`).

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::FutureExt;
use tend_models::{Catalog, Catalogs, Models, Setup};
use tend_programs::{Credential, FakeTurnEvents, ProgramName};
use tend_repo::{Branch, FakeRepo, Remote};
use tend_sdk::{Brief, SessionLookup, SessionRef};
use tend_sessions::{EndReason, Ended, Event, Holding, Parts, Sessions, SpawnSpec};
use tend_state::Writer;
use tend_wire::next::{GardenId, Hand, RefusalKind, ScarfId, SessionId, TendyId};
use tend_worktrees::{CheckoutSpec, Root, Worktrees};
use tend_world::{BoxFuture, FakeWorld, MachineId, World};

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

fn remote() -> Remote {
    Remote::parse("ssh://git.example/hours.git").unwrap()
}

/// A session of `scarf`, started by `by`, on a program named outright so no ladder is needed.
fn wearing(scarf: &str, by: Hand, brief: Option<&str>) -> SpawnSpec {
    SpawnSpec {
        scarf: ScarfId::parse(scarf).unwrap(),
        garden: GardenId::parse("home").unwrap(),
        by,
        program: Some(ProgramName::parse("claude-code").unwrap()),
        credential: Some(Credential::Own),
        model: None,
        brief: brief.map(Brief::new),
        skills: Vec::new(),
    }
}

struct Bench {
    world: World,
    worktrees: Arc<Worktrees>,
    models: Arc<Models>,
    sessions: Arc<Sessions>,
    _fake: FakeWorld,
}

impl Bench {
    async fn new() -> Bench {
        let fake = FakeWorld::new();
        let world = fake.world.clone();
        let repo = FakeRepo::default();
        repo.serve(&remote());
        let worktrees = Arc::new(Worktrees::new(Arc::new(repo), Root::parse(Path::new("/home/tend/worktrees")).unwrap()));
        let setup = Setup { credentials: Vec::new(), ladders: Vec::new(), fences: BTreeMap::new() };
        let models = Arc::new(Models::open(world.clone(), PathBuf::from("/data/models.json"), setup, Arc::new(NoCatalog)).await.unwrap());
        let sessions = Self::sessions(&world, &worktrees, &models).await;
        Bench { world, worktrees, models, sessions, _fake: fake }
    }

    async fn sessions(world: &World, worktrees: &Arc<Worktrees>, models: &Arc<Models>) -> Arc<Sessions> {
        let (writer, _) = Writer::open(Path::new("/data/state"), world).await.unwrap();
        Arc::new(Sessions::new(Parts {
            world: world.clone(),
            writer: Arc::new(writer),
            machine: MachineId::parse("mac").unwrap(),
            worktrees: worktrees.clone(),
            models: models.clone(),
            turns: Arc::new(FakeTurnEvents::default()),
            launches: std::path::PathBuf::from("/data/launches"),
            never_idle: Default::default(),
            repositories: std::sync::Arc::new(|_: &tend_wire::next::ScarfId, _: &tend_wire::next::GardenId| Ok(None)),
        }))
    }

    /// The daemon again on the same files, as after a restart.
    async fn restart(self) -> Bench {
        let Bench { world, worktrees, models, sessions, _fake } = self;
        drop(sessions);
        let sessions = Self::sessions(&world, &worktrees, &models).await;
        Bench { world, worktrees, models, sessions, _fake }
    }

    async fn spawn(&self, spec: SpawnSpec) -> SessionId {
        self.sessions.spawn(spec).await.unwrap()
    }
}

fn builder_of(by: Hand) -> SpawnSpec {
    wearing("builder", by, Some("Mend the failing check on #42, then `push`."))
}

// D11's card: it keeps the brief each session was started with, for C5's `Words` (S8, S9, S10,
// S11).
#[tokio::test]
async fn each_scarfs_session_is_told_the_brief_it_was_started_with_word_for_word_even_after_a_restart() {
    let bench = Bench::new().await;
    let briefs = [
        ("builder", "Mend the failing check on #42, then `push`.\nKeep it a draft."),
        ("reviewer", "Read #42 once, at open. Land it, or hold it and say why."),
        ("scout", "Is the failing check on #42 flaky or real? Hand back your judgment."),
        ("spec-writer", "Spec THE-7: \"Shelves lib\". Use `cards.file` only."),
    ];
    let mut started = Vec::new();
    for (scarf, text) in briefs {
        started.push((bench.spawn(wearing(scarf, Hand::Tend, Some(text))).await, text));
    }

    let bench = bench.restart().await;

    for (id, text) in started {
        assert_eq!(bench.sessions.brief(&id), Ok(Some(Brief::new(text))), "{id:?}");
    }
}

// D11's card: no brief when the person starts a session; C5's `Words::told` refusals.
#[tokio::test]
async fn a_session_the_person_started_has_no_brief_an_ended_one_is_gone_and_an_unknown_one_names_the_closest() {
    let bench = Bench::new().await;
    let typed = bench.spawn(wearing("builder", Hand::Person, None)).await;
    let ended = bench.spawn(builder_of(Hand::Tend)).await;
    bench.sessions.end(&ended, EndReason::Reported("done".into())).await;

    assert_eq!(bench.sessions.brief(&typed), Ok(None));
    assert_eq!(bench.sessions.brief(&ended).unwrap_err().kind, RefusalKind::Gone);
    let nobody = SessionId::parse(format!("{}x", typed.as_str())).unwrap();
    assert_eq!(bench.sessions.brief(&nobody).unwrap_err().kind, RefusalKind::Unknown { closest: vec![typed.as_str().to_owned()] });
}

// D11's card: the hand that started a session alone ends it, any other is refused `Denied`, and
// one that has ended already is `Gone` (S9's reviewer, started by a builder).
#[tokio::test]
async fn a_builders_reviewer_is_ended_only_by_that_builder_and_a_second_end_is_gone() {
    let bench = Bench::new().await;
    let builder = bench.spawn(builder_of(Hand::Tend)).await;
    let other = bench.spawn(builder_of(Hand::Tend)).await;
    let reviewer = bench.spawn(wearing("reviewer", Hand::Session(builder.clone()), Some("Read #42."))).await;

    for hand in [Hand::Session(other.clone()), Hand::Tend, Hand::Session(reviewer.clone())] {
        let refused = bench.sessions.cancel(&hand, &reviewer, "not yours".into()).await.unwrap_err();
        assert_eq!(refused.kind, RefusalKind::Denied, "{hand:?}");
    }
    assert!(bench.sessions.get(&SessionRef::from(&reviewer)).unwrap().ended.is_none());

    let ended = bench.sessions.cancel(&Hand::Session(builder.clone()), &reviewer, "the change merged".into()).await.unwrap();
    assert!(matches!(ended, Ended::Archived { .. }), "{ended:?}");
    let view = bench.sessions.get(&SessionRef::from(&reviewer)).unwrap();
    assert_eq!(view.ending, Some(EndReason::Cancelled { by: Hand::Session(builder.clone()), why: "the change merged".into() }));

    let again = bench.sessions.cancel(&Hand::Session(builder), &reviewer, "again".into()).await.unwrap_err();
    assert_eq!(again.kind, RefusalKind::Gone);
}

// D11's card: a Tendy or Tend starts a session with no parent, and the record keeps the hand that
// started it (S17 retires the reviewer it started, also after the daemon restarts).
#[tokio::test]
async fn a_reviewer_a_code_tendy_started_has_no_parent_and_that_tendy_retires_it_after_a_restart() {
    let bench = Bench::new().await;
    let reviewers = Hand::Tendy(TendyId::parse("reviewers").unwrap());
    let reviewer = bench.spawn(wearing("reviewer", reviewers.clone(), Some("Read #42."))).await;
    assert_eq!(bench.sessions.watch().borrow().get(&reviewer).unwrap().parent, None);

    let bench = bench.restart().await;

    let elsewhere = Hand::Tendy(TendyId::parse("larder").unwrap());
    assert_eq!(bench.sessions.cancel(&elsewhere, &reviewer, "no".into()).await.unwrap_err().kind, RefusalKind::Denied);
    assert!(bench.sessions.cancel(&reviewers, &reviewer, "its builder ended".into()).await.is_ok());
    assert!(bench.sessions.ended(&SessionRef::from(&reviewer)));
}

// traces: D11 keep "A code Tendy ends a resting session it handed work to in its own garden"
#[tokio::test]
async fn a_code_tendy_ends_a_resting_session_it_handed_work_to_and_the_record_keeps_both_hands() {
    let bench = Bench::new().await;
    let (lander, other) = (Hand::Tendy(TendyId::parse("lander").unwrap()), Hand::Tendy(TendyId::parse("larder").unwrap()));
    let mender = bench.spawn(wearing("mender", Hand::Tend, Some("Mend #42."))).await;
    bench.sessions.handed(&mender, &lander).await.unwrap();

    let view = || bench.sessions.get(&SessionRef::from(&mender)).unwrap();
    bench.sessions.apply(&mender, view().version, Event::TurnStarted).await.unwrap();
    assert_eq!(bench.sessions.cancel(&lander, &mender, "merged".into()).await.unwrap_err().kind, RefusalKind::Denied, "a working session is not ended");
    bench.sessions.apply(&mender, view().version, Event::TurnEnded).await.unwrap();
    assert_eq!(bench.sessions.cancel(&other, &mender, "merged".into()).await.unwrap_err().kind, RefusalKind::Denied, "it handed nothing");

    let bench = bench.restart().await;
    assert!(matches!(bench.sessions.cancel(&lander, &mender, "#42 merged".into()).await.unwrap(), Ended::Archived { .. }));
    let view = bench.sessions.get(&SessionRef::from(&mender)).unwrap();
    assert_eq!((view.by, view.handed_by), (Hand::Tend, vec![lander.clone()]), "the record keeps who started it and who handed it work");
    assert_eq!(view.ending, Some(EndReason::Cancelled { by: lander, why: "#42 merged".into() }));
}

// D11's Test: a delegated child is in its supervisor's tree from the moment the delegate answers,
// whatever scarf it wears, and one that ends without reporting reaches the supervisor as ended
// without a report, with its last words (S10's scout under a builder).
#[tokio::test]
async fn a_scout_a_builder_delegates_is_in_its_tree_at_once_and_reaches_it_ended_with_its_last_words() {
    let bench = Bench::new().await;
    let builder = bench.spawn(builder_of(Hand::Tend)).await;
    let scout = bench.spawn(wearing("scout", Hand::Session(builder.clone()), Some("Flaky or real?"))).await;

    let roster = bench.sessions.watch().borrow().clone();
    let tree: Vec<&SessionId> = roster.tree(&builder).into_iter().map(|entry| &entry.id).collect();
    assert_eq!(tree, vec![&scout]);
    assert_eq!(roster.get(&scout).unwrap().parent, Some(builder.clone()));

    bench.sessions.end(&scout, EndReason::Quit { last_words: Some("the runner vanished".into()) }).await;

    assert!(bench.sessions.watch().borrow().tree(&builder).is_empty());
    let view = bench.sessions.get(&SessionRef::from(&scout)).unwrap();
    assert_eq!(view.parent, Some(builder));
    assert_eq!(view.ending, Some(EndReason::Quit { last_words: Some("the runner vanished".into()) }));
}

// D11's card: an entry's `worktree` in C5's `Roster` is its record's worktree holding, and
// `SessionLookup::ended` answers from the slim ended rows, by id or callsign (S8's pushes go from
// the worktree the lookup names).
#[tokio::test]
async fn a_builders_pushes_go_from_the_worktree_its_record_holds_until_it_ends() {
    let bench = Bench::new().await;
    let builder = bench.spawn(builder_of(Hand::Tend)).await;
    let callsign = bench.sessions.get(&SessionRef::from(&builder)).unwrap().callsign;
    assert_eq!(SessionLookup::get(&*bench.sessions, &builder).unwrap().worktree, None);

    let spec = CheckoutSpec { remote: remote(), branch: Branch::parse("mend-42").unwrap() };
    let worktree = bench.worktrees.checkout(&builder, spec).await.unwrap();
    bench.sessions.hold(&builder, Holding::Worktree(worktree.clone())).await.unwrap();

    let entry = SessionLookup::get(&*bench.sessions, &builder).unwrap();
    assert_eq!(entry.worktree, Some(worktree.path.clone()));
    assert_eq!(bench.sessions.find(&SessionRef::new(callsign.clone())).unwrap().worktree, Some(worktree.path));

    bench.sessions.end(&builder, EndReason::Reported("pushed".into())).await;

    assert_eq!(SessionLookup::get(&*bench.sessions, &builder), None);
    assert!(bench.sessions.ended(&SessionRef::from(&builder)));
    assert!(bench.sessions.ended(&SessionRef::new(callsign)));
}

// C5's `Verb::End` refusals as D11 answers them: an unknown session is `Unknown`, with the closest
// live ids.
#[tokio::test]
async fn ending_a_session_nobody_started_names_the_closest_live_ones() {
    let bench = Bench::new().await;
    let builder = bench.spawn(builder_of(Hand::Tend)).await;
    let nobody = SessionId::parse(format!("{}x", builder.as_str())).unwrap();

    let refused = bench.sessions.cancel(&Hand::Tend, &nobody, "stop".into()).await.unwrap_err();

    assert_eq!(refused.kind, RefusalKind::Unknown { closest: vec![builder.as_str().to_owned()] });
}
