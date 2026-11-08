#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use futures::{AsyncReadExt, AsyncWriteExt, FutureExt};
use tend_models::sign_in::{SignInState, SignIns};
use tend_models::*;
use tend_programs::home::{HomeKind, Shared, SignIn};
use tend_programs::{At, CredentialName, ModelId, ModelRefusal, ProgramName, WindowName};
use tend_wire::next::{Answer, ScarfId};
use tend_world::Script;
use tend_world::{BoxFuture, Bytes, Clock, Exit, FakeWorld, Output, World};

const KEPT: &str = "/state/models.json";
const ACCOUNTS: &str = "/data/accounts";

const CLAUDE_HOME: HomeKind = HomeKind {
    variable: "CLAUDE_CONFIG_DIR",
    under: ".claude",
    shared: Shared::AllExcept(&[".credentials.json"]),
    sign_in: Some(SignIn { login: &["claude", "auth", "login"], device: false, status: &["claude", "auth", "status"], signed_out: r#""loggedIn": false"# }),
};

struct NoCatalog;

impl Catalogs for NoCatalog {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>> {
        async { Ok(Catalog::default()) }.boxed()
    }
}

fn claude() -> ProgramName {
    ProgramName::parse("claude-code").unwrap()
}

fn work() -> CredentialName {
    CredentialName::parse("work").unwrap()
}

fn on(credential: Credential) -> Route {
    Route { program: claude(), credential, model: Some(ModelId::parse("opus").unwrap()), effort: None }
}

fn work_account() -> Account {
    Account { program: claude(), credential: Credential::Home(work()) }
}

fn scarf() -> ScarfId {
    ScarfId::parse("builder").unwrap()
}

/// Home's one ladder: the account home `work` first, then Claude Code on its own sign-in, which is
/// all this machine has until an account is added.
fn setup() -> Setup {
    let ladder = Ladder {
        name: LadderName::parse("agents").unwrap(),
        rungs: vec![on(Credential::Home(work())), on(Credential::Own)],
        rules: LadderRules { return_on_reset: true },
        on_refusal: None,
        serves: vec![scarf()],
    };
    Setup {
        credentials: vec![CredentialSetup { account: Account::of(&on(Credential::Own)), resets: Vec::new() }],
        ladders: vec![ladder],
        fences: BTreeMap::new(),
    }
}

async fn models_on(world: &World) -> Arc<Models> {
    Arc::new(Models::open(world.clone(), PathBuf::from(KEPT), setup(), Arc::new(NoCatalog)).await.unwrap())
}

fn sign_ins(world: &World, models: &Arc<Models>) -> SignIns {
    SignIns::new(world.clone(), models.clone(), PathBuf::from(ACCOUNTS), vec![(claude(), &CLAUDE_HOME)])
}

fn ended(stdout: &str) -> Script {
    Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from(stdout.to_owned()), stderr: Bytes::new() })
}

fn fake() -> FakeWorld {
    let fake = World::fake();
    fake.env.set("HOME", "/home/person");
    futures::executor::block_on(fake.world.files.create_dir_all(Path::new("/home/person/.claude"))).unwrap();
    fake
}

// traces: D6 keep "An account home Tend added is a credential this machine has: a rung naming it is walked, and it survives a restart (05895b88a)"
#[tokio::test]
async fn an_added_account_home_is_a_credential_its_rung_starts_on_and_it_survives_a_restart() {
    let fake = fake();
    let models = models_on(&fake.world).await;
    assert_eq!(models.resolve_spawn(&scarf(), None, None, None).unwrap(), on(Credential::Own), "a rung naming an account not added is passed over");
    let added = sign_ins(&fake.world, &models).add(claude(), work()).await;
    assert!(matches!(added, Answer::Done(_)), "{added:?}");
    assert_eq!(models.resolve_spawn(&scarf(), None, None, None).unwrap(), on(Credential::Home(work())));
    assert!(fake.world.files.list(Path::new("/data/accounts/claude-code/work")).await.unwrap().is_empty(), "its home is made");
    let again = models_on(&fake.world).await;
    assert_eq!(again.resolve_spawn(&scarf(), None, None, None).unwrap(), on(Credential::Home(work())));
    assert!(matches!(sign_ins(&fake.world, &again).add(claude(), work()).await, Answer::Refused(_)), "the same account twice is refused");
    assert!(matches!(sign_ins(&fake.world, &again).remove(&work_account()).await, Answer::Done(_)));
    assert_eq!(again.resolve_spawn(&scarf(), None, None, None).unwrap(), on(Credential::Own), "a removed account's rung is passed over again");
}

