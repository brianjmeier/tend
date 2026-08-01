# 08 — Board flag, board-scoped

Type: task
Status: open

## Question

Add the `boardEnabled` settings flag that hides the shared board (renderer) and
skips the board agent tools (pi extension), leaving all workflow UI on.

## Spec

- **Key:** `boardEnabled` (Rust `board_enabled`, camelCase on the wire).
  Absent → `true`. `#[serde(default = …, skip_serializing_if = …)]` so a
  default-on file omits the key (downgrade-safe for everyone who leaves it on;
  `deny_unknown_fields` in old builds only bites users who disabled it). Flat
  bool, no nested `features` object (strict decoders triplicated across Rust /
  renderer / extension — nesting multiplies surface for one flag).
- **`src-tauri/src/settings.rs`**: field + defaults + the struct-literal
  fixtures cargo names (settings.rs tests, `daemon.rs:560-565`,
  `lib.rs:638-642`).
- **Renderer:** `ui/src/client.ts` `TendSettings.boardEnabled?`;
  `tauri-client.ts` `decodeNativeSettings` optional-key (remoteHomes pattern —
  covers bootstrap, refreshSettings, updateSettings in one place). In
  `App.tsx`: derive `boardEnabled = availableSettings?.boardEnabled !== false`;
  **single chokepoint** — filter `artifactId === reservedBoardArtifactId`
  (`client.ts:67`) out of `activeBoardSummary`/`activeArtifactSummaries`
  (:160-182) *and* the `useSessionArtifacts` fetched views; guard the context
  chip (:868) + `contextBoardCall` memo + close-open-surface effect. Chips,
  window column, auto-reveal all collapse from that while `tend_render_artifact`
  generic artifacts keep flowing. **Load-bearing:** `readSettingsForm` (:1797)
  must carry the key through autosave or the flag silently re-enables on disk;
  extend `sameSettings` accordingly. `SessionAttachmentWindow`/
  `AttachmentWindowManager`: no changes (data-gated).
- **Pi extension** (`examples/profiles/pi-personal-subscription/pi-extension.ts`):
  `board?: { enabled(): boolean }` seam on options, default = tolerant
  synchronous `settings.json` read (`tendSettingsPath()` :540 pattern; any
  error → true). When false, skip registering `board_update`/`board_look` (+
  `boardLookCursor`) only; the other four tools register unconditionally.
  Read at extension load; a flip applies to the next session.
- **Not gated:** intake, presentation strips, statuses, `tend_render_artifact`,
  daemon routes (private socket; avoids a new argv contract), `src/settings.ts`
  (vestigial — no runtime consumer, already drifted re: remoteHomes; don't
  touch, note the drift). File-only toggle for v1 (no Settings UI — a stray
  click in the autosave dialog shouldn't disable the board).

## Tests

settings.rs serde (absent→true, false round-trips *with* key, default omits
key, unknown fields still rejected) · decodeNativeSettings
(absent/true/false/junk) · App: flag-off hides session-card chip despite board
summary in snapshot; mixed session shows only generic artifact tabs; context
chip hidden despite `context.board`; settings save carries `boardEnabled: false`
through; intake + presentation still render · pi-extension: registered tool
names exclude board tools when disabled, include all six by default.

Manual: flip `boardEnabled: false` in settings.json → chips/column/tools gone;
intake, presentation, statuses alive.
