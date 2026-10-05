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
- **S3 review triage (Codex gpt-5.6-sol, 10 findings, all taken).** The
  rework: the record commits BEFORE the child stands (closes the
  credential-publication race by construction), per-id gates serialize
  spawn/kill/revive, adoption precedes handler attachment so boot events
  replay, settle clears pending dialogs, the reconcile carries a generation
  guard and never broadcasts a failed read, subscribers live at host level
  and survive incarnations, revive-alive is a no-op, write failures are
  reported, stop() drains gates. Custody wiring into the session verbs — the
  review's finding 2 — is S4's core, so S3+S4 landed together.
- **S4 review triage (Codex gpt-5.6-sol, 5 findings).** Fixed four: archive
  now RESTS a running conversation (new `rest` custody — child stops, record
  survives, restore+revive proven) instead of refusing; the coarse settled
  summary writes even when the reconcile's re-read fails; images with
  steer/followUp are refused speakably (pi's steer carries text only) rather
  than silently dropped; agentInfo refuses whole rather than answering a
  partial palette as success. **Declined one:** remote routing arms for the
  six verbs — that is S10's named scope; until S10, conversations exist only
  on the local daemon.
- **S5 — the shell's stream arm is a channel, not a uds.rs entry.** The
  plan said "uds.rs allowlist arm", but streams bypass the unary bridge by
  design (the board stream already rides its own channel). S5 therefore
  generalizes `board_stream.rs` into `stream_ndjson` and adds
  `native_conversation_stream` with the same replace-and-cancel slot —
  one live conversation stream at a time, the plan's own performance rule.
  The Vite side needed nothing: the existing `/v1` proxy arm covers the
  route.
- **S5 — the stream primes unconditionally.** A Response-consumed
  ReadableStream may report no demand before its first byte, so the
  greeting (hello + snapshot) is enqueued without consulting
  `desiredSize`; only progress is demand-gated. Under lag, progress may be
  wholly replaced by catch-up snapshots — consumers must not expect any
  particular progress line (the acceptance test learned this the honest
  way).
- **S6 review triage (Codex gpt-5.6-sol, 6 findings, all taken).** The move
  wall is now ONE implementation judged at precheck and commit (the commit
  had kept the terminal comparison); conversation kill runs the full verb
  shape — rest (custody stops) → owner's hook → removal commit with a
  guard re-judging ownership, credential, and lease inside the write;
  conversation spawn's record commit runs the lease guard; a spawn whose
  first prompt is refused takes its child and record back (retry-safe); the
  stream's `end` verdict now rides the wire before the close (a bare EOF
  reads as a lost connection); the SDK spawn union carries `never` halves so
  both-keys is a compile error.
- **S7 — the whole prototype promotes at once.** The proto panel already
  carried S8/S9 features (palette, stash, queue chips, dialog cards); the
  promotion moves them with it rather than stripping and re-adding — S8/S9
  become verify-and-wire slices over the promoted code. Code moves once.
- **S7 — the Esc contract is `data-running`.** The shell's Esc exclusion is
  `.chat-panel[data-running]`: a streaming chat owns its Esc (abort), an
  idle one lets the key fold the stage — one press never does both, and the
  double-Esc guard is the attribute flipping between presses.
- **S7 — windowed transcript, not a virtual scroller.** End-anchored window
  of 200 entries with "show earlier" paging and jump-to-latest; memoized
  rows with controller-kept identity make snapshots cheap. A real
  virtualization library is v2 if ten-thousand-turn conversations ever feel
  it.
- **S7 — the gap reconcile is a pull.** A progress revision beyond
  last+1 pulls `sessions.transcript` once and applies it as a snapshot;
  ordinary lag needs nothing (the stream's coalescing law already follows
  drops with a whole snapshot).
