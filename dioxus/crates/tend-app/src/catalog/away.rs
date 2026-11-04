//! The banner a chat wears while its agent's machine is away, as TS's machine-away banner meant it:
//! reconnecting for the first two minutes, with no press, since Tend is already redialling; past
//! them unreachable, with Reconnect; signed out, with Reconnect once the person has signed in. The
//! words say what stays: the chat as it last read, and the draft (`03-conversation`, "a lost line").

use std::rc::Rc;
use std::sync::Arc;
use std::time::Duration;

use tend_world::{Clock, Timers};

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use tend_view::{At, Away, AwayHow};
use tend_wire::next::{MachinePress, MachineVerb};

use super::code_tendy::RESTART;
use super::conversation::composer::WARN;
use super::garden_card::Glyph;
use super::press::{Pressing, run};
use super::settings::home::capitalized;
use super::settings::machines::MachinePresses;

/// How long a machine is down before its chat reads unreachable rather than reconnecting.
pub const UNREACHABLE_AFTER: Duration = Duration::from_secs(120);

const LOCK: &str = "M5 11h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2zM7 11V7a5 5 0 0 1 10 0v4";

/// How loud a banner is: a warning while Tend still redials, lost once the person may act.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Tone {
    Warn,
    Lost,
}

/// The banner's words, and whether it offers Reconnect.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Banner {
    pub tone: Tone,
    pub title: String,
    pub body: String,
    pub reconnect: bool,
}

/// The banner `away` wears at `now`, its last-heard time on `zone`'s clock.
pub fn banner(away: &Away, now: At, zone: &TimeZone) -> Banner {
    const KEPT: &str = "This chat stopped updating. Your draft is kept.";
    let machine = &away.machine;
    match away.how {
        AwayHow::SignedOut => Banner {
            tone: Tone::Lost,
            title: format!("{} needs you to sign in", capitalized(machine)),
            body: format!("Sign in to it in a terminal, then reconnect. {KEPT}"),
            reconnect: true,
        },
        AwayHow::Down { .. } if until_unreachable(away, now).is_some() => Banner {
            tone: Tone::Warn,
            title: format!("Reconnecting to {machine}"),
            body: "This chat may be behind. Your draft is kept.".to_owned(),
            reconnect: false,
        },
        AwayHow::Down { .. } => {
            let heard = away.seen.map(|seen| format!("Last heard {}. ", seen.to_zoned(zone.clone()).strftime("%H:%M")));
            Banner {
                tone: Tone::Lost,
                title: format!("{} is unreachable", capitalized(machine)),
                body: format!("{}{KEPT}", heard.unwrap_or_default()),
                reconnect: true,
            }
        }
    }
}

/// How long until `away` has been down `UNREACHABLE_AFTER`, at `now`; none once it has, or for a
/// machine signed out.
pub fn until_unreachable(away: &Away, now: At) -> Option<Duration> {
    let AwayHow::Down { since } = away.how else { return None };
    UNREACHABLE_AFTER.checked_sub(Duration::try_from(now.duration_since(since)).unwrap_or_default()).filter(|left| !left.is_zero())
}

/// `away`'s banner, read against the clock the root gives and drawn again as the machine's two
/// minutes pass; Reconnect is drawn only where the root gives the machine presses that run it.
#[component]
pub fn AwayBanner(away: Away) -> Element {
    let clock = use_context::<Arc<dyn Clock>>();
    let timers = use_context::<Arc<dyn Timers>>();
    let mut crossed = use_signal(|| 0_u32);
    use_future({
        let (away, clock) = (away.clone(), clock.clone());
        move || {
            let (away, clock, timers) = (away.clone(), clock.clone(), timers.clone());
            async move {
                if let Some(left) = until_unreachable(&away, clock.wall()) {
                    timers.sleep_until(clock.now() + left).await;
                    crossed += 1;
                }
            }
        }
    });
    let _: u32 = crossed();
    let now = clock.wall();
    let zone = try_use_context::<TimeZone>().unwrap_or(TimeZone::UTC);
    let presses = try_use_context::<Rc<dyn MachinePresses>>();
    let mut pressing = use_signal(Pressing::default);
    let Banner { tone, title, body, reconnect } = banner(&away, now, &zone);
    let tone = match tone {
        Tone::Warn => "warn",
        Tone::Lost => "lost",
    };
    let busy = *pressing.read() == Pressing::Busy;
    let mark = match away.how {
        AwayHow::SignedOut => LOCK,
        AwayHow::Down { .. } => WARN,
    };
    rsx! {
        div { role: "status", "data-away": tone,
            Glyph { d: mark }
            div {
                b { "{title}" }
                p { "{body}" }
                if let Pressing::Refused(why) = &*pressing.read() {
                    p { role: "alert", "data-refused": "", "{why}" }
                }
            }
            if let Some(presses) = presses.filter(|_| reconnect) {
                button {
                    r#type: "button",
                    "data-btn": "quiet",
                    disabled: busy,
                    aria_busy: busy,
                    onclick: move |_| {
                        let (presses, press) = (presses.clone(), MachinePress { machine: away.machine.clone(), verb: MachineVerb::Reconnect });
                        spawn(async move { run(presses.press(&press), &mut |now| pressing.set(now)).await });
                    },
                    Glyph { d: RESTART }
                    "Reconnect"
                }
            }
        }
    }
}
