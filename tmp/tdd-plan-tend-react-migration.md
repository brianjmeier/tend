# TDD Plan: Tend React Renderer Migration

## Goal
Make React the only Tend renderer. The Tauri shell, dev/build scripts, tests, and browser smoke flows should all target the React app while the old static HTML/CSS/JS code is used only as migration reference until it is deleted or quarantined.

## Slices
- [x] 1. React build scaffold — Add the React/Vite renderer entry, build scripts, and Tauri wiring. [AFK]
- [x] 2. React-only renderer switch — Point Tend's scripts, Tauri config, and scaffold tests at the React build output so the plain renderer is no longer the app target. [AFK]
- [x] 3. Board chrome shell — Port the top-level board shell, sidebar/statusbar chrome, titlebar drag-safe layout, profile/theme controls, and empty workspace/composer into React. [AFK]
- [x] 4. Transport and board data hook — Wrap `createTendClient`, `loadServeConfig`, profile state, and board loading in React hooks with offline/sample fallback parity. [AFK]
- [x] 5. Workspace panes — Render the 1-4 pane multiplexer in React using the existing `pane-layout` and `screen-model` contracts. [AFK]
- [x] 6. Context overview — Port context screens, cause folds, session rows, monitor actions, and new-session form to React components. [AFK]
- [x] 7. Session tile and terminals — Port session chrome, per-pane terminal lifecycle, shell toggle, fullscreen, and error/notice surfaces. [AFK]
- [x] 8. Modals and dropdowns — Port custom dropdowns, add-remote, new-context, model picker, and Watch PRs modals with accessible focus handling. [AFK]
- [x] 9. Review/docs surfaces — Port review, docs, ask forms, file preview, diff decisions, and draft persistence. [AFK]
- [x] 10. Retire static renderer — Delete or quarantine the old plain renderer once React covers the full behavior and smoke tests pass. [HITL]

## Active slice
**10. Retire static Renderer**
Acceptance criteria:
- [x] Static app files are deleted or quarantined so they cannot be mistaken for the Tend runtime target.
- [x] Remaining static references in tests/docs are explicit migration/reference fixtures only.
- [x] Tauri/dev/build/check/browser smoke prove React is the only runtime renderer.

Test file(s): `tend/src/tend-react-scaffold.test.mjs`, `tend/src/parity.test.mjs`, `tend/src/tend-tauri-scaffold.test.mjs`, and focused static-retirement ratchets.

## Completed
### ✓ 1. React build scaffold
Tests:
- `npm run renderer:check`
- `npm run renderer:build`
- `node --test src/tend-react-scaffold.test.mjs`
- `npm test` (required localhost permission for model-response tests)
- `npm run check` (required localhost permission for model-response tests)

Notes:
- React source lives under `react-app/`.
- Vite builds to `dist/renderer`, which remains ignored.
- `src-tauri/tauri.conf.json` still points at `../app` at the start of slice 2; this must change before Tend is considered React-only.
- `SurfaceButton` is the first shared click-surface primitive, and `.tend-workspace` has a 32px top inset to clear the 28px titlebar drag strip.

### ✓ 2. React-only renderer switch
Tests:
- `npm run renderer:check`
- `npm run renderer:build`
- `node --test src/tend-react-scaffold.test.mjs src/parity.test.mjs src/tend-tauri-scaffold.test.mjs`
- `npm run check` (required localhost permission for session-name model tests)

Notes:
- `src-tauri/tauri.conf.json` now points at `../dist/renderer`.
- `src-tauri/build.rs` runs `npm run renderer:build` before `tauri_build::build()`, so clean Cargo builds generate the ignored React dist.
- `package.json` no longer exposes the static `app:qc`, `css`, or `css:watch` scripts.
- `src/parity.test.mjs` scans `react-app/` for renderer callers; unported command surfaces are explicit React-migration tombstones.

### ✓ 3. Board chrome shell
Tests:
- `npm run renderer:check`
- `npm run renderer:build`
- `node --test src/tend-react-scaffold.test.mjs src/parity.test.mjs src/tend-tauri-scaffold.test.mjs`
- `npm run check` (required localhost permission for session-name model tests)
- Browser smoke at `http://127.0.0.1:5174/`; screenshot: `/tmp/agent-browser-smoke/tend-react/react-only-shell.png`

Notes:
- React shell seed data lives in `react-app/src/data/boardSeed.ts`.
- Shell state lives in `react-app/src/state/useTendShellState.ts`.
- All visible Tend shell surfaces render as native `<button>` elements through `SurfaceButton`.
- `.surface-button` uses rectangular hit boxes; the browser smoke sampled all four corners plus center for each visible button and every point resolved to the button.

### ✓ 4. Transport and board data hook
Tests:
- `npm run renderer:check`
- `npm run renderer:build`
- `node --test src/tend-react-scaffold.test.mjs src/parity.test.mjs src/tend-tauri-scaffold.test.mjs`
- `npm run check` (required localhost permission for session-name model tests)
- Browser smoke at `http://127.0.0.1:5174/`; screenshot: `/tmp/agent-browser-smoke/tend-react/react-board-data-hook.png`

