# One way for words to move between sessions — design

Date: 2026-10-01. Read against origin/main `e0d26369c` (alpha.59); this worktree
is that commit plus one backlog-docs commit, so every path below is main's.
Rulings: Brian, 2026-10-01 (see the task). Tickets: WC-12 (closed, stamp
workaround), WC-19 (needs-triage, authorship). ADR `2026-09-30-agent-policy.md` #9.

## In plain language

Today words reach another session two ways that disagree. `sessions.send`
(`packages/tend/src/catalogue.ts:435`) says an agent needs a grant per recipient;
Workers' `message` (`stations/workers/station.ts:446`) says "come here instead",
because only mail sent through it counts as a report — the daemon signs a
station handle's mail as the station (`session-host.ts:3124 verbsFor`), so the
roster is stamped on the side (`reportedToSupervisorAt`,
`messaging/worker-messaging.ts reportingEntryOf`). `message` with `steer` does
not use `sessions.send` at all: it calls `sessions.prompt { mode: "steer" }`
(`messaging/message-delivery.ts DELIVER`), so a steer is never durable mail.
And because mail is only a body, stations say *what kind* of mail it is by
writing sentences into the body ("The person answered: …", "Claim …") and
parsing them back.

The design: mail gets a small, bounded **metadata** record beside the body.
Nobody types it. The daemon stamps it from configuration — the action the send
ran in, the sender's relation to the recipient as the station declares it, who
and which delivery — never from input. The recipient's program sees one
structured header line; the transcript shows a quiet chip; station code reads
fields. Core carries station-declared tags opaquely. `sessions.send` is the only
path; agents reach every session on their daemon without a grant; `delivery` is
always named.

## 1. The metadata model

### 1.1 Shape

```ts
// packages/tend/src/handle.ts, beside SessionMessage
export type MessageMeta = {
  /** Stamped by the daemon, never from input. */
  readonly delivery: MessageDelivery                       // required now
  /** The station whose action or closure the send went through; absent on a
   *  direct agent/user send. */
  readonly via?: { readonly stationId: string; readonly action?: string }
  /** Station-declared, daemon-attached, opaque to core. */
  readonly tags?: readonly MessageTag[]
}
export type MessageTag = string   // ^[a-z][a-z0-9-]{0,31}$, at most 8, unique
```

`SessionMessage` gains `meta: MessageMeta` (required on new records; the rung
below fills old ones). `delivery` moves from an optional top-level key into
`meta` on the record; `to` and the two revision keys stay as they are.

Bounds live in `session-mail.ts` beside `MAIL_MAX_*`: `MAIL_MAX_TAGS = 8`,
`MAIL_MAX_TAG_CHARS = 32`, `via.action` is an action name (already bounded by
the catalogue). Meta bytes do not count toward the 1 MiB mailbox budget; a
message is at most 16 KiB body + ≤ 300 bytes meta, so the 1,000-message cap
bounds it.

### 1.2 Who may set tags, and how

Three sources, all configuration, none free-form from an agent:

1. **An action declares the tags its sends carry.** `ActionDefinition` (packages/tend
   `defineStation` actions) gains `mail?: { tags: MessageTag[] }`. Every `sessions.send`
   made on the handle *while that action runs* is stamped with those tags and
   `via: { stationId, action }`. This is the "configured on the tool setup" case.
2. **A station declares tags per relation it knows.** `defineStation({ mail?: { relations?:
   (sender, recipient, props) => MessageTag[] } })` — a pure function the daemon calls at send
   time with the two session ids and the station's `StationProps`. Workers answers
   `["report"]` when the recipient is the sender's supervisor on its roster. Deterministic:
   same inputs, same tags. Core sees strings.