// traces: D6 keep "A ladder falls to its next rung when an added account is spent or signed out (05895b88a)"
#[tokio::test]
async fn a_signed_out_or_spent_added_account_falls_to_the_next_rung() {
    let fake = fake();
    let models = models_on(&fake.world).await;
    sign_ins(&fake.world, &models).add(claude(), work()).await;
    let session = tend_programs::SessionId::parse("s-a").unwrap();
    let standing = Standing { route: on(Credential::Home(work())), started_here: true };
    for refusal in [ModelRefusal::SignedOut, ModelRefusal::Spent { window: WindowName::parse("five_hour").unwrap(), resets: None, reason: None }] {
        models.mark(&work_account(), &refusal, fake.clock.wall()).await.unwrap();
        let decision = models.decide(&session, &scarf(), &standing, &RoutingEvent::Refused(refusal));
        assert!(matches!(&decision, Decision::Move { to, .. } if *to == on(Credential::Own)), "{decision:?}");
        models.signed_in(&work_account()).await.unwrap();
        models.try_spent().await.unwrap();
    }
}

fn after(at: At, by: Duration) -> At {
    at.checked_add(by).unwrap()
}

// traces: D6 keep "A spent account that is not signed out is tried at its reset, or every 15 minutes while it stays spent when no reset is known, and Settings says when; a signed-out one waits for a sign-in (8775a4dc3)"
#[tokio::test]
async fn a_spent_account_is_tried_at_its_reset_or_every_fifteen_minutes_and_settings_says_when() {
    let fake = fake();
    let models = models_on(&fake.world).await;
    sign_ins(&fake.world, &models).add(claude(), work()).await;
    let now = fake.clock.wall();
    let window = WindowName::parse("weekly").unwrap();
    models.mark(&work_account(), &ModelRefusal::Spent { window: window.clone(), resets: None, reason: None }, now).await.unwrap();
    let row = models.added().pop().unwrap();
    assert_eq!((row.next_try, row.spent.map(|mark| mark.window)), (Some(after(now, TRY_EVERY)), Some(window.clone())));
    assert_eq!(models.next_wake(), Some(after(now, TRY_EVERY)));
    fake.clock.advance(TRY_EVERY);
    assert_eq!(models.try_spent().await.unwrap(), vec![work_account()], "the try is due");
    assert!(models.added().pop().unwrap().spent.is_none(), "the ladder walks it again");
    let tried = fake.clock.wall();
    models.mark(&work_account(), &ModelRefusal::Spent { window: window.clone(), resets: None, reason: None }, tried).await.unwrap();
    assert_eq!(models.added().pop().unwrap().next_try, Some(after(tried, TRY_EVERY)), "still spent, it is tried a cadence on");
    models.mark(&work_account(), &ModelRefusal::SignedOut, tried).await.unwrap();
    assert_eq!(models.added().pop().unwrap().next_try, None, "a signed-out account waits for its sign-in");
    let reopened = models_on(&fake.world).await;
    assert!(reopened.added().pop().unwrap().signed_out);

    let fake = self::fake();
    let models = models_on(&fake.world).await;
    sign_ins(&fake.world, &models).add(claude(), work()).await;
    let reset = after(fake.clock.wall(), Duration::from_hours(30));
    models
        .mark(&work_account(), &ModelRefusal::Spent { window: WindowName::parse("weekly").unwrap(), resets: Some(reset), reason: None }, fake.clock.wall())
        .await
        .unwrap();
    assert_eq!((models.added().pop().unwrap().next_try, models.next_wake()), (Some(reset), Some(reset)), "a reported reset is the try");
}

async fn read_all(from: &mut (dyn futures::AsyncRead + Send + Unpin)) -> String {
    let mut sent = String::new();
    from.read_to_string(&mut sent).await.unwrap();
    sent
}

// traces: D6 keep "Settings signs an added account in through its program's own login run in its home: the address it prints is offered, the code the page shows is handed back, and an exit of 0 frees the account (05895b88a, b4bf611a5)"
#[tokio::test]
async fn signing_in_runs_the_programs_login_in_the_account_home_and_frees_it() {
    let fake = fake();
    let models = models_on(&fake.world).await;
    let accounts = sign_ins(&fake.world, &models);
    accounts.add(claude(), work()).await;
    models.mark(&work_account(), &ModelRefusal::SignedOut, fake.clock.wall()).await.unwrap();
    fake.processes.script_args("claude", ["auth", "login"], Script::Runs);
    let program = fake.processes.piped();
    let begun = tokio::spawn(async move { (accounts.begin(&work_account()).await, accounts) });
    let mut program = program.await;
    program.says.write_all(b"\x1b[1mOpen\x1b[0m https://claude.ai/oauth/authorize?code=true&x=1 to sign in\nPaste code here: ").await.unwrap();
    let (offer, accounts) = begun.await.unwrap();
    let offer = offer.unwrap();
    assert_eq!((offer.url.as_str(), offer.user_code), ("https://claude.ai/oauth/authorize?code=true&x=1", None));
    let login = fake.processes.ran().into_iter().find(|cmd| cmd.args.first().is_some_and(|arg| arg == "auth")).unwrap();
    assert!(login.env.contains(&("CLAUDE_CONFIG_DIR".to_owned(), "/data/accounts/claude-code/work".to_owned())), "{:?}", login.env);
    assert_eq!(accounts.status(&offer.key).unwrap(), SignInState::Pending);
    let key = offer.key.clone();
    let completing = tokio::spawn(async move { (accounts.complete(&key, " abc-123 ").await, accounts) });
    assert_eq!(read_all(&mut program.sent).await, "abc-123\n");
    program.says.write_all(b"Login successful.\n").await.unwrap();
    program.says.close().await.unwrap();
    fake.processes.end(program.group, Exit::Code(0));
    let (completed, accounts) = completing.await.unwrap();
    assert_eq!(completed.unwrap(), SignInState::SignedIn);
    assert!(!models.added().pop().unwrap().signed_out, "the sign-in freed the account");
    assert!(accounts.complete(&offer.key, "again").await.is_err(), "an ended sign-in takes no code");
}

