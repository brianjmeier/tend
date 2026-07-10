# Tend planning kickoff

## Objective

Produce a simple implementation plan for the approved greenfield Tend rebuild,
then stop and wait for Brian's approval before changing code.

## Clean starting point

- Repository: `/Users/brianmeier/dev/michiadas`
- Project: `/Users/brianmeier/dev/michiadas/tend`
- Base commit: `9e16a2fe` (`refactor(tend): reset for greenfield rebuild`)
- The worktree must be clean at the start of planning.
- This canonical `tend/` directory is the greenfield project. Do not inspect the
  historical implementation through git history, deleted files, old tasks,
  temporary backups, screenshots, or prototypes.

## Authoritative inputs

Read completely, in order:

1. `AGENTS.md`
2. `CONTEXT.md`
3. `docs/core-direction.md`
4. `docs/rebuild-backlog.md`
5. `docs/implementation-reset.md`
6. `docs/examples/brian-pr-setup.md` only as a user-configuration example

Do not replace these documents with assumptions from previous Tend designs.

## Planning request

- Stay oriented around the three product concepts: contexts, sessions, canvas.
- Treat the backlog as user stories, not slices or automatic checkpoints.
- Propose the smallest coherent implementation kickoff. Related stories may be
  implemented together when that is simpler.
- Identify the first public behavior, failing test, API seam, and minimal
  package/runtime structure.
- Explain how the centralized in-memory model and replaceable atomic JSON store
  enter without speculative layers. Include context discovery/hot reload,
  daemon/client boundaries, React/Tauri, and Zellij only when the first behavior
  genuinely requires them.
- Use Effect only for real failure, resources, concurrency, cancellation,
  schedules, or streams.
- Include explicit non-goals and verification. Ask only questions that would
  materially change product behavior or the first implementation target, and
  give a recommendation with each question.
- End the first turn with the plan and wait for Brian's approval. Do not write a
  test, production code, dependency, plan file, or other workspace change.

## Coordination and verification constraints

- Use Codex with ChatGPT authentication, `gpt-5.6-sol`, reasoning `xhigh`.
- Use bounded subagents for independent plan and risk review; give them the same
  historical-code isolation constraint.
- No API-key LLM calls. Pi test agents later run only through `scripts/pi-test`.
- Do not install dependencies, commit, push, or mutate external systems during
  planning.
- Later UI checkpoints require automated checks and packaged smoke first, then
  Computer Use verification before Brian is asked to test.
- The first implementation change must replace temporary
  `bun test --pass-with-no-tests` with strict `bun test` alongside the initial
  RED test.

Suggested skills for the planning task: `tdd`, `test-writing`, and
`testing-strategy`; load only those that materially help the plan.
