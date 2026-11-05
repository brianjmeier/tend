//! The Spec writer: an agent that writes one ticket's spec with the ticket tools, and nothing else.
//! Its briefs are its senders' (S2's step brief names the ticket).

use tend_sdk::wire::TemplateId;
use tend_sdk::{Scarf, ScarfId, ToolId};

const TOOLS: [ToolId; 6] = [
    ToolId::from_static("tickets.rows"),
    ToolId::from_static("tickets.file"),
    ToolId::from_static("plan.rows"),
    ToolId::from_static("messages.mail"),
    ToolId::from_static("messages.ask"),
    ToolId::from_static("messages.withdraw"),
];

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("spec-writer"),
        code_only: false,
        tools: TOOLS.to_vec(),
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
        helpers: vec![ScarfId::from_static("spec-writer")],
    }
}