- **S7 review triage (Codex gpt-5.6-sol, 9 findings; follow-up pass, 5).**
  All lifecycle/authority findings taken: mount-owned subscriptions with a
  native stop command (`native_conversation_stream_stop`), controller
  self-reconnect after daemon restarts (fresh greeting re-syncs, no
  remount), reconcile guarded by epoch+revision with stale progress
  skipped, snapshot authority total (absent messages wipes; optimistic
  copies retire one-per-NEWLY-confirmed, never against history), mid-run
  snapshots reconnect in-flight tools to their live execution state,
  panel-root Esc from any focus (palette dismiss deliberately outranks —
  one press dismisses, the next aborts), exact envelope both directions
  (unknown AND missing keys refuse; hello-first; buildId equality), agentInfo
  generation guard, wake refusals hand the words back to the composer.
  **Declined:** rewriting chat.css into styles.css Tailwind utilities — the
  sheet is the Brian-approved M0 look; its two invented raw colors were
  tokenized (`--accent-wash`, accent color-mix) and nothing else invents a
  value.
- **S8 — coarse transitions broadcast the snapshot they are.** Found live:
  a dialog (and a queue change) reached subscribers only as a progress
  line, which the controller rightly ignores for snapshot-owned facts — so
  the card never appeared until a settle a blocked dialog forbids. The
  host now broadcasts the ConversationState snapshot on every coarse
  transition; queue_update joined the coarse set (user-paced).
- **Full-suite flake fix (babysitter law):** the discovery-worker tests
  spawn a process per call and blew bun's default 5s per-test bound on a
  loaded machine — failing at the BASE commit too. `setDefaultTimeout(30s)`
  in the two files; the bound is about hangs, not speed.
- **S9 review triage (Codex gpt-5.6-sol, 6 findings — 5 taken, 1
  declined).** Taken: a chips-only agent draw also outranks the statusLine
  (one hand per card); the statusLine dies with the child (dropped at
  exit/rest everywhere it could linger); the settled mark wears the hand
  voice, not the mono print; all three decoders enforce the 140-char bound;
  a respond racing a revive keeps its receipt out of the new epoch.
  **Declined:** anchoring answered receipts in transcript chronology — the
  dialog cards themselves live at the transcript tail, and the receipt
  stands exactly where the card stood; inline anchoring would need
  positions the daemon never records.
- **S9 — the real-extension live check rides S10/S11.** M0 already verified
  Tend's pi-extension and a live confirm under rpc against real GPT-5.4;
  the re-verification on Brian's permission extensions lands when the real
  contexts migrate (S11), where real pi runs anyway.
- **S10 — the relay pumps; it does not hand over the fetch body.** A
  Response built on a raw fetch stream never propagates the consumer's
  cancel back to the upstream connection — a folded remote chat would have
  pinned both daemons' sockets forever. The channel client wraps the relay
  in an explicit pull/cancel pump (found by the two-daemon relay test's
  teardown hanging).
- **S10 follow-up (Codex gpt-5.6-sol, 2 findings, both taken):** an
  ambiguous session id is refused BEFORE the local record is consulted
  (the local-first route had short-circuited the collision guard), and the
  relay's OPEN is bounded by the channel's unary deadline so a stalled
  tunnel cannot pin the relay connection (the stream, once open, stays
  long-lived on purpose).
- **S10 — dev-brian's pi upgraded to 0.84.2** (was 0.80.3, npm -g). The
  cross-machine LIVE run (remote conversation in the local app, quit
  survival, bounce revive) needs this build installed as the deploy
  vehicle — it lands with S11's install step, alongside migrating the real
  workers context on brian-setup.
- **S11 — the bash affordance is deferred to v2.** §5's own words: the
  escape hatch is a sibling shell in the same cwd (spawnable today) and
  pi's `bash` command "surfaced later". Surfacing it now means a new wire
  verb (catalogue + ports churn) for a hatch that already exists.
- **S11 — the resting read seeds the panel once.** `sessions.transcript`
  on a resting session reads the session JSONL (D5: local parse — header
  line skipped, id/parentId active path walked from the leaf, tolerant of
  strange lines, capped at the last 500 messages / 64MB); the controller
  `seed()`s once on a resting mount and a live snapshot always outranks a
  late seed.
