//! The Scout: an agent that answers one read-only question about a PR (flaky or real, what its
//! approvals ask for next, whether a stray comment asks for work) and files its answer with
//! `pr.report_judgment`. It reads and files follow-up tickets, and writes nothing else. Its briefs
//! are its sender's (T3's `pr::brief::judge`).

use tend_sdk::wire::TemplateId;
use tend_sdk::{Scarf, ScarfId, ToolId};

const TOOLS: [ToolId; 20] = [
    ToolId::from_static("pr.find"),
    ToolId::from_static("pr.view"),
    ToolId::from_static("pr.diff"),
    ToolId::from_static("pr.logs"),
    ToolId::from_static("pr.owes"),
    ToolId::from_static("pr.gates"),
    ToolId::from_static("pr.report_judgment"),
    ToolId::from_static("tickets.file"),
    ToolId::from_static("messages.mail"),
    ToolId::from_static("messages.ask"),
    ToolId::from_static("messages.withdraw"),
    ToolId::from_static("board.page"),
    ToolId::from_static("board.reply"),
    ToolId::from_static("board.resolve"),
    ToolId::from_static("peers.list"),
    ToolId::from_static("helpers.start"),
    ToolId::from_static("peers.transcript"),
    ToolId::from_static("board.read"),
    ToolId::from_static("board.image"),
    ToolId::from_static("reports.file"),
];

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("scout"),
        code_only: false,
        tools: TOOLS.to_vec(),
        rules: Vec::new(),
        skills: Vec::new(),
        settings: Vec::new(),
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
        helpers: vec![ScarfId::from_static("scout")],
    }
}
