# 00 · Spikes before building

Status: ready-for-agent

## Why
The framework choice rests on claims nobody has measured. Settle them before Phase 1.

## What
Throwaway code under `dioxus/spikes/`. Each spike ends with a yes/no and the evidence.

1. **Primitives in the Tauri webview.** A Dioxus 0.7 web build with a dialog and a
   combobox from `dioxus-primitives`, loaded by a minimal Tauri 2 app (not
   `native/tend-shell`, which supervises the real daemon). Playwright on WebKit:
   focus moves into the dialog, Esc closes it and returns focus; combobox filters,
   arrows move, Enter picks, ARIA roles present. iOS: same page in the Simulator's
   WebKit, VoiceOver pass by hand.
2. **Board frames in wasm.** Decode recorded NDJSON board snapshots with serde in
   wasm; time per frame for a 500-shape board.
3. **Hot reload inside Tauri.** `dx serve --hotpatch` with the Tauri app on `devUrl`.
4. **Terminal.** dxterm fed by a recorded PTY stream: throughput, selection, resize.
5. **Diagrams.** merman renders the Mermaid shapes boards draw today, in wasm,
   without the EPL ELK feature.
6. **Board drawing in Dioxus desktop.** Thousands of cards at 60 fps with the
   stream patching them.
7. **Program hooks and tool-list changes.** Before wave 1 of
   [`modules.md`](../modules.md). For each program (Pi, Claude Code, Codex,
   OpenCode), on a real install: can one of its own commands be held until an
   external process answers (a blocking hook), and is it refused when that
   process does not answer? Does its MCP client act on
   `notifications/tools/list_changed` by calling `tools/list` again? The
   answers set each adapter's `Capabilities` (`blocking_hook`,
   `tools_list_changed`, module C6). A program with no blocking hook runs
   without the gate: its own commands are not judged and its Tendy's row says
   it runs ungated (Brian 2026-10-28, F8); its tools still go through MCP and
   the gate.

## Done when
Each spike has its result written below, and the plan is confirmed or re-debated.
Spike 7 is answered before any program adapter (P1–P4) is built.

## Results

