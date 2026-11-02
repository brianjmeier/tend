//! Account homes Tend adds and signs in, as `agent-accounts.ts` does: a home is made for each,
//! linked to the program's primary home, and signed in by the program's own login run there; its
//! status command says whether it still is. A sign-in that ends well frees the account.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use futures::future::{Either, select};
use futures::{AsyncReadExt, AsyncWriteExt};
use tend_programs::home::{self, HomeKind, SignIn};
use tend_programs::{Credential, CredentialName, ModelRefusal, ProgramName, Refusal, RefusalKind, World};
use tend_wire::next::Answer;
use tend_world::{Command, Exit};
use tokio::sync::{oneshot, watch};

use crate::{Account, Models};

/// A sign-in not finished in this long is stopped.
pub const SIGN_IN_DEADLINE: Duration = Duration::from_mins(10);

/// A code being checked this long offers Start over.
pub const CHECKING_START_OVER: Duration = Duration::from_secs(20);

/// What a sign-in prints is read up to this much.
const OUTPUT_LIMIT: usize = 64 * 1024;

/// Where a sign-in stands.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SignInState {
    /// Its address was offered; it waits for the code the page shows.
    Pending,
    /// The code was handed over; past `CHECKING_START_OVER` it offers Start over.
    Checking {
        start_over: bool,
    },
    SignedIn,
    /// It ended without signing in, in the program's own last words.
    Failed(String),
}

/// A sign-in's address to open, and the code to enter there for a device sign-in.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Offer {
    pub key: String,
    pub url: String,
    pub user_code: Option<String>,
}

