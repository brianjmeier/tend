# UPK-543 — Health calls a lease failed only when its own stack is down

ID: UPK-543
Status: done
Landed: 23a615e0bd
Type: bug
Created: 2026-12-14
Project: upkeep
Priority: P1

## Why

On 0.1.77 and 0.1.78, Health reported a lease as failed while its stack was serving. A false failure wakes the holder for nothing and, where teardown follows a failure, ends a lease that was fine (UPK-542).

## How it is proved

Health distinguishes a stack that is down from a read it could not make, and says which it saw. Only a stack confirmed down for this lease's project is a failure. Regression with controlled answers: a slow read, a refused read and a neighbour's stack on the port each give their own answer, and none of them is a failure.

## Reports

Devbox, 11 filings. Last revision, report key prefix and build for each group

- 164 `54946ccfaa6d` (0.1.77)
- 165 `197f29031c15` (0.1.77)
- 166 `cbe7af482763` (0.1.77)
- 169 `086e639c0159` (0.1.78)
- 170 `1e4697bc059c` (0.1.78)
- 177 `bfefc5da1928` (0.1.78)
- 178 `feef24f2c88f` (0.1.78)
- 179 `341bc933b671` (0.1.78)
- 181 `40a9e72b3fb9` (0.1.78)
- 182 `29021bd4da00` (0.1.78)
- 183, key prefix to be supplied (0.1.78)

## Comments

14 December 2026. Reserved for Codex's Database lane, with UPK-541 and UPK-542.

14 December 2026. Landed in 23a615e0bd. Health counts a lease as missing only once its own project is confirmed down. A read it could not make is uncertain, and a neighbour on the port is named as one, never a failure. Leases that older builds recorded as failed are read back as resumable. Proof in `toolkits/databases/index.test.ts` and `toolkits/databases/lease.test.ts`.

14 December 2026, later. Revisions 177, 178, 179, 181 and 182 are more false health reports from 0.1.78, filed before the fix in 23a615e0bd was built. They are repeats of this ticket, not new cases. A filing from a build that carries 23a615e0bd would reopen it.

14 December 2026, later. Revision 183 is one more false health report filed before the fix.
