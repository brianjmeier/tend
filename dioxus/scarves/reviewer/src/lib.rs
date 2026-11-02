//! The Reviewer: an agent that reads a PR and lands it or holds it with its reason. A hold's
//! findings go to the PR's Builder by role (`pr.report_review`'s `holds`). Its briefs are its
//! sender's (T3's `pr::brief::review`, which the Lander sends once as a PR opens).

use tend_sdk::wire::TemplateId;
use tend_sdk::{Scarf, ScarfId, ToolId};

const TOOLS: [ToolId; 12] = [
    ToolId::from_static("pr.view"),
    ToolId::from_static("pr.diff"),
    ToolId::from_static("pr.logs"),
    ToolId::from_static("pr.owes"),
    ToolId::from_static("pr.gates"),
    ToolId::from_static("pr.report_review"),
    ToolId::from_static("messages.mail"),
    ToolId::from_static("messages.ask"),
    ToolId::from_static("messages.withdraw"),
    ToolId::from_static("board.page"),
    ToolId::from_static("board.reply"),
    ToolId::from_static("board.resolve"),
];

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("reviewer"),
        code_only: false,
        tools: TOOLS.to_vec(),
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
    }
}