3. **A station's loop/arrival sends name their tags inline:** `tend.sessions.send({ …,
   tags: ["brief"] })`. Allowed only on a *station handle* (the §5 trusted path);
   the catalogue omits `tags` for agents (`agent: { omit: [...] }`) and the user
   procedure refuses it. This replaces the hand-written sentence prefixes.

Precedence is union, deduplicated, bounded. An agent calling `sessions.send`
directly gets no tags and no `via`; its `from` is the whole provenance.

### 1.3 Stamping, deterministically

All stamping happens in one place: `createSessionMail().send` (`session-mail.ts:278`)
receives `author` and a new `provenance` argument built by the caller boundary:

- `procedures.ts "sessions.send"` (agent/user over the wire): `provenance = { via: undefined, tags: [] }`.
- `session-host.ts verbsFor(stationId, lease, actor?)` (station handle): the handle
  is already built per action call with `actor` (`station-activation.ts:46 handleFor`,
  `station-hosting.ts:1299`, `actorOf`). Thread `action: { name, mailTags }` beside
  `actor` into `makeTendHandle` (`sessions/tend-handle.ts:242`), and from there into
  `sessionVerbs.send`, so the daemon — not station code — knows which action is running.
  `relations` is evaluated by `station-hosting.ts` where `StationProps` already exist,
  and its answer joins the action's tags.

The author (WC-19): `verbsFor` stamps `from = actor.kind === "session" ? { kind: "agent",
sessionId: actor.id } : { kind: "station", stationId }`. A user-invoked action keeps
`{ kind: "station" }` (the user did not write the words; the station did), matching
WC-19's outcome line. `via.stationId` records the station either way.

### 1.4 Storage and the ladder

`MailboxRecord.messages[]` (`state-document.ts:108`) persists `meta`.
`decodeMessage` (`:1077`) adds `meta` to the required keys and `decodeMeta`
(exact keys `delivery`, optional `via`, `tags`; tag grammar; ≤ 8). `copyMessage`
and `isSameSend` (`session-mail.ts`) compare meta too, so a retried `requestId`
with different tags refuses as "changed on retry".

Append to `LADDER` in `apps/daemon/src/state/state-document-version.ts:452` a rung
`mailMeta` (rung 12 → 13):

```ts
const mailMeta: StateDocumentRung = {
  summary: "mail carries stamped metadata beside its body",
  apply: (raw) => /* every session.mail.messages[i]: { ...rest, meta: { delivery: message.delivery ?? "queue" } }, dropping top-level delivery */
}
```

Old messages get `meta.delivery` from the old key (absent = queue), no `via`, no tags.

### 1.5 Reaching the recipient's program

`mail-delivery.ts mailDeliveryMessage` keeps the one sentinel line (it is how the
transcript tells mail from chat, `conversation-pages.ts deliveredMail`) and
prints, per message, one structured header line the model can read without
prose: `from session sess-x · via workers/message · tags report · message 7`.
That line is built from `meta`, never from the body. The body follows verbatim.
No station adds a header of its own any more.

### 1.6 Rendering

`chat-session.ts:325` already turns the sentinel into `kind: "mail"`; extend the
entry with `meta` parsed from the header line (or, better, carried on the
transcript row by `conversation-host` when it writes the delivery — the row is
Tend's, so no re-parsing). `Transcript.tsx MailTurn` draws one quiet chip row:
`from · via · tag` in `text-meta text-muted`, no accent, no left border, no
glyph per tag. The body renders as it does now.

### 1.7 Station code reads fields, core understands none

Workers' "reported to supervisor" becomes: a message in the supervisor's mailbox
after the rest watermark with `from.sessionId === worker` **and** `meta.tags`
containing `"report"` — or, simpler and enough, authorship alone (WC-19 outcome).
I recommend authorship + relation: `scanRests` (`lib/supervisor-mail.ts:171`)
keeps its mailbox rule unchanged once the author is right, and `reportedToSupervisorAt`
is deleted from `roster-entry.ts:107`, `roster-shape.ts:256`, `supervisor-mail.ts:96,129`,
`worker-messaging.ts reportingEntryOf`. The `report` tag is still declared (relation
rule) so the *recipient agent* sees "this is a report" without a sentence.

Core's contract: tags are strings it bounds, stores, prints, and never
branches on. `grep -n "tags" apps/daemon/src` must show only decode, bound,
copy, print. No tag name appears in `apps/daemon` or `packages/tend` source.

## 2. Every text marker, and its replacement

| Marker in the body today | Written by | Parsed by | Replacement |
|---|---|---|---|
| `[tend mail]` + "Coordination messages delivered…" | `mail-delivery.ts:95` | `conversation-pages.ts deliveredMail`, `chat-session.ts:325` | Keep the sentinel (it marks the whole delivery, not a message); header lines come from `meta` |
| `from session X · message N` per message | `mail-delivery.ts spokenAuthor` | nobody | Replaced by the meta header line (1.5) |
| `The person answered: …` | `workers/worker-interaction.ts:88` (double reply) | nobody; the agent reads it | tag `answer`, `via workers/reply`; body is the answer alone |
| `The person answered your ask <id> — "q"\nAnswer: …` | `lib/asks-actions.ts:140 answerMail` | nobody; guidance quotes it (`workers/tend-guidance.ts:54`) | tag `ask-answer`; body stays "<question>\nAnswer: …"; guidance says "mail tagged ask-answer" |
| `Claim <id>: Worker S became L at T. Read what changed…` | `day/doubles/claims.ts:109 mailBodyFor` | `day/doubles/mailbox.ts:13` matches `body === claim.mailBody` for recovery | tag `double-claim`; recovery matches on `requestId`-derived message id (`stableMessageId`, already deterministic) instead of body equality |
| `Worker lane "g" (slot; session s) came to rest without reporting. Completion claim <ts>.` + JSON | `lib/supervisor-mail.ts completionMailBody` | nobody | tag `rest-notice`; keep the sentence, drop the inline JSON into a second paragraph only when the result is failed/cancelled |
| `Worker delegation "g" (slot) failed before it started: … Failure claim <ts>.` | `supervisor-mail.ts mailLaunchFailures` | nobody | tag `launch-failure` |
| `You are in "<node>", a stage of <wf>.` … `call next { node } … or leave { outcome }` | `workflows/workflow-actions.ts:232 briefOf` | nobody | tag `brief`; the instruction sentence stays (it is the brief) |
| `Handoff "<name>" from <node> — <description>` | `workflow-handoff.ts:173 handoffMail` | nobody | tag `handoff`; body = description + text/files |
| `<session> left "<node>": <outcome>` | `workflow-actions.ts:361` | nobody | tag `left` |
| Lane briefs / wake words (prs, backlog) | `lib/lanes/lane.ts:105`, `lanes/store.ts:361,379`, `prs/store.ts:316 reviewForAuthor` | nobody | tag `brief` (start) / `review` (prs author mail), through the station's `mail.tags` on the action or inline on the loop send |
| `[tend board]`, `[tend board comments]`, `[tend file]`, `[tend attachments]` | `agent-guidance.ts`, `board-comments.ts:246`, `desk-attachment.ts:41`, `conversation-host` | `board-delta.ts`, `prompt-blocks`, `submittedWords` | **Not mail.** These ride prompts, not the mailbox; out of scope here, noted so nobody confuses them |
| `<!-- agent:claim head=… -->` | `prs/facts.ts:165 MARKER` | prs | GitHub comment markers, not Tend mail; out of scope |

`roster-entry.reportedToSupervisorAt` is a *side stamp*, not a marker; it goes with WC-19.

## 3. Exact changes

### 3.1 SDK (`packages/tend`)

- `handle.ts`: `MessageMeta`, `MessageTag`, `SessionMessage.meta`; `SessionSendInput.delivery`
  becomes required; `SessionSendInput.tags?: MessageTag[]` (station handle only);
  `SessionSendAnswer` unchanged. `ActionDefinition.mail?: { tags }`;
  `StationDefinition.mail?: { relations }`.
- `catalogue.ts:435`: `required: ["id", "body", "delivery"]`; `tags` in properties with
  `agent: { omit: ["advanceInputRevision", "tags"] }`; description rewritten (see §5).
  `AGENT_BASE_TOOLS` (`:108`) adds `"sessions.send"`; `isAgentBaseCall` (`:112`) returns true
  for it unconditionally (any recipient on this daemon). `agentToolResource` unchanged.
- `index.ts`: export the new types and `MESSAGE_TAG` grammar.
- `action-schema.ts`: refuse a `mail.tags` entry outside the grammar at definition time
  (`defineStation` refusal, like the inbox key).

### 3.2 Daemon

- `session-mail.ts`: `send(input, author, provenance, options)`; refuse a missing
  `delivery` ("sessions.send needs delivery: \"queue\" or \"steer\"; there is no default.");
  build `meta`; bounds; `copyMessage`/`isSameSend` include meta.
- `procedures.ts:461`: pass `provenance = {}`; refuse `tags` from the wire.
- `session-host.ts:3120 verbsFor(stationId, lease, actor?, action?)`: author per 1.3,
  provenance `{ via: { stationId, action: action?.name }, tags: action?.mailTags }`.
- `sessions/tend-handle.ts`: accept `action` beside `actor` (`:242`), forward to
  `sessionVerbs`. `station-activation.ts:46 handleFor(actor, start, action?)`;
  `station-hosting.ts:1299` passes `{ name, mailTags: definition.mail?.tags }` and
  evaluates `relations` there.
- `mail-delivery.ts`: `deliveryOf` reads `meta.delivery`; header line from meta.
- `state-document.ts`: `decodeMessage`/`decodeMeta`; `state-document-version.ts`: rung `mailMeta`.
- `remote-routing.ts:600`: unchanged — send still follows the recipient's machine; cross-machine
  reach stays out of scope (ADR #9) because the credential is per daemon.
- `conversation-host`: carry `meta` on the transcript row for the mail delivery.

### 3.3 Protocol / renderer

- `protocol/src/client.ts:441 TendSessionMessage.meta`; decoder in `decode.ts`.
- `chat-session.ts`, `Transcript.tsx MailTurn`: chip row (1.6). Design-system/contrast tests
  cover the new `text-meta` use; no new token.

### 3.4 Authorship blast radius (WC-19)

Readers of `from.kind === "station"` on **mail**: `day/doubles/mailbox.ts:13` (Day's own
loop send — stays station-authored, unaffected; switch to id matching anyway). Readers on
**requests** (`babysit.ts:71,204`, `github-requests.ts:71,140`, `legacy-requests.ts:129`,
`backlog/station.ts:328`, `workers/station.ts:328`) are untouched: requests keep
`requests.open` authorship (`station-requests.ts:95`). `scanRests` (`supervisor-mail.ts:176`)
starts matching as designed. `request-rules.ts sameAuthor` is request-side. PRs and Backlog
read no mail authorship. `rebuild-plan.md` §5 "The station's reach" gets the amendment:
"a send made inside an action an agent invoked is authored `{ kind: "agent" }` with
`meta.via` naming the station".

### 3.5 Base reach and required delivery

`rebuild-plan.md` §5 "The agent's direct reach" adds mail to any session on its daemon;
`handle.ts:757` and the catalogue sentence drop "exact session grant". The grant
machinery (`admitGrantedCall`) no longer sees `sessions.send`; existing grants that
name it become inert (no migration needed; grants are revoked on ownership change).
`delivery` required: every caller in the brian setup that calls `sessions.send`
without it must name one — `supervisor-mail.ts` (2), `workflow-actions.ts` (3),
`day/station.ts:319,381`, `asks-actions.ts:156`, `worker-interaction.ts:86`,
`lib/session-continuation.ts:21`, `lanes` via `io.workers.send`. All of these are
queue. `delivery` on `SessionSendInput` in `lib/worker-tend.ts` mirrors the SDK.

## 4. Workers station

- Delete `actions.message`, `messaging/message-delivery.ts`, `messaging/worker-messaging.ts`
  and their tests; delete `reportedToSupervisorAt` (files in 1.7).
- **One-alpha refusal stub**: keep an action named `message`, `access: "station"`, whose
  `run` throws `"actions.workers.message is gone. Send mail with sessions.send { id, body,
  delivery } — it reaches any session on this daemon, and a report to your supervisor is
  any mail you send it."` Description says the same so a stale palette learns it. Removed
  the alpha after.
