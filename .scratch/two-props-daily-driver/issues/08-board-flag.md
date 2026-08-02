# 08 — Board flag, board-scoped

Type: task
Status: resolved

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

## Answer

Shipped in `b74cf156`, exactly to spec — nothing widened, nothing dropped.

> **Superseded in part by [ticket 14](14-board-default-off-experimental.md)
> (`f858f0b0`).** The default is now **off**, not on: absent means the board is
> gone, `skip_serializing_if` omits the *false* default and writes `true`, the
> renderer resolves the default in `decodeNativeSettings`, an unreadable
> settings file leaves the pi extension's board tools unregistered, and the
> "file-only toggle, no Settings UI" call below is reversed — there is a
> **Shared board (experimental)** checkbox in the dialog now, and
> `readSettingsForm` reads it instead of carrying the draft through. Everything
> else in this answer still holds; read every "on" below as "off".

**The key.** Rust `board_enabled: bool` on `TendSettings`
(`src-tauri/src/settings.rs`), `#[serde(default = "board_enabled_default",
skip_serializing_if = "board_is_enabled")]` under the struct's existing
`deny_unknown_fields, rename_all = "camelCase"` — so `boardEnabled` on the wire,
absent → `true`, and a default-on file omits the key entirely. `defaults()` sets
`true`; the four struct-literal fixtures cargo named (three in settings.rs tests,
`daemon.rs` `sidecar_receives_the_complete_configured_runtime_contract`,
`lib.rs` `bootstrap_serialization_includes_the_login_autostart_contract`) carry
it. `validate_settings` unchanged — a bool has nothing to validate.

**Renderer, gated at one seam.** `TendSettings.boardEnabled?: boolean`
(`ui/src/client.ts`); `decodeNativeSettings` (`ui/src/tauri-client.ts`) takes the
optional key on the remoteHomes pattern, which covers bootstrap, refreshSettings
and updateSettings at once. In `App.tsx` a module-level `boardEnabledIn(settings)`
answers `settings?.boardEnabled !== false`, and `TendApp` derives `boardEnabled`
from it once. The chokepoint is the artifact helpers: `activeBoardSummary`,
`activeArtifactSummaries`, `artifactFingerprint` and `useSessionArtifacts`'s
fetched views all take `boardEnabled` and drop `reservedBoardArtifactId` when it
is false — so the card chip, the window column, its tab and the auto-reveal
collapse together while `tend_render_artifact` artifacts keep flowing. Guarded
alongside: the context region chip, the `contextBoardCallContexts` memo (returns
empty), and the close-open-surface effect (an open context board closes if the
flag goes false). `readSettingsForm` carries the draft's `boardEnabled` into
every autosave and `sameSettings` compares it — without that the next stray blur
writes the board back on. `SessionAttachmentWindow` / `AttachmentWindowManager`:
untouched, data-gated as predicted.

**Pi extension.** `board?: TendPiBoardRuntime` (`{ enabled: () => boolean }`) on
`TendPiExtensionOptions`; `defaultBoardRuntime` reads `tendSettingsPath()`
synchronously and returns `boardEnabled !== false`, with any error → `true`.
Read once at extension load, so a flip applies to the next session. When false
the `board_update` / `board_look` block — `boardLookCursor` and its helpers
included — is skipped whole; the other four tools register unconditionally.

**Not gated, as specified:** intake, presentation strips, statuses,
`tend_render_artifact`, daemon routes, and `src/settings.ts` (still vestigial,
still drifted re: remoteHomes — untouched).

**Tests (+14).** cargo (+4): absent → enabled; a disabled board round-trips
*with* the key; defaults omit it; and a real `SettingsStore` file round-trip in a
temp dir proving both halves on disk. The existing unknown-fields rejection test
still passes unchanged. bun (+10): `decodeNativeSettings` across
absent/true/false and four junk shapes, plus a disabled board carried through a
settings write; five `App.tsx` tests (card chip off despite a board summary; a
mixed session shows only what is not the board; region chip hidden despite
`context.board`; the autosave carries `boardEnabled: false`; intake and the
presentation strip still render and a move still completes); two pi-extension
tests pinning the registered names with the board off (four) and on (six).

**Gates.** `bun test` 847 pass / 0 fail (was 838), no `(fail)` in the output ·
`bun run check-types` clean · `bun run build:sidecar && bun run build` clean ·
`cargo test` 101 pass / 0 fail (was 97).

Two notes for the record, neither needing an answer:

- `cargo fmt --check` is dirty across seven files in `src-tauri/` including four
  this ticket never touched, so the tree is not rustfmt-clean at HEAD; it is not
  a gate and was left alone.
- Nothing here touches the `canvas` component type of `tend_render_artifact` —
  an agent can still draw into a generic artifact with the board off. That is
  the map's already-parked "public-build shape" question, not this ticket's.

Manual, owed: flip `boardEnabled: false` in the installed app's settings.json →
chips, board column and board tools gone; intake, presentation and statuses
alive.
