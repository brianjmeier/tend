# Chat surface: decisions made in flight

Brian's standing instruction for this arc (2026-08-19): *"everything is
decided and if not make a good decision and write it down on a file."* This
file is that record. Each entry names the plan's open item
(`chat-surface-plan.md` §8), the decision, and why. Every one is revisitable
by a one-line ruling from Brian; none was folded in silently — they are all
here.

## D1 — Naming: `conversation`, not `chat` (kind + spawn key)

**Decision:** the session kind, the `run` discriminator, the spawn-union key,
the verb family, and the stream route all say `conversation`. `chat` names
only the renderer surface (`ChatPanel`, `chat-session.ts`, chat-proto).

**Why:** the literal-model law names the thing, not the surface. The
conversation is the durable noun — it outlives any panel looking at it, and
pi's session file *is* one. The plan document already speaks `conversation`
in every wire shape it pins (§5); renaming to `chat` would touch every pin
for a shorter word. A chat is how you look at a conversation.

## D2 — `sessions.configure` is one verb, one change per call

**Decision:** a single `sessions.configure {id, model? | thinkingLevel? |
compact?}` verb, accepting **exactly one** of the three fields per
invocation; zero or two-plus fields is a refusal.

**Why:** one wire pin and one audit point instead of three near-identical
verbs (they share scoping, session resolution, and replay). Exactly-one keeps
invocationId replay unambiguous: a stored answer always corresponds to one
control gesture, so a mobile retry can never half-apply a pair.

## D3 — Card glance stays facts-only

**Decision:** no last-agent-sentence snapshot fact. Cards glance on facts
(status, pending-request count, streaming pulse, model, context %) plus the
`setStatus`-fed agent hand-line — which is the only sentence, and it is
agent-authored and opt-in.

**Why:** Brian's design law — data carries distinctions, sentences never do —
and the standing wire law that bodies never ride the board snapshot. A
transcript sentence on the card is copy explaining what the facts should
draw. Revisit only if live daily use shows cards too mute to triage.

## D4 — No drain-on-shutdown slice

**Decision:** drain-on-shutdown grace does not get a slice in this arc; it
stays v2 backlog.

**Why:** ruling 3 already marked it optional hardening. Daemon restart →
resting → revive-resumes-whole is proven live (M0); the only loss is an
in-flight turn, which is rare and visibly recoverable (the transcript shows
where it stopped; send again). A drain adds shutdown latency to every
restart to save an edge that resume already softens.

## D5 — Resting-transcript read parses the JSONL directly (S11)

**Decision:** when S11 adds read-only transcript loading for resting
sessions, the daemon parses pi's session JSONL with its own local types
(entries with `id`/`parentId`, walk the active path from the leaf), and does
**not** import pi's SessionManager library.

**Why:** §5's law — type the command/event unions locally, import nothing of
pi's — exists so pi upgrades can't reach into the daemon's type graph. The
session file is line-delimited JSON with an 8-hex id tree; the read we need
(active path to the leaf) is a page of code, not a dependency.

## D6 — No stash migration from the prototype key

**Decision:** the real build's draft stash is keyed per session
(`tend.chat.stash.<sessionId>`); the prototype's global
`tend.chatproto.stash` key is not migrated and dies with the proto page.

**Why:** the proto key is a prototype artifact holding at most one parked
draft of Brian's; a migration would have to invent an owning session for it.
Not worth code that runs once and can guess wrong.

## D7 — v2 backlog confirmed (nothing promoted)

Kit promotion + pins, floating chat windows, fork/tree UI, Shiki
highlighting, `setWidget` strip, queue removal (blocked on pi upstream) all
stay v2. Nothing in S1–S11 depends on them, and each adds surface the M0
sign-off never saw.

## Process rulings (Brian, live)

- **2026-08-19: simplify pass per slice, before the Codex review.** DRY +
  single-responsibility, reaching all previous slices' arc code. Then Codex
  reviews the result. (Plan §0 step 2b.)
- **2026-08-19: push back when sol widens scope.** Review findings that
  exceed the slice's promise are declined and recorded here, not built.

## In-flight rulings made during the build

(Appended as slices surface genuinely undecided details. Each entry: slice,
decision, why.)

- **S1 — the conversation summary lives inside the `run` arm.**
  `SessionRecord.run` is `{kind:"terminal"} | {kind:"conversation", program,
  sessionFile, summary}` rather than a separate summary field beside `run`,
  so a terminal session cannot carry a conversation summary — the invalid
  state is unrepresentable instead of policed.
- **S1 review triage (Codex gpt-5.6-sol, 3 findings).** (1) Fixed: the
  conversation glance now rides `RegionProps.sessions` and RegionView's
  reconstruction — the whole-region-as-props contract holds. (2) Split:
  enforced `waiting ⇔ pendingRequests > 0` in all three decoders (one writer
  sets both in one stroke, a split is corruption); **declined** coupling the
  session-level `alive` to the summary status — `alive` is the session
  vocabulary every kind shares, the conversation↔alive mapping is S3's
  writer's job, and a decoder invariant across that boundary would have to
  guess it first. (3) Fixed the stale §5 naming sentence; the decisions file
  itself was untracked, which is why the reviewer's diff lacked it.
- **S2 review triage (Codex gpt-5.6-sol, 9 findings).** Fixed seven: boot
  events now buffer and replay to the first subscriber (bounded); a throwing
  listener is isolated instead of tearing the stream; kill() escalates
  TERM→KILL after 2s; the 1 MiB bound applies per line (not per buffer) and
  a corrupt stream reads nothing further; fake-pi appends synchronously
  before announcing settlement; a pi that dies during the probe is reported
  dead (with its stderr) rather than "old"; the probe now covers all six
  read-only commands the floor depends on. **Declined two, in part:** the
  fully-typed PiEvent union — events are pi's side of the boundary, read
  tolerantly by design; a rich union would promise shapes pi never signed
  (the missing commands and the exact PiNotification union WERE added). And
  the real-pi smoke opt-in gate — a box with pi installed but broken should
  fail its smoke loudly; that is what a smoke is for (it already skips where
  pi is absent).
- **S1 — summary statuses are exactly `idle | running | waiting | exited`**
  (the plan's §5 list). "Resting" is not a fifth status: a resting
  conversation is `exited` at the conversation level plus the session's
  existing `alive:false` — same word the rest of the board already uses.
