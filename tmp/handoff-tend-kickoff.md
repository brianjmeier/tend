# Tend implementation kickoff

## Objective

Create an implementation plan for the greenfield Tend rebuild, then stop for
Brian's approval before writing production code.

## Read first

1. `AGENTS.md`
2. `CONTEXT.md`
3. `docs/core-direction.md`
4. `docs/rebuild-backlog.md`
5. `docs/implementation-reset.md`
6. `docs/examples/brian-pr-setup.md` only to understand the personal
   configuration boundary

These files are authoritative. Do not recreate the rejected slice model and do
not inspect the previous Tend implementation through git history, deleted
files, temporary backups, screenshots, prototypes, or prior code.

## Planning task

- Orient around the three product concepts only: contexts, sessions, canvas.
- Propose the smallest coherent first implementation target from the approved
  user stories. User stories may be implemented together; do not turn the
  backlog back into a large slice framework.
- Start with a public behavior and a failing test, but do not write the test or
  production code until Brian approves the plan.
- Identify the minimal package/runtime structure and the first public API seam.
- Show how the centralized in-memory model, replaceable JSON store, context
  discovery/hot reload, daemon boundary, React/Tauri client, and Zellij adapter
  enter incrementally without creating speculative layers.
- Use Effect only where failure, resources, concurrency, cancellation,
  schedules, or streams are real.
- Ask Brian only questions that materially alter the product behavior or first
  implementation target. Give a recommendation with each question.

## Execution constraints

- Planning session model: `gpt-5.6-sol`, reasoning `xhigh`, ChatGPT auth.
- Use bounded subagents for independent planning/review where useful; do not let
  them inspect legacy Tend.
- No API-key LLM calls. Pi test agents must use `scripts/pi-test`.
- Do not install dependencies, commit, push, or mutate external systems during
  planning.
- Before any later UI checkpoint is handed to Brian, automated checks and a
  packaged smoke must pass, followed by Computer Use verification.
- Keep the plan simple enough that a fresh implementation session can execute
  it without reconstructing this conversation.

## Current workspace state

Production code is intentionally empty except for `src/index.ts`. The package
temporarily uses `bun test --pass-with-no-tests`; the first RED test must change
that script back to strict `bun test` in the same change.

Deliver the proposed plan, explicit non-goals, verification strategy, and any
material questions, then wait for Brian's approval.
