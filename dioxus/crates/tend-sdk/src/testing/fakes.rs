//! A fake of each port that crosses daemon modules. Each answers what its test set and records what
//! it was asked.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex};

use futures::FutureExt;
use futures::future::{pending, ready};
use serde_json::Value;
use tend_wire::next::{Answer, Refusal, RefusalKind, SessionId};
use tokio::sync::watch;

use super::lock;
use crate::{
    Admit, Admitted, BoxFuture, Call, Checker, GatedCall, Judge, McpTools, Roster, RosterEntry, SessionLookup, SessionRef, ToolId, ToolListing, Verdict,
};

/// The roster a test writes: every watcher sees each change.
#[derive(Clone)]
pub struct FakeRoster {
    roster: Arc<watch::Sender<Arc<Roster>>>,
}

impl FakeRoster {
    pub fn new(entries: Vec<RosterEntry>) -> FakeRoster {
        FakeRoster { roster: Arc::new(watch::Sender::new(Arc::new(Roster { entries }))) }
    }

    /// Adds the session, or replaces the one with its id.
    pub fn put(&self, entry: RosterEntry) {
        self.roster.send_modify(|roster| {
            let mut entries: Vec<RosterEntry> = roster.entries.iter().filter(|kept| kept.id != entry.id).cloned().collect();
            entries.push(entry);
            *roster = Arc::new(Roster { entries });
        });
    }

    pub fn remove(&self, id: &SessionId) {
        self.roster.send_modify(|roster| {
            let entries = roster.entries.iter().filter(|kept| &kept.id != id).cloned().collect();
            *roster = Arc::new(Roster { entries });
        });
    }

    pub fn roster(&self) -> Arc<Roster> {
        self.roster.borrow().clone()
    }

    pub fn watch(&self) -> watch::Receiver<Arc<Roster>> {
        self.roster.subscribe()
    }
}

/// Finds sessions in a `FakeRoster`, keeping every reference it was asked about.
pub struct FakeLookup {
    roster: FakeRoster,
    asked: Mutex<Vec<SessionRef>>,
}

impl FakeLookup {
    pub fn new(roster: FakeRoster) -> FakeLookup {
        FakeLookup { roster, asked: Mutex::default() }
    }

    pub fn asked(&self) -> Vec<SessionRef> {
        lock(&self.asked).clone()
    }
}

impl SessionLookup for FakeLookup {
    fn find(&self, r: &SessionRef) -> Option<RosterEntry> {
        lock(&self.asked).push(r.clone());
        self.roster.roster().find(r).cloned()
    }

    fn watch(&self) -> watch::Receiver<Arc<Roster>> {
        self.roster.watch()
    }
}

/// Admits every call but those to a tool it was told to refuse, keeping every call it was asked.
#[derive(Default)]
pub struct FakeAdmit {
    refusals: Mutex<BTreeMap<ToolId, Refusal>>,
    asked: Mutex<Vec<Call>>,
}

impl FakeAdmit {
    /// Every later call to `tool` is refused with `refusal`.
    pub fn refuse(&self, tool: ToolId, refusal: Refusal) {
        lock(&self.refusals).insert(tool, refusal);
    }

    pub fn asked(&self) -> Vec<Call> {
        lock(&self.asked).clone()
    }
}

impl Admit for FakeAdmit {
    fn admit(&self, call: &Call) -> Result<Admitted, Refusal> {
        lock(&self.asked).push(call.clone());
        match lock(&self.refusals).get(&call.tool) {
            Some(refusal) => Err(refusal.clone()),
            None => Ok(Admitted { call: call.clone() }),
        }
    }
}

/// Answers every gated call with one verdict, or never answers, keeping every call it was asked.
struct Verdicts {
    verdict: Option<Verdict>,
    asked: Mutex<Vec<GatedCall>>,
}

impl Verdicts {
    fn new(verdict: Option<Verdict>) -> Verdicts {
        Verdicts { verdict, asked: Mutex::default() }
    }

