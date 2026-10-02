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
- After the claim, the claimed checkout catches up in the background: it fetches the branch's latest head and fast-forwards only while the Worker has changed nothing (same branch, same head, clean tree). If the Worker has committed or edited, the fetched ref is left for a quick `git pull`.
- A new spare is warmed in the background as before. A warm asked for while another runs now runs once after it, so a claim made mid-warm still gets a spare back.
- The in-memory fresh stamp is dropped: the claim no longer needs it, so nothing has to survive a restart.
- A spare of another branch (a PR head seeded from the default branch's spare) is still fetched at that branch during the claim, because without the fetch it would be on the wrong branch.

## Ref

- `examples/stations/brian/lib/workspace-spares.ts`, `lib/managed-workspaces.ts`
- `examples/stations/brian/lib/workspace-spares.test.ts`

## Comments

- 2026-10-02: Done. Claim time for the spare's own branch, measured on the Mac against `brianjmeier/tend` on GitHub, three runs each: before 2321 / 2329 / 2282 ms (the claim's fetch and reset, the restart case), after 34 / 26 / 27 ms. The background catch-up then took 2.6–5.4 s, after the Worker already had its checkout. The dev-brian trace of the monorepo claim before the change was about 9.5 s.
