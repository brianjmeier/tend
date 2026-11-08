//! Home's foot: one line of health along the window's foot, and the whole band is the press into
//! Settings. Bold names the thing; the word turns amber or red when it is wrong and the rest stays.

use std::rc::Rc;
use std::time::Duration;

use dioxus::prelude::*;
use jiff::tz::TimeZone;
use tend_view::{At, BoardPath, Dot, Subject};
use tend_wire::next::{HealthFoot, LinkState, RungUse, WorkingDay};

use super::conversation::composer::{Call, ComposerPorts};
use super::garden_card::Glyph;
use crate::face::dot_name;
use crate::kit::tip::{Shows, Tip};
use crate::palette::{Command, keys_of};

/// How often the foot reads again. shortcut: read on a timer, until health reaches the app as a stream.
const FOOT_EVERY: Duration = Duration::from_secs(15);
const GEAR: &str = "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z";

/// The daemon's read behind the foot (`health.foot`).
pub trait FootReads {
    fn foot(&self) -> Call<'_, HealthFoot>;
}

/// One thing the foot names, what it says of it, and how worried to be.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FootPart {
    pub name: String,
    pub words: String,
    pub tone: Dot,
}

fn part(name: impl Into<String>, words: impl Into<String>, tone: Dot) -> FootPart {
    FootPart { name: name.into(), words: words.into(), tone }
}

fn capitalized(word: &str) -> String {
    let mut chars = word.chars();
    chars.next().map_or_else(String::new, |first| first.to_uppercase().chain(chars).collect())
}

fn link_part(machine: &str, link: &LinkState) -> FootPart {
    let (words, tone) = match link {
        LinkState::Connected => ("connected", Dot::None),
        LinkState::Slow => ("slow", Dot::You),
        LinkState::DevboxBusy => ("busy", Dot::You),
        LinkState::Updating => ("updating", Dot::You),
        LinkState::SignedOut => ("signed out", Dot::Stall),
        LinkState::Down { .. } => ("unreachable", Dot::Stall),
    };
    part(capitalized(machine), words, tone)
}

fn ago(then: At, now: At) -> String {
    let minutes = now.duration_since(then).as_secs() / 60;
    match minutes {
        ..=0 => "seen just now".to_owned(),
        1..60 => format!("seen {minutes}m ago"),
        _ => format!("seen {}h ago", minutes / 60),
    }
}

/// The line: the first two rungs, each linked machine, the phones and the person's hours.
pub fn parts_of(foot: &HealthFoot, now: At, zone: &TimeZone) -> Vec<FootPart> {
    let mut parts = Vec::new();
    let main_spent = matches!(foot.main, Some(RungUse::Spent { .. }));
    if let Some(main) = &foot.main {
        parts.push(match main {
            RungUse::Ready => part("Main", "ready", Dot::None),
            RungUse::Spent { .. } if foot.fallback == Some(RungUse::Ready) => part("Main", "spent · on Fallback", Dot::You),
            RungUse::Spent { until: Some(until) } => part("Main", format!("spent · resets {}", until.to_zoned(zone.clone()).strftime("%H:%M")), Dot::You),
            RungUse::Spent { until: None } => part("Main", "unavailable", Dot::Stall),
        });
    }
    if let Some(fallback) = &foot.fallback {
        parts.push(match fallback {
            RungUse::Ready if main_spent => part("Fallback", "running", Dot::None),
            RungUse::Ready => part("Fallback", "ready", Dot::None),
            RungUse::Spent { .. } => part("Fallback", "spent", Dot::You),
        });
    }
    parts.extend(foot.links.iter().map(|link| link_part(&link.machine, &link.link)));
    let seen = foot.phones.iter().filter_map(|phone| phone.last_seen_at.as_deref()?.parse::<At>().ok()).max();
    match (foot.phones.len(), foot.phones.iter().any(|phone| phone.connected), seen) {
        (0, ..) => {}
        (_, true, _) => parts.push(part("Phone", "paired · connected", Dot::None)),
        (_, false, Some(seen)) => parts.push(part("Phone", format!("paired · {}", ago(seen, now)), Dot::None)),
        (_, false, None) => parts.push(part("Phone", "paired", Dot::None)),
    }
    if let Some(WorkingDay { start, end }) = foot.hours {
        parts.push(part("Your hours", format!("{start:02}:00–{end:02}:00"), Dot::None));
    }
    parts
}

#[component]
pub fn Foot(parts: Vec<FootPart>) -> Element {
    let path = try_use_context::<Signal<BoardPath>>();
    rsx! {
        Tip { words: "Open Settings", keys: keys_of(Command::Settings), shows: Shows::Always,
            press: move |tipped: Vec<Attribute>| rsx! {
                button { r#type: "button", "data-own": "foot", aria_label: parts.is_empty().then_some("Open Settings"),
                    onclick: move |_| {
                        if let Some(mut path) = path {
                            path.write().open(Subject::Settings);
                        }
                    },
                    ..tipped,
                    Glyph { d: GEAR }
                    for FootPart { name, words, tone } in parts.clone() {
                        span { key: "{name}",
                            b { "{name}" }
                            " "
                            span { "data-tone": dot_name(tone), "{words}" }
                        }
                    }
                }
            },
        }
    }
}

/// The foot as the daemon reads it; before the first read it holds its gear alone.
#[component]
pub fn ShowFoot() -> Element {
    let (reads, ports) = (try_use_context::<Rc<dyn FootReads>>(), try_use_context::<ComposerPorts>());
    let zone = try_use_context::<TimeZone>().unwrap_or(TimeZone::UTC);
    let mut parts = use_signal(Vec::<FootPart>::new);
    use_future(move || {
        let (reads, ports, zone) = (reads.clone(), ports.clone(), zone.clone());
        async move {
            let (Some(reads), Some(ports)) = (reads, ports) else { return };
            loop {
                let read = match reads.foot().await {
                    Ok(foot) => parts_of(&foot, ports.clock.wall(), &zone),
                    Err(why) => vec![part("Health", why, Dot::Stall)],
                };
                if *parts.peek() != read {
                    parts.set(read);
                }
                ports.timers.sleep_until(ports.clock.now() + FOOT_EVERY).await;
            }
        }
    });
    rsx! { Foot { parts: parts() } }
}
