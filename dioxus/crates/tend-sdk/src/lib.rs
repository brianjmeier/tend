//! Everything a tool or a scarf can see: tools and toolsets, rules and their events and outcomes,
//! scarves, the context `Cx` a tool or rule runs in, and the daemon's shared session types and
//! ports. A tool or scarf crate depends on this crate alone; the wire's shapes and the world's
//! ports reach it through here (`tend_sdk::wire`, `tend_sdk::world`). `testing` holds the fake
//! garden every tool and scarf is tested in, the fakes of each shared port, and the HTTP recorder.

mod cx;
mod ids;
mod ports;
mod scarf;
pub mod testing;
mod tool;

pub use cx::{Caller, Cx, Host, Open, SettingValue, Store, StoreFault};
pub use futures::future::BoxFuture;
pub use ids::{MonitorId, RuleId, ToolId, ToolsetId};
pub use ports::{
    Admit, Admitted, Allowed, Call, CallHash, Checker, GardensCall, Gated, GatedCall, Held, Judge, Judgment, LibraryCall, Listed, MadeBy, McpTools, MemoryCall,
    OwnerState, Quoted, Repeat, Roster, RosterEntry, Said, ScarfBook, SessionCall, SessionLookup, SessionRef, Settle, Told, ToolListing, TranscriptPage,
    VERDICT_TOOL, Verb, Verbs, Verdict, Words, callsign_key, sessions_named,
};
pub use scarf::{Brief, Event, EventKind, MonitorSpec, Outcome, Report, Rule, Scarf, Then, When, Work};
pub use serde_json::Value;
pub use tend_wire::next as wire;
pub use tend_wire::next::{
    Answer, Answered, Ask, AskId, Asker, At, CallKind, CheckId, ComponentId, Condition, Control, Done, GardenId, Hand, PageBody, PageId, Refusal, RefusalKind,
    RegionId, RoleName, ScarfId, SessionId, SettingId, Skill, SkillName, TemplateId, TendyId, ThreadId, View, Waits, WorkState,
};
pub use tend_world as world;
pub use tend_world::{Checkout, MachineId, Push, World};
pub use tool::{Schema, SecretDecl, SettingDecl, TOOL_DEADLINE, Tool, Toolset, run_tool};
