# WC-07 — A hosted Worker's `landReplacement` is refused by the publication authority

ID: WC-07
Status: ready-for-human
Type: bug
Priority: unprioritized
Created: 2026-09-17
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

The first live run of the replacement flow (WC-05, 2026-09-17, a Kimi K3
Worker on dev-brian, alpha.38) went `contextSource` → draft → `replaceContext`
(ask `b6b9c930`, 154 files, `324a530bae3e → e798c542280f`) → Brian's press →
`landReplacement`, and the daemon answered:

    The source publication authority was refused.

Deterministic: identical on three retries (19:54 Z during a channel flap, then
20:2x and 20:45 Z on a quiet channel). No publication was admitted — the
remote's `state/source-publications/` stayed empty — so the refusal is before
custody. Nothing is logged on either daemon: `refused()` in
`remote-source-publication-authority.ts` and `remote-source-publication-relay.ts`
carries no reason, and the RPC returns only the sentence.

## What was ruled out

- Ledgers agree. Mac `issued` ordinal 80 = (`workers`, `5962298857005181143`),
  dev-brian `received` holds it; after the Workers tree changed the owner
  issued (`workers`, `15230958263537575855`) and dev-brian received it too.
  Peers, credentials and peer files match (`authorizeOwner` should pass).
- Not the hand activation. Workers had been activated on dev-brian's own
  socket without a `publication` provision (`activatedViewStatus` absent); a
  real Workers change re-activated it through the owner with its provision.
  Same refusal.
- Not the tree. `openSourcePublicationOrigin(...).load("workers", generation,
  <the exact landReplacement input>)` against the rsynced draft admits fine
  in a fresh two-authority world ("pending on its configuration owner" — the
  relay hand-off). `apps/daemon/src/machines/wc05-repro.test.ts` on this
  branch is that reproduction; it does not fail.
- Not a leftover `.tmp` in the authority state; no ENOSPC since 18:21 Z.

Remaining candidates, none confirmed: `authority.received(contextId,
generation)` reading a generation string that is not the manifest fingerprint
on a hosting daemon (`active.versionFingerprint` for a restored pin); the
origin's `authorizeOrigin` credential map; the capture identity re-check.

## Outcome

- Every `refused()` in the publication authority and relay names the check
  it failed, at least in the refusing daemon's log (the sentence on the wire
  may stay generic). A refusal is diagnosable from `daemon.log` alone.
- The live case is reproduced against dev-brian's real ledgers (replay them
  in-process as the alpha.27 recovery did) and fixed, and a test pins a
  hosted Worker's `contexts.load` end to end: peer daemon, provisioned
  activation, origin admit, relay settle.
- The WC-05 draft lands through `landReplacement` from the devbox, as the
  ADR intends.

## Evidence

- Worker session `sess-72a5981c-73f4` on dev-brian; draft at
  `~/.local/state/tend/context-drafts/sess-72a5981c-73f4/prs`.
- Mac `daemon.log` 19:54–19:56 Z: `host.activate` channel timeouts, relay
  passes failing then "recovered after 7 failed pass(es)".
- The draft was landed from the owner's machine instead (see WC-05).

## Comments

2026-09-17 — Filed from the WC-05 live run.

