//! The Spec writer: an agent that writes one ticket's spec with the ticket tools, and nothing else.

use tend_sdk::wire::TemplateId;
use tend_sdk::{Brief, Scarf, ScarfId, ToolId};

/// The ticket tools the Spec writer picks.
pub const TOOLS: [&str; 3] = ["tickets.rows", "tickets.led", "tickets.file"];

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("spec-writer"),
        code_only: false,
        tools: TOOLS.into_iter().map(|tool| ToolId::parse(tool).unwrap_or_else(|error| unreachable!("{error}"))).collect(),
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
    }
}

/// What a Spec writer started on `ticket` reads: that ticket, and only the ticket tools.
pub fn brief(ticket: &str) -> Brief {
    Brief::new(format!(
        "Write the spec for ticket {ticket}. Read it and its neighbours with `tickets.rows`; file any follow-up it needs with `tickets.file`. When the spec is written, you are done."
    ))
}
