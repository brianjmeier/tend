# Launch priorities

> Superseded in order by [the 2026-09-22 prioritization](prioritization-2026-09-22.md),
> which re-ranks every ticket after a spec review and accounts for the open PRs.
> The reasoning below still stands where that page does not contradict it.

Ranked 2026-09-16 from the ticket files, `main`'s history since 2026-09-09,
and the `.scratch/` evidence. The launch bar is the launch-decoupling spec's:
**a stranger installs and runs Tend** — one verified release, a page that gets
them to a first session, nothing personal in what they read, and a gate a
fix-and-install cycle can afford. Everything is ranked by how directly it moves
that bar and whether an agent can take it tonight without a decision from Brian.

The [README](README.md) index mirrors each ticket's `Status:` line; this page
is the ordering. Refresh both together.

## What the sweep found

- Seven core-stability tickets (CS-01–07) were done — every criterion checked,
  merged and reviewed — while the index still read ready-for-agent. Closed.
- Nine tickets had no index row (CS-08, DK-10–12, EFF-06, HR-03, UX-11,
  WB-06, WB-07). Added.
- LD-07's relay half (#186) and most of SDK-05 (#181, #198) had landed without
  their tickets moving. Recorded; LD-07 is now needs-info (below).
- 2026-09-18: a [Stations](stations/spec.md) project exists — sixteen new
  tickets (ST-01–16) from the Tiago and Nakul calls, the decided-render PoC and
  the determinism ruling, plus fifteen adopted ones. It is ranked as one unit
  and its internal order is Brian's to set; the lanes below do not yet place
  it.
- DK-03/04/06/07/10–12 and WB-02/03 say "built — evidence below" in their
  files. They await a closing pass, not work.

## Lane 0 — agent programs (Brian, 2026-09-16, ahead of Lane A)

