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
