//! The Builder: an agent that fixes what a PR owes in its own worktree and files where the fix
//! stands. Its fixing skill says how a fix round goes whoever sends the work; the work's own brief
//! is its sender's (T3's `pr::brief::fix`, which the Lander sends).

use tend_sdk::wire::{Skill, SkillName, TemplateId};
use tend_sdk::{Control, Scarf, ScarfId, SettingDecl, SettingId, ToolId, Value};

/// TS's PR workers' own writes (`stations/prs/writes.ts:13` edit, attach; `lib/merge-rules.ts`
/// rules and their proofs; `squash`) are the Builder's here; the Reviewer and Scout write none.
const TOOLS: [ToolId; 43] = [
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

const FIXING: &str = "---
name: fixing
description: How a fix round on a PR goes.
---
Start with `git status`. Treat every finding as a hypothesis: check it against the code before you change anything, then test and typecheck the scope you touched.

Rebase or force-push only for a conflict, a stack promotion, a restack the Lander mails you or a rebase GitHub refused, never because the branch is behind its base. A round with nothing to change files `nothing` and leaves the head exactly as it is.

On a PR with the adr label, every push waits for the person, a rebase-only pass included: commit locally, file `ready`, and push only after they say `Push it.`

A conflicting draft that owes only its conflict gets a rebase-only pass: rebase, resolve, run what the rebase touched, push. It stays a draft, and its review threads and CI wait.";

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("builder"),
        code_only: false,
        tools: TOOLS.to_vec(),
        rules: Vec::new(),
        skills: vec![Skill { name: SkillName::from_static("fixing"), body: FIXING.to_owned() }],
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
