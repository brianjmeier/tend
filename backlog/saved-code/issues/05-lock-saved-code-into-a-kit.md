ID: SC-05
Status: wontfix
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# Locking a session's saved code copies its exact bytes into a kit, on the person's press

**Why**: Q7 on the Tendy page: Tendy proposes, the person locks, and lock is a press. Saved code is disposable until then, and must never be on another session's path before it is locked.

**What**: `code.propose {name, kit}` opens a confirm ask: "Lock <name> (render, rev 3, sha …) into <kit>?" On allow, the station writes the exact bytes to `<kit>/code/<name>.<kind>.js` with a header naming who saved it and from which session. It refuses if the sha changed since the ask opened. Sprouts that read the kit can then use it (SC-03). The session's own record stays disposable.

**How**: The same ask-then-land shape as `replaceStation`/`landReplacement`: a digest on the ask, checked on landing. Needs the kit folder from TP-03.

**Ref**: `examples/stations/brian/stations/workers/replacement/station-replacement.ts:178-260`; TP-03 (`backlog/tendy-path/issues/03-delegate-takes-kit-and-reports-to.md`)

**Now**: A propose verb and a land, keyed by digest.

**Toward Tendy**: This is how a proposed scarf part becomes part of the scarf. A later `stationSource` → `replaceStation` → `landReplacement` carries a locked kit file into station code, on a second press.

## Comments

- 4 Dec: station app retired; what is still wanted, keeping a program past its Tendy on the person's press, is SC-13.
