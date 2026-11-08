//! Where a conversation runs next, as the routing ADR (2026-10-28) says: ladders of routes, the
//! fence a scarf may not cross, and `decide`, which is pure.

use std::collections::{BTreeMap, VecDeque};

use serde::{Deserialize, Serialize};

use tend_programs::{At, Credential, Effort, ModelId, ModelRefusal, ProgramName, Route, SessionId};
use tend_wire::next::ScarfId;

use crate::ledger::{Account, Ledger};

tend_wire::ids! {
    /// A ladder by the name Home's settings give it.
    LadderName,
}

/// In a ladder's `serves`, every scarf no other ladder names whose fence the ladder does not cross:
/// the fallback that keeps a new scarf on a ladder.
pub const REST: ScarfId = ScarfId::from_static("rest");

/// The ordered routes a conversation walks, the rules that walk them, where a refused request
/// goes, and the scarves it serves (each scarf by one ladder at most, [`REST`] by one at most).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ladder {
    pub name: LadderName,
    pub rungs: Vec<Route>,
    pub rules: LadderRules,
    pub on_refusal: Option<OnRefusal>,
    pub serves: Vec<ScarfId>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct LadderRules {
    /// A conversation that fell back climbs again when a higher rung frees.
    pub return_on_reset: bool,
}

/// Where a request the model refused goes. Naming no credential keeps the current one, which only
/// a route on the same program can.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct OnRefusal {
    pub program: ProgramName,
    pub credential: Option<Credential>,
    pub model: Option<ModelId>,
    pub effort: Option<Effort>,
}

impl OnRefusal {
    /// The route a refused turn on `current` moves to; none when it names no credential and
    /// another program.
    pub fn from(&self, current: &Route) -> Option<Route> {
        let credential = match &self.credential {
            Some(credential) => credential.clone(),
            None if self.program == current.program => current.credential.clone(),
            None => return None,
        };
        Some(Route { program: self.program.clone(), credential, model: self.model.clone(), effort: self.effort.clone() })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Home,
    Tag,
    Own,
}

impl Kind {
    pub fn of(credential: &Credential) -> Kind {
        match credential {
            Credential::Home(_) => Kind::Home,
            Credential::Tag(_) => Kind::Tag,
            Credential::Own => Kind::Own,
        }
    }

    fn words(self) -> &'static str {
        match self {
            Kind::Home => "an account home",
            Kind::Tag => "a key tag",
            Kind::Own => "its own sign-in",
        }
    }
}

/// What a scarf may run on, from Home's settings: the programs (all when `None`), per program the
/// kinds of credential, and the model providers it never reaches.
#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default, deny_unknown_fields)]
pub struct Fence {
    pub programs: Option<Vec<ProgramName>>,
    pub kinds: BTreeMap<ProgramName, Vec<Kind>>,
    pub deny_providers: Vec<String>,
}

/// The provider a model belongs to: what its id names before the first `/`, as Pi and OpenCode name it.
pub fn provider_of(model: &ModelId) -> Option<&str> {
    model.as_str().split_once('/').map(|(provider, _)| provider)
}

impl Fence {
    /// Why the route is outside the fence, or nothing when it is inside.
    pub fn refuses(&self, route: &Route) -> Option<String> {
        if self.programs.as_ref().is_some_and(|programs| !programs.contains(&route.program)) {
            return Some(format!("the program {} is outside its fence", route.program));
        }
        let kind = Kind::of(&route.credential);
        if self.kinds.get(&route.program).is_some_and(|kinds| !kinds.contains(&kind)) {
            return Some(format!("{} on {} is outside its fence", route.program, kind.words()));
        }
        let provider = route.model.as_ref().and_then(provider_of)?;
        self.deny_providers.iter().any(|denied| denied == provider).then(|| format!("the provider {provider} is outside its fence"))
    }
}

impl Ladder {
    /// The first rung, or the refusal route from any rung, that `fence` refuses, and why.
    pub fn crossing(&self, fence: &Fence) -> Option<String> {
        let rung = self.rungs.iter().enumerate().find_map(|(at, rung)| fence.refuses(rung).map(|why| format!("rung {} ({}): {why}", at + 1, rung.program)));
        rung.or_else(|| {
            let on_refusal = self.on_refusal.as_ref()?;
            self.rungs.iter().filter_map(|rung| on_refusal.from(rung)).find_map(|route| fence.refuses(&route)).map(|why| format!("its refusal route: {why}"))
        })
    }

    /// Why the ladder cannot be written, whatever it serves: a refusal route that names no
    /// credential on another program than a rung's.
    pub fn malformed(&self) -> Option<String> {
        let on_refusal = self.on_refusal.as_ref()?;
        let bare = on_refusal.credential.is_none() && self.rungs.iter().any(|rung| rung.program != on_refusal.program);
        bare.then(|| {
            format!("the ladder {}'s refusal route names no credential on {}, another program than its rungs'", self.name.as_str(), on_refusal.program)
        })
    }
}

/// The rungs one conversation may walk: its ladder's, inside its scarf's fence, on credentials this
/// machine has.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Walk {
    pub rungs: Vec<Route>,
    pub return_on_reset: bool,
    pub on_refusal: Option<OnRefusal>,
    /// What the scarf may not walk, which a refusal route is held to as the rungs are.
    pub fence: Fence,
}

