# Context tools + companion agents — the two primitives

2026-07-26. Follows `context-ui-proposal.md` (its §0 laws bind here too) and the
board-authoring hardening (`d838f9c3`). Product direction settled with Brian in
conversation; his decisions are quoted where they are load-bearing.

**Status: P1 half-built (discovery landed, pi glue open), P2 BUILT.** Slices at
the end; §6 records what P2 actually became.

## 0. What this is, in one paragraph

Agents authoring boards works but is unforgiving even with validation — and the
deeper ask is bigger than boards: users want to shape *how* agents in a context
get their capabilities. The answer is not a Tend feature, a mode, or a switch.
Brian: "The key word is **pattern**. This is not a switch or part of the
library... the primitives are just: **contexts inject tools** and **sessions can
have a customizable persistent agent alongside**." Tend ships two primitives;
everything users actually want — a board-drawing specialist, preset kits,
permission-checker-style reviewers — is a documented pattern on top, in
userland or as a Tend-shipped default.

## 1. The two primitives

### P1 — Contexts inject tools into their sessions' agents

A context already declares typed, capability-authed, agent-facing commands
(`src/context-command.ts`: ≤32 commands, input/output schemas, caller identity
includes the calling session — verified). What is missing is the last foot:

- **Discovery.** There is an invoke route
  (`POST /v1/agent/contexts/:id/commands/:commandId`) but no list route. Add
  `GET /v1/agent/contexts/:id/commands` returning each command's id,
  description, and input schema — capability-authed like the invoke route, and
  scoped so a session sees only its own context's commands.