// traces: D6 keep "A sign-in that fails says the program's own last line, addresses hidden (b4bf611a5)"
#[tokio::test]
async fn a_refused_code_ends_the_sign_in_in_the_programs_own_words() {
    let fake = fake();
    let models = models_on(&fake.world).await;
    let accounts = sign_ins(&fake.world, &models);
    accounts.add(claude(), work()).await;
    fake.processes.script_args("claude", ["auth", "login"], Script::Runs);
    let program = fake.processes.piped();
    let begun = tokio::spawn(async move { (accounts.begin(&work_account()).await, accounts) });
    let mut program = program.await;
    program.says.write_all(b"Visit https://claude.ai/oauth\n").await.unwrap();
    let (offer, accounts) = begun.await.unwrap();
    let key = offer.unwrap().key;
    let completing = tokio::spawn(async move { (accounts.complete(&key, "wrong").await, accounts) });
    read_all(&mut program.sent).await;
    program.says.write_all(b"Error: invalid code, see https://claude.ai/help\n").await.unwrap();
    program.says.close().await.unwrap();
    fake.processes.end(program.group, Exit::Code(1));
    let (completed, _) = completing.await.unwrap();
    assert_eq!(completed.unwrap(), SignInState::Failed("Error: invalid code, see •••".to_owned()));
}

// traces: D6 keep "The program's status, run in an added account's home, marks it signed out, and signed in again once it is (05895b88a)"
#[tokio::test]
async fn the_programs_status_marks_an_added_account_signed_out_and_in_again() {
    let fake = fake();
    let models = models_on(&fake.world).await;
    let accounts = sign_ins(&fake.world, &models);
    accounts.add(claude(), work()).await;
    fake.processes.script_args("claude", ["auth", "status"], ended("{\n  \"loggedIn\": false,\n  \"authMethod\": \"none\"\n}"));
    assert_eq!(accounts.check(&work_account()).await, Some(false));
    assert!(models.added().pop().unwrap().signed_out);
    fake.processes.script_args("claude", ["auth", "status"], ended("{\"loggedIn\": true}"));
    assert_eq!(accounts.check(&work_account()).await, Some(true));
    assert!(!models.added().pop().unwrap().signed_out);
}

// traces: D6 keep "An added account declares a daily reset per window, kept across a restart; a spend on that window with no reported reset frees at it (d711ea5a8)"
#[tokio::test]
async fn an_added_account_declares_its_daily_resets_and_keeps_them() {
    let fake = fake();
    let models = models_on(&fake.world).await;
    sign_ins(&fake.world, &models).add(claude(), work()).await;
    let zone = jiff::tz::TimeZone::get("Europe/Zurich").unwrap();
    let reset = Reset { window: WindowName::parse("five_hour").unwrap(), at: jiff::civil::time(4, 0, 0, 0), zone };
    assert!(matches!(models.schedule(&work_account(), vec![reset.clone()]).await.unwrap(), Answer::Done(_)));
    let own = Account::of(&on(Credential::Own));
    assert!(matches!(models.schedule(&own, vec![reset.clone()]).await.unwrap(), Answer::Refused(_)), "only an added account declares resets");
    models.mark(&work_account(), &ModelRefusal::Spent { window: reset.window.clone(), resets: None, reason: None }, fake.clock.wall()).await.unwrap();
    assert!(models.free_at(&work_account()).is_some(), "the declared reset frees it");
    assert_eq!(models_on(&fake.world).await.added().pop().unwrap().resets, vec![reset]);
}

// traces: D6 keep "Only an account Tend added signs in, on a program whose login Tend runs (05895b88a)"
#[tokio::test]
async fn only_an_added_account_of_a_program_with_a_login_signs_in() {
    let fake = fake();
    let models = models_on(&fake.world).await;
    let accounts = sign_ins(&fake.world, &models);
    assert!(accounts.begin(&work_account()).await.is_err(), "an account not added");
    let pi = ProgramName::parse("pi").unwrap();
    assert!(matches!(accounts.add(pi, work()).await, Answer::Refused(_)), "a program with no account homes");
}