- **S11 — images ride the composer.** Paste or drop, up to 4 × 8MB, chips
  beside the stash, cleared on send and restored on refusal. Mid-run they
  still refuse (S4's law: steer carries text only).
- **S11 — the prototype is deleted, not demoted.** chat-proto.html, the
  proto sources, the bridge, its vite arm and tsconfig include are gone;
  the deterministic tape lives on as fake-pi in the test suites, which is
  the fixture harness the plan wanted.
- **S11 — context migration follows the install.** The live 0.1.26 daemon
  would refuse `agent:` in a machine declaration outright, so brian-setup's
  contexts migrate only after the 0.1.27 install stands — install first,
  then migrate, then prove live.
- **S1 — summary statuses are exactly `idle | running | waiting | exited`**
  (the plan's §5 list). "Resting" is not a fifth status: a resting
  conversation is `exited` at the conversation level plus the session's
  existing `alive:false` — same word the rest of the board already uses.
- **S11 — the four delegation-heavy contexts migrate later, under Brian's
  eye.** Toolwrights is migrated, committed (brian-setup 19f27d39), and
  proven live end-to-end: real GPT-5.4 conversation, daemon restart,
  boot-reconcile to resting, revive on epoch 2, prompt answered. That is
  the recipe. workers, prs, pr-reviewers and pr-babysitters stay on
  terminals for now because their delegation machinery reads pi session
  files directly for stall detection and babysitter revival — moving them
  is a redesign of that probing (the conversation summary already carries
  what most of it grep'd for), not a mechanical swap, and it deserves its
  own pass rather than a tail-end edit to this arc.

## D8 — the agent's palette is one tool (2026-08-25, Brian)

**Decision:** the pi adapter registers a single tool, `tend`, taking
`{command, input}`; `command` is any entry of the session's catalogue
(`tools`, scoped by the daemon), `input` that command's own input. The tool
is a wrapper around the `tend` CLI the daemon leaves beside the adapter, so
an agent's call and a shell's call are the same call. Supersedes the
one-tool-per-entry projection (`tend_sessions_send`, …) the M0 sign-off saw.

**Why:** Brian: "we just have a single tool called `tend` and all the
commands are things you can call on top of the tool … that opens the door to
decoupling from pi eventually." The permission boundary is unchanged and is
the daemon's (`agentMayCall` on every RPC path); the enum is presentation.
The catalogue stays the daemon's one truth — the adapter folds it, the
daemon's `tools` read is untouched (option A of the 2026-08-25 ruling).

## D9 — the composer's foot holds the controls; the name prints once (2026-08-26, Brian)

**Decision:** the chat panel has no header. The session's name is the app
bar's (`app-bar__session`), printed once. The model and the thinking level
are chips at the foot of the composer card, each opening Tend's own menu
(`FloatingMenu`, the strip picker's vocabulary, hung *above* the composer
from the body) — never a native `<select>`. The context/cost facts, the
hand-voice status line, and the send mark stand in the same foot row
(facts and status right, controls left; t3code's composer footer was the
reference). A resting session's model and level are facts, not controls.

**Why:** Brian on the 0.1.35 build: "the model selector should be at the
bottom … the title should not appear twice … the effort selector should
also be at the bottom … the model selector should not be native, but
proprietary, we already have our own dropdown." The palette is the child's
(`sessions.agentInfo`), grouped by provider in the order it was listed; the
chosen row carries the mark. `/model`, `/effort`, and Tab still cycle.

**Also fixed under this ruling:** an extension's `setStatus` line arrived
with its terminal colours (`\x1b[38;5;241mLSP Inactive\x1b[39m` — pi's LSP
lens footer) and rendered raw in the hand voice. The daemon now strips
terminal escapes where the line lands (`plainStatusText`,
`conversation-state.ts`), so every projection — glance, chat, CLI — reads
the words. **Ruled (Brian, 2026-08-26, option c):** an extension's
`setStatus` footer (LSP, MCP…) is a machine print, never the hand — the chat
shows it as a muted fact beside the controls, and the hand-voice status word
is pi's own state only (`thinking…` / `settled ✓` / `resting` / `gone`). The
daemon's glance still carries the line (D3, facts-only); the voice is the
renderer's.

## D10 — the chat prints; the hand stays on the board (2026-08-27, Brian)

**Decision:** the chat surface carries no hand voice and no attribution
ticks. Your turns are right-hand bubbles, the agent's answer is the sheet's
own type — alignment is the attribution. The agent's process (thinking,
tool calls) is one quiet *trace* of folded rows, kept in pi's content
order — thinking, any preamble line ("Let me look…"), then the calls it
announced — so the answer proper, which pi speaks in a later message,
stands below its trace: an icon
for the kind (read / edit / execute / fetch / other), the tool's name and
its one-line data summary, `+n −m` for an edit, no "OTHER" word and no
character counts. The panel paints solid paper over the board's dot grid,
edge to edge, and sizes itself by the board's scroll box (not `h-screen`,
which runs 56px past it); the transcript and the composer share one
800px reading column.

The composer is one card: the textarea, then a foot with the **Model**
menu and the **Thinking level** chip at the left — clicking the chip opens
a slider where the menu would hang, one stop per level pi reports, the
levels printed under the track, the arrows step it (Brian, 2026-08-27:
"a slider, not a dropdown … if I click the current effort level then the
slider should appear where the drop-down was") — and a real send mark at
the right, a leaf paper plane (the blade bows, the fold is the midrib, the
tail grows a petiole; Brian: "I did like the paper plane more … a custom
leaf paper plane") (ink
when there is something to send, the stop square in the danger tone while
a run streams). A slim print line under the card carries pi's own state as
a dot and a word (`settled` / `thinking…` / `resting` / `gone` — no ✓, no
hand), an extension's `setStatus` footer as a fact beside it, and the
context/cost at the right. The keyboard-hint sentence is gone (the design
law: copy that explains a UI is the UI's failure). The model menu grows a
filter field past twelve rows. `/model`, `/effort`, Tab, ⌘S, Esc all keep
their contracts.

**Why:** Brian on the 0.1.37 build: "the settled freehand text… we are
overdoing it. The same thing applies with the you and pi thingy… I don't
think it looks clean at all. The thinking traces also don't look clean, and
the contrast with the dotted background and the text is also bad… it's
okay to remove… the sketchy style of tend in some areas where it just
doesn't fit and makes us look unclear and unprofessional." The board keeps
the hand (cards' status lines, the wordmark); the conversation is print.

**Also fixed under this ruling:** the controls stayed facts and the `/`
palette stayed empty on a fresh session — `ChatPanel` asked
`sessions.agentInfo` once, while pi was still *starting*, and a refused ask
was never retried because nothing in the effect's deps moved afterwards.
The ask now waits for the child to leave `starting` and knocks again two
seconds after a refusal.

## D11 — a fork is a new durable conversation branch (2026-08-31, Brian)

**Decision:** Tend exposes pi's fork behavior in two places: `/fork` opens a
latest-first picker of prior user messages, and each settled user turn has
an edit control. Both fork *before* the selected message, switch the running
conversation to pi's new session file, and restore the selected words to the
composer for editing and resubmission. Forking waits for an idle child; a
resting conversation wakes first. A cancelled extension prompt changes
nothing.

The fork is durable Tend state, not just child-process state: the session
record's `run.sessionFile` and the matching launch argument are replaced in
the same commit before the new epoch is broadcast. Revive therefore follows
the branch. A custom agent program that does not expose its session file as
one launch argument is refused before pi changes sessions, because Tend
cannot honestly promise that durability.

**Why:** Brian asked for parity with pi.dev both through `/fork` and through
editing a previous message. This supersedes D7's temporary deferral of fork
UI; the transcript-entry ids and fork candidates now come from pi's durable
entry tree rather than being inferred from streamed message events.

## D12 — machines own uploaded files; prompts attach them (2026-09-01, Brian)

**Decision:** the composer accepts files from a paperclip picker, clipboard,
or a drop anywhere on the chat panel. Source bytes are read immediately and
every file is uploaded at attach time through the session-independent
`machines.upload` infrastructure procedure (eight total items; four images
at 8 MiB each, other files at 10 MiB each).
The named machine writes each upload atomically, with a server-generated
opaque id and private file permissions, beneath its Tend file directory. A
native app bridge admits up to 16 MiB only on this upload route (enough for
the 10 MiB file after base64 expansion); every other RPC keeps its 64 KiB
body ceiling. A later `sessions.prompt` carries the returned machine-bound
handle in its `attachments` parameter; the conversation host verifies and resolves it and
gives pi images through its native image-prompt shape and other files as
stable absolute host paths in a folded `[tend attachments]` transport block.
An empty `message` with attachments is a valid user turn.

An upload begins with a 24-hour temporary lease. Prompting claims it for that
session; archive and restore keep the claim, while permanent session deletion
releases it. Removing an unsent item from the composer calls the independent
`machines.discard` infrastructure procedure and deletes it immediately. Each
machine daemon reconciles claims against its active and archived sessions at
startup and sweeps hourly, removing expired unclaimed uploads and stale crash
leftovers. D13's persisted text draft deliberately owns no upload handles; a
future attachment-bearing draft must become another explicit durable owner.
Until then an abandoned unsent attachment is bounded by the temporary lease.

Each machine admits at most 2 GiB of attachment contents and preserves at least
1 GiB of free disk space. Reaching either boundary refuses the new upload; the
collector never silently evicts a file claimed by a session. The local daemon
and every SSH daemon enforce those limits over their own private store.

Upload names its destination machine and never names a session. Prompt names
its session and never carries file bytes. For both calls, a
`MachineProcedureStrategy` adapter decides how the procedure reaches the
selected machine: the local adapter invokes in process; the SSH adapter uses
that machine's daemon channel. Conversation custody never branches on
transport. For an SSH context, bytes therefore cross Tend's existing forward
and are stored on the remote hosting daemon rather than on the Mac. The
machine-bound handle can be retained by a future attachment-bearing draft or completed
by a background upload without inventing a session upload action.
Once the composer says the item is attached, deletion of the original — in
particular macOS's short-lived screenshot files — cannot invalidate it.
Steers, follow-ups and messages held through compaction carry attachments like
an ordinary prompt: pi queues images beside a steer or follow-up (since 0.52,
below the floor Tend's spawn probe demands), and the other files are manifest
lines in the words (CH-08 — the earlier text-only refusal rested on an older pi).

**Why:** a local path is meaningless to a remote agent, and retaining a
browser `File` until Send leaves temporary sources in the custody of the OS.
Eager snapshotting makes both cases one rule: the bytes live where pi will
read them before the UI represents the attachment as ready. Keeping upload
independent preserves the domain boundary: machines own files; prompts give
those files meaning in a conversation.

## D13 — composer text is a daemon-owned per-conversation draft (2026-09-03, Brian)

**Decision:** every conversation has one automatic text-only draft. The daemon
stores it privately as optional `run.draft` (absence means empty), caps it at
16 KiB of UTF-8, returns it from transcript/snapshot state, and broadcasts each
accepted replacement on the existing conversation stream. It never rides the
board snapshot. `sessions.draft {id, draft}` is a user/owning-context verb and
is not available to the conversation's agent credential; remote routing follows
the session's owning machine exactly like the other conversation verbs.

The renderer waits for a 350ms quiet window, keeps at most one write in flight,
and coalesces everything behind it to the newest value. Clearing (including a
send) writes immediately, and leaving the conversation flushes pending words.
Accepted daemon write order is the conflict rule across devices: last write
wins. A clean composer accepts a draft arriving from another device; local
unsaved words stay in hand long enough for their pending write to win. Prompt
attachments remain ephemeral composer state under D12 and are not persisted by
this text draft.

**Why:** a draft belongs to the conversation, not to whichever renderer happens
to be open. Keeping the daemon as the sole durable owner makes navigation,
restart, remote sessions, and multiple devices all use the same source of truth,
while replacement snapshots avoid a keystroke log and the debounce avoids a
whole-document write for every keypress.

## D14 — a bounded page still says what it holds (2026-09-10)

**Decision:** the two bounds the conversation page keeps — the per-entry
preview budget and the live paint budget — no longer answer with a notice
where content belongs.

An entry over `CONVERSATION_MESSAGE_PREVIEW_BYTES` is *shaped*, not replaced:
its identity fields survive whole (so a tool result still folds under the call
that made it), its text survives head-first up to
`CONVERSATION_MESSAGE_PREVIEW_HEAD_BYTES`, cut at a whole line, and what it
left behind is counted in `omitted: { bytes, lines }`. The row reads by that
head and offers `+N lines — show the rest`, which pulls the remainder in place
through the entry's own content reference. The bounded JSON viewer stays for
entries with no row to expand into.

A progress event over the same budget is shaped the same way when it carries a
message; only an event with nothing shapeable (a single oversized delta) still
costs the live paint its footing. And an interruption is no longer the rest of
the turn: the paint stays dark only until a message starts whole, because from
its first delta the live tail has no hole in it. A resync with nothing in
flight is not an interruption at all.

**Why:** the bounds exist so a huge entry cannot cost the renderer its memory
or the stream its footing — not so the hand loses the output. "Content
deferred" as a whole row, with a dialog of raw JSON behind it, answered the
budget honestly and the reader not at all; a head plus a count answers both.
The same reasoning applies to the interruption notice, which latched for a
whole turn and left long turns printing nothing but that sentence.

## D15 — a send is confirmed by a bounded identity, and a turn cannot grow its column (2026-09-10)

**Decision:** a shaped entry carries the daemon's bounded WITNESS for the whole
text it was cut from (`textFingerprint` in `protocol/conversation-pages.ts`,
computed identically on both sides), and confirmation matches on that. The head
on the page is never evidence: two different messages can open the same way, and
a prefix rule released the wrong one (Brian's review of PR #118). Whole-payload
equality and the attachment-manifest rules are tried first and unchanged. The
session names each user turn by its witness when the page carried a head, and by
its own words otherwise. Occurrence accounting stays per name: two identical
sends are two rows, each releasing its own custody. This is display
reconciliation, never transport idempotency.

**And:** every flex link between a turn's words and the transcript column
carries `min-w-0`, and the bubble carries `max-w-full` with
`[overflow-wrap:anywhere]`.

**Why:** both are the same lesson from Brian's 2026-09-10 report. A projection
that shortens the words the transcript shows cannot be allowed to break the
identity a pending send is matched by — the original stood stranded below the
answer because it could not be released. And a flex item's `min-width: auto`
means a truncating child's whole string is its parent's minimum: a long board
summary made the bubble 2103px wide inside an 800px column, painting out to the
left under the board. Bounding it where the intrinsic width is born is better
than clipping the pane, which would also clip menus and overlays.

## Oversized messages and failed-send deletion — 2026-10-05

Before delivering a chat message, the renderer measures both its UTF-8 text and
the JSON request, including recall and attachment references. A message over
the 16 KiB draft budget, or a request approaching the 64 KiB transport bound,
is uploaded whole as a text file on the session's recorded machine. The short
replacement asks the agent to read and respond to that file. Existing
attachments and the selected delivery mode ride along. The filename uses the
send's identity so different folded messages cannot confirm one another.
Preparation happens once per outgoing message; retries reuse the same file,
replacement words and invocation id. File preparation failures stand failed
immediately, with the original words retained. The normal eight-file and
10 MiB file bounds still apply.

Every failed outgoing row offers Delete beside Retry, including steers and
queued follow-ups. Delete removes only that local failed row; it neither
changes transcript history nor consumes the current draft, and it returns
focus to the composer. Sending, accepted and confirmed rows cannot be deleted
through this gesture. No SDK verb or wire vocabulary is added.

## Backlog

The v2 items above are tickets under [`backlog/chat-surface/`](../backlog/chat-surface/spec.md) (CH-01…CH-06), opened 2026-09-09.