    fn answer(&self, call: GatedCall) -> BoxFuture<'_, Verdict> {
        lock(&self.asked).push(call);
        match self.verdict.clone() {
            Some(verdict) => ready(verdict).boxed(),
            None => pending().boxed(),
        }
    }

    fn asked(&self) -> Vec<GatedCall> {
        lock(&self.asked).clone()
    }
}

/// The gate as the runtime sees it.
pub struct FakeJudge {
    verdicts: Verdicts,
}

impl FakeJudge {
    pub fn answering(verdict: Verdict) -> FakeJudge {
        FakeJudge { verdicts: Verdicts::new(Some(verdict)) }
    }

    /// A gate that never answers, for the deadline its caller keeps.
    pub fn silent() -> FakeJudge {
        FakeJudge { verdicts: Verdicts::new(None) }
    }

    pub fn asked(&self) -> Vec<GatedCall> {
        self.verdicts.asked()
    }
}

impl Judge for FakeJudge {
    fn judge(&self, call: GatedCall) -> BoxFuture<'_, Verdict> {
        self.verdicts.answer(call)
    }
}

/// The scarf that answers the gate's judge event, as the gate sees it.
pub struct FakeChecker {
    verdicts: Verdicts,
}

impl FakeChecker {
    pub fn answering(verdict: Verdict) -> FakeChecker {
        FakeChecker { verdicts: Verdicts::new(Some(verdict)) }
    }

    /// A checker that never answers, for the deadline the gate keeps.
    pub fn silent() -> FakeChecker {
        FakeChecker { verdicts: Verdicts::new(None) }
    }

    pub fn asked(&self) -> Vec<GatedCall> {
        self.verdicts.asked()
    }
}

impl Checker for FakeChecker {
    fn check(&self, call: GatedCall) -> BoxFuture<'_, Verdict> {
        self.verdicts.answer(call)
    }
}

/// One call MCP made: who called, which tool, with what.
#[derive(Debug, Clone, PartialEq)]
pub struct McpCall {
    pub caller: SessionId,
    pub tool: ToolId,
    pub input: Value,
}

/// Lists the same tools to every caller and answers each tool as told, keeping who listed and
/// every call.
pub struct FakeMcpTools {
    tools: ToolListing,
    answers: Mutex<BTreeMap<ToolId, Answer>>,
    listed: Mutex<Vec<SessionId>>,
    called: Mutex<Vec<McpCall>>,
}

impl FakeMcpTools {
    pub fn new(tools: ToolListing) -> FakeMcpTools {
        FakeMcpTools { tools, answers: Mutex::default(), listed: Mutex::default(), called: Mutex::default() }
    }

    /// Every later call to `tool` answers `answer`.
    pub fn answer(&self, tool: ToolId, answer: Answer) {
        lock(&self.answers).insert(tool, answer);
    }

    pub fn listed(&self) -> Vec<SessionId> {
        lock(&self.listed).clone()
    }

    pub fn called(&self) -> Vec<McpCall> {
        lock(&self.called).clone()
    }
}

impl McpTools for FakeMcpTools {
    fn list(&self, caller: &SessionId) -> ToolListing {
        lock(&self.listed).push(caller.clone());
        self.tools.clone()
    }

    fn call(&self, caller: &SessionId, tool: &ToolId, input: Value) -> BoxFuture<'_, Answer> {
        lock(&self.called).push(McpCall { caller: caller.clone(), tool: tool.clone(), input });
        let listed = self.tools.tools.iter().any(|listed| &listed.id == tool);
        let answer = match (lock(&self.answers).get(tool).cloned(), listed) {
            (Some(answer), _) => answer,
            (None, true) => Answer::Refused(Refusal { kind: RefusalKind::Unreachable, why: format!("nothing answers {tool} yet") }),
            (None, false) => {
                let closest = self.tools.tools.iter().map(|listed| listed.id.to_string()).collect();
                Answer::Refused(Refusal { kind: RefusalKind::Unknown { closest }, why: format!("no tool is called {tool}") })
            }
        };
        ready(answer).boxed()
    }
}
