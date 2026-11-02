//! Every linked machine's failing code Tendies reach Home's keeper: Home reads each machine's
//! `tendies.list` and hands each new outage to the `keeper` role of Home, once per outage, as D24
//! hands this machine's own. A machine another one starts binds no keeper of its own, so the
//! keeper of all of Tend is the one on the person's own machine.

use std::collections::BTreeSet;
use std::time::Duration;

use tend_link::Links;
use tend_runtime::Runtime;
use tend_sdk::{Answer, At, Caller, Hand};
use tend_wire::r#gen::types::NoInput;
use tend_wire::next::{GardenId, TendiesList, TendyId, TendyState};
use tend_world::{MachineId, World};

use crate::lookup::forward;

/// How often Home reads the linked machines' Tendies.
/// shortcut: a read every minute, until a far machine's board frame carries its Tendies' health.
const EVERY: Duration = Duration::from_secs(60);

/// Hands every linked machine's new Tendy outage to Home's keeper, for as long as the daemon runs.
pub(crate) async fn follow(links: Links, runtime: Runtime, home: GardenId, w: World) {
    let mut told: BTreeSet<(MachineId, TendyId, At)> = BTreeSet::new();
    loop {
        let now = links.borrow().clone();
        for (machine, link) in &now {
            let listed = match forward::<TendiesList>(link, &Hand::Tend, &format!("{machine}"), NoInput {}).await {
                Ok(listed) => listed,
                Err(refusal) => {
                    tracing::debug!(%machine, why = refusal.why, "a linked machine's Tendies could not be read");
                    continue;
                }
            };
            for tendy in listed {
                let TendyState::Outage { cause, since, .. } = tendy.state else { continue };
                let key = (machine.clone(), tendy.id.clone(), since);
                if told.contains(&key) {
                    continue;
                }
                let work = tend_tendies::outage_work(&tendy.id, &tendy.scarf, machine, cause);
                let handed = match runtime.wear(&Caller { who: Hand::Tend, scarf: tendy.scarf.clone(), garden: home.clone() }) {
                    Ok(cx) => cx.hand_off(home.clone(), tend_tendies::KEEPER, work).await,
                    Err(refusal) => Answer::Refused(refusal),
                };
                match handed {
                    Answer::Refused(refusal) => {
                        tracing::warn!(%machine, tendy = %tendy.id, why = refusal.why, "the keeper was not told of a linked machine's outage")
                    }
                    _ => {
                        told.insert(key);
                    }
                }
            }
        }
        w.timers.sleep_until(w.clock.now() + EVERY).await;
    }
}
