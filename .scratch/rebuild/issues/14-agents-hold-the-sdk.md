# 14 — Agents hold the SDK

Status: resolved
Blocked by: 09, 10
Plan: §5 (direct reach, how agents hold it), §7 (tools route), §2
(Credential, Program adapter)

The derived tool surface, scoped by identity.

## What must be true

- Tool schemas written once as data beside the `Tend` interface and
  pinned equal to it by test — one list read twice (§12).
- `tools` answers the caller's scoped subset: direct reach (own card
  slot, kill self, owning context's commands — resolved at call time)
  plus command tools from their declared `input`.
- The daemon stamps each write into its author's slot and enforces
  reach from the token; a call without a token is the user (every verb,
  every context).
- The pi program adapter salvaged from the archive: reads the
  credential, registers the tools, watches the stream, re-registers on
  move.
- The agent slot wears the hand end to end (12's convention, proven
  from a real agent write).
- `curl --unix-socket` remains a complete integration — asserted by a
  test speaking raw wire with only the credential.

## Answer

One typed `TEND_TOOL_DEFINITIONS` list now names and describes the public
`Tend` verbs, drives their strict runtime decoder, and constructs the
procedure namespace. Standard schema constraints state the existing display-
name and launch laws exactly; context-side SDK spawn projects the same
definition, so it cannot bypass the wire contract. Active command declarations
supply their one schema to both dispatch validation and the `tools` projection,
and dynamic schema/input records are inert null-prototype data. The tokenless
user sees every verb and live command;
an authenticated agent sees only self kill, its own card draw, and commands of
its durable current owner.

Bearer credentials fail closed. Stored replay identities are structurally
tagged, so arbitrary user ids and agent ids cannot share a namespace. Agent
keys contain a one-way credential epoch, exact procedure, and invocation id —
never the raw token. An exact
stored, completed, or in-flight retry can recover its answer after self-kill,
while every miss resolves current durable identity and scope immediately
before new execution. Stale and unknown credentials cannot enter another
procedure or do new work. Direct writes reuse `SessionHost`: agent self writes
recheck their token against the same session record inside the serialized
commit, independent of ownership moves; kill additionally rechecks the
terminal incarnation. Context writes retain their ownership wall. Command
execution separately checks the durable current owner at its hosting boundary.

The two globally open reads, `sessions.archived` and `sessions.attach`, are
classified by exact route before bearer parsing. They ignore absent, valid,
malformed, wrong-scheme, unknown, and stale Authorization values alike and use
the socket holder's open/user invocation namespace. Their successful results
and procedure-level refusals are therefore header-independent. `tools` remains
caller-scoped, and direct, command, and host writes still fail closed for every
invalid credential state.

The internal Pi adapter source reads only the injected socket and credential,
discovers scoped tools, registers their exact schemas, invokes the private
dotted procedure with Pi's call id, and follows moves through the canvas
stream. Each connection owns and aborts discovery. A snapshot fails closed for
Tend-owned tools while preserving non-Tend tools; transient discovery retries
with coalesced, capped exponential backoff until the current surface is known.
Stale work cannot register after shutdown/restart, stable tools reuse their
registrations, and bounded Pi names carry a readable stem plus a 128-bit
suffix. The exact tested source is embedded in the daemon; this ticket does
not install or mutate a launchable Pi profile.

Real Unix-socket acceptance covers literal HTTP discovery and draw using only
socket plus credential, the default card's hand slot, command reach across a
move, revived credential epochs, and a lost self-kill response replayed
exactly without restoring stale authority. The final-review repair additionally
pins caller-namespace collision, schema/runtime parity, prototype command
fields, abort-owned discovery, and transient move-refresh convergence. A final
simplification pass found and repaired two further boundary defects: command
results now preserve prototype-named own fields recursively through JSON
normalization, and cyclic results get the established speakable JSON refusal
instead of overflowing the stack while BigInt, function, and `toJSON` errors
keep their existing semantics. Each encountered value invokes `toJSON` at most
once, including self-returning or hook-bearing replacement objects, while
nested values retain their own hooks. The final repair supplies JSON's exact
property key on every such call: `""` at the root, the object property name,
and the string array index. A distinct replacement's own hook is not re-entered
at that replacement root; nested hooks and shared references still receive
their own keys, and true cycles still refuse. The pass also centralizes dynamic
command routing, removes duplicated raw-wire fixture construction and an
unused legacy name validator, and pins
the command decoder's established refusal copy, precedence, and schema-defined
key order. The command decoder and atomic reload-receipt transform remain
separate from superficially similar helpers because their public-error and
transaction/pruning laws differ.

