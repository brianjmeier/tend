//! When a credential is spent and when it frees: one mark per (account, window), each ending at the
//! reset its provider reported, else at the credential's declared daily reset for that window, else
//! when a probe or a sign-in says.

use std::time::Duration;

use jiff::civil::Time;
use tend_programs::{At, Credential, ModelRefusal, ProgramName, Route, WindowName};
use tend_wire::next::TimeZone;

/// A plain 429 holds this long; so does a spend just after its window's declared reset, which the
/// provider has not applied yet.
pub const SHORT_HOLD: Duration = Duration::from_mins(5);

/// A spend this soon after a declared reset is that reset not yet in effect.
pub const RESET_GRACE: Duration = Duration::from_mins(10);

/// What a limit counts against: a program on one of its credentials. `Own` is the program's own
/// sign-in, one per program.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct Account {
    pub program: ProgramName,
    pub credential: Credential,
}

impl Account {
    pub fn of(route: &Route) -> Account {
        Account { program: route.program.clone(), credential: route.credential.clone() }
    }
}

/// A credential's declared daily reset of one window, at a time on a clock.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reset {
    pub window: WindowName,
    pub at: Time,
    pub zone: TimeZone,
}

impl Reset {
    /// A reset as the person declares it: a window, a time of day `HH:MM` and an IANA zone.
    ///
    /// # Errors
    /// Which of the three does not read, in words.
    pub fn parse(window: &str, at: &str, zone: &str) -> Result<Reset, String> {
        let window = WindowName::parse(window).map_err(|_| format!("The window {window:?} must be letters, digits, hyphens or underscores."))?;
        let time = (at.len() == 5).then(|| at.parse::<Time>().ok()).flatten();
        let at = time.ok_or_else(|| format!("The reset time {at:?} must be HH:MM, 00:00 to 23:59."))?;
        let zone = TimeZone::get(zone).map_err(|_| format!("{zone:?} is not a time zone."))?;
        Ok(Reset { window, at, zone })
    }

    /// The reset as the person declared it: its window, `HH:MM` and its zone's name.
    pub fn words(&self) -> (String, String, String) {
        (self.window.as_str().to_owned(), self.at.strftime("%H:%M").to_string(), self.zone.iana_name().unwrap_or("UTC").to_owned())
    }
}

/// A spent window: `until` is when it frees, `None` when only a probe or a sign-in can tell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Mark {
    pub account: Account,
    pub window: WindowName,
    pub until: Option<At>,
}

/// Every mark, read at `at` on the injected clock.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ledger {
    pub at: At,
    pub marks: Vec<Mark>,
}

impl Ledger {
    /// Keeps `mark` in its (account, window) place; other windows' marks stay.
    pub fn mark(&mut self, mark: Mark) {
        self.marks.retain(|kept| (&kept.account, &kept.window) != (&mark.account, &mark.window));
        self.marks.push(mark);
    }

    /// When the account is free: the latest end over its marks, `at` when it has none, `None` when
    /// one of them waits on a probe or a sign-in.
    pub fn free_at(&self, account: &Account) -> Option<At> {
        self.marks.iter().filter(|mark| &mark.account == account).try_fold(self.at, |latest, mark| mark.until.map(|until| latest.max(until)))
    }

    pub fn is_free(&self, account: &Account) -> bool {
        self.free_at(account).is_some_and(|free| free <= self.at)
    }

    /// The next moment a mark ends: the one timer every held, released and running conversation
    /// waits on.
    pub fn next_end(&self) -> Option<At> {
        self.marks.iter().filter_map(|mark| mark.until).filter(|until| *until > self.at).min()
    }
}

fn plus(at: At, by: Duration) -> At {
    at.checked_add(by).unwrap_or(At::MAX)
}

fn window(name: &str) -> WindowName {
    WindowName::parse(name).unwrap_or_else(|_| unreachable!("a literal that passes the id grammar"))
}

/// The mark a refusal leaves on `account` at `now`, or none for a refusal that spends nothing
/// (overload, a server error, a refused request).
pub fn mark_of(account: &Account, refusal: &ModelRefusal, now: At, resets: &[Reset]) -> Option<Mark> {
    let (window, reported) = match refusal {
        ModelRefusal::Spent { window, resets: Some(at), .. } => (window.clone(), Some(*at)),
        ModelRefusal::Spent { window, resets: None, .. } => (window.clone(), declared_end(window, now, resets)),
        ModelRefusal::RateLimited { resets } => (self::window("rate_limited"), Some(resets.unwrap_or(plus(now, SHORT_HOLD)))),
        ModelRefusal::SignedOut => (self::window("signed_out"), None),
        ModelRefusal::SpendLimit => (self::window("spend_limit"), None),
        ModelRefusal::Overloaded | ModelRefusal::ServerError | ModelRefusal::ContentRefused => return None,
    };
    let until = reported.map(|end| if end <= now { plus(now, SHORT_HOLD) } else { end });
    Some(Mark { account: account.clone(), window, until })
}

/// The declared reset after `now` for `window`, or a short hold when the last one was moments ago;
/// `None` when the credential declares none for it.
fn declared_end(window: &WindowName, now: At, resets: &[Reset]) -> Option<At> {
    let rule = resets.iter().find(|rule| &rule.window == window)?;
    let today = now.to_zoned(rule.zone.clone()).date();
    let reset_on = |date: jiff::civil::Date| date.to_datetime(rule.at).to_zoned(rule.zone.clone()).ok().map(|zoned| zoned.timestamp());
    let last = reset_on(today).filter(|reset| *reset <= now).or_else(|| reset_on(today.yesterday().ok()?))?;
    if now.checked_sub(RESET_GRACE).is_ok_and(|grace| last > grace) {
        return Some(plus(now, SHORT_HOLD));
    }
    reset_on(last.to_zoned(rule.zone.clone()).date().tomorrow().ok()?)
}
