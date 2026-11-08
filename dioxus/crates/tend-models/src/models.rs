//! Home's routing setup on this machine and what happened under it: the spent marks, the pins, each
//! session's landing and last retry decision. All of it survives a restart in one file written
//! through the world's files, until `forget` drops a session's part.

use std::collections::BTreeMap;
use std::io;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tend_programs::{At, Credential, CredentialName, ModelId, ModelRefusal, ProgramName, Route, SessionId, WindowName, World};
use tend_wire::next::{Answer, Done, Hand, Landing, LandingReason, ModelChoice, Refusal, RefusalKind, ScarfId, Until};
use tend_world::{BoxFuture, Bytes};

use crate::ledger::{Account, Ledger, Mark, Reset, mark_of};
use crate::retry::{JITTER, Retry, RetryRecord, retry_of};
use crate::routing::{Decision, Fence, Kind, Ladder, LadderName, REST, RoutingEvent, Standing, Walk, Why, decide};

/// Home's routing settings as this machine holds them. Core ships none of their values.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Setup {
    /// The credentials this machine has, each with its windows' declared daily resets.
    pub credentials: Vec<CredentialSetup>,
    pub ladders: Vec<Ladder>,
    pub fences: BTreeMap<ScarfId, Fence>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CredentialSetup {
    pub account: Account,
    pub resets: Vec<Reset>,
}

/// The models the programs offer, as Pi's catalog lists them.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Catalog {
    pub models: Vec<(ProgramName, ModelId)>,
}

/// Where the catalog is read.
pub trait Catalogs: Send + Sync {
    fn read(&self) -> BoxFuture<'_, Result<Catalog, String>>;
}

/// A ladder that crosses the fence of a scarf it serves, as a write, the boot or a migration rung
/// finds it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Crossing {
    pub scarf: ScarfId,
    pub ladder: LadderName,
    pub why: String,
}

