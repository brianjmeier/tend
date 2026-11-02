#![allow(clippy::unwrap_used, clippy::expect_used)]
//! R2's Settings › Accounts: the person adds an account home, lists it with its program's status,
//! signs it in through the program's own login, and a rung of Home's ladder naming it is walked.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use futures::AsyncWriteExt;
use serde_json::json;
use tend_daemon::{compose, tracer};
use tend_programs::home::{HomeKind, Shared, SignIn};
use tend_programs::{Capabilities, Credential, FakeProgram, LaunchPlan, LaunchRefusal, Program, ProgramEvent, ProgramName, Running};
use tend_repo::FakeRepo;
use tend_terminal::FakeTerminal;
use tend_wire::r#gen::types::{
    AccountState, AccountsAddInput, AccountsScheduleInput, AccountsSignInBeginInput, CredentialAvailabilityInput, CredentialAvailabilityKind, NoInput,
    SessionsSpawnInput, SessionsSpawnInputConversation, StationsConfigureInput,
};
use tend_wire::r#gen::{accounts, sessions, stations};
use tend_world::{BoxFuture, Bytes, Exit, FakeWorld, Install, MachineId, Output, Script, World};

const HOME: HomeKind = HomeKind {
    variable: "CLAUDE_CONFIG_DIR",
    under: ".claude",
    shared: Shared::AllExcept(&[".credentials.json"]),
    sign_in: Some(SignIn { login: &["claude", "auth", "login"], device: false, status: &["claude", "auth", "status"], signed_out: r#""loggedIn": false"# }),
};

/// The fake Claude Code, taking account homes as the real one does.
struct Homed(Arc<FakeProgram>);

impl Program for Homed {
    fn name(&self) -> ProgramName {
        self.0.name()
    }

    fn can(&self) -> Capabilities {
        self.0.can()
    }

    fn launch(&self, plan: LaunchPlan) -> BoxFuture<'_, Result<Box<dyn Running>, LaunchRefusal>> {
        self.0.launch(plan)
    }

    fn translate(&self, message: &str) -> Vec<ProgramEvent> {
        self.0.translate(message)
    }

    fn home(&self) -> Option<&'static HomeKind> {
        Some(&HOME)
    }
}

fn parts(_fake: &FakeWorld, program: &Arc<FakeProgram>) -> tend_daemon::Parts {
    let programs: Vec<Arc<dyn Program>> = vec![Arc::new(Homed(program.clone()))];
    let home = MachineId::parse("home").unwrap();
    let far: tend_daemon::TakeLanes = Box::new(|| Ok(Box::pin(futures::stream::empty())));
    tracer::parts("test", home, programs, PathBuf::from("/helper"), Arc::new(FakeRepo::default()), Arc::new(FakeTerminal::default()), far).unwrap()
}

async fn person(fake: &FakeWorld, install: &Install) -> tend_client::Client {
    let app = fake.world.files.read(&tend_daemon::app_credential(install)).await.unwrap();
    tend_client::Client::for_app(install.socket.clone(), &String::from_utf8_lossy(&app)).unwrap()
}

fn spawn() -> SessionsSpawnInput {
    let conversation = SessionsSpawnInputConversation {
        prompt: None,
        program: None,
        cwd: None,
        env: None,
        skills: None,
        model: None,
        thinking_level: None,
        account: None,
        keep_alive: true,
    };
    SessionsSpawnInput {
        station_id: "builder".to_owned(),
        display_name: "worker".to_owned(),
        subtitle: None,
        refs: None,
        launch: None,
        conversation: Some(conversation),
        resting: None,
        link: None,
        parent: None,
        unlisted: None,
    }
}

fn last_credential(program: &FakeProgram) -> Credential {
    program.launches().last().unwrap().route.credential.clone()
}