struct Run {
    account: Account,
    device: bool,
    state: Arc<Mutex<SignInState>>,
    input: futures::lock::Mutex<Option<Box<dyn futures::AsyncWrite + Send + Unpin>>>,
    ended: watch::Receiver<bool>,
    task: tokio::task::JoinHandle<()>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

fn refused(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

/// The account homes of the programs that take one, on this machine.
pub struct SignIns {
    world: World,
    models: Arc<Models>,
    /// Each program's account homes sit in `<accounts>/<program>/<name>`.
    accounts: PathBuf,
    kinds: Vec<(ProgramName, &'static HomeKind)>,
    runs: Mutex<BTreeMap<String, Arc<Run>>>,
}

impl SignIns {
    pub fn new(world: World, models: Arc<Models>, accounts: PathBuf, kinds: Vec<(ProgramName, &'static HomeKind)>) -> SignIns {
        SignIns { world, models, accounts, kinds, runs: Mutex::default() }
    }

    /// The programs an account home can be added for.
    pub fn programs(&self) -> Vec<ProgramName> {
        self.kinds.iter().map(|(program, _)| program.clone()).collect()
    }

    fn kind(&self, program: &ProgramName) -> Result<&'static HomeKind, Refusal> {
        let kind = self.kinds.iter().find(|(known, _)| known == program).map(|(_, kind)| *kind);
        kind.ok_or_else(|| refused(RefusalKind::Invalid, format!("{program} runs on no account home; only {} do.", words(&self.programs()))))
    }

    fn sign_in(&self, program: &ProgramName) -> Result<(&'static HomeKind, SignIn), Refusal> {
        let kind = self.kind(program)?;
        let sign_in = kind.sign_in.ok_or_else(|| {
            refused(RefusalKind::Invalid, format!("Tend cannot run {program}'s own sign-in; run {program} in its account home to sign in there."))
        })?;
        Ok((kind, sign_in))
    }

    /// The account home `name` of `program`, made and linked to the program's primary home, and
    /// the variable that runs the program in it.
    async fn home(&self, kind: &HomeKind, account: &Account) -> Result<(String, String), Refusal> {
        let homes = self.accounts.join(account.program.as_str());
        let made =
            home::prepare(kind, &account.credential, &homes, &self.world).await.map_err(|refusal| refused(RefusalKind::Invalid, format!("{refusal:?}")))?;
        made.map(|home| home.env()).ok_or_else(|| refused(RefusalKind::Invalid, "only an account home signs in"))
    }

    /// Adds the account home `name` of `program`: its home is made, and a rung may name it.
    pub async fn add(&self, program: ProgramName, name: CredentialName) -> Answer {
        let account = Account { program: program.clone(), credential: Credential::Home(name.clone()) };
        let made = match self.kind(&program) {
            Ok(kind) => self.home(kind, &account).await,
            Err(refusal) => Err(refusal),
        };
        if let Err(refusal) = made {
            return Answer::Refused(refusal);
        }
        self.models.add_account(program, name).await.unwrap_or_else(|error| Answer::Refused(refused(RefusalKind::Invalid, error.to_string())))
    }

    /// Removes an added account: any sign-in of it stops, and its home goes.
    pub async fn remove(&self, account: &Account) -> Answer {
        let answer = self.models.remove_account(account).await.unwrap_or_else(|error| Answer::Refused(refused(RefusalKind::Invalid, error.to_string())));
        if matches!(answer, Answer::Done(_)) {
            lock(&self.runs).retain(|_, run| {
                let theirs = run.account == *account;
                if theirs {
                    run.task.abort();
                }
                !theirs
            });
            if let Credential::Home(name) = &account.credential {
                let _ = self.world.files.remove(&self.accounts.join(account.program.as_str()).join(name.as_str())).await;
            }
        }
        answer
    }

    /// Starts the program's own login in the account's home, stopping any sign-in of it still
    /// running, and answers once it offers an address to open.
    ///
    /// # Errors
    /// The account is not one Tend added, the program has no login Tend runs, or the login ended
    /// before it offered an address.
    pub async fn begin(&self, account: &Account) -> Result<Offer, Refusal> {
        if !self.models.added().iter().any(|added| added.account == *account) {
            return Err(refused(
                RefusalKind::Invalid,
                format!("Tend signs in only the accounts it added; add one for {} in Settings › Accounts.", account.program),
            ));
        }
        let (kind, sign_in) = self.sign_in(&account.program)?;
        let env = self.home(kind, account).await?;
        lock(&self.runs).retain(|_, run| {
            let older = run.account == *account;
            if older {
                run.task.abort();
            }
            !older
        });
        let Some((program, args)) = sign_in.login.split_first() else { return Err(refused(RefusalKind::Invalid, "the login names no program")) };
        let mut cmd = Command::new(*program, PathBuf::from(&env.1));
        cmd.args = args.iter().map(|arg| (*arg).to_owned()).collect();
        cmd.env = self.world.env.vars().into_iter().chain([env]).collect();
        let piped = self
            .world
            .processes
            .pipe(cmd)
            .await
            .map_err(|fault| refused(RefusalKind::Unreachable, format!("{} could not start its sign-in: {fault:?}", account.program)))?;
        let (offered, offer) = oneshot::channel();
        let (end, ended) = watch::channel(false);
        let state = Arc::new(Mutex::new(SignInState::Pending));
        let login = Login { models: self.models.clone(), account: account.clone(), device: sign_in.device, state: state.clone() };
        let deadline = self.world.timers.sleep_until(self.world.clock.now() + SIGN_IN_DEADLINE);
        let task = tokio::spawn(login.follow(piped.group, piped.output, offered, end, deadline));
        let key = self.world.ids.mint().as_str().to_owned();
        let input = futures::lock::Mutex::new(Some(piped.input));
        let run = Arc::new(Run { account: account.clone(), device: sign_in.device, state, input, ended: ended.clone(), task });
        lock(&self.runs).insert(key.clone(), run.clone());
        let mut waiting = ended;
        match select(offer, Box::pin(waiting.wait_for(|ended| *ended))).await {
            Either::Left((Ok((url, user_code)), _)) => Ok(Offer { key, url, user_code }),
            _ => {
                lock(&self.runs).remove(&key);
                let why = match lock(&run.state).clone() {
                    SignInState::Failed(why) => why,
                    _ => "it ended before offering one".to_owned(),
                };
                Err(refused(RefusalKind::Unreachable, format!("{} did not offer a sign-in address: {why}", account.program)))
            }
        }
    }

    fn run(&self, key: &str) -> Result<Arc<Run>, Refusal> {
        lock(&self.runs).get(key).cloned().ok_or_else(|| refused(RefusalKind::Unknown { closest: Vec::new() }, "No sign-in is known under that key."))
    }

    /// Where the sign-in under `key` stands.
    ///
    /// # Errors
    /// No sign-in is known under `key`.
    pub fn status(&self, key: &str) -> Result<SignInState, Refusal> {
        Ok(lock(&self.run(key)?.state).clone())
    }

    /// Hands the code the sign-in page showed to the login, and answers once it ends or, past
    /// `CHECKING_START_OVER`, that it still checks and may be started over.
    ///
    /// # Errors
    /// No sign-in is known under `key`, it is a device sign-in, it has ended or has a code already,
    /// or the code is empty or longer than 4096 characters.
    pub async fn complete(&self, key: &str, code: &str) -> Result<SignInState, Refusal> {
        let run = self.run(key)?;
        if run.device {
            return Err(refused(RefusalKind::Invalid, format!("{} completes its device sign-in on its own; ask for its status.", run.account.program)));
        }
        let code = code.trim();
        if code.is_empty() || code.len() > 4096 {
            return Err(refused(RefusalKind::Invalid, "A sign-in code must be a non-empty string of at most 4096 characters."));
        }
        if self.status(key)? != SignInState::Pending {
            return Err(refused(RefusalKind::Invalid, "That sign-in is checking a code already or has ended; press Start over for a new link."));
        }
        let Some(mut input) = run.input.lock().await.take() else {
            return Err(refused(RefusalKind::Invalid, "That sign-in is checking a code already; press Start over for a new link."));
        };
        *lock(&run.state) = SignInState::Checking { start_over: false };
        let sent = async {
            input.write_all(format!("{code}\n").as_bytes()).await?;
            input.close().await
        };
        if let Err(error) = sent.await {
            return Err(refused(RefusalKind::Unreachable, format!("the code could not reach the sign-in: {error}")));
        }
        let mut ended = run.ended.clone();
        let deadline = self.world.timers.sleep_until(self.world.clock.now() + CHECKING_START_OVER);
        match select(Box::pin(ended.wait_for(|ended| *ended)), deadline).await {
            Either::Left(_) => self.status(key),
            Either::Right(_) => {
                *lock(&run.state) = SignInState::Checking { start_over: true };
                Ok(SignInState::Checking { start_over: true })
            }
        }
    }

    /// Asks the program whether the account's home is signed in, and marks it so: signed out
    /// holds the account until a sign-in, and a home found signed in again is freed. `None` when
    /// the program does not say.
    pub async fn check(&self, account: &Account) -> Option<bool> {
        let (kind, sign_in) = self.sign_in(&account.program).ok()?;
        let env = self.home(kind, account).await.ok()?;
        let (program, args) = sign_in.status.split_first()?;
        let mut cmd = Command::new(*program, PathBuf::from(&env.1));
        cmd.args = args.iter().map(|arg| (*arg).to_owned()).collect();
        cmd.env = self.world.env.vars().into_iter().chain([env]).collect();
        let output = self.world.processes.run(cmd).await;
        let printed = format!("{}{}", String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
        let signed_out = self.models.is_signed_out(account);
        let answer = match (sign_in.says_signed_out(&printed), output.succeeded()) {
            (true, _) => false,
            (false, true) => true,
            (false, false) => return None,
        };
        let kept = match (answer, signed_out) {
            (false, false) => self.models.mark(account, &ModelRefusal::SignedOut, self.world.clock.wall()).await,
            (true, true) => self.models.signed_in(account).await,
            _ => Ok(()),
        };
        if let Err(error) = kept {
            tracing::warn!(%error, "an account's sign-in was not kept");
        }
        Some(answer)
    }
}

/// One running login, and what it settles.
struct Login {
    models: Arc<Models>,
    account: Account,
    device: bool,
    state: Arc<Mutex<SignInState>>,
}

impl Login {
    /// Reads the login's output until it ends, offering its address once printed, then settles:
    /// an exit of 0 frees the account, any other ends in the program's last line. A login past its
    /// deadline is stopped.
    async fn follow(
        self,
        mut group: tend_world::Group,
        mut output: Box<dyn futures::AsyncRead + Send + Unpin>,
        offered: oneshot::Sender<(String, Option<String>)>,
        end: watch::Sender<bool>,
        deadline: futures::future::BoxFuture<'static, ()>,
    ) {
        let mut offered = Some(offered);
        let mut printed = String::new();
        let read = async {
            let mut chunk = [0; 4096];
            while let Ok(read @ 1..) = output.read(&mut chunk).await {
                if printed.len() < OUTPUT_LIMIT {
                    printed.push_str(&String::from_utf8_lossy(&chunk[..read]));
                }
                if let Some(offer) = offer_in(&printed, self.device)
                    && let Some(offered) = offered.take()
                {
                    let _ = offered.send(offer);
                }
            }
            group.wait().await
        };
        let exit = match select(Box::pin(read), deadline).await {
            Either::Left((exit, _)) => Some(exit),
            Either::Right(_) => None,
        };
        let settled = match exit {
            Some(Exit::Code(0)) => SignInState::SignedIn,
            Some(exit) => SignInState::Failed(last_line(&printed).unwrap_or_else(|| format!("it ended ({exit:?})"))),
            None => SignInState::Failed(format!("The sign-in was not finished within {} minutes.", SIGN_IN_DEADLINE.as_secs() / 60)),
        };
        if settled == SignInState::SignedIn
            && let Err(error) = self.models.signed_in(&self.account).await
        {
            tracing::warn!(%error, "a sign-in was not kept");
        }
        *lock(&self.state) = settled;
        let _ = end.send(true);
    }
}

/// `text` without the terminal's colour and title sequences.
fn plain(text: &str) -> String {
    let mut plain = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        match (c, chars.peek()) {
            ('\u{1b}', Some('[')) => {
                chars.next();
                for c in chars.by_ref() {
                    if c.is_ascii_alphabetic() {
                        break;
                    }
                }
            }
            ('\u{1b}', Some(']')) => {
                for c in chars.by_ref() {
                    if c == '\u{7}' || c == '\\' {
                        break;
                    }
                }
            }
            _ => plain.push(c),
        }
    }
    plain
}

fn is_address_end(c: char) -> bool {
    c.is_whitespace() || matches!(c, '"' | '\'' | '<' | '>')
}

/// The first `https://` address `printed` shows, and for a device sign-in the code to enter there
/// (letters and digits, a dash between two runs of four or more); none until both are printed.
fn offer_in(printed: &str, device: bool) -> Option<(String, Option<String>)> {
    let printed = plain(printed);
    let at = printed.find("https://")?;
    let url: String = printed[at..].chars().take_while(|c| !is_address_end(*c)).collect();
    if !device {
        return Some((url, None));
    }
    let is_code = |word: &&str| {
        let run = |part: &str| part.len() >= 4 && part.chars().all(|c| c.is_ascii_uppercase() || c.is_ascii_digit());
        word.split_once('-').is_some_and(|(first, second)| run(first) && run(second))
    };
    let rest = printed.replacen(&url, "", 1);
    let code = rest.split(|c: char| !(c.is_ascii_alphanumeric() || c == '-')).find(is_code)?;
    Some((url, Some(code.to_owned())))
}

/// The last line the program printed, any address in it hidden.
fn last_line(printed: &str) -> Option<String> {
    let plain = plain(printed);
    let line = plain.lines().map(str::trim).rfind(|line| !line.is_empty())?;
    let words = line.split(' ').map(|word| if word.contains("://") { "•••" } else { word });
    Some(words.collect::<Vec<_>>().join(" "))
}

fn words(programs: &[ProgramName]) -> String {
    programs.iter().map(ProgramName::as_str).collect::<Vec<_>>().join(", ")
}
