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
it is. The test is per probe, and it is taken as each frame is read:

- A program that **described itself in answer to this probe** (a `described`
  event carrying the probe's command id, or volunteered, read after the probe
  was written and before its refusal) and then **itself** refused that same
  probe understood it and declined it. It is refused in its own sentence
  alone. OpenCode is this case: its `initialize` answer describes it, and then
  its `session/load` fails.
  Codex is this case too, for a revive whose thread is gone: its `thread/resume`
  is refused with an error of Codex's own (not method-not-found), so the Codex
  transport speaks the handshake's description on the probe's id and then the
  refusal: *Codex could not resume its thread (Thread not found: thr_…); the
  conversation was not revived and its thread is kept for the next try.* The
  record keeps naming the thread, and a retry resumes it.
- Every other refused probe is still refused as one that does not speak the
  transport:
  - a program that refuses without describing itself first: the fake agent
    that predates `who`, and a Codex, Claude Code or OpenCode build that
    refuses `initialize`. The old OpenCode's `session/new` still succeeds and
    describes it, but that description is read after the refusal, so it does
    not count, however the two lines arrive;
  - a later probe refused after an earlier probe described the program: a pi
    from before `get_entries` answers `describe`, then refuses the `history`
    probe with *unknown command: get_entries*;
  - a probe the daemon refused itself (an encode that threw, a stopping
    program), which the program never answered;
  - a Codex build that answers `initialize`, `config/read` and `model/list`
    but lacks `thread/start`: *Method not found: thread/start*. Codex's one
    `describe` probe is several requests, and the models may answer before
    the thread. The Codex transport speaks the describe's description only
    once both the thread and the models are in (or ahead of a step refused
    with Codex's own reason), so an earlier step's answer never makes a later
    step's method-not-found read as understood, whichever order the answers
    come in and whether or not guidance made the thread wait for
    `config/read`.
  - a probe the program never acknowledges, even after describing itself.

## The run

One isolated world, built with the kit in `kit/` and #307's tour driver and
section-08 step, reused unchanged from
`backlog/cli-first-citizen/evidence/2026-09-23-307-rulings/tour/` (`drv7.mjs`,
`lib.mjs`, `tour6.mjs`, and its Chats context in `contexts/chats/`). `kit/`
holds everything else the run uses: #307's world kit (`setup-world.ts`,
`start-daemon.sh`, `live-harness.mjs`, and the program stand-ins `pi`,
`claude`, `codex`, `opencode` and `git-ssh-mirror`, which run the acceptance
suite's fake peers), and this run's scripts. Every script reads its paths from
`kit/env.sh`; nothing points outside the repository except the state
directory you name.

To rerun it, from a checkout of this branch with its dependencies installed
and `apps/mobile/web/dist` built (bun 1.4.2, node 22 and Playwright's
Chromium at the paths `kit/env.sh` and `drv7.mjs` name):

```sh
K=backlog/cli-first-citizen/evidence/2026-09-23-ag04-revive-refusal/kit
export AG04_RUN=/tmp/ag04-proof            # any absolute directory
export DAEMON_REPO=<a checkout of the base branch, claude/provider-feature-linear @ 46d6d36e>
bash $K/world.sh                           # 1
bash $K/seed.sh                            # 2
bash $K/store.sh aside && bash $K/restart.sh   # 3
bash $K/shots.sh before                    # 4
DAEMON_REPO=$PWD bash $K/restart.sh && bash $K/shots.sh after   # 5
bash $K/store.sh back && ONLY="desktop light" VIDEO_NAME=desktop-light-08-opencode-retry-revived \
  bash $K/shots.sh after-retry $K/retry.mjs   # 6
```

1. `kit/world.sh` sets up the world with one Chats context (#307's, with its
   work directory moved into `$AG04_RUN`), starts the daemon from
   `$DAEMON_REPO`, the desktop live harness on port 5241, and the phone
   gateway on port 7420.
2. `kit/seed.sh` starts **OpenCode revive** over RPC, as #307's `seed.sh` does:
   a Chats conversation, switched from pi to OpenCode, then `remember this`.
3. `kit/store.sh aside` moves the session's entry out of OpenCode's store, and
   `kit/restart.sh` restarts the daemon. The conversation rests.
4. `kit/shots.sh before` runs `tour6.mjs` in all four frames: open the
   conversation, press **Revive**, photograph the refusal, and wait for the
   toast to clear. Shots land in `$AG04_RUN/shots/before/`.
5. `kit/restart.sh` restarts the same world with the daemon from this branch,
   and `kit/shots.sh after` runs the same four frames again.
6. `kit/store.sh back` puts the entry back, and `kit/retry.mjs` presses the
   same **Revive** on the desktop. The kept session loads, history and all.

The committed kit was rerun from the repository after the per-probe fix
(steps 1–3, then 5 in the desktop-light and phone-light frames, then 6), with
the daemon from this branch. It gave the same refusal text and the same toast
box as `capture-output.txt` (`x 233.9, width 972.1` on the desktop), one
**Revive** left after the refusal, and a revive that loaded the kept session.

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

## What the historical frames show

These captures predate the UX-19 toast wrap merged in #382. They prove the
refusal wording and retained Revive action in the original proof world. The
current-main replay was checked with local tests and gate, but these pictures
were not reshot from its final head.

- **Desktop:** before, the toast is 1493 px wide and runs off both edges of the
  1440 px window, starting with the transport-mismatch clause. After, it is
  972 px wide and fits: the whole sentence is OpenCode's.
- **Phone: the historical screenshots do not show the wording change.** The
  toast was one line and did not wrap in that capture: it was
  972 px wide in a 390 px viewport, from x = −291. So the before and after
  phone frames show the same middle slice of the sentence (*…rnal error:
  OpenCode service failure); the conversation was not r…*). The phone half of
  this proof is the driver logs in `capture-output.txt`, not the pictures:
  before, the refusal starts with *This agent program does not speak the
  transport…*; after, it starts with *OpenCode could not load its session…*.
  The toast went from 1493 px to 972 px wide on the phone as well.
