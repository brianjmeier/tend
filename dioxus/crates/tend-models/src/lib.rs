//! Programs, models, credentials and ladders, per the routing ADR
//! (`docs/adr/2026-10-28-agent-routing-and-credentials.md`). A route is a program, a credential, a
//! model and an effort; a credential is `home`, `tag` or `own`, named per machine and never a
//! secret, and the provider belongs to the model. Spent marks are kept per (account, window).
//! `decide` is pure; `Models` holds Home's setup on this machine and what happened under it. Its
//! caller is D11: `resolve_spawn` at spawn, `decide` at each turn end, `forget` at its end.

mod ledger;
mod models;
mod retry;
mod routing;
pub mod sign_in;

pub use ledger::{Account, Ledger, Mark, RESET_GRACE, Reset, SHORT_HOLD, mark_of};
pub use models::{AddedAccount, Catalog, Catalogs, CredentialSetup, Crossing, Models, Pinned, Setup, TRY_EVERY};
pub use retry::{JITTER, RETRIES_PER_TURN, Retry, RetryRecord, retry_of};
pub use routing::{
    AT_ONCE, Decision, Fence, Kind, Ladder, LadderName, LadderRules, OnRefusal, REST, Releases, RoutingEvent, Standing, Walk, Why, decide, provider_of,
};
pub use tend_programs::{Credential, Route};
