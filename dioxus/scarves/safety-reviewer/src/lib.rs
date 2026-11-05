//! The Safety reviewer: an agent that judges one session's calls the rules leave open and answers
//! only through the verdict tools. The gate starts it with `tool_verdicts::reviewer_brief`, which
//! lives beside those tools because the gate's scarf cannot depend on this one.

use tend_sdk::wire::TemplateId;
use tend_sdk::{Scarf, ScarfId, ToolId};

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("safety-reviewer"),
        code_only: false,
        tools: vec![
            ToolId::from_static("safety.verdict"),
            ToolId::from_static("safety.askBrianSaid"),
            ToolId::from_static("safety.brianSaid"),
            ToolId::from_static("messages.mail"),
            ToolId::from_static("messages.ask"),
            ToolId::from_static("messages.withdraw"),
            ToolId::from_static("board.page"),
            ToolId::from_static("board.reply"),
            ToolId::from_static("board.resolve"),
        ],
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
        helpers: Vec::new(),
    }
}