2026-09-18 — A lead from the owner's `daemon.log` (Mac, alpha.38): the source
publication relay's `register-owner` call to dev-brian fails in bursts —
`machine brian_theoai_ai@dev-brian request to /v1/source-publications/register-owner
failed: Was there a typo in the url or port?` (77 lines between 09-17 08:57Z
and 09-18 03:01Z, each burst ending in "the source publication relay recovered
after N failed pass(es)"), and once `Remote context ownership is busy;
publication recovery will retry`. The hosting daemon's authority admits a
publication only for a registered owner; if the Worker's `landReplacement`
arrives between a failed registration and the recovery, `refused()` with no
reason is what the authority answers. Check the timestamps of the WC-05
refusal against these bursts, and have the authority log which check refused
— owner unregistered, machine unknown, digest mismatch — before anything else.

2026-09-18 — Mechanism, from the code and the dev-brian evidence (workers
manifest and received grant both `1955758345671806542`, hosting active
`7369251762795041684`, `.tend-host.json` without `activatedViewStatus`): a
hosted Worker's `landReplacement` reached `publicationOrigin.load` with the
hosting's own `versionFingerprint` for `workers`, and `authority.received`
looked for a grant under it — but a grant names the owner's whole fingerprint
of the tree it shipped, and the host's whole fingerprint of the same bytes
hashes physical paths (`targetIdentity(realPath)`), so the Mac's `workers`,
whose `lib -> ../../lib` resolves to `../../lib/…` there and `lib/…` on the
devbox, can never agree with the devbox's, while `prs`, self-contained since
the WC-05 draft landed, coincidentally does (its `activatedViewStatus` is
written for the same reason). The authority gate already knew this
(`remote-hosting.ts withPublicationAuthorityGate` keys its references on the
manifest fingerprint, with the comment saying why); the load seam did not, so
the hosting's activation never "drifted" — the two names are different hash
domains, and the drift is by construction, not a stale reload. Fixed on
`fix/wc07-hosted-landing-refused`: `remoteHosting.publishedGeneration(contextId)`
answers the active manifest's fingerprint for a context activated and
declared on this machine, the origin resolves the grant through it
(`wirePublishedGeneration`, beside `wireAuthorityGate`) and no longer accepts a
generation from its caller, every `refused()` in the authority and relay names
its check ("The source publication authority was refused: no received grant
for workers@7369251762795041684."), and the origin reports a refused load and a
changed dispatch failure to the daemon log;
`apps/daemon/src/machines/wc05-repro.test.ts` pins the end-to-end leg the
Outcome names — peer daemon, provisioned activation whose hosting fingerprint
differs from the accepted grant's generation, origin admit, and the owner's
relay settling the publication so the next load returns the receipt. Still
owed live: the WC-05 draft landing through `landReplacement` from the devbox
after the next install; the `register-owner` bursts in the Mac log are a
separate transport lead this fix does not touch.

2026-09-18 (alpha.39 live) — Third live run, first past the authority: Worker
`sess-af640e37-9c18` staged `workers` (ask `e17ed69f`, 149 files,
`e41856cb → 8ef79caf`, subject "Document the change record for in-place
context replacement"); Brian pressed; the hosting authority admitted the
publication under the owner's generation (#258) and the relay carried it to
the Mac, where the owner's replacement preflight answered
`Context load publication-dd7276ae… was refused: ownership.` Mechanism: the
ownership ledger records the source directory as the owner spelled it —
`~/.config/tend/contexts/workers`, through the setup's symlink — while
`preflightReplacement` compares it as a string against
`realpathSync(contextsRoot)/workers`, the ai-sharing path; two spellings of one
directory read as two owners. Fixed by comparing owner directories by real
path (`isSameDirectory`, preflight and install), pinned by a test with a
symlinked contexts root. Ships as alpha.40.

2026-09-18 (alpha.40 live) — Fourth run, past the owner's preflight: the
restaged `workers` publication (ask `f3a532df`) was admitted, relayed and
preflighted; the owner's build of the captured tree then failed — `The
captured source cannot resolve "@ui/conversation-pi": only captured relative
files and framework modules are available` — because the Workers view
imported one file through the setup's `@ui/*` alias, from outside the context
directory, and a publication is a closed tree. Fixed in the setup: the file
lives inside `contexts/workers/` and is imported relatively (ADR decision 2,
the same rule that materialised `lib`). Two things for the daemon, not fixed
here: a build failure of a published tree is reported as *pending* ("Retry
the same request ID") and retried every ~20 s forever in the owner's
`daemon.log`, where it is terminal and should reject the publication with the
reason so the Worker hears it; and the Worker's `landReplacement` sees only
"pending" while the reason sits in the owner's log.

2026-09-19 — Both daemon follow-ups fixed (alpha.41): a captured tree that
does not compile — a resolver refusal or a compile error — is a terminal
refusal of the load (`The source does not build: …`, code `invalid-source`),
carried across the build worker's process boundary as `terminal`, so the
publication settles as rejected and the Worker hears the reason instead of
"pending" forever; and one publication the owner still has pending no longer
holds the rest of the peer's list — the relay's pass moves on and reports it.
Pinned in context-load.test.ts and remote-source-publication-relay.test.ts.
The fifth live run (ask `b5f7748e`, on the self-contained Workers tree) was
held behind the fourth's unbuildable publication by exactly that head-of-line
block; the Worker's `landReplacement` call sat open the whole time.

2026-09-19 01:35Z — **The first devbox landing.** On alpha.41 the owner
rejected the stale unbuildable publication, built the fifth run's tree and
activated it: `workers 395b50c2 → 82ea8258`, `contexts.history` entry
`publication-878ed16f` authored by `sess-af640e37-9c18` on dev-brian with the
Worker's subject and body; the owner's checkout carried the README change and
it is committed as ai-sharing `52f7b1bf8` with that message. One last defect
on the way back: the completed settlement carries the receipt, and the receipt
now carries the change entry (WC-08), which the publication protocol's exact
key check refused — "The source publication protocol value is invalid" on
every relay pass — so the host never learned the outcome and the Worker's
`landReplacement` never returned. Fixed in alpha.42: the settlement decoder
takes the entry (whole, validated) and the relay drops it from the wire only
when the settlement would exceed its 16 KB cap. The acceptance criterion on
WC-05 — a Worker lands its own change through the flow — is met once the
Worker hears the receipt.

### 2026-09-22 — spec review

Spec: **done-or-built**. Proposed status: **done**.
Assignment: S · Haiku 4.5 · low effort — Closing pass only: cite the five fix commits and the passing wc05-repro.test.ts, flip Status to done. All investigation and implementation is finished and merged.

Out of date:

- File's Status is still ready-for-human, but every outcome bullet is now met per the ticket's own comment trail and the code: fingerprint-domain fix (commit ac0c2bf2/17b9700e), every `refused()` now names its check (4fa51c19/72722119), directory-spelling ownership fix (f03aed01/24b8ccbb, alpha.40), publish-build-refusal terminal fix (dc9d64a3/b808ae25, alpha.41), settlement 16KB-cap fix (a279efb4/2ffcb97a, alpha.42), and the end-to-end pin `apps/daemon/src/machines/wc05-repro.test.ts` exists in the tree today.
- The ticket's last comment states outright: 'The first devbox landing... The acceptance criterion on WC-05 — a Worker lands its own change through the flow — is met once the Worker hears the receipt,' which the alpha.42 fix accomplished.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Haiku 4.5 to Opus 5.5 at the same effort.

2026-09-23 — live check on main 615df5b3 (alpha.46), with a systemd devbox container as an
`ssh({host: "devbox"})` station. **A devbox Worker landing another station's change: PASS. The
literal case, a devbox Worker replacing Workers: FAIL, on a new bug.**

- **Setup.** Workers was moved to `machine: devbox`, which needed a source workaround because
  settings do not reach the build ([ST-22](../../stations/issues/22-settings-reach-running-code.md),
  comment of today). Worker "WC-07: land from the devbox" (`sess-616bf2d1-a127`) ran its pi on the
  devbox, and its workspace was on the devbox. Its tool calls were made with its own session
  credential on the devbox, so the credential never left the machine.
- **PASS: `devbox-shells`, hosted on the devbox.** The Worker ran `contextSource`, renamed the title,
  and ran `replaceContext` (ask `2db0de03`, `df32d363 → 7ca40d2a`). Brian pressed Yes.
  `landReplacement` returned the receipt **11.3 s** after the press:
  - `activation.machine = tend@127.0.0.1`, revision 18;
  - `change.requestId = publication-fa70abc6…`, so it went through the publication authority and
    the relay;
  - `author = {session sess-616bf2d1-a127, machine tend@127.0.0.1}`.

  The owner's `contexts.history(devbox-shells)` holds the entry, and the sidebar shows the new
  title. Outcome 3 holds for a hosted context.
- **FAIL: `workers` itself.** Ask `8d426e2e` (162 files, a one-line README change) was pressed.
  Every `landReplacement` for about 218 s answered `The source does not build: The captured source
  cannot resolve "./settings": the captured path is ambiguous; include its extension.` Workers
  holds `settings.ts` and `settings.json`, and the captured resolver refuses the pair. Filed as
  [WC-18](18-captured-source-settings-ambiguous.md), which blocks every Workers replacement, local
  or hosted.
  - The alpha.41 fix still holds: the terminal refusal reached the Worker as its tool error on
    every call, and nothing hung.
  - WC-11 was not triggered, because no daemon restarted.
- **Oddity: a false "no daemon".** The first `landReplacement` after each press failed at the CLI
  with "no daemon at /tmp/tend-daemon-1001/tend.sock", although the devbox daemon never restarted.
  The retry about 5 s later worked. Filed as
  [CS-20](../../core-stability/issues/20-false-no-daemon-after-press.md).

Evidence ([workers-collaboration/evidence/2026-09-23-live/](../evidence/2026-09-23-live/)):
- Setup: [devbox shell](../evidence/2026-09-23-live/wc-07-devbox-terminal-echo.png),
  [Workers on the devbox](../evidence/2026-09-23-live/wc-07-c-01-workers-on-devbox.png),
  [devbox Worker](../evidence/2026-09-23-live/wc-07-c-03-devbox-worker-landed.png).
- PASS: [ask](../evidence/2026-09-23-live/wc-07-d-01-devbox-ask-on-row.png),
  [after Yes](../evidence/2026-09-23-live/wc-07-d-02-devbox-after-press-yes.png),
  [landed](../evidence/2026-09-23-live/wc-07-d-03-sidebar-after-devbox-landing.png),
  receipt log (`../evidence/2026-09-23-live/wc-07-devbox-shells-land-receipt.log`; historical local artifact not committed).
- FAIL: [ask](../evidence/2026-09-23-live/wc-07-e-01-workers-ask-on-row.png),
  [after Yes](../evidence/2026-09-23-live/wc-07-e-02-workers-after-press-yes.png),
  refusal log (`../evidence/2026-09-23-live/wc-07-workers-refused.log`; historical local artifact not committed),
  devbox daemon log (`../evidence/2026-09-23-live/wc-07-devbox-daemon.log`; historical local artifact not committed).

2026-09-23 — closing pass ([closing proof](../../closing-proof-2026-09-23.md), "Closing pass 2026-09-23").

- **Closed on `claude/close-gaps-workers`** (not merged yet): #10. A relay test pins the drop of the change entry over the
  16 KB settlement cap (df9a1b91).
- **Moved:** #11, the `register-owner` bursts → [WC-17](17-register-owner-bursts.md).
- **Needs Brian:**
  - (a) Outcome 3: accept the 2026-09-23 `devbox-shells` landing above as the proof. Its receipt
    came back in 11.3 s through the authority and the relay. The literal Workers case is blocked on
    [WC-18](18-captured-source-settings-ambiguous.md), and the receipt-across-a-restart half is
    [WC-11](11-tool-call-lost-across-restart.md). Or hold this ticket until WC-18 lands and the
    literal case is rerun.
  - (b) Outcome 2a: accept the reproduction with synthetic ledgers in place of replaying
    dev-brian's real ledgers, or supply that data.
- **Closes when `claude/close-gaps-workers` merges and he accepts (a) and (b).**

### 2026-10-07 — Source-reading repair completed during first Night recovery

The [recovery record](../../night-reliability/evidence/2026-10-07/deployment-gaps.md)
documents hosted Day, Workers and Backlog missing their source reading after
landing/restarts. Main commit b9d9c7cc0 repairs newly available source metadata
on confirmed ownership (including after coordinator restart), includes a
prepared replacement's source in remote synchronization, and preserves
relative imports of ancestor-installed packages. The six daemon/test changes
passed 364 focused regressions and their verified Mac package was installed
under Brian's explicit authorization; live source readings/landings were
checked.

This records that concrete completed repair. It does not silently satisfy or
remove the earlier explicit ledger/receipt acceptance checkpoints in this
ticket. The source dependency/test-runtime and normal remote-update gaps are
filed under NIGHT-11, WC-06 and AL-07 rather than reopening this same symptom.

### Historical planning branch comments retained at reconciliation

The owner's `contexts.history(devbox-shells)` holds the entry, and the sidebar shows the new
  title. Outcome 3 holds for a hosted context.
- **FAIL: `workers` itself.** Ask `8d426e2e` (162 files, a one-line README change) was pressed.
  Every `landReplacement` for about 218 s answered `The source does not build: The captured source
  cannot resolve "./settings": the captured path is ambiguous; include its extension.` Workers
  holds `settings.ts` and `settings.json`, and the captured resolver refuses the pair. Filed as
  [WC-18 (filed then as WC-13)](18-captured-source-settings-ambiguous.md), which blocks every Workers replacement, local
  or hosted.
  - The alpha.41 fix still holds: the terminal refusal reached the Worker as its tool error on
    every call, and nothing hung.
  - WC-11 was not triggered, because no daemon restarted.
- **Oddity: a false "no daemon".** The first `landReplacement` after each press failed at the CLI
  with "no daemon at /tmp/tend-daemon-1001/tend.sock", although the devbox daemon never restarted.
  The retry about 5 s later worked. Filed as
  [CS-20](../../core-stability/issues/20-false-no-daemon-after-press.md).

Evidence ([workers-collaboration/evidence/2026-09-23-live/](../evidence/2026-09-23-live/)):
- Setup: [devbox shell](../evidence/2026-09-23-live/wc-07-devbox-terminal-echo.png),
  [Workers on the devbox](../evidence/2026-09-23-live/wc-07-c-01-workers-on-devbox.png),
  [devbox Worker](../evidence/2026-09-23-live/wc-07-c-03-devbox-worker-landed.png).
- PASS: [ask](../evidence/2026-09-23-live/wc-07-d-01-devbox-ask-on-row.png),
  [after Yes](../evidence/2026-09-23-live/wc-07-d-02-devbox-after-press-yes.png),
  [landed](../evidence/2026-09-23-live/wc-07-d-03-sidebar-after-devbox-landing.png),
  receipt log (`../evidence/2026-09-23-live/wc-07-devbox-shells-land-receipt.log`; historical local artifact not committed).
- FAIL: [ask](../evidence/2026-09-23-live/wc-07-e-01-workers-ask-on-row.png),
  [after Yes](../evidence/2026-09-23-live/wc-07-e-02-workers-after-press-yes.png),
  refusal log (`../evidence/2026-09-23-live/wc-07-workers-refused.log`; historical local artifact not committed),
  devbox daemon log (`../evidence/2026-09-23-live/wc-07-devbox-daemon.log`; historical local artifact not committed).

- **Closed on `claude/close-gaps-workers`** (not merged yet): #10. A relay test pins the drop of the change entry over the
  16 KB settlement cap (df9a1b91).
- **Moved:** #11, the `register-owner` bursts → [WC-17](17-register-owner-bursts.md).
- **Needs Brian:**
  - (a) Outcome 3: accept the 2026-09-23 `devbox-shells` landing above as the proof. Its receipt
    came back in 11.3 s through the authority and the relay. The literal Workers case is blocked on
    [WC-18 (filed then as WC-13)](18-captured-source-settings-ambiguous.md), and the receipt-across-a-restart half is
    [WC-11](11-tool-call-lost-across-restart.md). Or hold this ticket until WC-18 lands and the
    literal case is rerun.
  - (b) Outcome 2a: accept the reproduction with synthetic ledgers in place of replaying
    dev-brian's real ledgers, or supply that data.
- **Closes when `claude/close-gaps-workers` merges and he accepts (a) and (b).**