- **Dynamic registration in the harness.** The pi profile registers each
  discovered command as a tool at session start. Refresh on context reload is
  slice-2 polish (routine call: start-of-session only at first; a reloaded
  context's new tools arrive with the next session).
- Codex and other harnesses reach the same surface later (MCP shim or
  equivalent); pi first. The primitive is the HTTP surface, not the pi glue.

That's the whole primitive. A context that wants a preset kit writes commands
(`update_progress`, `post_review_board`) whose implementations call
`toolkit.setBoard` / the artifact API — per-context or shared through ordinary
code reuse. "PR" never enters Tend's types (law 1); the tool *names* live in
userland.

### P2 — A session can have a persistent companion agent alongside it

Brian's model, from his own permission checker (`~/.pi/agent/extensions/
permission-bash.ts`), whose properties transfer directly:

- **Persistence is conversation persistence, not process persistence.** The
  checker spawns a subprocess per review but resumes the same session file, so
  the policy and prior turns stay in the prompt cache. Same contract here: a
  companion is a persistent *conversation* the SDK re-invokes, serialized per
  companion, rotated before it grows unbounded (checker rotates at 50).
- **Bounded context.** The checker feeds ≤20k chars / ≤60 transcript entries.
  Brian: "keep the same bounded transcript."
- **Configurable runner/model.** `{runner: pi | codex, model, fallbackModel,
  thinking}` — "profile-configurable and can even vary between multiple
  contexts."
- **Recursion guard.** An env marker (checker: `PI_PERMISSION_REVIEW`) keeps
  extensions inert inside the companion. Ours: `TEND_COMPANION=1`.
- **Structured contract.** The checker demands a single JSON object back; a
  companion's contract is whatever tools it holds plus a structured reply to
  the caller.

SDK shape (context code, trusted, runs in the daemon):

```ts
const scribe = toolkit.companion({
  id: "scribe",                    // one conversation per (session, id)
  sessionId,                       // the session it accompanies
  runner: { kind: "pi", model: "…", fallbackModel: "…" },
  basePrompt,                      // Tend default, author-customizable
  capabilities: ["board"],         // what its capability file may touch
})
const reply = yield* scribe.consult(input)   // serialized; bounded transcript attached
```

Daemon deltas: mint a companion capability scoped to the *parent session's*
surfaces (board/artifact write for that session, read of its metadata) — the
existing capability-file machinery with a narrower grant; run the consult on
the session's home (daemon homes: the companion lives where the session
lives); tie cleanup to session archive.

**Cardinality: per session.** Brian: full cross-session awareness is wanted
sometimes (PR babysitting) but not always (multiple projects); "one per session
to keep it simple, since we have that workaround" — the workaround being the
**watcher pattern**: a context runs a watcher *session* responsible for
tracking the rest, and the watcher has its own companion. Cross-session
awareness becomes composition, not a Tend feature.

## 2. The Board Agent — a shipped pattern, not a feature

With P1 + P2, the board agent is documentation plus defaults:

- The context injects one tool to its sessions: `board(intent)` (P1).
- Its implementation consults a per-session companion (P2) whose base prompt
  makes it a board specialist and whose capability grant includes the native
  board tools. Only the companion composes components; the main agent speaks
  intent. **This split is convention, not enforcement** — Brian: "there's no
  validation or hard rule."
- Tend ships: a good default base prompt, best-practice skills, and an example
  context wiring it. Users customize all three.
- The validation + parity work stays the floor: the companion authors against
  the same compiler and gets the same correctable errors.

Context Builder's role (Brian): it is *aware* of the pattern and guides users
through the possibilities — but it "should not be responsible for deciding
guidelines and the Board Agent base prompt on the spot; we provide a good
default and best practices and skills there." Content work, last.

## 3. Laws check

- **Domain-free (law 1).** "Inject tools" and "companion conversation" name no
  workflow. Board-agent, permission-checker, preset kits are example content.
- **No Tend-imposed template (law 2).** No mode, no switch, no blessed slot the
  renderer treats specially. The pattern is opt-in context code.
- **Closed vocabulary (law 3).** Companions author boards through the same
  compiler as everyone; nothing opens the renderer.

## 4. Slices, in dependency order

1. **P1 — discovery + pi dynamic tools.** Smallest, immediately useful beyond
   boards (any context command becomes an agent tool). No new Rust surface
   expected beyond a uds allowlist line for the GET route.
2. **P2 — `toolkit.companion`.** The consult loop (spawn-resume, serialization,
   rotation, bounded transcript), companion capabilities, home routing,
   lifecycle. The permission checker is the reference implementation to crib
   from.
3. **Board Agent package.** Base prompt + skills + example context + docs;
   migrate the codex-smoke/workers examples where it clarifies.
4. **Context Builder guidance.** Teach it the pattern with the shipped skills.

Slice 2 of the *previous* design (F5 arrival intake) stays queued; Brian
sequences the two when slice 1 here is done.

## 5. Decisions (Brian, 2026-07-26) — CLOSED

1. **Consult flow: both, author's choice.** The SDK offers a blocking
   `consult(input)` (the checker's shape — caller waits for the structured
   reply) and a fire-and-forget `dispatch(input)` (returns once enqueued;
   outcome surfaces through the companion's own effects, e.g. the board
   revision bump). The context author picks per tool. Dispatches join the same
   per-companion serial queue as consults, so ordering stays predictable.
2. **Visibility: invisible until it fails.** No chrome while healthy; a failed
   consult/dispatch surfaces as an issue line on the parent session's card
   (existing surface). Revisit once a companion exists in anger.

## 6. What P2 became (built 2026-07-26)

`src/companion.ts` holds the primitive; `toolkit.companion(definition)` hands
it to context code. The shape is the design's, with the details the design left
open resolved as follows.

**The queue.** One `Queue` per `(sessionId, companionId)` with one worker fiber
draining it. `consult` offers a job and awaits its `Deferred`; `dispatch`
offers the same job and returns. Ordering is therefore exactly enqueue order
for both — a semaphore would have been shorter but would have let two forked
dispatches race for the permit.

**Rotation.** The worker holds the conversation id and a consult count, mints a
fresh id at 50, and resets. A rotation is invisible to the caller: the next
consult simply opens a new pi conversation with the same base prompt.

**Bounded evidence.** `consult` takes a string or `{request, transcript}`. The
transcript is bounded on the checker's numbers (60 entries, 2k per entry, 20k
total) and attached under explicit delimiters. Tend does *not* diff it against
earlier consults — the conversation already carries what was said, and a cursor
over caller-supplied arrays would be a guess.

**Runners.** `pi` is the persistent runner: `--mode json -p --session-id
<conversation> --session-dir <dir> --system-prompt <base>`, assistant text
lifted out of the JSONL. `codex` is ephemeral, exactly as the permission
checker's codex reviewer is: base prompt and JSON contract, no prior turns.
`runner.extensions` passes through the harness's tool surface (for pi, the
`--extension` paths a profile already hands its sessions) — without it a
`board` grant would have no tools to spend itself on.

**Failure handling.** Up to three attempts per model, the second and third
carrying a terse "return only the JSON" follow-up into the same conversation; a
terminal model error (`type: "error"`, or `willRetry: false`) breaks straight
to `fallbackModel`, because retrying an exhausted model is only waiting.

**The grant.** Capability tokens now carry grants, not just identity:
`metadata`, `board`, `control`. A session's own agent holds all three. A
companion holds `metadata` always and `board` when its context asked for it.
Routes declare what they need and the default is `control`, so a route that
says nothing is closed to companions by construction — that is the property
worth keeping as routes are added.

**The home.** `SessionService.locate` reads the session's execution target out
of the registry; a remote consult goes over the same `bash --login -c` path a
remote session launch uses and keeps its conversation under
`<workingDirectory>/.tend/companions`.

Provisioning belongs to whatever runs the program. A capability carries local
permissions and a local socket path, so only a daemon on the executing machine
can mint one that works. On a **daemon home** that daemon is the one running the
consult, so a board-granted companion there gets a real capability with nothing
extra built — remote residency dissolved this question rather than answering it.
An **ssh execution target** has no daemon at all, so a consult runs there with no
capability; the same rule now governs a session launch, which used to mint a
credential the transport then threw away. Teaching ssh to forward one was
rejected in `remote-daemon-plan.md`, so retiring that model is the answer.

**Cleanup.** Session archive stops the worker, fails whatever was queued, and
revokes the companion grant files along with the session's own.

**Visibility.** As decided: nothing while healthy, one issue line on the parent
session's card when a consult or dispatch fails, cleared by the next answer.
Captures: `docs/ui-audit-2026-07-26-companion/`.

### 6.1 The interaction-delivery rail is still open, and here is why

`HANDOFF.md` folded the structured interaction-delivery rail into P2 so it
would not be built twice. It was assessed here and deliberately left unbuilt:
it is an arc of its own, not a detail of this one.

Today `dispatchArtifactInteraction` types
`[Tend artifact interaction] {…}` into the session's composer
(`src/runtime.ts`, via `sessionApi.sendInput`). Delivery is reliable since
`0d806f77` made input pane-addressed. The presentation is the hack.

The thing that makes it an arc: **that typed line is doing two jobs.** It
carries the payload *and* it wakes the agent. A structured rail — a per-session
queue plus `GET /v1/agent/interactions`, drained by a pi tool and handed back
as a tool result — replaces the first job cleanly. It does not replace the
second. An interaction sitting in a queue does nothing until the session takes
a turn, and the only thing that starts a turn today is input on the terminal.
The profile's view of pi's extension surface is `registerTool` plus
`session_start` / `agent_start` / `agent_end` / `session_shutdown`
(`examples/profiles/pi-personal-subscription/pi-extension.ts`) — nothing there
appends to a live conversation or wakes an idle one from outside a turn.

So the honest shape of the work is:

1. Decide push vs pull, which means first establishing whether pi can be woken
   out-of-band at all. If it cannot, the typed line shrinks to a bare nudge and
   the payload moves to the rail — still a win, but a different design than
   "replace the typed line."
2. A daemon-side pending-interaction queue per session: bounded, at-least-once,
   drained on read, surviving the gap between dispatch and the agent's next
   turn.
3. `GET /v1/agent/interactions`, capability-authed, `metadata`-or-narrower
   grant (a companion should probably not drain its parent's queue).
4. pi extension work plus its parity ratchet, and an answer for codex, which
   has no equivalent surface at all.

None of that is coupled to companions; the two only shared a queue in the
handoff's ordering, not in the code.
