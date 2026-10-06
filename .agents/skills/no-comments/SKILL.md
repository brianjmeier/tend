---
name: no-comments
description: "Invoke Comment Sicko to remove unnecessary comments from scoped files or a diff, fix accepted workaround findings, and offer executable encodings for claimed constraints."
---

# No comments

Spawn Comment Sicko. Act on accepted findings. Defer to its fresh perspective.
Run this workflow only when the caller explicitly invokes `$no-comments` or
asks for it. Installing the skill is not an invocation.

## Scope

Use the caller's files or diff. Otherwise use the current diff against the
base branch, default `main`, including the working tree. Resolve the exact
file fence before spawning. Include untracked files only when they belong to
the requested scope. Read applicable `AGENTS.md` instructions first; in Tend,
read the architecture and SDK documentation relevant to the scoped change. Never widen the fence to make a finding easier to fix.

## Steps

1. Spawn one fresh Codex subagent with the native agent type `comment_sicko`.
   Pass the exact scope and base, task constraints, and the instruction to
   return its report and comment-only diff. Inherit the caller's model,
   reasoning and permissions. The installed definition is
   `.codex/agents/comment-sicko.toml` at the repository root.
   If the current Codex surface exposes `collaboration.spawn_agent` without
   an agent-type parameter, use `task_name: "comment_sicko"` and
   `fork_turns: "none"`; tell that child to read the definition and adopt its
   complete `developer_instructions`, then pass the scope. Do not summarize,
   selectively restate, or embellish the agent's rules. Use the available
   Codex wait/message tools to receive its completed report. Never substitute
   a user-owned chat for the subagent. If delegation is unavailable, report
   that limitation rather than pretending an independent review happened.
2. Inspect its report and diff. Reject application-code edits, scope escapes,
   exception-protected deletions, misstated `MUST KILL` reasons, and flags that
   treat kept intentional code as guilty. Reshape flags on our-code surprises
   stay actionable; do not restore those comments. A keep survives only with
   proof it is about something we cannot change. Audit missed scoped lint and
   TypeScript suppressions: correctness or safety suppressions remain
   actionable `MUST KILL`s. Restore deletions only with exact exceptions and
   scoped proof. Before accepting thin `IMPORTANT` or `do not remove` kills
   or keeps, trace the named symbol's behavior and rationale. Use installed
   `how`/`why` skills when available; otherwise inspect its definition,
   callers, relevant tests and current dependency/platform contract directly.
   Cite concrete evidence instead of requiring unavailable slash commands.
   If a kill is ambiguous, do not restore. If a keep is refuted or still
   ambiguous, delete it. Revert only this agent's rejected edits, preserve
   pre-existing user work, and rerun once with the failure named. Reject a
   second report, report it open, and fail the workflow.
3. Fix trivial accepted flags directly by deleting a dead path, dropping a
   parameter, or using the real API. If any fix needs a new shape, create one
   architecture sketch for the accepted set and surrounding code. Use an
   installed `architect` skill if available; otherwise sketch the smallest
   contract, data flow, ownership and verification that remove the root cause
   within scope. Stop at the sketch in this step. Step 4 implements it.
4. Implement the smallest root-cause fix in scope. Remove every named
   workaround. If the root cause is outside scope, land the smallest in-scope
   fix and report the rest open. The principles of fixing root causes and
   redesigning from first principles guide intent, not permission to widen
   the fence or fix other instances. Never bolt on symptom guards. Run the
   repository's checks appropriate to the changed behavior; missing helper
   skills do not excuse missing evidence.
5. Constraint comments say `do not remove`, `do not change wording`, or
   `talk to X before changing`. Leave proven keeps about things we cannot
   change. Offer the cheapest in-scope type, runtime check, test or CI lint.
   Obtain interactive approval for an encoding unless the caller already
   approved that specific work; unattended runs and evaluations require
   caller pre-approval. If approved, encode then delete. Otherwise delete
   the non-exempt comment, report the constraint open, and sketch any
   out-of-scope work. A repository or caller prohibition still takes precedence.
6. Report deletion count, restored comments, reruns, architecture sketch,
   fixes, encoding offers, encodings, unenforced constraints, other open work,
   changed paths and verification. Do not claim a check or independent agent
   pass that did not run.

## Codex adaptation

The skill lives in `.agents/skills/no-comments`; its invocation policy is in
`agents/openai.yaml`. The companion is a native `.codex/agents/*.toml`
definition, with no model, reasoning or permission overrides. Cursor's
`Task` API and slash-command dependencies have been replaced with the Codex
delegation and source-inspection recipes above. Upstream snapshots and their
pinned commit are retained in `references/` and `UPSTREAM.json`.
