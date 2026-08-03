# Between-arcs gate — Arc A

Status: claimed
Rule: spec.md "The between-arcs gate". Two Fable 5 passes over
`b7915990..HEAD`; verified findings fixed and green before Arc B's
first ticket is claimed.

## Review pass — 8 verified findings (4 repro'd live)

1. **MUST-FIX · duplicate ordering loses the running record**
   (context-hosting `computeWorld`). A late duplicate whose directory
   sorts before the running claimant wins the `seenIds` race with its
   never-running placeholder — title→id, draw→null, sessions→[] in the
   persisted document. With Arc B, that is session-record loss from
   dropping one mis-named directory. *Fix: a colliding id's desired
   entry comes from the running claimant regardless of sort order;
   placeholders only when no claimant runs. Test the unlucky order
   (running "zzz", late "aaa").*
2. **SHOULD-FIX · a superseded loop's straggler draw overwrites the
   new version** (activate() fire-and-forgets stop; the old handle
   stays live). *Fix: revoke the old activation's handle at
   reactivation — a `revoked` guard in makeTendHandle options; the
   stopped loop's catch already exits silently. Reconcile stays
   unblocked (no await on a possibly-hung run).*
3. **SHOULD-FIX · loop-failing survives a reload to a loop-less
   config** — its owner no longer exists, so it can never end. *Fix:
   the desired entry carries hasLoop; syncDocument strips loop-failing
   from preserved conditions when the activation has no loop.*
4. **SHOULD-FIX · build-skew verdict overwritten** — after
   onBuildSkew the stream keeps decoding; the next line either flips
   state back to ready (accepting a canvas from the wrong build) or
   re-collapses skew into retryable corruption. *Fix: onBuildSkew
   invalidates the stream attempt (streamAttempt++), so nothing after
   the verdict is heard.*
5. **SHOULD-FIX · discovery swallows every readdir error as "no root
   yet"** — EACCES/EIO reads as zero contexts and dismantles the
   canvas with no error anywhere. *Fix: ENOENT-only grace, everything
   else throws (loud reconcile death, per hosting's own rule).*
6. **NOTE · a throwing subscribe listener rejects an already-committed
   write and starves later listeners.** *Fix: per-listener isolation
   after commit; failures rethrown via queueMicrotask so they stay
   loud without failing the accepted write.*
7. **NOTE · storeAnswer failure answers a raw 500** instead of the §7
   speakable 400. *Fix: wrap the rpc branch's answer path in
   errorResponse(speakable).*
8. **NOTE · leave()'s stop chain has no catch** — a rejection skips
   socket+lock cleanup and the once-consumed SIGTERM. *Fix: best-effort
   cleanup on failure, exit non-zero.*

Verified clean (reviewer checked, no findings): writer tmp+rename +
revision monotonicity + accept semantics; invocation duplicates incl.
mid-run; envelope decode + opaque exemptions; coalescing sequence;
stale-revision drop; backoff math; parseEvery; defineContext gate;
fresh-bundle-per-activation; uds allowlist + caps + framing.

## Simplify pass

(report pending — applied fixes land with this gate's commit)

## Fix log

(filled as fixes land)
