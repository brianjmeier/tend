//! The Builder: an agent that writes a change in its own worktree, opens its PR and acts on its
//! self-review findings, which the Reviewer hands it by role (T3's `pr::brief::findings`). What a PR
//! owes after that (review findings, red CI, a conflict) is the Fixer's, which the Lander hands it.

use tend_sdk::wire::{Skill, SkillName, TemplateId};
use tend_sdk::{Control, Scarf, ScarfId, SettingDecl, SettingId, ToolId, Value};

/// TS's PR workers' own writes (`stations/prs/writes.ts:13` edit, attach; `lib/merge-rules.ts`
/// rules and their proofs; `squash`) are the Builder's here; the Reviewer and Scout write none.
const TOOLS: [ToolId; 56] = [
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
    ToolId::from_static("board.image"),
    ToolId::from_static("files.give"),
    ToolId::from_static("files.reveal"),
    ToolId::from_static("workflows.run"),
    ToolId::from_static("reports.file"),
    ToolId::from_static("session.compact"),
    ToolId::from_static("proxied.search"),
    ToolId::from_static("proxied.describe"),
    ToolId::from_static("proxied.call"),
    ToolId::from_static("ogidoc.start"),
    ToolId::from_static("ogidoc.stop"),
    ToolId::from_static("ogidoc.sync"),
    ToolId::from_static("ogidoc.reply"),
    ToolId::from_static("ogidoc.hand"),
    ToolId::from_static("ogidoc.undo"),
    ToolId::from_static("ogidoc.finish"),
    ToolId::from_static("ogidoc.choose"),
    ToolId::from_static("ogidoc.settle"),
    ToolId::from_static("ogidoc.comment"),
];

/// How a Builder runs Ogidoc on its own board, from T19's tools.
const OGIDOC: &str = "---
name: ogidoc
description: Run Ogidoc on your own board: the person and you take turns on one pseudocode plan, drawn as a page on your card region. Use when the person asks to plan something in Ogidoc, or to start, stop or check an Ogidoc session.
---

Ogidoc keeps a plan, `<name>.plan`, in your checkout, and the person and you take turns on it. Its
page is drawn on your board's card region for you; you never draw it yourself.

Start: `ogidoc.start` runs Ogidoc in your checkout. Give `name` for a new plan (or leave it out to
open the plan that is there, else your checkout's folder name) and `plan` for a first plan in
Ogidoc's pseudocode. A second start while one runs is refused; a start on a stopped session starts
the same plan again. A follower keeps your page, your ask and your comment threads up to date: you
never call `ogidoc.sync` yourself.

Your turn: when the person hands Ogidoc a turn, its prompt comes to you as one message. Take the
turn yourself in your checkout, then answer once with `ogidoc.reply`; Ogidoc checks it, commits the
turn and redraws your page. One reply per prompt: end your turn after it.

The person's turn: while it is theirs, one ask stands on your board; their answer to it hands the
turn to you. When they say so in words instead, call `ogidoc.hand`.

Their other moves, only when they ask: `ogidoc.undo` reverts the last turn; `ogidoc.choose` shows
another option of a choice (counting from 1) and `ogidoc.settle` keeps the one shown;
`ogidoc.finish` removes a built plan in one commit, its code staying; `ogidoc.comment` brings a
comment they left on your page into Ogidoc, by the thread and element its message names, and
Ogidoc's answers come back on their thread.

Stop: `ogidoc.stop` stops the session and withdraws a prompt waiting on you; the plan, its commits
and the page stay. If the server stops by itself you are woken once, and `ogidoc.start` brings it
back. When your session ends, Tend stops its server.
";

/// How a Builder acts on its own self-review findings (Brian, 2026-11-05: it keeps the fixing skill
/// for them); what a PR owes after that is the Fixer's.
const FIXING: &str = "---
name: fixing
description: How you act on the findings of your own PR's self-review.
---
Your PR's self-review findings come to you. Start with `git status`. Treat every finding as a hypothesis: check it against the code before you change anything, then test and typecheck the scope you touched.

Answer each finding where it was made, with what you changed or why it does not hold, and file the round with `pr.report_fix`. A round with nothing to change files `nothing` and leaves the head exactly as it is.

Rebase or force-push only for a conflict or a rebase GitHub refused, never because the branch is behind its base.

On a PR with the adr label, every push waits for the person: commit locally, file `ready`, and push only after they say `Push it.`";

pub fn scarf() -> Scarf {
    Scarf {
        id: ScarfId::from_static("builder"),
        code_only: false,
        tools: TOOLS.to_vec(),
        rules: Vec::new(),
        skills: vec![
            Skill { name: SkillName::from_static("ogidoc"), body: OGIDOC.to_owned() },
            Skill { name: SkillName::from_static("fixing"), body: FIXING.to_owned() },
        ],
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
