# Integrator ledger: R1, R2 and C9

## Tracer, judged end to end (2026-10-29, on origin/main 38efd6397)

**Built.**
- R2 `crates/tend-daemon`: `compose(w, install, Parts) -> Daemon` (serves once the socket is bound;
  dropping the `Daemon` stops it) and the binary `tend-daemon --under <dir>`. It wires D2 (procedures
  `sessions.spawn`, `.prompt`, `.recall`, `.transcript`, the board stream, the MCP endpoint), D3
  (`Runtime::call` behind `McpTools`, with `Unwired` as `Verbs`) and D5 (`Conversations`, one per
  daemon). `permissions.judge` answers "not wired yet" until D28.
- `src/sessions.rs` is a stand-in for D11, marked `shortcut:` and to be replaced whole: one session per
  spawned conversation, its credential (`TEND_SESSION_TOKEN` in `McpServer.env`/`Hook.env`), its
  `Turns`, the roster `SessionLookup` serves and the board the app follows (today's station shape).
- `src/tracer.rs::parts`: the stand-ins both the binary and C9 compose on: `FakeAdmit`, `FakeJudge`
  allowing as Tend, one `tracer.echo` tool, scarf and garden `tracer`. The binary runs `FakeProgram`
  (claude-code, no capabilities) and `FakeRepo`.
- R1: the desktop root provides `ComposerPorts` (the `Client`, drafts beside the socket, the real
  clock and timers) and an empty `Signal<Data>`, and mounts A11's `Composer` under the picked
  session's turns (`Screen` takes it as children). `--say <words>` makes the self-check type into the
  composer and press Send, and pass once a turn shows the words.
- C9: `harness.rs` composes R2 (`WIRED`: D2, D3, D5, D8, R2); scenario `tracer` (card bullet added).

**Run with real processes.** `tend-daemon --under $TMPDIR/…` serving; `sessions.spawn` over the socket;
`tend-app --socket … --self-check 30 --say "hello from the person"` exited 0 with
`{"sessions":1,"turns":1,"said":["userhello from the person"]}`; `sessions.transcript` returned the
user row, written once as `conversations/<id>/000000000000.json`; the real `tend-helper mcp` relayed
`tools/list` to D2 and came back refused for a credential no session holds.

**Gates (whole workspace).** fmt, clippy (also `tend-app --features desktop`), test (553 passed, 1
ignored = tend-client's manual lane), boundaries, leaks, scarf-diff, traceability, edge-tests.
Mutants: `cargo mutants -p tend-daemon --test-package acceptance`: 67, 8 caught, 45 unviable, 14
missed: the binary (`main`, `run`, `parts`), `Daemon::run` and its `Drop`, and the D11 stand-in's
paging cursors, revision arithmetic, working-state follow and `SessionLookup::find`, which D11
replaces. Over the harness and the tracer scenario: 18, 6 caught, 11 unviable, 1 missed (`>` to `>=`
in the reply wait: the reply is already written at the first look).

**Open.** See the hand-back findings (wave 1 starts on them).

## Step 1: K7's D15 and P6 landed (2026-10-30, on origin/main c4c8199cb)

**Landed.** K7 at 40b9e8a28 rebased onto main with no conflicts. K10's edge tests and ledger
(dbb3a8e51, 79c74bdf1) were already on K7's branch as 6e893dfff and b446d43fd. K12's edge tests and
ledger (684c63c73, 087314a89) were cherry-picked.

**Wired.** R2's line names git as the runtime's `Repo`. The binary now builds `tend_git::repo` on
the real world. Git's program is the first `git` on the daemon's `PATH`, its clones live in
`<data_dir>/clones`, and its environment is `HOME`, `PATH` and `SSH_AUTH_SOCK` as the daemon has them.
`tend-git` joins `[workspace.dependencies]`, so D15's dev-dependency names it from there. D15 is not
wired: R2's line reaches it only through D11, which composes it. C9 keeps `FakeRepo`, and `WIRED` is
unchanged, because no scenario arms on P6 alone. `end_frees_everything` still waits on D11, D21 and
D29.

**Gates (whole workspace).** fmt, clippy -D warnings, test (654 passed, 0 failed, 1 ignored =
tend-client's manual lane), boundaries, leaks, scarf-diff origin/main, traceability (D15 and P6
included, no orphans) and edge-tests. Mutants: no size-L crate changed (D15 M, P6 S).

**Open.** P6's `repo(w, git: Git)` and D15's `new(repo, root: Root)` and `held() -> Result<..>` differ
from their cards. K7 handed these back in K7.md, and the cards should be folded. D15's `Root` has no
builder in R2 until D11 lands.