impl Walk {
    pub fn new(ladder: &Ladder, fence: &Fence, has: impl Fn(&Account) -> bool) -> Walk {
        let rungs = ladder.rungs.iter().filter(|rung| fence.refuses(rung).is_none() && has(&Account::of(rung))).cloned().collect();
        let reachable = |route: &&OnRefusal| {
            route.credential.as_ref().is_none_or(|credential| {
                has(&Account::of(&Route {
                    program: route.program.clone(),
                    credential: credential.clone(),
                    model: route.model.clone(),
                    effort: route.effort.clone(),
                }))
            })
        };
        let on_refusal = ladder.on_refusal.as_ref().filter(reachable).cloned();
        Walk { rungs, return_on_reset: ladder.rules.return_on_reset, on_refusal, fence: fence.clone() }
    }

    fn rank_of(&self, route: &Route) -> usize {
        let account = Account::of(route);
        self.rungs.iter().position(|rung| Account::of(rung) == account).unwrap_or(self.rungs.len())
    }
}

/// Where a conversation stands. The ladder it walks back up is `Models`'s to find: the one it is
/// pinned to, else its scarf's.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Standing {
    pub route: Route,
    /// It stands on the route it was started on, which the person or its ladder chose: an idle or a
    /// wake moves it only off a spent account, never up the ladder (TS's run with no `home`).
    pub started_here: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RoutingEvent {
    /// The model would not answer, for this reason.
    Refused(ModelRefusal),
    /// A held conversation's timer fired.
    Wake,
    /// A turn ended and the conversation rests.
    Idle,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Why {
    Left(ModelRefusal),
    Freed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Decision {
    Stay,
    Move {
        to: Route,
        why: Why,
    },
    /// `None`: only a probe or a sign-in can tell when.
    Hold {
        until: Option<At>,
    },
}

/// Where the conversation runs next. A refusal leaves for the first free rung but its own, else
/// holds until the first frees; one that left its own route free (an overload, a server error)
/// stays, for its retry to ask again. A wake or an idle moves up to the best free rung when it
/// ranks above where the conversation stands, and an idle off its ladder moves onto it whatever
/// the rules say about going back, once a move took it off where it was started; started there, a
/// wake moves it only off a spent account. The caller acts on it between turns only.
pub fn decide(standing: &Standing, event: &RoutingEvent, walk: &Walk, ledger: &Ledger) -> Decision {
    let current = &standing.route;
    let here = Account::of(current);
    let free = |route: &Route| ledger.is_free(&Account::of(route));
    let spent_ends = walk.rungs.iter().chain([current]).filter(|route| !free(route)).filter_map(|route| ledger.free_at(&Account::of(route)));
    let hold = Decision::Hold { until: spent_ends.min() };
    let best = walk.rungs.iter().find(|rung| free(rung));
    let moved_up = best.map_or(hold.clone(), |to| Decision::Move { to: to.clone(), why: Why::Freed });
    let better = best.is_some_and(|best| walk.rank_of(best) < walk.rank_of(current));
    match event {
        RoutingEvent::Refused(reason @ ModelRefusal::ContentRefused)
            if let Some(to) = walk.on_refusal.as_ref().and_then(|route| route.from(current)).filter(|to| free(to) && walk.fence.refuses(to).is_none()) =>
        {
            Decision::Move { to, why: Why::Left(reason.clone()) }
        }
        RoutingEvent::Refused(reason) => match walk.rungs.iter().find(|rung| Account::of(rung) != here && free(rung)) {
            Some(to) => Decision::Move { to: to.clone(), why: Why::Left(reason.clone()) },
            None if free(current) => Decision::Stay,
            None => hold,
        },
        RoutingEvent::Wake if !free(current) || (better && !standing.started_here) => moved_up,
        RoutingEvent::Idle if better && !standing.started_here && (walk.return_on_reset || walk.rank_of(current) == walk.rungs.len()) => moved_up,
        RoutingEvent::Wake | RoutingEvent::Idle => Decision::Stay,
    }
}

/// How many moves onto one credential run at once.
pub const AT_ONCE: usize = 2;

/// Moves wait in one queue per target credential and go two at a time, so a reset not yet in
/// effect is met by two conversations, not all of them.
#[derive(Debug, Default)]
pub struct Releases {
    waiting: Vec<(Account, VecDeque<(SessionId, Route)>)>,
    moving: Vec<(SessionId, Account)>,
}

impl Releases {
    pub fn queue(&mut self, session: SessionId, to: Route) {
        let account = Account::of(&to);
        match self.waiting.iter_mut().find(|(waits, _)| *waits == account) {
            Some((_, queue)) => queue.push_back((session, to)),
            None => self.waiting.push((account, VecDeque::from([(session, to)]))),
        }
    }

    /// The moves that may go now.
    pub fn release(&mut self) -> Vec<(SessionId, Route)> {
        let mut going = Vec::new();
        for (account, queue) in &mut self.waiting {
            while self.moving.iter().filter(|(_, onto)| onto == account).count() < AT_ONCE {
                let Some((session, to)) = queue.pop_front() else { break };
                self.moving.push((session.clone(), account.clone()));
                going.push((session, to));
            }
        }
        self.waiting.retain(|(_, queue)| !queue.is_empty());
        going
    }

    /// A move landed, or failed: its place frees for the next.
    pub fn landed(&mut self, session: &SessionId) {
        self.moving.retain(|(moving, _)| moving != session);
    }
}
