# SDK-08 on main: evidence

Captured 2026-09-24 from `claude/sdk08-durable-requests-on-main` @ `a5630346`
(the linear copy of #335 on main, plus the Day move and Refuse by hand).

Everything runs in this container on isolated run directories, never
`~/.config/tend`:

- The real daemon is `apps/daemon/src/bootstrap/sidecar-entry.ts`, started
  with the flags the desktop shell passes.
- The person's hand is the `tend` CLI (`apps/cli/src/cli-entry.ts`) over the
  daemon's socket.
- The desktop app is `TendApp` over the page client, in headless Chromium, on
  the same socket.
- The phone is the phone entry (`apps/mobile/web`) in its dev harness
  (`?unpaired`), at 390 px on a touch screen, on the same socket. It speaks
  as the person with no pairing; a paired phone's Refuse is proven in
  `procedures.test.ts` ("Refuse by hand").

The two stations are plain userland code in `stations/`:

- `asker` opens errands with an action.
- `answerer` settles what waits for it from its ordinary loop.

This run gives each station one more action, `agent-refuses`. It spawns a
session of that station's. Inside the session, `agent.sh` calls
`requests.settle` with the session's own `TEND_SESSION_TOKEN`, so the verb
runs under a real agent's credential.

#335's scripts (`drive.sh`, `protocols.sh`, the suites) were re-run on this
branch. `refuse.sh`, `refuse.mjs`, `day.sh` and `agent.sh` are new.

## Files

| File | What it shows |
|---|---|
| `01-terminal-open-restart-settle-forged.txt` / `.png` | #335's run, re-run on this branch against a real daemon. The asker opens a request to the answerer, and the daemon stamps the sender. Four forged senders are refused: a `from` field, a made-up token, the person claiming "asker" inside the input (stamped `{kind:"user"}`), and the sender settling its own request. Both requests survive a daemon restart (pid 31734, then 2104). The answerer's loop settles one and refuses the forged one by reading the stamp, and the asker reads the outcome from `ctx.asked`. A request to a station this daemon does not hold is refused, and the sender forgets what it no longer needs. |
| `02-app-answerer-request-waiting.png` | The app: the answerer's own board lists the waiting request with the sender's stamp. The station header shows the neutral count, "1 request waiting". |
| `03-app-asker-request-pending.png` | The app: the asker's board lists what it asked, pending. |
| `04-app-answerer-after-restart.png` | The app after the restart: both requests still wait. The forged one is stamped as the person. The header reads "2 requests waiting". |
| `05-app-asker-request-settled.png` | The app: the asker's board, drawn by its own loop from `ctx.asked`, shows the result. |
| `06-app-answerer-nothing-waiting.png` | The app: nothing waits for the answerer, and the header count is gone. |
| `07-protocols-adapter-then-direct.txt` / `.png` | Brian's three protocols: delegate, babysit, and a workflow node's lines. At `41c876cd` (this branch's copy of #335's `a2767684`) they run on `lib/requests.ts` as an adapter: `delegate-requests.ts` and `babysit.ts` are byte-for-byte unchanged from main, and 48 pass with 1 failure. The failure is a replay artefact. Main added a WC-13 test to `delegate-requests.test.ts` after #335's base, and at this intermediate commit it calls a `root()` helper that the file no longer defines (`ReferenceError`). At HEAD the protocols call `tend.requests` directly, the adapter is gone, and 60 of 60 pass. |
| `08-request-suites.txt` / `.png` | SDK-08's own suites at HEAD, all passing: the acceptance test (a real daemon restarts between open and settle), the daemon owner (31), the v3 to v4 migration (6), catalogue/handle/procedures including "Refuse by hand" (13), and the Refuse UI suites: kit list, rows, `ContextPage`, client port and decoder (30). |
| `09-day-on-the-verb.txt` / `.png` | The Day station on `tend.requests`. `lib/requests` is gone from Day, and Day's own `open`/`forget` calls are shown. Day's station, Start, Later and Backlog's station suites run the real station modules on `tend/testing`'s request kit, which applies the daemon's own rules. Resolve-name, file-ticket (with no second ticket after a crash between request and save), the old queue's carry-over, a request to Day refused, and Start asking Workers all pass: 129 pass, 1 fail. The failure is `Wrap up (A9) > a tick arms one timer…`, a timing flake that has nothing to do with requests: the test waits one `setTimeout(0)` for the wrap-up's disk writes. Run on its own under the same load (about 18), it failed 2 of 6 times on plain main (`53cfb005`) and 3 of 6 on this branch. It passed in the examples shard. |
| `10-terminal-agent-refuse-rejected.txt` / `.png` | **An agent's refuse is rejected.** An agent in a session the asker holds calls `requests.settle` with a refusal on a request addressed to the answerer. The daemon refuses it ("…settled by the context it is addressed to, by a session that context holds, or by the person…") and the request stays pending. For contrast, an agent in a session the answerer holds refuses a request to its own station. That refusal is accepted, and the daemon stamps `by: {kind:"agent", sessionId}`. |
| `11-refuse-desktop-light-1-reason.png`, `-2-refused.png`, `.webm` | **Refuse by hand, desktop, light, on the real daemon.** The answerer's page: the header count "5 requests waiting" opens the list. The pending "walk the dog" row's Refuse opens "Why not, in one line". The reason is typed, and Enter sends it. The row stands "refused by you" with its refusal, and the agent's earlier refusal reads "refused by Answerer's agent". The video is the whole flow. |
| `12-refuse-desktop-dark-…` | The same on the desktop, dark ("sort the post"). |
| `13-refuse-phone-light-…` | The same on the phone, light ("fold the laundry"): short count words ("N waiting"), a full-width reason field and touch-sized presses. |
| `14-refuse-phone-dark-…` | The same on the phone, dark ("feed the cat"). |
| `15-app-asker-reads-the-refusals.png` | The asker's own board, drawn from `ctx.asked`: every refusal, the agent's and the person's, reaches the sender in the answerer's words. |
| `16-terminal-refuse-run.txt` / `.png` | The whole Refuse run as the CLI saw it. After the app's four presses, `requests.list` shows each refusal stamped `by: {kind:"user"}` and the agent's stamped as its session. |
| `stations/` | The two stations, the session script `agent.sh`, the drivers (`common.sh`, `drive.sh`, `refuse.sh`), the app driver `refuse.mjs`, the phone harness `mobile-harness.mjs`, and `protocols.sh`, `day.sh` and `suites.sh`. `<scratch>` stands for the scratch directory the run lived in. |

`2026-09-24-sdk08-refuse/`, beside this folder, holds the Refuse frames from
the visual harness's fixture client. This folder shows the same flow on a
real daemon.
