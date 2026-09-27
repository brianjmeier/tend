# SDK-03 — AgentProgram is pluggable: the transport contract

ID: SDK-03
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [SDK generality](../spec.md)

## Problem

`AgentProgram` is `{ id, files?, command({sessionFile}) }`: it says what to
run, and nothing about how Tend speaks to it. The daemon's
`conversations/pi-rpc-client.ts` speaks pi's RPC, probes every child for
`get_entries` and `agent_settled`, and `conversation-host.ts` reads pi's
events by name; D5 parses pi's session JSONL. The Terminal precedent — a
small interface, shipped adapters, "the user can use whatever" — holds for
terminals and not for agents. `tend/agents` exports only `pi()`.

## Outcome

`AgentProgram` carries a transport that turns Tend's conversation verbs into
the program's commands and the program's output into Tend's events. `pi()`
is the reference adapter; a second adapter is written from the interface
alone in the acceptance test, and the daemon contains no pi names.

## Interface (product requirement)

```ts
// packages/tend/src/index.ts

export interface AgentProgram {
  readonly id: string
  readonly files?: Readonly<Record<string, string>>
  command(input: {
    /** A private directory Tend owns for this session's durable state. */
    stateDir: string
    files?: Readonly<Record<string, string>>
  }): { executable: string; args: string[]; env?: Record<string, string> }
  readonly transport: ConversationTransport
}

/** What Tend asks a conversation to do. Mirrors the verbs one to one. */
export type ConversationRequest =
  | { kind: "prompt"; message: string; attachments?: UploadedFile[]; mode?: string }
  | { kind: "abort" }
  | { kind: "respond"; requestId: string; response: unknown }
  | { kind: "configure"; setting: string; value: unknown }
  | { kind: "describe" }          // answers the transcript's `program` slot
  | { kind: "history"; cursor?: string }  // resting transcript pages

/** What Tend learns from a conversation. Everything the summary, the glance,
 *  the await (SDK-01) and the transcript need, and nothing the UI would
 *  have to name-match. */
export type ConversationEvent =
  | { kind: "status"; status: ConversationStatus }
  | { kind: "item"; item: unknown; cursor: string }       // one transcript item, program-shaped
  | { kind: "delta"; item: unknown }                      // streaming paint of the open item
  | { kind: "request"; requestId: string; request: unknown; allowFreeform?: boolean }
  | { kind: "answered"; requestId: string }
  | { kind: "statusLine"; text: string | null }            // the agent's hand line
  | { kind: "chips"; chips: readonly { label: string; value: string }[] }
  | { kind: "described"; program: unknown }
  | { kind: "history"; items: readonly { item: unknown; cursor: string }[]; next?: string }
  | { kind: "exited"; code: number | null; reason?: string }

export interface ConversationTransport {
  /** Stdin/stdout framing Tend applies. Only ndjson at first. */
  readonly framing: "ndjson"
  /** Delivery modes `prompt.mode` may name, with the program's own words. */
  readonly modes?: readonly { id: string; label: string }[]
  /** Commands Tend sends once at spawn to prove the child speaks this
   *  transport. Each must be read-only. A failed probe is a speakable refusal. */
  readonly probe: readonly unknown[]
  /** Turn a request into zero or more frames to write. */
  encode(request: ConversationRequest, context: { requestId: string }): readonly unknown[]
  /** Turn one frame into zero or more events. Unknown frames yield []. */
  decode(frame: unknown): readonly ConversationEvent[]
}
```

Rules: the daemon owns the child, the framing, timeouts, the state document
and revivals; the transport owns vocabulary only and is pure (no I/O).
`sessionFile` becomes a file the adapter chooses to keep under `stateDir`.
The daemon's transcript reader for resting sessions asks the transport for
`history` by spawning the program in a read-only mode the adapter declares,
or the adapter supplies `readHistory(stateDir)` if it can read its own files
without a child; pick one in the ticket and record it.

## Acceptance criteria

- [ ] Interface above; `pi()` implements it, and `pi-rpc-client.ts` becomes a
  generic ndjson child owner with no pi names; `conversation-host.ts`
  consumes `ConversationEvent` only.
- [ ] `tend/testing` ships `fakeAgent()` as a second transport; the acceptance
  suite runs the whole conversation surface (spawn, prompt, request/respond,
  configure, await, transcript, revive, history) against both adapters.
- [ ] Dialog identity comes from `request` events, never from tool-name
  regexes (`/ask/i`, `FREEFORM_SENTINEL`) in daemon or renderer.
- [ ] `HAND_STATUS_KEY` leaves the protocol; the hand line is the
  `statusLine` event.
- [ ] `docs/rebuild-plan.md` §10 documents writing an agent adapter beside
  writing a terminal adapter, with the probe rule.

## Open questions / prerequisites

Whether `history` is a child mode or an adapter file read is the one design
choice; both keep D5's "import nothing of pi's" law. SDK-02 lands with this.

## Comments

