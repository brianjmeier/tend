# Tend handoff — 2026-07-16 session

Session scope: "two voices" design identity adopted and implemented, settings
UX upgrades (theme toggle + path autocomplete), the pr-medics remote workflow
context (live-verified on dev-brian), and a landing page. All gates green at
handoff: `bun test` 465 pass / 0 fail, `bun run check-types`, `bun run build`,
`cargo check` all clean. Run every bun command from `tend/`, never the repo
root (the monorepo root picks up other projects' test files).

## 1. Design identity: "two voices" (DECIDED + implemented)

The rule Brian chose: **the machine prints; agents handwrite.** Firm static
chrome; handwriting appears exactly where an agent authored the text. Wobbly
borders / feTurbulence / tape / tilt were explicitly REJECTED.

- Chrome prints: `--sans` body (15px), mono 600 region titles, uppercase
  letter-spaced counts, symmetric radius tokens (`--radius-*`, one value
  each), soft blurred shadows (no hard offsets), opaque `--region-bg`/`--card-bg`.
- Agents handwrite: `--hand` = vendored Caveat
  (`ui/public/fonts/caveat-latin.woff2`, SIL OFL, @font-face in styles.css).
  Used ONLY on `.session-card__agent-status` (16px) and the `.brand__name`
  wordmark. Never add it to chrome.
- Living states get rubber stamps: `.session-card__state--running` (green),
  `--requires-attention` / `--error` (brick), uppercase 9px chips, ±2°
  rotation, ink-fade mask. Passive states (`idle`, `starting`, `watching`)
  print quietly in mono. "starting" has no state modifier class by design.
- Accents: light keeps fountain-ink cobalt `#2653c5` (locked Gallery White
  identity); dark uses warm brass `#d8ab66` — cool blues in the dark ramp
  read alien and are banned. All 9 accent-derived dark tokens were swapped.
  Focus rings are 2px + 2px offset everywhere.
- Empty state is centered with a semibold title (was top-left 13px copy).
- `design-qa.md` has a Revision 2026-07-16 note superseding the Chalkboard SE
  fidelity requirement. Exploration mocks + before/after QC screenshots:
  `docs/ui-audit-2026-07-16/hybrid/` (g-synthesis.html is the final concept;
  `implemented/` holds real-app QC captures).

## 2. Settings: segmented theme toggle + directory autocomplete

- Appearance is a segmented radio group (`.segmented` in styles.css), radios
  named `appearance` so the existing FormData submit path is unchanged.
  Checked = filled ink. Dialog autofocus targets `input:checked` first
  (explicit two-step query — see gotchas).
- Both path fields autocomplete via a custom DS combobox (`ui/src/PathField.tsx`
  — the native datalist was replaced on 2026-07-17 because it renders OS
  chrome): mono option rows in a `.path-suggest` popover, arrows/Enter/Escape
  (Escape closes the popover, not the dialog), suggestions from
  `DirectorySuggestionsPort.suggest()` (`ui/src/directory-suggestions.ts`),
  Tauri impl invokes the Rust command `native_directory_suggestions`
  (src-tauri/src/lib.rs — zero new deps: ~ expansion, dirs only, hidden dirs
  only when the typed segment starts with ".", 12-item cap). The visual
  harness (`visual.tsx`) provides a static mock port. Gotchas: React's
  delegated onKeyDown never fires for input targets under happy-dom (PathField
  attaches keydown natively via ref), and `.settings-form` must stay
  `overflow: visible` so the popover can escape the dialog edge.
- Stale-response guard via a request counter ref in App.tsx; suggestion
  failures intentionally yield no suggestions (typing aid, not a feature that
  may error).

## 3. pr-medics context (examples/contexts/pr-medics/, live-verified)

Remote successor to pr-fleet, derived from Brian's Theo transcript
(2026-07-16-225707-…txt in ~/dev/theo/monorepo). Daemon-owned debounced PR
watcher; per-PR medic sessions doing real work on dev-brian via one-shot ssh
(clone at `~/beehive/repo_monorepo`, gh authed as brianjmeier); wake path
(3 consecutive snapshot failures → triage session that may patch the context);
typed audited GitHub mutations behind `githubMutations: "disabled"`.

Key pattern: Tend's `kind:"ssh"` execution strips the agent capability from
remotes, so medics run a **local relay** bridging `@tend-status` marker lines
from the ssh stream to the agent status API — that's how remote sessions
handwrite status. Verified live: watcher classified 15 open PRs, dispatched
medic #2862, status `medic #2862 on dev-brian: ci failing: ADR Approval Gate -
CONFLICTING - review REVIEW_REQUIRED` observed via `GET /v1/sessions`.
Everything was torn down (session archived, daemon killed, devbox snapshot
byte-identical to baseline); the GCE instance stop
(`gcloud compute instances stop dev-brian --zone=us-west1-a
--project=theoai-devservers`) was queued for Brian to run himself.

Before daily use:
1. Copy `examples/contexts/pr-medics/` → `~/.config/tend/contexts/`.
2. Installed Tend.app predates the SSH-execution commit (cf1d7f5d) —
   rebuild/reinstall for `kind:"ssh"` sessions (pr-medics itself doesn't need it).
3. Flip `githubMutations: "enabled"` only after watching classifications.
4. Optionally replace the read-only medic diagnosis with a real fix harness.

## 4. Landing page (site/index.html)

Single self-contained file (Google Fonts Caveat is the only external
resource). Embodies two-voices structurally; canvas mock mirrors the real app;
prefers-color-scheme for both ramps; responsive to 360px; reduced-motion safe.
Previews: site/preview-{1440,390}-{light,dark}.png. Known polish: leaf mark
reads ⌀-ish at 21px; "Step in" card bottom whitespace; needs download link/OG
meta when a distributable exists.

## 5. Gotchas discovered this session (do not relearn these)

- happy-dom `querySelector("input:checked, select, input")` ignores `:checked`
  in a selector list and returns the first input in document order. Query
  `input:checked` separately, then fall back (App.tsx autofocus effect).
- React's delegated `onChange` ALSO never fires for input targets under
  happy-dom (same delegation hole as onKeyDown) — and it fails deceptively: a
  controlled input's DOM value still shows what `fireEvent.input` set, so
  value assertions pass while state stays stale. Forms must read submitted
  values via `new FormData(event.currentTarget)` with named inputs (rename
  and reply forms in App.tsx both do this).
- `test-dom.ts` must export DOM constructors used in runtime `instanceof`
  checks; `HTMLInputElement` was added this session. TS-only casts don't need it.
- A settings-save render only flushes at waitFor's final poll under bun +
  happy-dom; `await act(async () => {})` after the Save click makes it
  immediate (App.test.tsx). The stall predated this session (~4s) and made the
  test straddle bun's 5s default timeout.
- The visual harness's fake `updateSettings` doesn't refresh
  `availableSettings`, so saving a theme there doesn't repaint — harness
  limitation, not a product bug. Use `?state=named-dark` to see dark.
- Devbox zellij is at `~/.local/bin/zellij` (NOT on non-interactive ssh PATH);
  `zellij list-sessions` silently no-ops. ~30 pre-existing sessions live
  there. Use full path and diff before/after snapshots when verifying cleanup.

## 6. Open items / not committed

- `examples/contexts/pr-fleet/` and `.playwright-cli/` are untracked
  pre-existing work from another session — left uncommitted deliberately.
- Task #4: Brian to run the gcloud instance stop (blocked for the agent by
  permission settings).
- Installed Tend.app rebuilt + reinstalled 2026-07-17 (tauri:build bundle swap,
  ad-hoc signed, leaf icon): daemon and UI now current — SSH execution,
  margin notes, session reply, and transport badge all live in the packaged
  app. The previous bundle is in ~/.Trash (Tend-old-*.app).
- Optional follow-ups: harness mock refresh for live theme-switch demo; brass
  accent vs amber warning-dot proximity in dark (accepted for now); landing
  page polish list above.
