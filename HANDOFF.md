# Tend handoff — 2026-07-17: daemon homes, parked pending QC

Session scope: the **daemon homes** project — full remote daemon residency,
replacing the old `kind:"ssh"` session-forwarding model. Direction, plan, and
all four of Brian's decisions are locked (`docs/remote-daemon-plan.md`); the
binding per-phase contracts are `docs/remote-daemon-briefs.md`. Phases 1–4 and
6 are implemented, reviewed, and committed on **local main (nothing pushed)**.
Built Fable-briefs → Opus-implementers → Fable-review, one commit per phase.

Gates at handoff (run from `tend/`, never the repo root): `bun test` 509 pass /
0 fail · `bun run check-types` clean · `cargo test` 86 pass / 0 fail ·
`cargo check` clean.

Previous handoff (two-voices identity, settings UX, pr-medics, landing page)
is superseded by this one; its still-binding rules are carried in §4–§6 and
the rest lives in git history (`git log HANDOFF.md`) and memory.

## 1. What landed (commits on local main)

- `2460d49b` **Phase 1 — homes model.** `remoteHomes` in settings (validated
  ssh aliases, ≤8); per-home `ssh -N -L <local.sock>:.tend/tend.sock <host>`
  tunnels (plain ssh — the ensure loop is the retry mechanism, autossh
  rejected); per-home canvas streams; merged snapshots with `home` affiliation
  + monotonic revision; entity→home RPC routing; unknown/malformed homes
  rejected at the bridge so the webview can never pick a socket path.
- `e8a1aa48` **Phase 2 — terminals over ssh.** Attachment registry keyed
  `(host, id)`; PTY runs `ssh -t -o BatchMode=yes <host> -- sh -lc '…zellij
  attach…'`; `$(id -u)` defers to the remote shell so `ZELLIJ_SOCKET_DIR`
  matches the daemon's `/tmp/tend-zellij-<uid>` convention; id charset
  enforced on both sides of the quoting boundary.
- `980320a9` **Phase 3 — provisioning + supervision.** `build-sidecar.ts
  --all-targets` cross-compiles linux daemons into `src-tauri/resources/`;
  `native_home_provision` staged pipeline (probe-ssh → detect-arch →
  create-root → push-binary → start-daemon → verify-health), pure argv +
  injected runner, stops at first failure, never deletes anything remote;
  ensure loop issues the lock-guarded one-shot start-daemon once per grace
  window (self-heal after remote reboot); Settings "Remote homes" section
  (status dots, add/remove, "Set up" staged progress) with live stream
  reconciliation on save.
- `69b362aa` **Phase 4 — offline polish.** Unreachable homes retain their last
  snapshot behind a hand-voice `unreachable` stamp with mutating actions
  disabled and client-side RPC fail-fast; visibility-gated 30s re-ensure loop
  (homes never park permanently); "while you were away" margin note for
  sessions that flipped to requires-attention during an outage, pruned as each
  resolves; shell-assigned wire fields (`home`, `unreachable`,
  `attentionWhileAway`) rejected by decoders if they ever arrive on the wire.
- `acbabd98` **Phase 6 — quality pass.** Shared `src-tauri/src/ssh.rs`
  (BatchMode base + single-quoted `sh -lc`; tunnel stays separate — different
  shape); `TendSettings::has_remote_home` as the one membership predicate;
  new coverage: per-stage provisioning failure, tunnel-respawn-past-threshold,
  reconnect merge ordering, one-write add+remove reconcile, attachment routing
  across status flips. The tauri-client federation extraction was evaluated
  and REJECTED (tangled seam) — don't relitigate without new evidence.

Review-caught bugs, all the same species (**reporting thresholds, never retry
caps** — keep this invariant): tunnel-latch deadlock (phase 1), daemon starts
showing "connecting" forever (phase 3), recovery budget burned before a
newly-added home had a tunnel (phase 3). All pinned by regression tests.

## 2. PENDING QC — none of this has been seen or run for real

Unit/contract coverage is thorough, but:

1. **No visual QC.** The new surfaces have never been eyeballed: Settings
   "Remote homes" section, home badge on context regions, `unreachable` stamp,
   "while you were away" margin note. Fixture state exists:
   `/visual.html?state=homes` (vite on 5173). QC against the two-voices rules
   (§4) before shipping.
2. **No release build/install.** `/Applications/Tend.app` predates daemon
   homes entirely. `bun run tauri:build` now also cross-compiles two linux
   daemons (first run downloads bun targets — slower, needs network).
