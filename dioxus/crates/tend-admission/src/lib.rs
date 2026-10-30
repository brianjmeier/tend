//! Who may call what. A call is admitted, and a `tools/list` answered, from the scarf its session
//! wears now, read from the roster on that call and never from the call's own copy (KI-4). What a
//! call may touch is read from owner state alone, one function per kind of reach: the sessions in
//! the caller's tree, and what the caller holds (KI-5). Fills C5's `Admit`; the runtime asks it
//! before the gate.

use std::sync::Arc;

use tend_sdk::{
    Admit, Admitted, Call, Caller, Hand, Held, Listed, OwnerState, Refusal, RefusalKind, Roster, RosterEntry, Scarf, ScarfBook, SessionId, SessionRef,
    ToolListing,
};
use tokio::sync::watch;

fn refusal(kind: RefusalKind, why: String) -> Refusal {
    Refusal { kind, why }
}

/// The scarf `caller` wears now, as the roster has it.
fn worn<'b>(caller: &SessionId, roster: &Roster, scarves: &'b dyn ScarfBook) -> Result<(&'b Scarf, Caller), Refusal> {
    let entry = roster.find(&SessionRef::from(caller)).ok_or_else(|| refusal(RefusalKind::Gone, format!("{caller} is no longer a session")))?;
    let scarf = scarves.scarf(&entry.scarf).ok_or_else(|| refusal(RefusalKind::Invalid, format!("{caller} wears {}, which no scarf is", entry.scarf)))?;
    Ok((scarf, Caller { who: Hand::Session(caller.clone()), scarf: entry.scarf.clone(), garden: entry.garden.clone() }))
}

/// Admits `call` when the scarf its caller wears now picks its tool. A session's scarf and garden
/// come from the roster; another machine's hand wears none here; any other hand is one the
/// runtime made for a rule, under the scarf it gave it.
///
/// # Errors
/// `Gone` for a session the roster no longer holds, `Invalid` for a scarf no book holds, `Denied`
/// for another machine's hand or a tool the scarf does not pick.
pub fn admit(call: &Call, roster: &Roster, scarves: &dyn ScarfBook) -> Result<Admitted, Refusal> {
    let (scarf, caller) = match &call.caller.who {
        Hand::Session(session) => worn(session, roster, scarves)?,
        Hand::Machine(machine) => return Err(refusal(RefusalKind::Denied, format!("{machine} wears no scarf here"))),
        Hand::Person | Hand::Tendy(_) | Hand::Tend => {
            let scarf = scarves.scarf(&call.caller.scarf).ok_or_else(|| refusal(RefusalKind::Invalid, format!("no scarf is called {}", call.caller.scarf)))?;
            (scarf, call.caller.clone())
        }
    };
    match scarf.tools.contains(&call.tool) {
        true => Ok(Admitted { caller }),
        false => Err(refusal(RefusalKind::Denied, format!("{} does not pick {}", scarf.id, call.tool))),
    }
}

/// What `tools/list` shows `caller`: every tool the scarf it wears now picks, with the input the
/// book gives it. A session the roster no longer holds, or whose scarf no book holds, lists
/// nothing.
pub fn listing(caller: &SessionId, roster: &Roster, scarves: &dyn ScarfBook) -> ToolListing {
    let picks = worn(caller, roster, scarves).map(|(scarf, _)| scarf.tools.as_slice()).unwrap_or_default();
    ToolListing { tools: picks.iter().filter_map(|tool| Some(Listed { id: tool.clone(), input: scarves.input(tool)? })).collect() }
}

/// The session `target` names, when it is `caller` or below it in the tree, whatever each wears.
///
/// # Errors
/// `Unknown` for a session the roster does not hold, `Denied` for one outside the caller's tree.
pub fn reach_session<'r>(caller: &SessionId, target: &SessionRef, roster: &'r Roster) -> Result<&'r RosterEntry, Refusal> {
    let found =
        roster.find(target).ok_or_else(|| refusal(RefusalKind::Unknown { closest: Vec::new() }, format!("no session is called {}", target.as_str())))?;
    match &found.id == caller || roster.tree(caller).iter().any(|below| below.id == found.id) {
        true => Ok(found),
        false => Err(refusal(RefusalKind::Denied, format!("{} is not in {caller}'s tree", target.as_str()))),
    }
}

/// # Errors
/// `Denied` when owner state does not have `caller` holding `held`.
pub fn reach_held(caller: &SessionId, held: &Held, owners: &OwnerState) -> Result<(), Refusal> {
    match owners.holds(caller, held) {
        true => Ok(()),
        false => Err(refusal(RefusalKind::Denied, format!("{caller} does not hold {held:?}"))),
    }
}

/// Admission as the runtime's `Admit` port: each call reads the roster as it stands.
pub struct Admission {
    roster: watch::Receiver<Arc<Roster>>,
    scarves: Arc<dyn ScarfBook>,
}

impl Admission {
    pub fn new(roster: watch::Receiver<Arc<Roster>>, scarves: Arc<dyn ScarfBook>) -> Admission {
        Admission { roster, scarves }
    }
}

impl Admit for Admission {
    fn admit(&self, call: &Call) -> Result<Admitted, Refusal> {
        let roster = self.roster.borrow().clone();
        admit(call, &roster, self.scarves.as_ref())
    }
}
