# SDK-08 evidence: a durable request from one station to another

Captured 2026-09-24 from `claude/sdk08-durable-requests` @ `41f4ee95`.

All of it runs in this container, on an isolated run directory (never
`~/.config/tend`):

- The real daemon is `apps/daemon/src/bootstrap/sidecar-entry.ts`, started
  with the flags the desktop shell passes.
- The person's hand is the `tend` CLI (`apps/cli/src/cli-entry.ts`) over the
  daemon's socket.
- The app is the desktop renderer (`TendApp` over the page client) in
  headless Chromium, talking to the same socket.

The two stations are plain userland code, in `stations/`:

- `asker` opens a request with an action.
- `answerer` settles what waits for it from its ordinary loop.

Each one draws its own board in the default view's shape. Tend has no request
surface of its own. The daemon holds requests, `requests.list` and `tend call`
read them, and a station that wants them seen draws them. So the app
screenshots show the stations' own boards, rendered by the default view.

## Files

| File | What it shows |
|---|---|
| `01-terminal-open-restart-settle-forged.txt` / `.png` | The whole run. (1) The daemon starts. (2) The asker's action opens a request to the answerer; `requests.list` shows it pending, with the sender stamped by the daemon as `{kind:"context",contextId:"asker"}`. (3) Forged senders are refused: a `from` field is refused by the verb's schema, a made-up session token is refused, the person claiming "asker" inside the input is still stamped `{kind:"user"}`, and the sender settling its own request is refused. (4) Both requests are on disk in `state-document.json`; the daemon process is killed with SIGTERM and started again (pid 4510, then 5575), and both requests are still pending. (5) The answerer's loop reads `ctx.requests` and settles: the asker's request gets a result, and the person's forged one is refused by reading the daemon's stamp. The asker's own loop then reads the outcome from `ctx.asked`. (6) A request to a station this daemon does not hold is refused. (7) The sender forgets an answered request. |
| `02-app-answerer-request-waiting.png` | The app: the answerer's board lists the waiting request, its input verbatim and its sender's stamp. |
| `03-app-asker-request-pending.png` | The app: the asker's board lists what it asked, pending. |
| `04-app-answerer-after-restart.png` | The app after the daemon restart: both requests still wait. One is from the asker, and the forged one is stamped as the person. |
| `05-app-asker-request-settled.png` | The app: the asker's board, drawn by its own loop from `ctx.asked`, shows the request settled with the answerer's result. |
| `06-app-answerer-nothing-waiting.png` | The app: nothing waits for the answerer once it has settled both requests. |
| `07-protocols-adapter-then-direct.txt` / `.png` | Brian's three protocols: delegate (the Backlog asks Workers for a builder), babysit (a Worker hands its PR session to PRs), and a workflow node's lines to Workers. At `a2767684` they run on `lib/requests.ts` as an adapter over the verb; `delegate-requests.ts` and `babysit.ts` are byte-for-byte unchanged from main, and 48 tests pass. At HEAD they call `tend.requests` and read the props themselves, the adapter is gone, and 55 tests pass. The protocol tests run on `tend/testing`'s request kit, which applies the daemon's own rules. |
| `08-request-suites.txt` / `.png` | SDK-08's own suites at HEAD: the acceptance test (a restart between open and settle), the daemon owner (31 tests), the v3 to v4 state migration, and the catalogue, handle and procedure cases. |
| `stations/asker.tend.context.ts.txt`, `stations/answerer.tend.context.ts.txt` | The two stations' source. The driver writes the answer file's path in place of `__ANSWER_FILE__`. |
| `stations/drive.sh.txt` | The driver that produced `01` to `06`. |

This folder replaces the earlier `2026-09-23-sdk08-requests/`. That folder's
capture came before the settled outcome recorded who settled it (`by`).