- Declare `mail.relations` on `defineStation` for Workers: `["report"]` when the recipient
  is `entry.supervisor` of the sender's roster entry, `["delegation"]` when the sender is
  the recipient's supervisor.
- `done` (`lib/worker-retirement.ts:104`, wired at `worker-delegation.ts:214`,
  `station.ts:440`): for an entry with `role === "background"` refuse
  `"A background Worker reports to its supervisor with sessions.send { delivery: \"queue\" },
  not done; done is the frontline Worker's word to the person."`
- **Pantry touch points** (parallel design): it adds a `done` config guard and new actions in
  the same `actions: {}` block of `stations/workers/station.ts` and reads the roster. The
  background refusal must compose with its guard (apply the role check first, then Pantry's);
  both PRs edit `station.ts:440-460` and `worker-retirement.ts:104-118` and will conflict
  textually. Agree one order: this design lands first (it deletes code), Pantry rebases.
- README `:36,:215,:255-275`: rewrite the Messages section around `sessions.send`.

## 5. Guidance

- `packages/tend/src/cli-guidance.ts:46`: "`tend send <session> --delivery queue|steer
  <words…>`" and one line on what the recipient sees (meta header).
- Catalogue description (`catalogue.ts:438`): drop the grant sentence; "delivery is required";
  "what you send is stamped with who you are and, when you send through a station action,
  which one — you never write headers into the body".
- `pi-extension.ts:299-300`: the archive refusal already says "send it mail with
  sessions.send"; add a refusal mapping for the removed Workers action name so the
  stub's sentence reaches pi callers too (it will, via the action's own throw).
- `workers/delegation-guidance.ts` "Messages": one paragraph — sessions.send, delivery required,
  reports are mail to your supervisor, no action to remember. `workflow-guidance.ts:63-65`
  unchanged in meaning; `tend-guidance.ts:54` quotes the tag instead of the sentence.
- `docs/architecture.md:896-905` "Messages in the transcript": header from metadata, chip.
- ADR: new `docs/adr/2026-10-01-mail-metadata.md` recording §1 and the §5 amendments.

## 6. Migration order

1. tend main, PR A (daemon + SDK): meta, rung 12→13, required delivery, base reach,
   authorship. Tests: `session-mail.test.ts` (refused missing delivery, tags bound,
   retry-with-different-meta refuses), `mail-delivery.test.ts` (header from meta),
   `state-document-version.test.ts` (rung), `station-hosting.test.ts` (agent-called action
   authors as agent; user-called stays station; loop stays station), `procedures.test.ts`
   (agent sends to a stranger without a grant).
2. tend main, PR B (examples/stations/brian): every send names delivery; tags declared;
   Workers `message` → stub; `done` refusal; `reportedToSupervisorAt` deleted; markers
   replaced per §2; guidance.
3. ai-sharing `brian-setup/tend` mirror (`~/dev/ai-sharing/brian-setup/tend/contexts/`,
   still on the pre-rename layout name): mirror PR B in the same alpha, because a daemon
   that requires `delivery` refuses every un-migrated station send, and the Day double
   recovery would stop matching bodies. Land order on the day: merge A+B, stamp the alpha,
   mirror, `host.reload` all stations, install. Nothing from B runs on alpha.59.
4. Alpha after: delete the `message` stub.

## 7. Risks and open questions for Brian

1. **Required `delivery` breaks every unmigrated station on the first daemon that enforces
   it.** Mitigation is step 6.3; the alternative (one-alpha warning instead of refusal)
   contradicts the ruling. Confirm the hard cut.
2. **User-invoked action sends stay station-authored.** WC-19 only names agent-invoked
   actions. Should a user-pressed action's mail be `{ kind: "user" }` instead? I kept station.
3. **Tag vocabulary ownership.** Tags are per station and opaque. Two stations may both say
   `brief` with different meanings; `via.stationId` disambiguates. Acceptable, or should tags
   be namespaced `workers/report` by the daemon automatically? (I lean: daemon prefixes
   `via.stationId` on print only.)
4. **Steer as mail.** With `message` gone, a steer is `sessions.send { delivery: "steer" }`
   → durable commit → `mail-delivery` speaks it via the program's steering mode. That is
   the ADR #9 line; it changes the Workers behaviour where steer was an undurable prompt.
   A program that cannot steer answers `queue` — the agent must read the answer.
5. **`sessions.messages` stays own-inbox for agents.** Base reach widens *send*, not read.
   Confirm.
6. **Chip in the transcript vs. nothing.** The ruling says "not noise"; I propose one muted
   line. Say if even that is too much and it should live only in a hover.
7. **The Day double recovery** currently matches by body; switching to the deterministic
   message id (`stableMessageId(recipient, author, requestId)`) requires `author` stable —
   it is, since the Day loop sends as the station. Confirm there is no agent-invoked Day
   action that sends the claim (there is not on main: `station.ts:319` runs in `inTurn`).
8. **Pantry collision** (§4). Decide the land order.