impl Crossing {
    pub fn words(&self) -> String {
        format!(
            "The ladder {} crosses the fence of the scarf {}: {}. Take the scarf off the ladder or change the rung.",
            self.ladder.as_str(),
            self.scarf.as_str(),
            self.why
        )
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Pinned {
    pub ladder: LadderName,
    pub by: Hand,
    pub at: At,
}

struct State {
    setup: Setup,
    ledger: Vec<Mark>,
    pins: BTreeMap<SessionId, Pinned>,
    retries: BTreeMap<SessionId, RetryRecord>,
    /// Each session's landing while it runs off what was asked.
    landings: BTreeMap<SessionId, Landing>,
    held: BTreeMap<ScarfId, String>,
    catalog: Catalog,
    /// The account homes Tend added on this machine, each also among `setup.credentials`.
    added: Vec<Account>,
    /// When each spent account that is not signed out is next tried.
    tries: Vec<(Account, At)>,
}

pub struct Models {
    world: World,
    file: PathBuf,
    catalogs: Arc<dyn Catalogs>,
    state: Mutex<State>,
    /// Held from a snapshot to its write, so the file always ends as the latest snapshot.
    keeping: futures::lock::Mutex<()>,
}

fn refused(kind: RefusalKind, why: impl Into<String>) -> Refusal {
    Refusal { kind, why: why.into() }
}

impl Models {
    /// Home's setup, and what `file` kept from before a restart.
    pub async fn open(world: World, file: PathBuf, setup: Setup, catalogs: Arc<dyn Catalogs>) -> io::Result<Models> {
        let kept = match world.files.read(&file).await {
            Ok(bytes) => serde_json::from_slice::<Kept>(&bytes).map_err(io::Error::other)?,
            Err(error) if error.kind() == io::ErrorKind::NotFound => Kept::default(),
            Err(error) => return Err(error),
        };
        let mut setup = setup;
        let kept_accounts: Vec<CredentialSetup> = kept.accounts.into_iter().map(CredentialSetup::from).collect();
        let added: Vec<Account> = kept_accounts.iter().map(|kept| kept.account.clone()).collect();
        setup.credentials.retain(|known| !added.contains(&known.account));
        setup.credentials.extend(kept_accounts);
        let ledger: Vec<Mark> = kept.marks.into_iter().map(Mark::from).collect();
        let now = world.clock.wall();
        let mut tries = Vec::new();
        for mark in ledger.iter().filter(|mark| mark.window.as_str() != SIGNED_OUT) {
            try_from(&mut tries, mark, now);
        }
        let state = State {
            setup,
            ledger,
            pins: kept.pins,
            retries: kept.retries,
            landings: kept.landings,
            held: BTreeMap::new(),
            catalog: Catalog::default(),
            added,
            tries,
        };
        Ok(Models { world, file, catalogs, state: Mutex::new(state), keeping: futures::lock::Mutex::new(()) })
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    async fn keep(&self) -> io::Result<()> {
        let _turn = self.keeping.lock().await;
        let kept = {
            let state = self.state();
            Kept {
                marks: state.ledger.iter().map(KeptMark::from).collect(),
                pins: state.pins.clone(),
                retries: state.retries.clone(),
                landings: state.landings.clone(),
                accounts: state.setup.credentials.iter().filter(|known| state.added.contains(&known.account)).map(KeptAccount::from).collect(),
            }
        };
        let bytes = serde_json::to_vec(&kept).map_err(io::Error::other)?;
        self.world.files.write_private(&self.file, Bytes::from(bytes)).await
    }

    fn ledger(&self) -> Ledger {
        Ledger { at: self.world.clock.wall(), marks: self.state().ledger.clone() }
    }

    /// The ladder serving `scarf`: the one naming it, else the one serving [`REST`] when the
    /// scarf's fence lets it.
    fn serving<'a>(setup: &'a Setup, scarf: &ScarfId) -> Option<&'a Ladder> {
        let named = setup.ladders.iter().find(|ladder| ladder.serves.contains(scarf));
        named.or_else(|| {
            let fence = setup.fences.get(scarf).cloned().unwrap_or_default();
            setup.ladders.iter().find(|ladder| ladder.serves.contains(&REST) && ladder.crossing(&fence).is_none())
        })
    }

    fn walk(setup: &Setup, ladder: &Ladder, scarf: &ScarfId) -> Walk {
        let fence = setup.fences.get(scarf).cloned().unwrap_or_default();
        Walk::new(ladder, &fence, |account| setup.credentials.iter().any(|known| &known.account == account))
    }

    /// The route a new session of `scarf` starts on. Naming a program but no credential takes the
    /// credential of its serving ladder's first rung on that program this machine may walk (`own`
    /// if none); naming no program starts on that ladder's first rung this machine may walk; a model
    /// named is the one it starts on, within the scarf's fence. A start every rung refuses is held,
    /// naming the setting, until the settings change.
    pub fn resolve_spawn(
        &self,
        scarf: &ScarfId,
        program: Option<ProgramName>,
        credential: Option<Credential>,
        model: Option<ModelId>,
    ) -> Result<Route, Refusal> {
        let mut state = self.state();
        let ladder = Self::serving(&state.setup, scarf).cloned();
        let ladder = ladder.as_ref();
        let walk = ladder.map(|ladder| Self::walk(&state.setup, ladder, scarf));
        let rungs = walk.map(|walk| walk.rungs).unwrap_or_default();
        let route = match (program, credential) {
            (Some(program), Some(credential)) => Route { program, credential, model: None, effort: None },
            (Some(program), None) => match rungs.iter().find(|rung| rung.program == program && model.is_some() && rung.model == model) {
                Some(fits) => fits.clone(),
                None => {
                    let credential = rungs.iter().find(|rung| rung.program == program).map_or(Credential::Own, |rung| rung.credential.clone());
                    Route { program, credential, model: None, effort: None }
                }
            },
            (None, _) => match (ladder, rungs.first()) {
                (_, Some(first)) => first.clone(),
                (Some(ladder), None) => {
                    let why = format!(
                        "Every rung of the ladder {} is refused on this machine for the scarf {}: it has none of their credentials, or the scarf's fence refuses them. Change the ladder or the fence in Settings › Models.",
                        ladder.name.as_str(),
                        scarf.as_str()
                    );
                    state.held.insert(scarf.clone(), why.clone());
                    return Err(refused(RefusalKind::Invalid, why));
                }
                (None, None) => {
                    return Err(refused(RefusalKind::Invalid, format!("No ladder serves the scarf {}, so a start must name its program.", scarf.as_str())));
                }
            },
        };
        let route = Route { model: model.or(route.model), ..route };
        let fence = state.setup.fences.get(scarf).cloned().unwrap_or_default();
        if let Some(why) = fence.refuses(&route) {
            return Err(refused(RefusalKind::Denied, format!("The scarf {} may not start on this: {why}.", scarf.as_str())));
        }
        let account = Account::of(&route);
        if route.credential != Credential::Own && !state.setup.credentials.iter().any(|known| known.account == account) {
            return Err(refused(
                RefusalKind::Invalid,
                format!("This machine has no credential {:?} for {}; add it in Settings › Models.", route.credential, route.program),
            ));
        }
        Ok(route)
    }

    /// Why a start of `scarf` is held, until the settings change.
    pub fn held(&self, scarf: &ScarfId) -> Option<String> {
        self.state().held.get(scarf).cloned()
    }

    /// Keeps the mark `reason` leaves on `account` at `now`.
    pub async fn mark(&self, account: &Account, reason: &ModelRefusal, now: At) -> io::Result<()> {
        {
            let mut state = self.state();
            let resets = state.setup.credentials.iter().find(|known| &known.account == account).map(|known| known.resets.clone()).unwrap_or_default();
            let Some(mark) = mark_of(account, reason, now, &resets) else { return Ok(()) };
            match mark.window.as_str() == SIGNED_OUT {
                true => state.tries.retain(|(tried, _)| tried != account),
                false => try_from(&mut state.tries, &mark, now),
            }
            let mut ledger = Ledger { at: now, marks: std::mem::take(&mut state.ledger) };
            ledger.mark(mark);
            state.ledger = ledger.marks;
        }
        self.keep().await
    }

    /// When `account` is free, by the world's clock; `None` when a probe or a sign-in decides.
    pub fn free_at(&self, account: &Account) -> Option<At> {
        self.ledger().free_at(account)
    }

    /// Whether no mark holds `account` now.
    pub fn is_free(&self, account: &Account) -> bool {
        self.ledger().is_free(account)
    }

    /// The one timer: the next moment any mark ends or any retry still ahead is due.
    pub fn next_wake(&self) -> Option<At> {
        let ledger = self.ledger();
        let state = self.state();
        let retries = state.retries.values().filter_map(|record| match record.decision {
            Retry::At(at) if at > ledger.at => Some(at),
            _ => None,
        });
        let tries = state.tries.iter().map(|(_, at)| *at);
        retries.chain(ledger.next_end()).chain(tries).min()
    }

    /// A sign-in clears what its credential's sign-out marked.
    pub async fn signed_in(&self, account: &Account) -> io::Result<()> {
        self.state().ledger.retain(|mark| !(&mark.account == account && mark.window.as_str() == SIGNED_OUT));
        self.keep().await
    }

    /// Whether `account` is marked signed out.
    pub fn is_signed_out(&self, account: &Account) -> bool {
        self.state().ledger.iter().any(|mark| &mark.account == account && mark.window.as_str() == SIGNED_OUT)
    }

    /// Adds the account home `name` of `program` as a credential this machine has, so a rung naming
    /// it is walked; one already added is refused.
    pub async fn add_account(&self, program: ProgramName, name: CredentialName) -> io::Result<Answer> {
        let account = Account { program, credential: Credential::Home(name.clone()) };
        {
            let mut state = self.state();
            if state.added.contains(&account) {
                let why = format!("{} already has an account named {}.", account.program, name.as_str());
                return Ok(Answer::Refused(refused(RefusalKind::Invalid, why)));
            }
            state.added.push(account.clone());
            if !state.setup.credentials.iter().any(|known| known.account == account) {
                state.setup.credentials.push(CredentialSetup::of(&account));
            }
            state.held.clear();
        }
        self.keep().await?;
        Ok(Answer::Done(Done::new("added", name.as_str()).with("program", account.program.as_str())))
    }

    /// Removes an account home Tend added: no rung walks it again, and its marks go with it.
    pub async fn remove_account(&self, account: &Account) -> io::Result<Answer> {
        {
            let mut state = self.state();
            if !state.added.contains(account) {
                let why = format!("{} has no account {} that Tend added.", account.program, words_of(&account.credential));
                return Ok(Answer::Refused(refused(RefusalKind::Unknown { closest: Vec::new() }, why)));
            }
            state.added.retain(|added| added != account);
            state.setup.credentials.retain(|known| &known.account != account);
            state.ledger.retain(|mark| &mark.account != account);
            state.tries.retain(|(tried, _)| tried != account);
        }
        self.keep().await?;
        Ok(Answer::Done(Done::new("removed", words_of(&account.credential)).with("program", account.program.as_str())))
    }

    /// Declares the daily resets of an account home Tend added, in place of those it had: a spend
    /// on one of their windows the provider names no reset for frees at it.
    pub async fn schedule(&self, account: &Account, resets: Vec<Reset>) -> io::Result<Answer> {
        {
            let mut state = self.state();
            let added = state.added.contains(account);
            let Some(setup) = state.setup.credentials.iter_mut().find(|known| added && &known.account == account) else {
                let why = format!("Only an account Tend added declares when it resets; {} has no account {}.", account.program, words_of(&account.credential));
                return Ok(Answer::Refused(refused(RefusalKind::Invalid, why)));
            };
            setup.resets = resets;
        }
        self.keep().await?;
        Ok(Answer::Done(Done::new("scheduled", words_of(&account.credential)).with("program", account.program.as_str())))
    }

    /// The account homes Tend added, each with whether it is signed out, the window it is spent on
    /// and when it is next tried.
    pub fn added(&self) -> Vec<AddedAccount> {
        let at = self.world.clock.wall();
        let state = self.state();
        let active = |mark: &&Mark| mark.until.is_none_or(|until| until > at);
        let row = |account: &Account| {
            let marks = || state.ledger.iter().filter(|mark| &mark.account == account).filter(active);
            let signed_out = marks().any(|mark| mark.window.as_str() == SIGNED_OUT);
            let spent = marks().filter(|mark| mark.window.as_str() != SIGNED_OUT).max_by_key(|mark| mark.until.unwrap_or(At::MAX)).cloned();
            let tried = state.tries.iter().find(|(tried, _)| tried == account).map(|(_, at)| *at);
            let next_try = tried.or_else(|| spent.as_ref().and_then(|mark| mark.until)).filter(|_| !signed_out);
            let resets = state.setup.credentials.iter().find(|known| &known.account == account).map(|known| known.resets.clone()).unwrap_or_default();
            AddedAccount { account: account.clone(), signed_out, spent, next_try, resets }
        };
        state.added.iter().map(row).collect()
    }

    /// Tries every spent account whose try is due: its spent marks are lifted, so the ladder walks
    /// it again and the next turn on it is the try; one still spent is marked again by its refusal,
    /// which sets its next try one cadence on.
    /// shortcut: the try is the next real turn on the account, not a probe turn of its own (TS's
    /// `agent-probes.ts`), until a program offers a one-shot probe.
    pub async fn try_spent(&self) -> io::Result<Vec<Account>> {
        let now = self.world.clock.wall();
        let due: Vec<Account> = {
            let mut state = self.state();
            let due: Vec<Account> = state.tries.iter().filter(|(_, at)| *at <= now).map(|(account, _)| account.clone()).collect();
            state.tries.retain(|(account, _)| !due.contains(account));
            state.ledger.retain(|mark| !(due.contains(&mark.account) && mark.window.as_str() != SIGNED_OUT));
            due
        };
        if !due.is_empty() {
            self.keep().await?;
        }
        Ok(due)
    }

    /// Where `session` of `scarf` runs next: on the ladder it is pinned to, else its scarf's, inside
    /// the scarf's fence.
    pub fn decide(&self, session: &SessionId, scarf: &ScarfId, standing: &Standing, event: &RoutingEvent) -> Decision {
        let ledger = self.ledger();
        let state = self.state();
        let pinned = state.pins.get(session).map(|pin| pin.ladder.clone());
        let ladder = match &pinned {
            Some(name) => state.setup.ladders.iter().find(|ladder| &ladder.name == name),
            None => Self::serving(&state.setup, scarf),
        };
        let walk = ladder.map_or(Walk { rungs: Vec::new(), return_on_reset: false, on_refusal: None, fence: Fence::default() }, |ladder| {
            Self::walk(&state.setup, ladder, scarf)
        });
        let standing = Standing { started_here: standing.started_here && pinned.is_none(), ..standing.clone() };
        decide(&standing, event, &walk, &ledger)
    }

    /// The ladders this machine has that `scarf`'s fence lets a pin name.
    pub fn pinnable(&self, scarf: &ScarfId) -> Vec<LadderName> {
        let state = self.state();
        let fence = state.setup.fences.get(scarf).cloned().unwrap_or_default();
        state.setup.ladders.iter().filter(|ladder| ladder.crossing(&fence).is_none()).map(|ladder| ladder.name.clone()).collect()
    }

    /// Pins `session` of `scarf` to `ladder`: it walks only that ladder's rungs until unpinned, and
    /// moves onto it at its next idle. A ladder the scarf's fence refuses is refused, naming it.
    pub async fn pin(&self, session: &SessionId, scarf: &ScarfId, ladder: &LadderName, by: Hand) -> io::Result<Answer> {
        let answer = {
            let mut state = self.state();
            let fence = state.setup.fences.get(scarf).cloned().unwrap_or_default();
            match state.setup.ladders.iter().find(|known| &known.name == ladder) {
                None => {
                    let closest = state.setup.ladders.iter().map(|known| known.name.as_str().to_owned()).collect();
                    Answer::Refused(refused(RefusalKind::Unknown { closest }, format!("There is no ladder named {}.", ladder.as_str())))
                }
                Some(found) => match found.crossing(&fence) {
                    Some(why) => Answer::Refused(refused(RefusalKind::Denied, Crossing { scarf: scarf.clone(), ladder: ladder.clone(), why }.words())),
                    None => {
                        let at = self.world.clock.wall();
                        state.pins.insert(session.clone(), Pinned { ladder: ladder.clone(), by, at });
                        Answer::Done(Done::new("pinned", ladder.as_str()).with("at", at.to_string()))
                    }
                },
            }
        };
        if matches!(answer, Answer::Done(_)) {
            self.keep().await?;
        }
        Ok(answer)
    }

    /// Unpins `session`: it walks its scarf's ladder again from its next idle.
    pub async fn unpin(&self, session: &SessionId, by: Hand) -> io::Result<Answer> {
        let Some(was) = self.state().pins.remove(session) else {
            return Ok(Answer::Refused(refused(RefusalKind::Invalid, "That session is not pinned.")));
        };
        self.keep().await?;
        let by = serde_json::to_value(by).unwrap_or_default();
        Ok(Answer::Done(Done::new("unpinned", was.ladder.as_str()).with("by", by)))
    }

    pub fn pinned(&self, session: &SessionId) -> Option<Pinned> {
        self.state().pins.get(session).cloned()
    }

    /// Writes `ladder` into Home's setup, refusing one malformed or crossing the fence of a scarf it
    /// serves. Changing the settings releases every held start.
    pub fn write_ladder(&self, ladder: Ladder) -> Answer {
        let mut state = self.state();
        if let Some(why) = ladder.malformed() {
            return Answer::Refused(refused(RefusalKind::Invalid, why));
        }
        let crossing = ladder.serves.iter().find_map(|scarf| {
            let fence = state.setup.fences.get(scarf).cloned().unwrap_or_default();
            ladder.crossing(&fence).map(|why| Crossing { scarf: scarf.clone(), ladder: ladder.name.clone(), why })
        });
        if let Some(crossing) = crossing {
            return Answer::Refused(refused(RefusalKind::Denied, crossing.words()));
        }
        for other in state.setup.ladders.iter_mut().filter(|other| other.name != ladder.name) {
            other.serves.retain(|scarf| !ladder.serves.contains(scarf));
        }
        let name = ladder.name.clone();
        match state.setup.ladders.iter_mut().find(|known| known.name == ladder.name) {
            Some(known) => *known = ladder,
            None => state.setup.ladders.push(ladder),
        }
        state.held.clear();
        Answer::Done(Done::new("ladder", name.as_str()))
    }

    /// Lets go of every ladder not named. Changing the settings releases every held start.
    pub fn keep_only_ladders(&self, names: &[LadderName]) {
        let mut state = self.state();
        state.setup.ladders.retain(|ladder| names.contains(&ladder.name));
        state.held.clear();
    }

    /// Home's ladders as they stand.
    pub fn ladders(&self) -> Vec<Ladder> {
        self.state().setup.ladders.clone()
    }

    /// Takes `fences` as Home's fences from now on, each scarf missing from them unfenced. A ladder
    /// they cross shows among `crossings`. Changing the settings releases every held start.
    pub fn write_fences(&self, fences: BTreeMap<ScarfId, Fence>) {
        let mut state = self.state();
        state.setup.fences = fences;
        state.held.clear();
    }

    /// Serves `scarf` from `ladder` alone, taking it off any other; doing it again changes nothing.
    pub fn serve(&self, scarf: &ScarfId, ladder: &LadderName) -> Answer {
        let found = self.state().setup.ladders.iter().find(|known| &known.name == ladder).cloned();
        let Some(mut found) = found else {
            return Answer::Refused(refused(RefusalKind::Unknown { closest: Vec::new() }, format!("There is no ladder named {}.", ladder.as_str())));
        };
        if !found.serves.contains(scarf) {
            found.serves.push(scarf.clone());
        }
        match self.write_ladder(found) {
            Answer::Done(_) => Answer::Done(Done::new("scarf", scarf.as_str()).with("ladder", ladder.as_str())),
            refused => refused,
        }
    }

    /// Every ladder that crosses the fence of a scarf it serves, as the boot or a migration rung
    /// checks them, for the scarf's Tendy and Settings › Models.
    pub fn crossings(&self) -> Vec<Crossing> {
        let state = self.state();
        let setup = &state.setup;
        setup
            .ladders
            .iter()
            .flat_map(|ladder| {
                ladder.serves.iter().filter_map(|scarf| {
                    let fence = setup.fences.get(scarf).cloned().unwrap_or_default();
                    ladder.crossing(&fence).map(|why| Crossing { scarf: scarf.clone(), ladder: ladder.name.clone(), why })
                })
            })
            .collect()
    }

    /// `session` moved from `from` to `to` for `why`: what its landing says until it moves again,
    /// kept across restarts.
    pub async fn moved(&self, session: &SessionId, from: &Route, to: &Route, why: &Why) -> io::Result<()> {
        let reason = match why {
            Why::Freed => LandingReason::AsAsked,
            Why::Left(ModelRefusal::Spent { .. } | ModelRefusal::SpendLimit) => LandingReason::BudgetSpent,
            Why::Left(ModelRefusal::RateLimited { .. }) => LandingReason::RateLimited,
            Why::Left(ModelRefusal::SignedOut) => LandingReason::SignedOut,
            Why::Left(ModelRefusal::ContentRefused) => LandingReason::ContentRefused,
            Why::Left(ModelRefusal::Overloaded | ModelRefusal::ServerError) => LandingReason::Unavailable,
        };
        let until = match self.free_at(&Account::of(from)) {
            Some(at) => Until::At(at),
            None if reason == LandingReason::SignedOut => Until::SignIn,
            None => Until::Checking,
        };
        {
            let mut state = self.state();
            let landed = choice(to);
            let landing = match state.landings.remove(session) {
                Some(kept) if kept.requested == landed => None,
                Some(kept) if reason == LandingReason::AsAsked => Some(Landing { landed, ..kept }),
                None if reason == LandingReason::AsAsked => None,
                kept => Some(Landing { requested: kept.map_or_else(|| choice(from), |kept| kept.requested), landed, reason, until }),
            };
            if let Some(landing) = landing {
                state.landings.insert(session.clone(), landing);
            }
        }
        self.keep().await
    }

    /// The one landing record of `session`, which every surface renders: on `route` as asked, or
    /// where it went, why, and until when.
    pub fn land(&self, session: &SessionId, route: &Route) -> Landing {
        let as_asked = || Landing { requested: choice(route), landed: choice(route), reason: LandingReason::AsAsked, until: Until::Checking };
        self.state().landings.get(session).cloned().unwrap_or_else(as_asked)
    }

    /// Drops all this keeps for `session` (its pin, last retry decision and landing), on disk as in
    /// memory: D11 calls it when the session ends.
    pub async fn forget(&self, session: &SessionId) -> io::Result<()> {
        {
            let mut state = self.state();
            state.pins.remove(session);
            state.retries.remove(session);
            state.landings.remove(session);
        }
        self.keep().await
    }

    /// Whether and when `session`'s refused turn is asked again, after `retried` retries this turn.
    /// The decision, a retry not made among them, is kept across restarts for its diagnostics.
    pub async fn retry(&self, session: &SessionId, refusal: &ModelRefusal, retried: u32) -> io::Result<Retry> {
        let now = self.world.clock.wall();
        let mut drawn = [0; 8];
        self.world.random.fill(&mut drawn);
        let jitter = Duration::from_millis(u64::from_le_bytes(drawn) % JITTER.as_millis() as u64);
        let decision = retry_of(refusal, retried, now, jitter);
        let record = RetryRecord { at: now, refusal: refusal.clone(), retried, decision: decision.clone() };
        self.state().retries.insert(session.clone(), record);
        self.keep().await?;
        Ok(decision)
    }

    /// The sessions whose retry has come due, each once: the record stays, so the next refusal
    /// counts on from it.
    pub async fn due_retries(&self) -> io::Result<Vec<SessionId>> {
        let now = self.world.clock.wall();
        let due: Vec<SessionId> = {
            let mut state = self.state();
            let due: Vec<SessionId> =
                state.retries.iter().filter(|(_, record)| matches!(record.decision, Retry::At(at) if at <= now)).map(|(session, _)| session.clone()).collect();
            for session in &due {
                if let Some(record) = state.retries.get_mut(session) {
                    record.decision = Retry::Never("it was asked again".to_owned());
                }
            }
            due
        };
        if !due.is_empty() {
            self.keep().await?;
        }
        Ok(due)
    }

    /// Whether a retry of `session`'s is still ahead.
    pub fn retry_pending(&self, session: &SessionId) -> bool {
        self.state().retries.get(session).is_some_and(|record| matches!(record.decision, Retry::At(_)))
    }

    /// `session`'s refused work is over, or was called off: nothing is asked again, and the next
    /// refusal starts its count again.
    pub async fn retry_over(&self, session: &SessionId) -> io::Result<()> {
        if self.state().retries.remove(session).is_some() {
            self.keep().await?;
        }
        Ok(())
    }

    pub fn last_retry(&self, session: &SessionId) -> Option<RetryRecord> {
        self.state().retries.get(session).cloned()
    }

    /// The models on offer: the catalog as it reads now, else as it last read.
    pub async fn catalog(&self) -> Catalog {
        match self.catalogs.read().await {
            Ok(catalog) => {
                self.state().catalog = catalog.clone();
                catalog
            }
            Err(_) => self.state().catalog.clone(),
        }
    }
}

/// How often a spent account is tried while it stays spent.
pub const TRY_EVERY: Duration = Duration::from_mins(15);

/// The window a signed-out credential's mark is kept under.
const SIGNED_OUT: &str = "signed_out";

/// An account home Tend added, as Settings lists it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AddedAccount {
    pub account: Account,
    pub signed_out: bool,
    /// Of the windows it is spent on, the one that frees last.
    pub spent: Option<Mark>,
    pub next_try: Option<At>,
    pub resets: Vec<Reset>,
}

