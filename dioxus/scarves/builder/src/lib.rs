//! The Builder: an agent that writes a change in its own worktree, opens its PR and acts on its
//! self-review findings, which the Reviewer hands it by role (T3's `pr::brief::findings`). What a PR
//! owes after that (review findings, red CI, a conflict) is the Fixer's, which the Lander hands it.

use tend_sdk::wire::TemplateId;
use tend_sdk::{Control, Scarf, ScarfId, SettingDecl, SettingId, ToolId, Value};

/// TS's PR workers' own writes (`stations/prs/writes.ts:13` edit, attach; `lib/merge-rules.ts`
/// rules and their proofs; `squash`) are the Builder's here; the Reviewer and Scout write none.
const TOOLS: [ToolId; 45] = [
    ToolId::from_static("plan.rows"),
    ToolId::from_static("pr.view"),
    ToolId::from_static("pr.diff"),
    ToolId::from_static("pr.logs"),
    ToolId::from_static("pr.owes"),
    ToolId::from_static("pr.reply"),
    ToolId::from_static("pr.progress"),
    ToolId::from_static("pr.report_fix"),
    ToolId::from_static("pr.edit"),
    ToolId::from_static("pr.attach"),
    ToolId::from_static("pr.merge_rules"),
    ToolId::from_static("pr.rule_met"),
    ToolId::from_static("pr.set_gate"),
    ToolId::from_static("squash"),
    ToolId::from_static("database"),
    ToolId::from_static("releaseDatabase"),
    ToolId::from_static("tunnel"),
    ToolId::from_static("closeTunnel"),
    ToolId::from_static("push"),
    ToolId::from_static("messages.mail"),
    ToolId::from_static("messages.ask"),
    ToolId::from_static("messages.withdraw"),
    ToolId::from_static("board.page"),
    ToolId::from_static("board.reply"),
    ToolId::from_static("board.resolve"),
    ToolId::from_static("board.saveTemplate"),
    ToolId::from_static("board.saveComponent"),
    ToolId::from_static("board.library"),
    ToolId::from_static("board.place"),
    ToolId::from_static("board.joinTemplate"),
    ToolId::from_static("monitors.add"),
    ToolId::from_static("monitors.list"),
    ToolId::from_static("monitors.remove"),
    ToolId::from_static("peers.list"),
    ToolId::from_static("helpers.start"),
    ToolId::from_static("peers.transcript"),
    ToolId::from_static("board.read"),
    ToolId::from_static("files.give"),
    ToolId::from_static("files.reveal"),
    ToolId::from_static("workflows.run"),
    ToolId::from_static("reports.file"),
    ToolId::from_static("session.compact"),
    ToolId::from_static("proxied.search"),
    ToolId::from_static("proxied.describe"),
    ToolId::from_static("proxied.call"),
];

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("builder"),
        code_only: false,
        tools: TOOLS.to_vec(),
        rules: Vec::new(),
        skills: Vec::new(),
        settings: vec![SettingDecl {
            id: SettingId::from_static("builder.repository"),
            label: "The repository each Builder works in, in a worktree of its own".to_owned(),
            default: Value::Null,
            control: Control::Text,
        }],
        secrets: Vec::new(),
        template: TemplateId::from_static("agent"),
        helpers: vec![ScarfId::from_static("builder")],
    }
}
