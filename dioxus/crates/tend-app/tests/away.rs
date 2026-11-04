//! A21: the banner a chat wears while its agent's machine is away, over a fake clock.
#![allow(clippy::unwrap_used, clippy::expect_used)]

mod common;

use std::rc::Rc;

use common::render_in;
use jiff::SignedDuration;
use jiff::tz::TimeZone;
use tend_app::catalog::away::{AwayBanner, AwayBannerProps, Banner, Tone, banner, until_unreachable};
use tend_app::catalog::conversation::composer::Call;
use tend_app::catalog::settings::machines::MachinePresses;
use tend_view::{At, Away, AwayHow, BoardPath, Data};
use tend_wire::next::{MachinePress, MemoryFloor};

fn at(text: &str) -> At {
    text.parse().unwrap()
}

fn down(since: &str) -> Away {
    Away { machine: "devbox".to_owned(), seen: Some(at("2026-01-05T10:40:00Z")), how: AwayHow::Down { since: at(since) } }
}

// traces: A21 keep "reconnecting for the first two minutes with no press, since Tend redials already"
#[test]
fn a_machine_down_under_two_minutes_reads_reconnecting_with_no_press() {
    let now = at("2026-01-05T10:42:00Z");

    let shown = banner(&down("2026-01-05T10:40:01Z"), now, &TimeZone::UTC);

    let want =
        Banner { tone: Tone::Warn, title: "Reconnecting to devbox".into(), body: "This chat may be behind. Your draft is kept.".into(), reconnect: false };
    assert_eq!(shown, want);
}

// traces: A21 keep "unreachable past them, saying when it was last heard, with Reconnect"
#[test]
fn a_machine_down_two_minutes_or_more_is_unreachable_says_when_it_was_last_heard_and_offers_reconnect() {
    let now = at("2026-01-05T10:42:00Z");

    let shown = banner(&down("2026-01-05T10:40:00Z"), now, &TimeZone::UTC);
    let never_heard = banner(&Away { seen: None, ..down("2026-01-05T10:00:00Z") }, now, &TimeZone::UTC);

    assert_eq!(shown.tone, Tone::Lost);
    assert_eq!(shown.title, "Devbox is unreachable");
    assert_eq!(shown.body, "Last heard 10:40. This chat stopped updating. Your draft is kept.");
    assert!(shown.reconnect);
    assert_eq!(never_heard.body, "This chat stopped updating. Your draft is kept.");
}

// traces: A21 keep "signed out, with Reconnect once the person has signed in; each says the draft is kept"
#[test]
fn a_signed_out_machine_asks_for_a_sign_in_then_reconnect() {
    let away = Away { machine: "devbox".to_owned(), seen: None, how: AwayHow::SignedOut };

    let shown = banner(&away, at("2026-01-05T10:42:00Z"), &TimeZone::UTC);

    assert_eq!(shown.title, "Devbox needs you to sign in");
    assert_eq!(shown.body, "Sign in to it in a terminal, then reconnect. This chat stopped updating. Your draft is kept.");
    assert!(shown.reconnect && shown.tone == Tone::Lost);
}

// traces: A21 keep "unreachable past them, saying when it was last heard, with Reconnect"
#[test]
fn a_banner_reading_reconnecting_is_drawn_again_when_its_two_minutes_pass() {
    let away = down("2026-01-05T10:40:00Z");

    let early = until_unreachable(&away, at("2026-01-05T10:41:30Z"));
    let past = until_unreachable(&away, at("2026-01-05T10:42:00Z"));
    let signed_out = until_unreachable(&Away { how: AwayHow::SignedOut, ..away.clone() }, at("2026-01-05T10:40:00Z"));

    assert_eq!(early, Some(std::time::Duration::from_secs(30)));
    assert_eq!((past, signed_out), (None, None));
}

struct Presses;

impl MachinePresses for Presses {
    fn set_floor<'a>(&'a self, _floor: &'a MemoryFloor) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }

    fn press<'a>(&'a self, _press: &'a MachinePress) -> Call<'a, ()> {
        Box::pin(async { Ok(()) })
    }
}

#[test]
fn reconnect_is_drawn_only_with_the_machine_presses_behind_it() {
    let world = tend_world::FakeWorld::new().world;
    let since = world.clock.wall().checked_sub(SignedDuration::from_mins(10)).unwrap();
    let away = Away { machine: "devbox".to_owned(), seen: None, how: AwayHow::Down { since } };
    let props = || AwayBannerProps { away: away.clone() };

    let bound = render_in(AwayBanner, props(), Data::fixture(), BoardPath::home(), |dom| {
        dom.provide_root_context::<Rc<dyn MachinePresses>>(Rc::new(Presses));
    });
    let unbound = render_in(AwayBanner, props(), Data::fixture(), BoardPath::home(), |_| {});

    assert_eq!(bound.with("data-away")[0].attr("data-away"), Some("lost"));
    assert_eq!(bound.tagged("button")[0].words(), "Reconnect");
    assert!(unbound.tagged("button").is_empty());
}