### 1. Primitives — desktop WebKit: yes (2026-10-27)
`dioxus/spikes/components/` uses unstyled `dioxus-primitives` at rev `9a758255` with
Dioxus 0.7.10. `dx bundle --web --release` makes a static `index.html` + wasm + one
JS asset (the primitives' own `focus-trap.js`). `bun test ./spike.e2e.ts` in
Playwright WebKit: 4/4 pass, and a wrong expectation fails.
- Dialog: focus moves inside, Tab stays inside, Esc closes and returns focus.
- Combobox: `role=combobox` with `aria-controls` → `role=listbox`, `aria-expanded`;
  typing filters, ArrowDown + Enter picks.

Still open: the page inside a Tauri window, and iOS WebKit + VoiceOver (by hand).
Build: `cd dioxus/spikes/components && nix develop ../../.. --command dx bundle --web --release --features web --out-dir ../../../.cache/rust-ui-spike-web`.

### 2. Board frames in wasm — desktop WebKit: yes (2026-10-27)
`dioxus/spikes/board-decode/`: a 308 KB synthetic snapshot (12 sessions, one board at
the 500-shape cap, every shape kind) decoded into typed serde shapes in Playwright
WebKit: median 1 ms, p95 2 ms (timer resolution is 1 ms; `JSON.parse` < 1 ms).
Three runs agree. One earlier run showed ~8 ms for every path that took a JS string
(including a function that only receives it) and did not reproduce; the client
reads stream chunks as bytes (`&[u8]`) anyway, which skips the glue's string copy.
Not measured: an iPhone. A full 1 MiB board should scale to a few ms.

### 3. Hot reload — markup yes, Rust hot-patching no (2026-10-27)
`dioxus/spikes/components/hotreload.e2e.ts` against `dx serve --port 8765` in Playwright
WebKit (a Tauri dev window loads the same `devUrl` over plain http):
- RSX markup edit applies in 79 ms, same page, no reload.
- A Rust edit rebuilds and reloads in 4.7 s.
- `dx serve --hotpatch` fails to build: "failed to parse import section: exceptions
  proposal not enabled". Same on Rust 1.99.1 and 1.93.1, so not the toolchain;
  likely dx 0.7.10 vs wasm-bindgen 0.2.129. Not chased: dev convenience only.
- Not checked: the page inside an actual Tauri window (visual check by hand).

### 4. Terminal — yes, with frame-sized writes (2026-10-27)
`dioxus/spikes/terminal/`: dxterm at rev `b38310b6` (one day old, one star).
- Native `dxterm_core` (`cargo test --release`): 39 MB/s of coloured log, 55 MB/s
  of alternate-screen redraws, snapshot every 16 KB; keeps the tail, restores the
  screen after the alternate buffer, word selection by cell.
- WebKit `TerminalView` (`bun test ./term.e2e.ts`, 4/4): each awaited write costs
  one frame, so 16 KB writes give 0.94 MB/s and 256 KB writes 15 MB/s. **Rule: the
  client merges every byte that arrived since the last frame into one write.**
  Grid sizes from its container, DOM holds only visible rows, double-click picks a
  word, drag picks a span.
- Not tested: IME, paste, mouse-reporting apps, iOS. dxutil also carries its own
  primitives fork (`dxcomp-primitives`), worth comparing with DioxusLabs' later.

### 5. Diagrams — yes, rendered in the daemon (2026-10-27)
`dioxus/spikes/mermaid/`: merman 0.9.2 with `default-features = false` (no EPL ELK, no
math), five diagram kinds. `cargo test`: flowchart, sequence, state, class and gantt
render to SVG carrying their labels; plain words are refused. In WebKit wasm a
flowchart renders in 11 ms, but the wasm is 7.8 MB (2.9 MB gzip; 15.4 MB with all
diagrams). Decision: **render in the daemon natively and send SVG**; heavy pure
rendering (Mermaid, Markdown, highlighting) lives daemon-side, the wasm UI stays thin.

### 6. Board drawing in Dioxus desktop — yes, 60 fps with the stream on (2026-10-27)
`dioxus/spikes/board-draw/`: 2,000 SVG cards in a desktop window, a CSS-transform
camera panned every `requestAnimationFrame`, and 20 cards patched every 150 ms from
Rust. Three runs, 3 s each, frame gaps in ms:

| | frames | p50 | p95 | max |
|---|---|---|---|---|
| camera only | 179–180 | 17 | 18 | 18–19 |
| camera + stream | 179–180 | 17 | 18–19 | 19–20 |

The stream costs nothing visible at this size.
- **The first run hung** because the screen was locked: WebKit marks an occluded
  window `hidden` and stops `requestAnimationFrame`, so the probe never resolved.
  A failed eval also reports only to `join`, never to `recv`, so it waits silently.
  The spike turns off WKWebView occlusion detection
  (`_setWindowOcclusionDetectionEnabled: false`, private API) and reports
  `document.visibilityState` with its numbers.
- The numbers come from a locked screen, so the compositor ran without a display;
  worth one rerun with the window in front.
Build: `cd dioxus/spikes/board-draw && nix develop ../../.. --command dx build --desktop --release --features desktop`,
then run `.cache/cargo/dx/board-draw-spike/release/macos/BoardDrawSpike.app/Contents/MacOS/board-draw-spike`.

### 7. Program hooks and tool-list changes: three of four have a fail-closed hook, Codex has neither (2026-10-29)
Installed here: Pi 1.0.0, Claude Code 2.1.312, Codex 0.162.1, OpenCode 2.0.32. Claude Code
ran for real (`dioxus/spikes/program-hooks/`, subscription, Haiku); the other three are
answered from their source at the installed version, since only Claude Code may run under
the credential rule here and Codex on the devbox (0.150.1) has no DeepSeek provider.

| | blocking hook | fail-closed | acts on `tools/list_changed` |
|---|---|---|---|
| Pi | extension `tool_call` event | yes: a throw blocks; no timeout of its own | yes |
| Claude Code | `PreToolUse` command hook | only with `onFailure: "block"` | yes |
| Codex | `PreToolUse` command hook | no: timeout, crash or bad exit runs the command | no |
| OpenCode | plugin `tool.execute.before` | yes: a rejection fails the call; no timeout of its own | yes |

- **Pi.** `tool_call` handlers are awaited with no timer (`dist/core/extensions/runner.js:972`);
  a throw becomes "Extension failed, blocking execution" (`dist/core/agent-session.js:320-338`;
  `docs/extensions.md:290`: "A `tool_call` handler failure blocks the tool as a fail-safe").
  It fires for every tool, MCP tools included. The hook is in-process JavaScript, loaded with
  `--extension <file>`, not a command. MCP: `dist/extensions/mcp/runtime.js:303` registers
  `notifications/tools/list_changed` → `refreshTools` → `client.listTools()` (:361);
  `docs/mcp.md:90`. Matches Tend today (`apps/daemon/src/agents/pi-extension.ts:207`, R-356:
  one bridge per life, lists on connect or on list_changed).
- **Claude Code.** Real run (`run-claude.ts`), Bash `touch` behind a hook with `timeout: 3`:
  a hook that sleeps 30 s and has no `onFailure` let the command run; the same hook with
  `onFailure: "block"` blocked it ("timed out; blocking because onFailure is \"block\""); a
  missing hook script with `"block"` blocked it; a hook that answers `permissionDecision:
  "deny"` blocked it. Docs: hooks.md "Block the action when a hook fails" (`onFailure`, v2.1.295+)
  and "On `PreToolUse`, a timed-out … hook doesn't block the tool call". So Tend's current
  `tend hook claude-code || exit 2` with `timeout: 150` (`packages/tend/src/programs/claude-code.ts:66`)
  fails open if the hook is killed at 150 s; only the helper's own 140 s patience saved it.
  MCP: in `-p` with `--mcp-config`, a server that changes its tool after every call and sends
  `list_changed` got a fresh `tools/list` within 10 ms each time, 25 times over, and the model
  called each new tool; docs mcp.md "Dynamic tool updates" (interactive refreshes tools,
  prompts and resources; `-p` and the SDK refresh only tools).
- **Codex.** Hooks are a stable feature, but `codex-rs/hooks/src/engine/command_runner.rs:276-319`
  turns a timeout into an error, and `events/pre_tool_use.rs:205-290` marks an error, a crash,
  an exit other than 0 or 2, or exit 2 with empty stderr as `Failed` with `should_block: false`,
  so the command runs. No `onFailure` exists; the docs call hooks "a useful guardrail, not a
  complete enforcement boundary". Unmanaged hooks are also skipped until trusted, and
  `--dangerously-bypass-hook-trust` exists on `codex`, not on `codex app-server`, which Tend
  drives; trusting means writing the program's setup. MCP: `codex-rs/rmcp-client/src/logging_client_handler.rs:86-88`
  only logs `on_tool_list_changed`; the catalog is the one listed at connect (`codex-mcp/src/rmcp_client.rs:133`).
  Codex's own approval asks (app-server, `approval_policy="untrusted"`) do hold a command until
  the client answers, and Tend's TS gate uses them (`apps/daemon/src/permissions/gated-asks.ts`),
  but they are not a hook: commands Codex deems known-safe are never asked about.
- **OpenCode.** `packages/plugin/src/promise/adapter.ts:637-643`: "Only execute.before may reject
  a call; a rejection fails that call alone"; the promise is awaited with no timer.
  `packages/core/src/tool.ts:103-111,239-243,271` runs it before every direct tool and every
  tool code mode calls, MCP tools included. Loaded as a plugin by absolute path in the config's
  `plugin` list (build/plugins/index.mdx:21-34), which `OPENCODE_CONFIG_CONTENT` can carry
  without touching the program's setup. MCP: `packages/core/src/mcp/client.ts:155-197` takes
  list-changed handlers, and `packages/core/src/mcp/index.ts:416-421` re-lists tools on
  `onToolsChanged`.

`Capabilities { blocking_hook, tools_list_changed }`: Pi `true, true`; Claude Code `true, true`;
Codex `false, false`; OpenCode `true, true`.

What this changes on the cards (modules.md is generated; change its source):
- C6 `Hook` ("every program command waits on it; no answer means blocked") holds only if the
  adapter closes the program's own gap: Claude Code launches with `onFailure: "block"` in exec
  form (`command` + `args`) and refuses a gated launch below 2.1.295; Pi and OpenCode carry a
  shim (an extension, a plugin) that runs the helper's `hook` job per call and throws on any
  failure or on its own timer, since neither program times the handler out. P2's Must not
  migrate gains the `|| exit 2` + `timeout` wiring; P1 and P4 name their shim.
- All three hooks also fire for Tend's own MCP tools, which D3 already gates; the `hook` job
  should pass those through rather than judge them twice.
- P3: Codex runs ungated under F8, yet P3's Ports still list `gated-asks.ts` and dec-gate-asks.
  Either Codex is ungated, or C6 admits a program's own approval asks answered by the gate as
  its blocking path (known-safe commands then go unjudged). A ruling for Brian.
- `tools_list_changed: false` (Codex): D8 resends `list_changed` until the client lists, which
  Codex never does, so a Codex session keeps its first tool list until it relaunches; say on
  C6 or D19 whether a change relaunches it between turns or shows "can't reach its tools".

Not verified by a run: Pi, Codex and OpenCode (source only); Codex's MCP catalog is read only
far enough to see no refresh on the notification.