2026-09-09 — Opened from the SDK generality audit. AG-01 (a non-pi program)
stays excluded; this ticket makes it possible without building it.

2026-09-16 — The design of record is `.scratch/agent-programs/design.md`;
history is the adapter file read (`transcript.file(stateDir, resume)` +
`select`), decided in its §3. The interface as shipped departs from the one
above where the design says (§1: `respond` carries a closed
`ConversationAnswer` and the ask's `detail`; `item`/`request` carry Tend's
reading vocabulary; `decode` is a fold with a memo; `encode` is handed a
`commandId`; `probe` is typed to the read verbs; `settled`, `accepted`,
`refused`, `resume`, `draft`, `queue`, `widget`, `memo0`, `transcript`,
`kind: "child"` and `modes[].queued` are additions). The daemon cut-over
(`conversation-host.ts` on the transport driver, `pi-rpc-client.ts` deleted,
`HAND_STATUS_KEY` out of the protocol, the boundary gate, the two-program
acceptance suite, §10 of the plan) landed on `claude/sdk-03-agent-transport`;
the renderer still reads the wire's first-program shapes through
`legacy-wire.ts` until the stream carries events (design §5, commit 10).
Decisions taken in the cut-over are listed for Brian in design §9.14–§9.21.

2026-09-16 — Review of the cut-over (five findings) fixed on the same branch; the decisions
are design §9.22: the resting-read fallback through a seen transport, `describe` at every
settle, `compact` and `fork` reserved (five ids), the wire's queue sorted by declared modes
and its requests built from the ask alone, and a program's `resume` naming its file inside
the state directory it is handed so a migration never rewrites it.

2026-09-16 — Stage 4 on the same branch: the stream carries the events
(`packages/protocol/src/conversation-wire.ts`), `legacy-wire.ts` is gone, `sessions.respond`
and `sessions.configure` take the transport's shapes, and `packages/renderer` (`chat-session.ts`,
`SessionSurface`, `option-cards.ts`) paints Tend's reading vocabulary with no program's name;
pi's freeform sentinel is private to `pi-transport.ts`. The examples read Tend items. Plan §10
and `architecture.md` describe the wire and the renderer's fold; the decisions are design
§9.23–§9.33. Open for Brian: §9.4–§9.13 and §9.10, plus `agentInfo`'s retirement (§9.24) and
the `configured` record's shape (§9.27).

2026-09-16 — Review of stage 4 (nine findings) fixed on the same branch; the decisions are
design §9.34–§9.40: no verdict resolves by position (the glance's clipped label answers, a
bare yes is refused where no option is one), chips carry an optional reserved `context` id
and the composer's facts come from the reserved settings, `worn` is honoured through
`configured.settings`, the transport seam decodes every event and drops a malformed one,
`/reload` is sent only when the program declares it, pi's stats are chips again, and the
identical-sends pager test is back. Open for Brian: the resting text setting (§9.35) and the
print line's ⋯ split (§9.39).

2026-09-16 — Two additive shapes on the seam from the OpenCode program (AG-01,
`claude/agent-opencode`), decisions design §9.49–§9.54: `encode`'s context carries the
program's last `resume` beside `commandId`, kept current by the driver the moment a `resume`
event is decoded (a program whose session the client opens needs it on its next request);
and `liveHistory: "events"` names a program with neither a read command nor a file Tend can
read — the fold's items are the record, nothing is re-read at a settle, `transcript` must be
absent, a resting session reads empty until the program replays its history on revive, and
the daemon puts the person's own prompt on such a transcript itself, as a user item under the
request's id, as it is sent. Open for Brian: §9.55–§9.58.

2026-09-16 — Review of the OpenCode commit (six findings) fixed on `claude/agent-opencode`;
design §9.59–§9.61. On the seam: `ProbeRequest` keeps the verb read, and OpenCode is the
first adapter whose read verb makes the program write (its `describe` opens a session), which
the type cannot forbid — open for Brian as §9.59.

### Historical planning-branch notes carried from 242d0cac4

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **in-progress — PR #231/#282 open, rework on Brian's 2026-09-20/21 decisions before merge**.
Ranked **#1 (P0)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · xhigh effort — Protocol/transport design at the daemon-child boundary with a hard 'no pi names in the daemon' bar and a same-interface second adapter proof — squarely the opus bucket (protocol/relay, cross-package refactor), and it is the explicit prerequisite for Brian's Lane 0 agent-programs plan.

Definition gaps:

- The ticket itself flags one live open design choice ('whether history is a child mode or an adapter file read') that a reviewer/Brian should pick before an agent starts, though the ticket says 'pick one in the ticket and record it' so an agent could decide and document rather than block.

Open PR [#231](https://github.com/brianjmeier/tend/pull/231) (aggregated in [#282](https://github.com/brianjmeier/tend/pull/282)) carries the transport, but not the provider decisions Brian recorded on its thread on 2026-09-20/21; it needs rework before merge.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