Notes:
- React owns `createTendClient` setup in `react-app/src/state/useTendBoardData.ts`.
- React loads `./config.js` without eval and preserves the serve transport's valid same-origin `base: ""` shape.
- `tend_board_get` is now the first dispatch command flipped from migration tombstone to a real React `app` caller.
- Board loading uses shared transport/profile contracts and falls back to sample data only for `TAURI_UNAVAILABLE`; real backend errors surface as blocked/error status.
- Two subagents mapped the legacy transport/profile flow and the concrete board response shape; no subagent edits were made.

### ✓ 5. Workspace panes
Tests:
- `npm run renderer:check`
- `npm run renderer:build`
- `node --test src/tend-react-scaffold.test.mjs src/parity.test.mjs src/tend-tauri-scaffold.test.mjs src/pane-layout.test.mjs src/screen-model.test.mjs`
- `npm run check` (required localhost permission for session-name model tests)
- Browser smoke at `http://127.0.0.1:5174/`; screenshot: `/tmp/agent-browser-smoke/tend-react/react-workspace-panes.png`

Notes:
- React now imports `pane-layout` and `screen-model` directly from `packages/core/src`.
- `useTendBoardData` owns a `WorkspaceModel` seeded by `createWorkspace`, reconciles every pane through `reconcile`, and derives visible panes with `layoutFor` and `crumbs`.
- Sidebar context rows have independent native split buttons; splitting Build produced 2 panes with `data-layout="vertical"` and zero button hit-test misses across 12 visible buttons.
- No command tombstones were flipped for this slice; session, terminal, journal, and SSH command strings remain absent from `react-app/`.

### ✓ 6. Context overview
Tests:
- `node --test src/tend-react-context-overview.test.mjs src/tend-react-scaffold.test.mjs src/parity.test.mjs`
- `npm run renderer:check`
- `npm run renderer:build`
- `npm run check` (required localhost permission for Tend serve/session-name tests)
- Browser smoke at `http://127.0.0.1:5174/`; screenshot: `/tmp/agent-browser-smoke/tend-react/react-context-overview.png`

Notes:
- `react-app/src/state/contextOverview.js` wraps the shared `contextScreen` and `classifyAttention` contracts for slabs, state groups, monitor summaries, board sections, empty state, and the per-context new-session shell.
- Workspace panes are now sections with separate native header buttons and session-row buttons, avoiding nested button markup.
- Opening a context session row updates the focused pane to `{ level: "session", contextId, sessionId }` through `screen-model`/`pane-layout`; no session or terminal command tombstones were flipped.
- Browser smoke opened Build, confirmed overview rows/monitors/sections/form controls, clicked `Renderer shell slice` into a session pane, and found 13 visible buttons with 0 nested buttons and 0 hit-test misses.

### ✓ 7. Session tile and terminals
Tests:
- `node --test src/tend-react-session-pane.test.mjs src/tend-react-context-overview.test.mjs src/tend-react-scaffold.test.mjs src/parity.test.mjs src/pane-layout.test.mjs src/screen-model.test.mjs`
- `npm run renderer:check`
- `npm run renderer:build`
- `npm run check` (required localhost permission for Tend serve/session-name tests)
- Browser smoke at `http://127.0.0.1:5174/`; screenshot: `/tmp/agent-browser-smoke/tend-react/react-session-pane.png`

Notes:
- `react-app/src/state/sessionPane.js` maps session pane chrome from the board snapshot: title, status, branch/workspace/age/context metadata, activity, notice, failed-session error, crumbs, and stable agent/shell terminal identities.
- `react-app/src/state/usePaneTerminalLifecycle.ts` owns React-local session surface, shell-open, and fullscreen state. It does not call backend terminal commands.
- React session panes now render a session header, state/activity chips, inert review/docs/stop buttons, working Exit, local Shell split, local Fullscreen toggle, agent/shell terminal wells, notice, and error banner support.
- No command tombstones were flipped for this slice; terminal attach/write/resize/close and session close/detach command strings remain absent from `react-app/`.
- Browser smoke opened Build, opened `Renderer shell slice`, toggled Shell into two terminal wells, toggled Fullscreen and exited it, exited back to Build, and verified 0 nested session buttons and 0 hit-test misses.

### ✓ 8. Modals and dropdowns
Tests:
- `node --test src/tend-react-context-overview.test.mjs src/tend-react-modal-state.test.mjs src/tend-react-scaffold.test.mjs src/parity.test.mjs`
- `node --test packages/core/test/tend-session-name.test.mjs` (required localhost permission for mock model server)
- `npm run renderer:check`
- `npm run renderer:build`
- `npm run check` (required localhost permission for Tend serve/session-name tests)
- Browser smoke at `http://127.0.0.1:5174/`; screenshot: `/tmp/agent-browser-smoke/tend-react/react-modal-shells.png`

