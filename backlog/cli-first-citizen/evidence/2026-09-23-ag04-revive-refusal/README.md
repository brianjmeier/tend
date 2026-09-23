# AG-04: the OpenCode revive refusal names the real cause

Before and after, on the desktop and on the phone, light and dark: an OpenCode
conversation whose session is gone from OpenCode's store is revived and refused.

- **Before** (`before-*`): the daemon runs from #307's branch
  `claude/provider-feature-linear` @ `46d6d36e`. The refusal starts with
  *This agent program does not speak the transport Tend requires ("describe"
  refused: …).*
- **After** (`after-*`): the same world, with the daemon restarted from this
  branch. The refusal is OpenCode's own sentence and nothing else: *OpenCode could
  not load its session (Internal error: OpenCode service failure); the
  conversation was not revived and its session is kept for the next try.*

Main `c81663e3` cannot show a before: it has no transport client and no OpenCode
program, so the sentence does not exist there.

## What changed

`apps/daemon/src/conversations/transport-client.ts` (`probeOne`) put every
refused probe inside the transport-mismatch sentence. The transport client now
tells the two cases apart from what the program sends, not from which program
it is:

- A program that **described itself** (a `described` event, answered or
  volunteered) and then refused a probe understood the probe and declined it.
  It is refused in its own sentence alone. OpenCode is this case: its
  `initialize` answer describes it, and then its `session/load` fails.
- A program that refuses **without ever describing itself** (the fake agent
  that predates `who`, a Codex, Claude Code or OpenCode build that refuses
  `initialize`) is still refused as one that does not speak the transport. So
  is a program that never acknowledges the probe, even after describing itself.

## The run

One isolated world (state under the session scratchpad `g4`), built with #307's
tour kit (`k7`: `setup-world.ts`, `start-daemon.sh`, `live-harness.mjs`, the
acceptance suite's `fake-opencode` standing in for `opencode`) and #307's tour
driver and section-08 step, reused unchanged from
`backlog/cli-first-citizen/evidence/2026-09-23-307-rulings/tour/` (`drv7.mjs`,
`lib.mjs`, `tour6.mjs`). The scripts in `kit/` are this run's:

1. `kit/world.sh` sets up the world with one Chats context, starts the daemon
   from the base worktree, the desktop live harness, and the phone gateway.
2. `kit/seed.sh` starts **OpenCode revive** over RPC, as #307's `seed.sh` does:
   a Chats conversation, switched from pi to OpenCode, then `remember this`.
3. The session's entry (`ses_fake000001s6enn2.json`) is moved out of
   OpenCode's store, and `kit/restart.sh` restarts the daemon. The conversation
   rests.
4. `kit/shots.sh before` runs `tour6.mjs` in all four frames: open the
   conversation, press **Revive**, photograph the refusal, and wait for the
   toast to clear.
5. `kit/restart.sh` restarts the same world with the daemon from this branch,
   and `kit/shots.sh after` runs the same four frames again.
6. The store entry is put back, and `kit/retry.mjs` presses the same **Revive**
   on the desktop. The kept session loads, history and all.

`capture-output.txt` holds every driver log. Each log gives the refusal's full
text as the page holds it, the toast's box, and the **Revive** count after the
refusal.

## Files

| Frame | Before | After |
|---|---|---|
| Desktop light | `before-desktop-light-08-opencode-revive-refused.png`, video `before-desktop-light-08-opencode-revive-refused.webm` | `after-desktop-light-08-opencode-revive-refused.png`, video `after-desktop-light-08-opencode-revive-refused.webm` |
| Desktop dark | `before-desktop-dark-08-opencode-revive-refused.png` | `after-desktop-dark-08-opencode-revive-refused.png` |
| Phone light | `before-phone-light-08-opencode-revive-refused.png` | `after-phone-light-08-opencode-revive-refused.png` |
| Phone dark | `before-phone-dark-08-opencode-revive-refused.png` | `after-phone-dark-08-opencode-revive-refused.png` |

Every frame also has `*-08-opencode-resting.png` (before **Revive**) and
`*-08-opencode-after-refusal.png` (after the toast clears).

**The session is kept and Revive is still offered (A18).** In all eight runs the
conversation stays resting with one **Revive** button after the refusal
(`revive button: 1` in `capture-output.txt`, and `*-08-opencode-after-refusal.png`).
With the store entry back, the same **Revive** loads the kept session:
`after-desktop-light-08-opencode-retry-before.png`,
`after-desktop-light-08-opencode-retry-revived.png`, and the video
`after-desktop-light-08-opencode-retry-revived.webm`. The revived conversation
answers from OpenCode's own record.

## What the frames show, and one thing they do not

- **Desktop:** before, the toast is 1493 px wide and runs off both edges of the
  1440 px window, starting with the transport-mismatch clause. After, it is
  972 px wide and fits: the whole sentence is OpenCode's.
- **Phone:** the toast is one line and does not wrap (UX-19, which is on main
  and is not changed here). So on the phone, both before and after show only
  the middle of the sentence. The logs give the full text for each phone run:
  before, it starts with *This agent program does not speak the transport…*;
  after, it starts with *OpenCode could not load its session…*. The toast went
  from 1493 px to 972 px wide on the phone as well.
