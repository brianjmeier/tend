ID: PROG-1
Status: backlog
Landed:
Type: task
Created: 2026-12-29
Project: programs

# Record the nine missing Claude Code replay scenarios

Seven scenarios have sanitized recordings. The missing cases are
`approval-allow`, `approval-deny`, `fork`, `resume`, `steer`, `stop-mid-turn`,
`tools-changed`, `subagent` and `compaction`.

Use `packages/programs/src/claude-code/record-lane.ts` on an authorized,
clean setup. Review each capture for private content before retaining it.
Require all sixteen recordings in the offline replay suite. Verify that each
replays the expected events and translation without a login, and that a
missing or misnamed fixture fails the suite.
