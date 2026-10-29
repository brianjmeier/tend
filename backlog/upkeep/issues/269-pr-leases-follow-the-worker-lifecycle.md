# UPK-269 — PR leases follow the Worker that holds them, and Brian can list and reassign them

ID: UPK-269
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-381. On dev-brian on 29 Oct, 25 of 63 PR leases were held by sessions, most of them idle: resting frontline Workers holding out-of-draft PRs waiting on review, returned background Workers holding Guest PRs (one held six RLS leases), a holder idle since 26 Oct, and eight leases with no holder and no reason. A lease was handed back only when the holder's model called `actions.workers.to_prs`. R-367 moved leases off exited holders, but resting, returned and archived holders still counted as live in `reconcileLeases` (`lib/pr-leases.ts`), and nothing listed, released or reassigned a lease, so the lead could only mail each Worker.

## What

- Workers stamps each lane's rest on its roster entry (`rested`: the transcript's last item time and the Worker's last words), once per rest, in the loop's reconcile; working again clears it (`lib/worker-rest.ts`).
- PRs reads each holder's lifecycle (`lease-io.ts`): running, idle (resting or returned, with since, last words and its standing supervisor) or archived. A wait PRs cannot read counts as running, so nothing is taken on a failed read.
- `reconcileLeases` rules: a resting holder of a PR out of draft hands the lease to PRs with its last words in the feed; a returned background Worker's leases go to its supervisor; on a draft a resting holder keeps the lease until a day at rest, is woken once, and if still at rest half an hour later the lease goes to its supervisor, or to PRs; an archived holder's leases go to its supervisor, or to PRs. A lease given up this way goes free when a session is asking for it, so code grants it to the asker. A resting Worker on a branch does not take a free lease.
- `actions.prs.leases` adds each holder's state (running, resting, returned, archived, stopped, the station, or "free: the next writer takes it") and since when it has been idle.
- `actions.prs.reassignLease { pr, to: <session id> | "prs" }`: Brian's press (the desk's "Give lease to…", which now offers Pull Requests and works on a free lease too), which the PRs lead holds and makes on his word. Anyone else is refused. The old holder and the new one hear it; it is fed.
- The desk's lease line says "free: the next writer takes it" and "held by idle <name> since <time>".
- "Came to rest without reporting" results carry the time the Worker came to rest (the last transcript item), not the time of the read, so inspect reports the real time.

## Comments

Landed in the commit carrying `Upkeep: R-381 · UPK-269`. Size: reload. Lifecycle moves do not mail the resting holder (that would wake it for a turn); the feed records them, and Safety's push refusal names the new holder.
