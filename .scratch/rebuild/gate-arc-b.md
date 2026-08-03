# Between-arcs gate — Arc B

Status: resolved
Rule: spec.md "The between-arcs gate". Two Fable 5 passes over
`effa08c2..HEAD` (headless — the Agent tool's fork failure recurred).

## Simplify pass — applied, verified together with the fix commit

`condition-narration.ts` (new): the one narration helper, per-kind
ownership by construction — loop-host, session-host, and hosting each
wrap it with only their own kind. session-host gained requireSession /
requireOwnership / mintToken / withCredential; procedures gained
expectOnly; terminals share environmentWords; tauri-client hoisted its
repeated sentence; the mid-file import in tend/index hoisted. Net −104
lines + the 53-line module. Deliberate non-changes pinned in the
report and in-code (guarded wrappers stay enumerated; expect*
duplication across worlds stays; public tend/terminals surface stays).

## Review pass — 11 verified findings (6 repro'd), all addressed

1. MUST-FIX — a duplicate-id standoff with no running claimant erased
   the dormant record (sessions, draw, title). Fixed: every desired
   entry preserves the document's record; placeholders keep last-known
   titles. Pinned: "a duplicate standoff over a dormant record keeps
   its sessions (§11)".
2. MUST-FIX — adapterFor preferred the context's adapter even when its
   Terminal.id differed from the session's recorded universe. Fixed:
   the recorded id is the arbiter; the context instance answers only
   when it matches. Pinned (F2).
3. MUST-FIX — archive/restore validated outside the writer: a kill in
   the adapter window was undone; double-restore duplicated. Fixed:
   commit-time authority inside the write callbacks. Pinned (double
   restore + gated-kill archive).
4. SHOULD-FIX — move's ownership wall now re-checked at commit. Pinned.
5. SHOULD-FIX — a refused revive/spawn commit now kills the terminal
   session it already spawned (orphan with credentials). Pinned.
6. SHOULD-FIX — the daemon's attach refusal reaches the person; the
   shell's native detail stays behind the fixed sentence. Two catch
   scopes, tested both ways.
7. SHOULD-FIX — credential rides argv through /usr/bin/env: hazard
   comment pinned in terminals.ts, scoped into ticket 17 (must land
   before machines).
8. NOTE — kill with a gone adapter now removes the record loudly
   (§11's promise) instead of refusing forever.
9. NOTE — attaching a dead session refuses: "revive it first" (corpse
   resurrection lesson). Pinned.
10. NOTE — the invocation store is bounded (512 newest; oldest evicted;
    retries within the window replay). Pinned with a 520-call test.
11. NOTE — adapter narrations clamp like the others; clampDetail's
    fallback is now the caller's own sentence.

Gates at close: 342 bun / 0 fail · tsc clean · both builds ·
61 cargo / 0 fail.