A mandatory fresh pass over the second repair found one more JSON-faithfulness
defect family test-first. The normalizer snapshotted property values before it
serialized earlier properties, so a later getter could observe state from
before an earlier `toJSON` hook. It also read a distinct replacement's hidden
`toJSON` getter even though that replacement-root hook must be suppressed.
The walk now owns ancestry in one local closure, snapshots keys only, reads
each value in JSON order, and never inspects a suppressed replacement hook
unless `toJSON` is itself an enumerable property reached in ordinary key
order. This removes the intermediate entries allocation. Exact key passing,
one hook call per encounter, self-return, nested/shared hooks, arrays, Date,
prototype fields, true cycles, BigInt/function paths, thrown hooks, and draw's
separate `JSON.stringify` preflight remain unchanged and green.

A third independent review found and repaired the last two boundary defects
test-first. Direct agent draw and kill no longer treat the context captured
during request routing as authority: a queued self draw follows the unchanged
session/token to its destination and writes the agent slot, while an
adapter-held self kill removes that same moved incarnation after the external
kill. Context verbs and commands remain current-owner-bound, and mismatched or
revived credentials still fail closed.

Command-result normalization now invokes the original value's `toJSON` first,
then unboxes genuine Number, Boolean, String, and BigInt wrappers through
captured intrinsic `valueOf` calls. This works across realms and ignores a
wrapper's spoofed `valueOf`; boxed BigInt therefore reaches Tend's deliberate
bigint refusal. Arrays snapshot length once and walk indexed properties with a
plain loop, preserving holes and inherited indices without consulting public
`map`, iterators, or species. Direct, hosted, and real-UDS regressions pin the
valid wire shapes and refusal path alongside all prior hook, cycle, Date,
prototype-field, getter-order, and draw-preflight laws.

A mandatory fresh simplification pass then found two remaining hook/parity
edges test-first. First, the array paint walk consulted public property
presence before reading each value, unlike JSON, so a valid actual-array proxy
could fail solely through its `has` trap. The walk now reads first and checks
presence only when the value is `undefined`, preserving Tend's deliberate
distinction between sparse holes and explicit unsupported values without
touching `has` for ordinary present entries. Second, built-in launch arguments
and declared command arrays still used public `map`; hostile getters could run,
and sparse typed entries could evade validation. One length-snapshot
`decodeArrayItems` loop now drives both decoders, reads every index, invokes no
public array hook, and refuses a sparse typed hole at its exact path.

The same pass removes four caught intrinsic brand probes from every ordinary
result object. Node's cross-realm, spoof-resistant boxed-primitive predicates
select the one captured intrinsic needed; boxed non-finite numbers, BigInt, and
Symbol behavior are pinned. It also narrows the direct agent facade to the only
authority it consumes: session id plus credential. Context id remains routing
data for tools, hosted commands, and context verbs, never direct self-write
authority. These changes add no abstraction beyond the two shared boundaries
and preserve every earlier refusal and transaction law.

The final focused Arc C/D adjacency matrix is 292 / 0 (1,642 expectations),
the complete Bun suite is 668 / 0 (2,804 expectations across 36 files), core
and UI typechecks pass, the sidecar and 1,803-module production renderer
builds pass with only the existing 612.01 kB advisory, and Cargo is 63 / 0
with clean zero-test main/doc targets. The static copy, credential/log,
embedded-source, public-surface, scope, Arc-placement, and custody audits are
clean. No UI/copy, public `tend/*` adapter surface, installer/profile,
settings, native bridge, dependency, cutover, or Arc E change was made.
