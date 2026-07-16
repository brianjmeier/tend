# TDD Plan: Tend production application

## Goal

Ship a packaged macOS Tend application whose paper canvas truthfully renders
contexts and sessions from one long-lived daemon, supports real Zellij-backed
session work, and proves Brian's personal contexts without adding those
workflows to Tend core.

## Slices

- [✓] 1. Packaged daemon spine — boot or join one compiled daemon from a
  minimal Tauri/React application using configured contexts and repository
  paths. [AFK]
- [✓] 2. Living paper canvas — render real revisioned snapshots in the locked
  canvas design, including the leaf mark and actionable recovery states. [AFK]
- [✓] 3. Direct session lifecycle — transfer by drag with a cursor-following
  card preview, and archive by closing the adapter runtime and Zellij. [AFK]
- [✓] 4. Interactive session attachments — stream terminal output/input and
  support move, resize, maximize, minimize, detach, and reattach. [AFK]
- [✓] 5. Context-authored meaning — expose authored status, short text, and
  explicit actions with safe hot-reload recovery through immutable snapshots.
  [AFK]
- [✓] 6. Tend-guided context creation — make the top-bar plus control open a
  Tend-aware interview session that writes context code; expose contexts and
  repository paths in Settings. [HITL]
- [ ] 7. Paper motion and accessibility — reveal meaningful model changes
  without blocking interaction and honor reduced motion and keyboard use. [AFK]
- [ ] 8. Personal genericity and release gate — implement Brian's contexts as
  configuration only, package/sign the app, and complete automated and manual
  acceptance. [HITL]

## Dependencies

- Slice 2 is blocked by 1.
- Slice 3 is blocked by 2.
- Slice 4 is blocked by 1 and 2.
- Slice 5 is blocked by 2.
- Slice 6 is blocked by 4 and 5.
- Slice 7 is blocked by 2, 3, and 5.
- Slice 8 is blocked by 3 through 7.

## Active slice

**7. Paper motion and accessibility**

Acceptance criteria:

- [ ] Meaningful context, session, and action model changes use a restrained,
  nonblocking paper-and-ink reveal.
- [ ] Reveal state is driven by model revisions rather than React rerenders.
- [ ] Reduced-motion preferences remove nonessential motion without hiding
  content or delaying interaction.
- [ ] Canvas, context actions, session controls, and attachment controls remain
  usable by keyboard.
- [ ] Behavior-first component tests, type/build checks, and selected-browser
  verification pass.

Test files: `src/**/*.test.ts`, `ui/**/*.test.tsx`, `src-tauri/src/**/*.rs`

## Completed

- Slice 1 — packaged daemon spine. Verified 88 Bun tests, 15 Rust tests,
  TypeScript checks, UI build, compiled sidecar, signed `.app`, strict deep
  code-sign verification, native UI rendering, settings/LaunchAgent creation,
  and daemon survival after the packaged UI exited. The smoke machine does not
  have the configured session engine installed, so its live health truthfully
  reports an actionable unavailable state rather than fabricating readiness.
- Slice 2 — living paper canvas. Verified 73 backend tests, 23 native tests,
  38 UI tests, TypeScript checks, the production Vite build, exact safe stream
  decoding, retained stale state, actionable context errors, and same-viewport
  prototype/production comparison for populated and dense canvas layouts.
- Slice 3 — direct session lifecycle. Verified 146 Bun tests, 31 native Rust
  tests, TypeScript checks, the production Vite build, exact archive/transfer
  bridge contracts, idempotent archive retries, ordered registry uncertainty
  recovery, a live archive interaction, and same-viewport browser checks of the
  compact canvas and cursor-following drag preview.
- Slice 4 — interactive session attachments. Verified 156 Bun tests, 32 native
  Rust tests, TypeScript checks, the production Vite build, exact native
  attachment bridge decoding, raw terminal-byte delivery, per-open stale-event
  isolation, nonblocking native attach reservation, detach/reattach, local
  window controls, and same-viewport multi-window/focused browser comparison.
- Slice 5 — context-authored meaning. Verified bounded presentation staging,
  private action handlers, safe active-runtime action execution, strict
  snapshot/bridge decoding, recovery precedence, and the selected-browser
  authored-context interaction. The local Unix-socket integration test runs
  outside the filesystem sandbox because Bun must bind its temporary socket.
- Slice 6 — Tend-guided context creation. Verified the dedicated safe builder
  endpoint, serialized idempotent launch, private control identity, Pi behind a
  generic launch adapter, constrained Tend-aware interview prompt, exact bridge
  decoding, canvas-plus retry and attachment behavior, two-path Settings, 179
  Bun tests with 507 expectations, TypeScript checks, production build, clean
  diff whitespace, and same-browser comparison with the approved focused
  attachment reference.

## Notes

- Approved design truth: `docs/ui-design-lock.md` and `prototype/`.
- Approved product stories: `docs/rebuild-backlog.md`.
- Three implementation agents have strict ownership of `src/**`, `ui/**`, and
  `src-tauri/**`. The root agent owns shared manifests/configuration, reviews
  every handoff, integrates sequentially, and runs the complete gate.
- Completed after this historical plan: explicit archived-session restore UI,
  recovery of a deliberately detached Context Builder attachment, an accessible
  local generic canvas search, and durable context-owned cleanup callbacks.
  Visual acceptance for the restore/search flow remains pending one final
  unlocked Computer Use pass; the Mac is currently locked.
- Deferred: worktree management, context-specific isolation, richer setup
  callbacks, and paper reveal motion/reduced-motion completion.
- Initial settings contain the contexts directory and repository path only.
- Do not inspect historical Tend code, create extra worktrees, commit, push, or
  publish.