3. **Phase 5 never ran — blocked on the devbox.** No tunnel, provision,
   remote terminal, or federated canvas has ever touched a real remote.

## 3. Resume recipe (phase 5, needs dev-brian)

1. Brian starts the box: `gcloud compute instances start dev-brian
   --zone=us-west1-a --project=theoai-devservers` (permission rules block the
   agent from gcloud — Brian runs it, e.g. via the `!` prefix).
2. `bun run tauri:build` + install (binary-swap + `codesign --force --deep
   --sign -`; recipe in memory `tend-install-flow-and-ui-gotchas`).
3. In Settings → Remote homes: add `dev-brian`, hit "Set up", watch the six
   stages. Devbox facts (memory `tend-pr-medics-e2e`): zellij at
   `~/.local/bin` (login PATH only — why every remote command is `sh -lc`),
   gh authed as brianjmeier, Theo clone at `~/beehive/repo_monorepo`, many
   pre-existing zellij sessions.
4. Live-verify: a context on the devbox home renders on the canvas; terminal
   attaches; agent capability works natively (set-status from a remote
   session — no relay); close the laptop lid, reopen, watch re-ensure +
   reconcile; kill the remote daemon and watch self-heal.
5. Then per `remote-daemon-briefs.md` phase 5: migrate
   `examples/contexts/pr-medics/` to a plain context in the devbox home's
   `~/.tend/contexts/` (delete the `@tend-status` relay), deprecate
   `sessionExecution kind:"ssh"` in the context-builder prompt, update docs +
   memory. Stop the box afterward (Brian runs the gcloud stop).

Until then, pr-medics keeps working as shipped 2026-07-16: `kind:"ssh"`
execution + local relay bridging `@tend-status` marker lines (live-verified;
details in memory `tend-pr-medics-e2e`). Don't break it before phase 5.

## 4. Standing rules (carried forward, still binding)

- **Two voices:** machine prints (`--sans`/`--mono`, symmetric radii, soft
  shadows); agents handwrite (`--hand` = vendored Caveat) ONLY on
  agent-authored text + wordmark. Stamps for living states; passive states
  quiet mono. Light accent cobalt `#2653c5`, dark accent brass `#d8ab66`
  (cool blues banned in dark). The `unreachable` stamp and margin notes are
  hand voice (world state the user must notice); all provisioning UI is
  machine voice.
- Run every bun command from `tend/`. Subagents must not
  commit/push/install dependencies.
- Never kill a running Tend.app casually (it may own live session PTYs).

## 5. Gotchas (do not relearn)

- happy-dom: React delegated `onKeyDown` AND `onChange` never fire for
  `<input>` targets (native listener via ref / `onInput`; read submits via
  `FormData`); `querySelector` selector lists ignore `:checked` (two-step
  query); `await act(async () => {})` after settings Save clicks; no fake
  timers — waits are injected as promises (see `waitBeforePeriodicReensure`).
- `test-dom.ts` must export DOM constructors used in runtime `instanceof`
  checks (`HTMLInputElement` already added).
- Monorepo-root `bun test` runs other projects' suites — always cd `tend/`.
- Visual harness's fake `updateSettings` doesn't refresh `availableSettings`
  (no live theme repaint there) — harness limitation, use `?state=named-dark`.

## 6. Open threads beyond phase 5

- Agent boards: decisions 1–2 in `docs/agent-boards-plan.md` still Brian's to
  make (decision 3 dissolved — remote homes give native capability). Demo
  prototype done; "make it real" plan ready once decided.
- `home-daemon-outdated` version gate: skipped in phase 3 (probe folds a
  version mismatch into Ambiguous; verify-health still fails on it, re-push
  fixes it). Revisit only if a real mismatch bites.
- Landing page (`site/index.html`) doesn't mention daemon homes yet; earlier
  polish list (leaf mark at 21px, "Step in" card whitespace, OG meta) stands.
- Correction: the phase 3 commit's `git add -A` accidentally swept in two
  previously-untracked items. `.playwright-cli/` (scratch snapshots) was
  untracked again and gitignored; `examples/contexts/pr-fleet/` (another
  session's pr-medics predecessor, tests passing) was kept tracked — excising
  it mid-history would need a rebase, and it's coherent example code. Its
  authorship predates the daemon-homes work despite the commit it rode in on.
- `src-tauri/resources/tend-daemon-*` (cross-compiled linux daemons) are
  gitignored like the darwin sidecar binaries.