impl CredentialSetup {
    fn of(account: &Account) -> CredentialSetup {
        CredentialSetup { account: account.clone(), resets: Vec::new() }
    }
}

fn words_of(credential: &Credential) -> &str {
    match credential {
        Credential::Home(name) | Credential::Tag(name) => name.as_str(),
        Credential::Own => "own",
    }
}

/// A spent account whose mark names no end is tried one cadence from `now`, unless a try is set
/// already; one with a reset is tried at it, its mark's own end on the one timer.
fn try_from(tries: &mut Vec<(Account, At)>, mark: &Mark, now: At) {
    if mark.until.is_some() || tries.iter().any(|(tried, _)| tried == &mark.account) {
        return;
    }
    tries.push((mark.account.clone(), now.checked_add(TRY_EVERY).unwrap_or(At::MAX)));
}

fn choice(route: &Route) -> ModelChoice {
    let model = route.model.clone().unwrap_or_else(|| ModelId::parse("default").unwrap_or_else(|_| unreachable!("a literal that passes the id grammar")));
    ModelChoice { program: route.program.clone(), model }
}

#[derive(Default, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Kept {
    marks: Vec<KeptMark>,
    pins: BTreeMap<SessionId, Pinned>,
    retries: BTreeMap<SessionId, RetryRecord>,
    landings: BTreeMap<SessionId, Landing>,
    #[serde(default)]
    accounts: Vec<KeptAccount>,
}