Notes:
- `react-app/src/state/modalState.js` owns the pure modal/dropdown model for `new-context`, `add-remote`, `model-picker`, `watch-prs`, and `profile`.
- `react-app/src/state/useModalLayer.ts` owns open/close state and focus restoration by stable trigger id.
- React now renders accessible `role="dialog"` modal shells with `aria-modal`, keyboard Escape close, Tab wrap, and first-focus behavior.
- Profile dropdown opens upward from the statusbar, focuses the active profile row, and can open the Add remote modal without command callers.
- Monitor `Watch PRs` is a true native button that opens the Watch PRs shell from snapshot `watchedPrs`; other monitor actions remain inert chips.
- Submit/apply/save controls for new context, model picker, add remote, and Watch PRs stay disabled so command tombstones remain intact.
- Browser smoke opened/closed New context with focus restored to `new-context-button`, opened Profile to Add remote with focus on `remote-manual-target`, opened Build Watch PRs with focus on `watch-prs-close`, and found 14 visible buttons with 0 nested buttons and 0 hit-test misses.

### ✓ 9. Review/docs surfaces
Tests:
- `node --test src/tend-react-review-docs-surface.test.mjs src/tend-react-session-pane.test.mjs src/tend-react-scaffold.test.mjs src/parity.test.mjs`
- `npm run renderer:check`
- `npm run renderer:build`
- `npm run check` (required localhost permission for Tend serve/session-name tests)
- Browser smoke at `http://127.0.0.1:5174/`; screenshot: `/tmp/agent-browser-smoke/tend-react/react-review-docs-surfaces.png`

Notes:
- `react-app/src/state/reviewDocsSurface.js` owns pure review/docs projections from `SessionPaneView`, using only board/session snapshot fields.
- React session panes now enable Review and Docs as native `SurfaceButton` toggles over the existing per-pane `review | docs | terminal` surface model.
- Review surfaces render summary, source rows, diff-file shell, comment draft field, and disabled decision buttons for approve/request-changes/comment.
- Docs surfaces render document rows, a file-preview shell, and keyboard-reachable question controls while keeping Submit disabled.
- No review/file/feedback command tombstones were flipped; `react-app/` remains free of review snapshot/decide, file list/preview, and feedback command strings.
- Browser smoke opened the Review context, entered `PR comment pass`, toggled Review and Docs, confirmed surface state and panels, and found 19 visible buttons with 0 nested buttons and 0 hit-test misses.

### ✓ 10. Retire static renderer
Tests:
- `node --test src/main-bootstrap.test.mjs src/tend-tauri-scaffold.test.mjs src/tend-react-scaffold.test.mjs src/terminal-bridge.test.mjs src/design-tokens.test.mjs src/transport-profile.test.mjs src/transport-provision.test.mjs src/parity.test.mjs packages/core/test/vendor-sync.test.mjs packages/core/test/boundary.test.mjs`
- `npm run renderer:check`
- `npm run renderer:build`
- `bun test agent/extensions/ packages/core/test-bun/`
- `cargo test --manifest-path src-tauri/Cargo.toml`
- `cargo check --manifest-path src-tauri/Cargo.toml`
- Browser smoke from the production React build via `file:///tmp/agent-browser-smoke/tend-react-static-retirement/inline-react-build.html`; screenshot: `/tmp/agent-browser-smoke/tend-react-static-retirement/react-static-retirement.png`

Notes:
- The runtime `app/` directory is gone. The old plain renderer is quarantined under `reference/static-renderer/` for explicit migration reference only.
- `src-tauri/src/tend_serve.rs` serves `dist/renderer` by default and supports `TEND_RENDERER_DIR`; the old `TEND_APP_DIR` path is no longer used.
- `scripts/qc-server.mjs` was removed because the no-build static renderer QC server is no longer a Tend runtime path.
- Static-era tests now point at React boot/build/serve contracts or at explicit `reference/static-renderer` fixtures.
- React production smoke opened Review, selected `PR comment pass`, toggled Review and Docs, and found 17 enabled buttons with 0 nested buttons and 0 hit-test misses.
- Full `npm run check` could not complete inside the sandbox because two `packages/core/test/tend-session-name.test.mjs` cases need to bind `127.0.0.1` and failed with `listen EPERM`; unsandboxed escalation was rejected by the approval/usage limit.

## Notes
- Do not continue investing in the static plain renderer except as a reference during migration.
- Keep subagent write scopes disjoint: build/config, React UI source, renderer contract mapping.
- The old static renderer is source/reference material only under `reference/static-renderer/`; `app/` must remain absent.
- Runtime, scaffold, boundary, transport, terminal, token, and vendor-sync tests now ratchet React as the only renderer target.
- Subagent split used for slices 2-3:
  - Build/config lane: app target, scripts, Tauri config, scaffold test.
  - React shell/state lane: typed seed data, shell state hook, SurfaceButton usage.
  - Static dependency map lane: remaining old renderer pins and retirement order.