/// Settings › Accounts reaches D6: the person adds an account home, lists it with its program's status and signs it in through the program's own login; a rung of Home's ladder naming it is passed over until it is added, then walked (05895b88a).
#[tokio::test]
async fn an_account_the_person_adds_is_listed_signed_in_and_walked_by_the_rung_naming_it() {
    let dir = tempfile::Builder::new().prefix("tend-").tempdir().unwrap();
    let fake = World::fake();
    fake.env.set("HOME", "/home/person");
    fake.world.files.create_dir_all(Path::new("/home/person/.claude")).await.unwrap();
    let install = Install::under(dir.path());
    let program = Arc::new(FakeProgram::new("claude-code".parse().unwrap(), Capabilities::default(), fake.world.clone()));

    let first = compose(fake.world.clone(), install.clone(), parts(&fake, &program)).await.unwrap();
    let rungs = json!([{ "program": "claude-code", "credential": { "home": "work" } }, { "program": "claude-code", "credential": "own" }]);
    let configure = StationsConfigureInput { name: "models".to_owned(), values: BTreeMap::from([("agents".to_owned(), rungs)]) };
    person(&fake, &install).await.call::<stations::Configure>(&configure).await.unwrap();
    first.run(futures::future::ready(())).await.unwrap();

    let _daemon = compose(fake.world.clone(), install.clone(), parts(&fake, &program)).await.unwrap();
    let person = person(&fake, &install).await;
    person.call::<sessions::Spawn>(&spawn()).await.unwrap();
    assert_eq!(last_credential(&program), Credential::Own, "a rung naming an account not added is passed over");

    let add = AccountsAddInput { machine: "home".to_owned(), program: "claude-code".to_owned(), name: "work".to_owned() };
    person.call::<accounts::Add>(&add).await.unwrap();
    fake.processes.script_args(
        "claude",
        ["auth", "status"],
        Script::Ends(Output { exit: Exit::Code(0), stdout: Bytes::from_static(br#"{"loggedIn": false}"#), stderr: Bytes::new() }),
    );
    let listed = person.call::<accounts::List>(&NoInput {}).await.unwrap();
    let row = &listed.hosts[0].accounts[0];
    assert_eq!((row.name.as_str(), row.state.clone()), ("work", AccountState::SignedOut));

    fake.processes.script_args("claude", ["auth", "login"], Script::Runs);
    let login = fake.processes.piped();
    let begin = AccountsSignInBeginInput { machine: "home".to_owned(), program: "claude-code".to_owned(), name: "work".to_owned() };
    let begun = tokio::spawn(async move { person.call::<accounts::SignInBegin>(&begin).await.map(|started| (started, person)) });
    let mut login = login.await;
    login.says.write_all(b"Open https://claude.ai/oauth/authorize?x=1\n").await.unwrap();
    let (started, person) = begun.await.unwrap().unwrap();
    assert_eq!(started.url, "https://claude.ai/oauth/authorize?x=1");
    login.says.close().await.unwrap();
    fake.processes.end(login.group, Exit::Code(0));

    let mut signed_in = false;
    for _ in 0..1_000 {
        let status = person
            .call::<accounts::SignInStatus>(&tend_wire::r#gen::types::AccountsSignInStatusInput { machine: "home".to_owned(), key: started.key.clone() })
            .await
            .unwrap();
        signed_in = status == tend_wire::r#gen::types::SignInStatus::SignedIn {};
        if signed_in {
            break;
        }
        tokio::task::yield_now().await;
    }
    assert!(signed_in, "the login's exit of 0 did not sign the account in");

    person.call::<sessions::Spawn>(&spawn()).await.unwrap();
    assert_eq!(last_credential(&program), Credential::Home("work".parse().unwrap()), "the rung naming the added account is walked");

    let reset = |at: &str| AccountsScheduleInput {
        machine: "home".to_owned(),
        program: "claude-code".to_owned(),
        name: "work".to_owned(),
        availability: vec![CredentialAvailabilityInput {
            kind: CredentialAvailabilityKind::Scheduled,
            window: "five_hour".to_owned(),
            at: at.to_owned(),
            zone: "Europe/Zurich".to_owned(),
        }],
    };
    assert!(person.call::<accounts::Schedule>(&reset("25:00")).await.is_err(), "a time of day past 23:59 is refused");
    let row = person.call::<accounts::Schedule>(&reset("04:00")).await.unwrap();
    assert_eq!((row.availability[0].at.as_str(), row.availability[0].zone.as_str()), ("04:00", "Europe/Zurich"));
}