/// An added account home, kept by program and name with the daily resets it declares.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct KeptAccount {
    program: ProgramName,
    name: CredentialName,
    #[serde(default)]
    resets: Vec<KeptReset>,
}

/// A declared reset: its window, the time of day and the zone by its IANA name.
#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct KeptReset {
    window: WindowName,
    at: jiff::civil::Time,
    zone: String,
}

impl From<&CredentialSetup> for KeptAccount {
    fn from(setup: &CredentialSetup) -> KeptAccount {
        let name = match &setup.account.credential {
            Credential::Home(name) | Credential::Tag(name) => name.clone(),
            Credential::Own => unreachable!("only an account home is added"),
        };
        let resets =
            setup.resets.iter().map(|reset| KeptReset { window: reset.window.clone(), at: reset.at, zone: reset.zone.iana_name().unwrap_or("UTC").to_owned() });
        KeptAccount { program: setup.account.program.clone(), name, resets: resets.collect() }
    }
}

impl From<KeptAccount> for CredentialSetup {
    fn from(kept: KeptAccount) -> CredentialSetup {
        let account = Account { program: kept.program, credential: Credential::Home(kept.name) };
        let resets =
            kept.resets.into_iter().filter_map(|reset| Some(Reset { window: reset.window, at: reset.at, zone: jiff::tz::TimeZone::get(&reset.zone).ok()? }));
        CredentialSetup { account, resets: resets.collect() }
    }
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct KeptMark {
    program: ProgramName,
    kind: Kind,
    name: Option<CredentialName>,
    window: WindowName,
    until: Option<At>,
}

impl From<&Mark> for KeptMark {
    fn from(mark: &Mark) -> KeptMark {
        let (kind, name) = match &mark.account.credential {
            Credential::Home(name) => (Kind::Home, Some(name.clone())),
            Credential::Tag(name) => (Kind::Tag, Some(name.clone())),
            Credential::Own => (Kind::Own, None),
        };
        KeptMark { program: mark.account.program.clone(), kind, name, window: mark.window.clone(), until: mark.until }
    }
}

impl From<KeptMark> for Mark {
    fn from(kept: KeptMark) -> Mark {
        let credential = match (kept.kind, kept.name) {
            (Kind::Home, Some(name)) => Credential::Home(name),
            (Kind::Tag, Some(name)) => Credential::Tag(name),
            _ => Credential::Own,
        };
        Mark { account: Account { program: kept.program, credential }, window: kept.window, until: kept.until }
    }
}
