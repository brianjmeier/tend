ID: AFTER-144
Status: done
Status was: todo
Landed: 6a824d2119
Type: bug
Created: 2026-11-30
Project: upkeep
Spec: [After the first install](../spec.md)

# A rename test in the compose suite fails once in a while

**Why**: 30 Nov: a builder saw the rename test that uses the name "Thistle" in `apps/daemon/src/compose.test.ts` fail once, and a reviewer saw the same on main (FD-R297). A test that fails once and passes on a rerun is a defect, never load (FD-R186).

**What**: The test passes every time, or the fault it shows in the daemon is fixed.

**How**: Run it alone many times to get the failing order of events; fix the cause, never the limit.

- 4 Dec: closed as landed. Brian, 4 Dec: "Close those 51." Evidence: 6a824d2119; the Thistle rename fix, under AFTER-179.
