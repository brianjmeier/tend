# Worker naming: a lane is called what it is about

Brian, 2026-08-25: *"workers should not be named `worker:id` — run a gpt 5.6
luna with the last portion of the conversation and some previous station and
ask it 'what is this about?' … reusable for naming other things … don't hit
luna with the full session."* Built the same day; decisions made in flight are
recorded here, each revisitable by a one-line ruling.

Brian, 2026-09-01: session names are navigation labels, not status summaries.
They must describe the general ask instead of the latest narrow detail.

## What happens

1. A lane is spawned as `worker:<slot> · <goal>` exactly as before — that
   identity is the crash-safe join key (`reconciledEntries`) and stays until
   the conversation has said something.
2. Every reconcile (the 30s loop) names **at most one** lane: the first unnamed
   conversation that is `idle`. The gate is the glance's `revision` the loop
   already holds, so an unmoved lane costs nothing.
3. The transcript is read whole (`sessions.transcript`) and **excerpted**:
   the opening ~2,400 chars for the ask and framing, and only ~600 latest chars
   to disambiguate the overall topic; thinking blocks are dropped, tool calls
   become `[name]`. The model never sees more than that, however long the lane
   has run.
4. Luna answers a 3–7 word title; it becomes the session's display name via
   `sessions.rename`. That successful automatic title is stable for the life of
   the session. The roster stamps
   `named: {revision, items, at, title?, policy?}`.
5. If Luna fails or returns no usable title, another attempt waits for both 40
   revisions **and** 6 new transcript items. Successful names are never
   regenerated from later implementation chatter. A legacy title with no
   policy stamp gets one corrective pass under the current policy.

## Decisions

**D1 — the name replaces the identity in the display name.** After naming,
the display name is the title alone; `worker:<slot>` is gone from the card.
Every consumer of the identity already falls back to the roster's recorded
`sessionId` when the display name carries none (`reconciledEntries`,
`entryFor` in the lifecycle, the ungrouped scan), so nothing is lost: the
roster is the authority once the spawn has been recorded, and the display
name only ever covered the crash window between spawn and record.
Alternative rejected: keep `worker:<slot> · <title>` — the id is what Brian
does not want to read, and the placeholder card was showing it too (now it
shows the goal alone; the slot stays as `data-worker-slot`).

**D2 — the namer lives in `lib/conversation-naming.ts` and is generic.**
It takes items and a goal, returns a title; nothing in it knows about Workers.
Delegation takes it as an optional `namerFor(tend)` seam — absent, lanes keep
their spawn-time names (every test world, and Reviewers' review lanes, which are
already named after their PR). Other lanes adopt it by passing the seam.

**D3 — Luna through litellm, one-shot pi, no session.** The devbox pi has no
bare `openai` key; its route is `litellm/openai/us/gpt-5.6-luna` (default
provider there is litellm). The namer runs `pi -p --no-session
--no-prompt-templates --no-extensions --no-skills --no-context-files --no-tools
--model … --system-prompt …` through the same managed command runner the clones
use, resolved the way the devbox agent resolves pi (`command -v pi`, else
`~/.npm-global/bin/pi`), with a 45 s bound. Without extensions, Pi's notify
extension prints no OSC escapes; the cleaner and the failure reason still
strip terminal controls. Pi itself retries a 429 three times with backoff
before it exits; the reason then reads as plain words ("the model provider
answered 429 (rate limited)" or "(budget exceeded)"), and the name stays
provisional until the next hourly try.

**D4 — failures are stamped and spoken once.** A namer error surfaces as the
loop's failure (the region says so) and the roster still stamps what was read,
so the lane is not asked again until it has genuinely moved on. A model that
answers nothing usable leaves the spawn-time name standing, stamped the same.

**D5 — thresholds** (`NAMING` in `lib/lane-naming.ts`, beside `lib/worker-delegation.ts`): first name at
revision ≥ 2 (a prompt and an answer); a failed or empty naming attempt retries
at +40 revisions and +6 items. A successful name is generated once, within the
first settled turn, and remains a stable locator.

**D6 — a station that never reconciles names its worker itself.** The namer
runs only from `reconcile`; a station whose loop only draws (the Retrospective)
would leave `worker:<slot> · <goal>` standing for the session's life. Such a
station renames its worker the moment `delegate` returns, from what it already
knows — `Retrospective · <the window's last day>` — with no model call.

## Open for Brian

- Should Reviewers' review lanes and `toolwrights` adopt the namer too? (D2 makes
  it one line each.) Not done: their names already carry the PR / the bench.
- The luna route is hard-wired for the devbox delegation. If a local-machine
  delegation ever wants naming, it needs the local route (`openai/gpt-5.6-luna`
  in `pi/agent/models.json`, which needs `PI_OPENAI_API_KEY`).
