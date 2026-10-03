# REL-15 — New worker takes the spare clone without waiting on a fetch

ID: REL-15
Status: done
Type: task
Created: 2026-10-02
Project: releases
Spec: none

## Why

Pressing New worker on dev-brian took about 9.5 s before the Worker had its checkout. Provisioning claims the standing spare monorepo clone, and that claim ran `git fetch --depth 1` and a reset whenever a background warm was in flight (the Workers loop warms every 60 s) or the station process had restarted, because the "fresh" stamp lived only in that process's memory.

Brian, 2026-10-02: "skip and fetch in background".

## What

- The claim takes the spare as it stands, with no fetch and no wait on a warm in flight.
- After the claim, background catch-up fetches the branch's latest remote-tracking ref only. It never changes the Worker's HEAD, branch, index or files, even when the checkout looks untouched; `git pull` is then quick.
- A warm builds a private generation and makes it claimable only after every mutating subprocess is reaped. The standing generation is immutable and remains available while warming runs. A queued warm replenishes the spare after a claim.
- The in-memory fresh stamp is dropped: the claim no longer needs it, so nothing has to survive a restart.
- A spare of another branch (a PR head seeded from the default branch's spare) is still fetched at that branch during the claim, because without the fetch it would be on the wrong branch.

## Ref

- `examples/stations/brian/lib/workspace-spares.ts`, `lib/managed-workspaces.ts`
- `examples/stations/brian/lib/workspace-spares.test.ts`

## Comments

- 2026-10-02: Done. Claim time for the spare's own branch, measured on the Mac against `brianjmeier/tend` on GitHub, three runs each: before 2321 / 2329 / 2282 ms (the claim's fetch and reset, the restart case), after 34 / 26 / 27 ms. The background catch-up then took 2.6–5.4 s, after the Worker already had its checkout. The dev-brian trace of the monorepo claim before the change was about 9.5 s.
- 2026-10-02: Independent behavior review through `946586f74` source-traced three regressions in the first fix: a warm subprocess keeps its cwd through rename and can rewrite the now-Worker-owned checkout; checking branch/head/status before `merge --ff-only` is not a custody fence; and catch-up failures were swallowed while `prepare` discarded the catch-up result. These were source findings, not executed old-code mutation probes.
- 2026-10-02: Corrected in `7db9c99e8`. Standing spares are immutable. Every warm remote-clones and reaps a private generation before a short filesystem-only publication handoff; claims never join network work. Whole warms and ref-fetches belong to the activation's existing `manage` lifecycle. Required storage, process, lifecycle and outcome ports carry every dependency; the activation composition root retains one namespace owner, with repository/branch-specific spare names and warm requests. After claim, fetch updates refs only, never the Worker's worktree. Failures and cancellation reach the existing station diagnostics, including primary, reaping and cleanup failures without replacing the primary error.
- 2026-10-02: Custody-safe claim time on the Mac, three isolated `brianjmeier/tend` GitHub clones: **27 / 27 / 26 ms**, compared with the original restart-case baseline **2321 / 2329 / 2282 ms**. This is clone-claim timing, not the entire New worker UI latency; dev-brian's post-fix monorepo timing remains unmeasured and no station was reloaded.
- 2026-10-03: Behavior evidence is through `ManagedWorkspaces.prepare`, private repositories and injected process/storage/lifecycle ports, with no real sleeps or user-state paths. A harmless process signals after acquiring its cwd, then writes a sentinel on release after the old standing generation has been claimed. It cannot write into either delivered Worker checkout. Tests also preserve branch/HEAD/index/files, expose failed fetch while claim succeeds, preserve the previous ready spare on warm failure, join cancellation before publication, retain aggregate failures, replenish a queued warm and deliver distinct checkouts to concurrent claims. Removing the reaping join let the cwd-held writer add its sentinel to the second delivered Worker; adding a background merge advanced the Worker's switched branch. Both deliberate mutations were restored. See [integration QA](16-followups-integration-qa.md) for gates and deployment limits.
- 2026-10-03: Local checkpoint adds `983890512` on top of `7db9c99e8`: warms skipped for a different repository/branch report `skipped`, not a false `ready`; the late-writer test proves custody through two public prepares, and focused fixtures bind controlled storage directly. Ten custody regressions and all 38 touched tests pass. Final examples gate: **2974 pass, four declared manual Linear skips, zero fail**. All remote operations are paused after safety denials; these corrective commits are local only. Setup mirror integration remains pending the examples owner's compatible required-IO baseline; no partial incompatible mirror was applied.