Claude Code, Codex and OpenCode as agent programs beside pi, inspired by
t3code as a worked example. The path is [SDK-03](sdk-generality/issues/03-agent-program-transport.md)
(the transport contract, pi as the reference adapter, no pi names in the
daemon) and then [AG-01](cli-first-citizen/issues/01-first-non-pi-agent.md)
three times over. Decisions taken that night: Claude Code first, Codex
second, OpenCode third; agent permission prompts become Tend `request`
events. The provider owns its permission policy: Tend relays the program's
own modes and flags, never answers a permission request on its own, and
never turns approvals off by default (Brian 2026-09-20, #231 c5753176207,
superseding the night's first wording); Tend's tools reach the programs through the
credentialed `tend` CLI plus a guidance file, MCP later. The orchestration is
written as `.claude/workflows/agent-programs.js` (understand → three designs
judged → SDK-03 in four reviewed stages → adapters → morning report) and is
not started until Brian says so.

## Lane A — launch-critical, agent-ready

In order. Each is bounded and needs no product decision.

| Rank | Ticket | Why now | Size | First step |
| --- | --- | --- | --- | --- |
| 1 | [REL-02 — the alpha gate runs in minutes](releases/issues/02-fast-alpha-gate.md) | Brian's stated high priority; every install waits on it. Rule fixed 2026-09-16: inject time, fast-forward in tests, no timer mocks. | M–L | The per-file duration table the ticket asks for, then the `test:gate` split. |
| 2 | [LD-02 — getting-started for a stranger](launch-decoupling/issues/02-getting-started.md) | The page a stranger reads first. | S + S | The docs half (facts already gathered on the ticket), then the first-run `pi`/terminal check. |
| 3 | [LD-04 — personal vocabulary out of core and docs](launch-decoupling/issues/04-personal-vocabulary.md) | Strings a stranger sees. | XS | Thirteen strings and three comments, listed on the ticket; no test pins them. |
| 4 | [LD-05 — generalize the Mac/devbox roles](launch-decoupling/issues/05-machine-roles.md) | Research that unblocks the desk, config and builder tickets for a one-laptop user; a doc change. | S | Enumerate the machine shapes and append to DK-03, CFG-01, CB-02 and D-03. |
| 5 | [LD-03 — the relay as a chosen host](launch-decoupling/issues/03-relay-posture.md) | The default relay is Brian's account; a stranger needs the catalogue, the local host and the verify step. | M | The host catalogue and the local Bun host first; the verify step in Settings second. |
| 6 | [CH-02 — drain an in-flight turn on shutdown](chat-surface/issues/02-drain-on-shutdown.md) | The launch subset LD-06 named: a stranger's reply must not stop mid-sentence on upgrade. Builds on CS-01/CS-07, both done. | M | The bounded drain on CS-01's shutdown path, tested through CS-07's harness. |
| 7 | [SDK-05 — names are authored text](sdk-generality/issues/05-names-are-text.md) | One criterion left to confirm, then close. | XS | Reviewer confirms no shipped example encodes a key in `displayName`. |
| 8 | [CH-01 — chat components to the kit with pins](chat-surface/issues/01-kit-promotion.md) | The seam CFG-01 needs; launch subset per LD-06. | M | Move the presentational components; pin the props CFG-01 names. |

## Lane B — launch-critical, waiting on Brian

| Ticket | What only Brian can do |
| --- | --- |
| [REL-04](releases/issues/04-app-updates.md) | The in-app updater is built and unit-proven (2026-09-16); the installed N→N+1 proof waits on REL-01's key and first tag, plus the updater key, the rolling `updates` release and the repository going public (`docs/releases.md`, "One-time updater setup"). |
| [REL-01](releases/issues/01-configure-release-credentials.md) / [LD-01](launch-decoupling/issues/01-first-release.md) | Signing credentials in Actions secrets, then the first tag. Everything downstream (DMG, notarization, TestFlight, APK, the download step of getting-started) waits here. The one agent-side piece, per-platform independent uploads in `release.yml`, can be prepared before the tag. |
| LD-07 (closed 2026-09-23) | No longer waiting. LD-07b had landed as `df15b5ae` in #201 (2026-09-14) together with the sealed machine path. Brian's Mac-off ruling is filed as [LD-10](launch-decoupling/issues/10-phone-reaches-machines-mac-off.md). |
| [CS-08](core-stability/issues/08-worker-process-reaping.md) | The Linux proof on `dev-brian`. |
| [HR-03](human-requests/issues/03-failures-where-they-happen.md) | ~~Two decisions in the ticket's "Open decisions" (whether failed invocations leave Inbox for caller diagnostics; retention and the initial filter). High for launch — it is the stranger's first Inbox — and an agent can implement the day after the decision.~~ Decided 2026-09-23: a failed station action shows where it happened. There is no Inbox, so the retention and filter questions are void ([IR-01](inbox-revisit/issues/01-a-place-for-what-needs-you.md)). Now agent work. |
| [DK-09](desk/issues/09-one-way-in.md) | Ready-for-human as filed. |

## Lane C — ready, not on the launch path

Take after Lane A, or in parallel when a second agent is free. Grouped by
what unlocks the most: SDK-01 (spawn key, awaits — SDK-05 named it as the
reason names carry keys), SDK-07 (validate read — deletes the builder's
compiler copy), SDK-02/03/04/06; EFF-04 → EFF-05 → EFF-06 (the runtime's own
completion); CFG-01–04 (CH-01 first); CB-01/02, CA-01–04; WF-01–05; WC-02–04;
HR-01/02; SS-01–05; WB-01/04–07; UX-01–09; TEL-01–03; the desk remainder
(DK-01/02/05/08 read built in their files too — a closing pass).

## Lane D — final phase, paused, excluded

PERF-01–05 are the final phase by decision. UX-10/11 are paused by Brian
(2026-09-14). WC-01 is excluded from this delivery. (AG-01 was, until
2026-09-23; it is Lane 0 work, in PR #282.) CH-04/05/06 and
SS-05 wait on triage.

## Suggested order for a first agent night

1. REL-02 evidence: the whole-tree run with per-file timing, top 30 into the
   ticket, then the first split (the `test:gate` set and the shard runner)
   under the injected-time rule.
2. LD-04 and the LD-02 documentation slice — small, and both make the README
   true before anyone reads it.
3. LD-05 research and its doc change.
4. LD-03 catalogue and local host.

Nothing here is started; this page is the ordering, agreed before any build.
