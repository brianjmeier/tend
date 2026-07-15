# Tend Context Builder Handoff

## Resume objective

Continue the approved Tend production rebuild in this existing worktree. Slice 5
(context-authored meaning) is complete; the next slice is Tend-guided Context
Builder creation. Do not commit, push, install dependencies, create another
worktree, or inspect historical Tend code.

## Start here

- Working tree: `/Users/brianmeier/dev/michiadas/tend`
- Base commit before the planned work: `3cec801e` (the worktree is now
  intentionally dirty and has no commits for this implementation).
- Working plan: `tmp/tdd-plan-tend-production.md`
- Product truth: `docs/ui-design-lock.md`, `docs/rebuild-backlog.md`, and
  `docs/core-direction.md`
- Earlier kickoff constraints/context: `tmp/handoff-tend-kickoff-2.md`

Use `frontend-design` and `tdd`. For browser QA, use only Brian's selected
in-app browser. Read the Product Design critical overrides before every second
user-facing update.

## Product decisions already locked

- Tend is a personal canvas of spatial context regions, not a list, graph, or
  session-progress dashboard. Do not mention Team, Pi, or Zellij as UI
  implementation details.
- Use the compact paper/ink visual language, lucide leaf sprig (`Wheat`) mark,
  compact app/session bars, canvas plus, and Settings icon. Search is deferred.
- Sessions open as independent terminal windows; maximize, minimize, and close
  are attachment controls. Close detaches only. Archive closes the program
  retaining its history, then closes its Zellij transport and removes the card.
- Session transfer is drag-and-drop onto another active context with a
  cursor-following preview.
- Settings v1 contains only contexts-directory and repository-path.
- Create Context starts one special Tend-aware interview session which writes a
  context; it is not a conventional form. Worktrees, context isolation,
  search, builder recovery, restore UI, and user-authored guaranteed callbacks
  are deferred.
- US-20 is approved paper canvas language. US-21 requires nonblocking,
  state-driven paper reveal motion with reduced-motion support; do not assume a
  specific technique before visual exploration.

## Completed implementation

Slices 1–4 are described in the TDD plan. Slice 5 added the following:

- `ContextToolkit.setPresentation` supports bounded authored status, short text,
  and labelled actions. Snapshots expose only immutable metadata; runtime action
  handlers never leave the trusted active context.
- Candidate presentation is staged until setup succeeds, retaining last-good
  presentation on an invalid or failed reload.
- `POST /v1/contexts/:contextId/actions/:actionId` accepts only normalized
  opaque IDs, invokes the active runtime handler, and returns safe errors. It
  never takes source paths, code, or handler data.
- The React context region renders authored status beside its title, modest
  paper text, and explicit compact actions. Recovery guidance takes precedence
  over authored presentation.
- `ui/src/visual-fixtures.ts` contains `?state=presented` for this state.

Relevant files: `src/context.ts`, `src/model.ts`, `src/runtime.ts`,
`src/daemon-host.ts`, `src/daemon-client.ts`, `ui/src/client.ts`,
`ui/src/canvas-stream.ts`, `ui/src/tauri-client.ts`, `ui/src/App.tsx`, and
`ui/src/styles.css`.

## Verification already run

At the Slice 5 boundary, this passed:

```sh
bun test && bun run check-types && bun run build && git diff --check
```

Result: **168 passing tests, 0 failures, 461 expectations**, core/UI TypeScript
checks, Vite production build, and clean diff whitespace. The build reports an
existing advisory that the xterm-containing JS bundle is 571 kB (over Vite's
500 kB warning); do not broaden this slice to code-split it without a product
reason.

The daemon tests bind local Unix sockets. In this environment, run the test
command with the required elevated local-socket permission; the sandboxed
variant fails with `EPERM` before tests run. Native Rust was unchanged after the
last full native validation (32 tests passed earlier); rerun the native gate at
the final release slice.

The selected in-app browser opened `http://localhost:4783/visual.html?state=presented`.
DOM, action interaction, layout bounds, and console log inspection passed. Its
full-page CDP screenshot command timed out, so use the selected in-app browser
again for the required visual comparison when making the next visible change.

## Next work: Slice 6

The product decision is locked: **Context Builder launches a Pi agent in v1,
behind the generic program adapter.** Implement the canvas plus flow, Builder
session launch, and Tend-aware interview prompt/context-writing path using the
configured repository and contexts directory only. Keep Pi out of the canvas
vocabulary, keep lifecycle mechanics generic, and do not ship a user-authored
cleanup callback facility in this slice.

After that, proceed to Slice 7 motion/accessibility, then the release gate.
