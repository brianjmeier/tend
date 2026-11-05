//! Where a session's model choice landed, and why. One record every surface renders with the one
//! wording below, never re-derived per surface (KI-12).

use std::fmt;

use jiff::tz::TimeZone;
use serde::{Deserialize, Serialize};

use super::{At, ModelId, ProgramName};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Landing {
    pub requested: ModelChoice,
    pub landed: ModelChoice,
    pub reason: LandingReason,
    pub until: Until,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ModelChoice {
    pub program: ProgramName,
    pub model: ModelId,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LandingReason {
    AsAsked,
    /// The credential's budget is spent until its declared reset.
    BudgetSpent,
    RateLimited,
    SignedOut,
    /// The model refused the content; the refusal fallback took it.
    ContentRefused,
    Unavailable,
}

/// When the requested choice is free again.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Until {
    /// A known moment, shown on the person's clock.
    At(At),
    /// No known moment: Tend keeps checking until it answers.
    Checking,
    /// Free again once the person signs in.
    SignIn,
}

impl Until {
    /// The words for when it is free again, with an at-time on the person's clock: the time alone
    /// on the same day as `now`, the day and time otherwise.
    pub fn words(&self, now: At, zone: &TimeZone) -> String {
        match self {
            Until::SignIn => "until you sign in".to_owned(),
            Until::Checking => "checking until it answers".to_owned(),
            Until::At(at) => {
                let then = at.to_zoned(zone.clone());
                let clock = then.strftime("%H:%M");
                if then.date() == now.to_zoned(zone.clone()).date() {
                    format!("free again at {clock}")
                } else {
                    format!("free again {} at {clock}", then.strftime("%b %-d"))
                }
            }
        }
    }
}

impl Landing {
    /// The one sentence every surface shows for this landing.
    pub fn words(&self, now: At, zone: &TimeZone) -> String {
        if self.reason == LandingReason::AsAsked {
            return format!("on {}", self.landed);
        }
        let why = match self.reason {
            LandingReason::AsAsked | LandingReason::Unavailable => "is not available",
            LandingReason::BudgetSpent => "has spent its usage limit",
            LandingReason::RateLimited => "is rate limited",
            LandingReason::SignedOut => "is signed out",
            LandingReason::ContentRefused => "refused the request",
        };
        format!("on {} because {} {why}, {}", self.landed, self.requested, self.until.words(now, zone))
    }
}

/// A usage limit that stopped a conversation's turn and what Tend did next, as the conversation's
/// note carries it in its `detail` under `UsageLimitNote::DETAIL`, for every surface to word on
/// the person's clock.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct UsageLimitNote {
    /// The account the limit counts against, by its name on this machine.
    pub account: String,
    /// The limit, in words: "five-hour usage limit".
    pub limit: String,
    /// The provider's own first clause, when it said one.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
    pub then: LimitThen,
}

/// What Tend did about a usage limit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum LimitThen {
    /// The conversation moved to the route named so.
    Moved { to: String },
    /// The conversation waits until a rung frees.
    Held { until: Until },
}

impl UsageLimitNote {
    /// The key of a note's `detail` that carries one.
    pub const DETAIL: &str = "usageLimit";

    /// The one sentence every surface shows for this limit, with an at-time on the person's clock.
    pub fn words(&self, now: At, zone: &TimeZone) -> String {
        let reason = self.reason.as_ref().map(|reason| format!(" ({reason})")).unwrap_or_default();
        let then = match &self.then {
            LimitThen::Moved { to } => format!("moved to {to}"),
            LimitThen::Held { until } => format!("held, {}", until.words(now, zone)),
        };
        format!("{} hit its {}{reason}; {then}.", self.account, self.limit)
    }
}

impl fmt::Display for ModelChoice {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} {}", self.program, self.model)
    }
}
