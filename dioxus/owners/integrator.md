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

## Step 1: K2's A1-A5 landed (2026-10-30, on origin/main b85de6367)

**Landed.** K2 at 7273ac9ad rebased onto main with no conflicts; it already carried the C2 prose
`markdown` and C8 `home_tendy` moves. K3's edge tests and ledger (712dd7310, 10b47fa84) and K4's
(f488fa10e, cf8ff51f9) were cherry-picked.

**Wired.** R1 only; R2 serves nothing of A1-A5.
- The desktop root now provides `Signal<BoardPath>` (Home) beside `Signal<Data>`, the two root
  contexts C8 names.
- The web root (`fixture::App`, now built without the `web` feature so `cargo test` renders it) mounts
  A4's `Route` over C8's shipped templates and `Data::fixture()`: `Templates::new`, `fill` for the
  path's last board at the fixture's own instant (2026-01-05T09:00:00Z), `data.asks.len()` and
  `roll_up(..).working` as the counts. `tests/root.rs` renders it and finds Home, its crumb and the
  asks count.

**Open.**
- The desktop root still draws the POC `Screen`, marked `shortcut:`. It moves onto `Route` once the
  conversation entry draws turns and the composer (today a stub) and `Signal<Data>` follows the
  daemon; moving it now would drop the tracer's turns and composer, and its `--say` self-check.
- `tailwindcss` is still not in `mise.toml`, so the token sheet is not compiled and the WebKit runs
  K2 lists (1280/390 px, axe over every arm) are not run.
- K3's C8 request (a region whose card takes its own view type has no way in from `fill`/`Board`) and
  the A5 card's missing `scarf` are for the contract lane and the main session.

## Step 1: K10's D4, D19 and D28 (2026-10-30, on origin/main f8631497a): not landed

**Rebased.** K10 at 3bc53c0dd onto main. Two mechanical conflicts: K10.md (main's "K10 on K7" section
and K10's step 1 section, both kept) and Cargo.lock (tend-gate and tend-git, both kept). K13's and
K12's edge tests and ledgers (3860527f3, 389357a0c, 886e3cb9e, fd20861cd) were cherry-picked; K12.md
keeps main's "K12 on K7" section with K10's below it, under one title.

**Built against main's contracts.** C5's `Verdict::Allow { reason, by }` (99c6bb54c): the gate keeps
a late allow's reason on its pass and answers an allow once with its own words; K10's tests and the
edge tests build allows with a reason (856ce105d). C5's every-garden `Cx::roster` (bc6dd9132): K12's
and K13's roster edges now expect the other garden's session (e2cf68f9b).

**Wired (1f21493af).** R2 builds D4's `Registry` from the compiled toolsets and scarves (a clash
fails the compose), D19's `Admission` as `Admit`, D28's `Gate` as `Judge` over D3's checker (held
weakly: the runtime holds the gate), the roster and D5's turn events, and `tools/list` from D19's
listing. The tracer drops `FakeAdmit`/`FakeJudge`: scarf `tracer` picks `tracer.echo` and
`tracer-gate`'s rule allows every call (shortcut until S17). C9's `WIRED` gains D4, D19 and D28; the
tracer scenario runs through them. `permissions.judge` stays unwired: no card says how a door's
call (Claude Code's `tool_name`/`tool_input`) reads as a `Gated` call.

**Blocked.** `cargo xtask leaks` refuses 66 findings, all in the reviewers' edge tests in core
crates: `crates/tend-runtime/tests/edge_from_K12.rs` (`github` 26, `pr` 21, `ticket` 12),
`crates/tend-gate/tests/edge_from_K13.rs` (`supabase` 3, `pr` 1, a `git push`) and
`crates/tend-runtime/tests/edge_from_K13.rs` (a `git push`). Every other gate passes.

## Step 1: K10's D4, D19 and D28 landed (2026-10-30, on origin/main 5f3661a9f)

**Landed.** K10 at 8d0c0d6e4 (the leaks retry) rebased onto main with no conflicts. K13's and K12's
edge tests and ledgers (3860527f3, 389357a0c, 886e3cb9e, fd20861cd) were already on the branch from
the first attempt, as c3ddbad0a, 4ab003e0d, 5a3246aa0 and 666674aa5; nothing was cherry-picked again.

**Built against main's contracts (4c3a602c9).** C5's `Settle` (4dee0ed2e): the tracer-gate rule and
K13's verdict-tool edges settle with `Settle`, which names no hand. C5's `Cx::setting -> Result`
(4896f338a): K12's and K13's setting edges take the declared default with `expect`. No assertion
changed.

**Wired.** Unchanged from 1f21493af: D4 as the `ScarfBook`, D19 as `Admit` and `tools/list`, D28 as
`Judge` over D3's checker. C9's `WIRED` holds D2, D3, D4, D5, D8, D19, D28 and R2; of the eleven
scenarios only `tracer` arms on them, and it runs through D19 and D28. `permissions.judge` stays
unwired, as before.

**Gates (whole workspace).** fmt, clippy -D warnings, test (878 passed, 0 failed, 1 ignored =
tend-client's manual lane), boundaries, leaks, scarf-diff origin/main, traceability (D4, D19, D28
included, no orphans) and edge-tests. Acceptance (C9) on R2: 42 passed, the `tracer` scenario
included. Mutants: D3 (size L) has no source change in this landing; R2's changed lines, run anyway
over tend-daemon and acceptance: 16, 2 caught, 14 unviable, none missed.

## Step 1: K4's N1-N4 and P7 landed (2026-10-30, on origin/main 1d494aee4)

**Landed.** K4 at 46b0b409e rebased onto main with no conflicts. K9's and K2's edge tests and ledgers
(c339d0ff1, 0a5e05fba, f59f52f9d, e3c045d4e) were already on K4's branch from its fix round, as
69d7ccaa9, b7df18bbd, e70a0734c and c1c6e46a4 (e3c045d4e differs only in K2.md's context lines; the
K2-on-K4 section is identical); nothing was cherry-picked again.

**Wired.** Nothing; each module plugs in through a module not on main yet.
- N1 (supervise): R1's desktop client goes through N1, but the card hands that to A6's
  `connect(sup, build)` (wave 2). The desktop root still takes `--socket`.
- N2 (line): the phone's client in R1, through A23's `mobile_launch` (wave 3); there is no phone root.
- N3 (update-core): A16 (wave 2). N4 (attach): A17 (wave 3).
- P7 (ssh-iap): R2 builds the ssh-iap `Pipe` for D10's `Link::start` and runs D10's `serve` on the
  `FarEnds` that `ends` delivers. D10 is not on main, so R2 has no link to hand a pipe to and no
  `serve`; `tend-daemon link <lane>` (P7's `hand_over` with stdin and stdout) lands with them, since
  nothing listens at its socket until `serve` does.

**Gates (whole workspace).** fmt, clippy -D warnings, test (974 passed, 0 failed, 2 ignored, both
named manual lanes: tend-client's isolated daemon and P7's devbox ssh), boundaries, leaks,
scarf-diff origin/main, traceability (N1, N3 and P7 included, no orphans; N2 and N4 have no Must keep
or Test bullet) and edge-tests. Acceptance (C9) on R2: 42 passed, `tracer` armed; no scenario arms
on K4's modules. Mutants: no size-L crate changed (N1-N3 and P7 M, N4 S).

**Open.**
- N3: `Files` keeps no file mode, so a swapped app lands without its x bit (K4's C3 request, marked
  `shortcut:` in `stage`). A16 cannot ship a working swap until C3 carries a mode.
- N1 and N4 signatures differ from their cards (`Supervisor::new(install, daemon, w)`,
  `attach(socket, credential, session)`); K4.md says why. The cards should be folded.

## Step 1: K8's D1 and D7 landed (2026-10-30, on origin/main c8a11e428)

**Landed.** K8 at 2bad435d1 rebased onto main. Conflicts: Cargo.lock twice (tend-state beside
tend-ssh-iap and tend-supervise, tend-diagnostics beside tend-gate; main's lock kept and cargo added
the new crate) and K3.md (main's "K3 on K6" section and K8's "K3 on K8", both appended, both kept). K11's and K3's edge tests and ledgers (559e604b5, 49b182c48,
dc2e94329, df412634d) were already on K8's branch from its fix round; nothing was cherry-picked.
df412634d differs only by the K3.md resolution; each of its lines is on the branch.

**Wired.** R2's line names "the state writer": `compose` opens D1's `Writer` on
`<data_dir>/state` before it mints the app's credential, and `Daemon` holds it while it runs, so a
second daemon on a running install is refused `ComposeFault::State(Held)` and leaves the first one's
credential (`a_second_daemon_on_a_running_install_is_refused_and_leaves_the_first_ones_credential`).
Nothing reads the document yet (shortcut until D11 and D13). C9's `WIRED` gains D1; no scenario arms
on it alone. D7 is not wired: it is not on R2's line in modules.md.

**Gates (whole workspace).** fmt, clippy -D warnings, test (1042 passed, 0 failed, 2 ignored, both
named manual lanes: tend-client's isolated daemon and P7's devbox ssh), boundaries, leaks,
scarf-diff origin/main, traceability (D1 and D7 included, no orphans) and edge-tests. Acceptance (C9)
on R2: 42 passed, `tracer` armed; the other ten scenarios wait on modules not on main. Mutants on
D1 (size L): 139, 107 caught, 31 unviable, 1 missed: `parts.rs:26` `&&` to `||` in
`Hash::try_from`, the equivalent mutant K8.md records (a name that is not a real hash still fails
its read-back check). R2's changed lines yield no mutants.

**Open.**
- D7: K8.md asks that R2's line gain D7 (R2 hands `ProcessCpu`, spawns `watch`, supplies the build's
  commit set for `BuildInfo`). That is a modules.md edit for the main session; until then D7 has no
  root.
- D1's `commit -> Result<Revision, CommitFault>`, `opened()` and D7's async `open`/`file` and extra
  reads differ from their cards (K8.md says why); the cards should be folded.

## Step 1: K9's D2, D8 and D10 landed (2026-10-30, on origin/main 8775a4dc3)

**Landed.** K9 at 412e57229 rebased onto main with no conflicts; its merge of K4's edges (0bf14c88e)
flattened, so K4's edge tests and ledger (b954274f0, 8303d70a1) land as f492b1a5e and e5db2d062.
K6's (8b5991f44, e31352c59) were cherry-picked. Main moved under the first gate run (the C1 wire
rerun, 9b3891fd8, ended a `wire_gen` drift main carried from eebe89574); rebased once more, clean,
and every gate rerun.

**Wired.**
- R2's state writer opens C3's `Install::state_dir()`, the folder D8's `rollback` restores.
- D10's far end, as R2's card says "on a machine others reach": `Parts.far` is a `TakeLanes` that
  `compose` runs only once it holds the state writer and serves, so a daemon refused the install
  never takes the running one's lanes (P7's `ends` replaces a socket at its path). `tend_link::serve`
  runs on them with `far::Forwarded`: a forwarded `sessions.spawn`, `.prompt`, `.recall` or
  `.transcript` runs on the sessions this daemon holds (the D11 stand-in), a refusal crosses in its
  words, any other procedure is refused naming it, and the board streams from a revision. `Daemon`
  aborts the far end when it stops or drops.
- The binary takes the lanes with P7's `ends` at `link_socket(install)` (`<socket's folder>/link/
  lanes.sock`), the folder made `0700` first. `tend-daemon --under <dir> link <lane>` is the far
  command `SshConfig.remote` names: it writes P7's `READY` line, then `hand_over` with stdin and
  stdout. Run for real: the daemon served, the folder was `drwx------`, and `link control` with
  `{"kind":"ping"}` on stdin printed `tend-ready` and `{"kind":"pong"}` and exited when stdin ended.
- C9's harness hands `FakePipe::serve(machine)`; `WIRED` gains D10. No scenario arms on it alone:
  `ask_answered_from_home_across_two_daemons` now waits on D27 only.
- Not wired: the near side. Nothing builds a `Link` or the ssh-iap `Pipe` yet, because only a
  session verb whose session another machine hosts forwards, and that is D11's `host_of`.
- `leaks` keeps `lane` for tend-daemon, as it does for tend-link.

**Tests.** `crates/tend-daemon/tests/far_end.rs` (FakePipe, a `Link` from another machine to a composed
daemon): a forwarded spawn then transcript read the same session; a refused verb arrives as
`MachineReason::Refused` in this daemon's words; an unknown procedure is refused naming it; the board
streams past revision 0 with the spawned session. `a_second_daemon_on_a_running_install_is_refused_and_leaves_the_first_ones_credential`
now also fails if the refused daemon takes the lanes.

**Gates (whole workspace).** fmt, clippy -D warnings, test (1096 passed, 0 failed, 2 ignored, both
named manual lanes), boundaries, leaks, scarf-diff origin/main, edge-tests. Traceability: D2, D8 and
D10 clean; the workspace lists 8 orphans of other owners (N3, P6 x4, P7 x2, D28), none K9's.
Acceptance (C9) on R2: 42 passed, `tracer` armed. Mutants: no size-L crate changed (D2, D8, D10 M);
over R2's `far.rs` anyway: 16, 1 caught, 3 timeouts (the board's revision comparison), 12 unviable.

**Open.**
- P7's two Must keeps (owner-only lane socket with a peer-uid check; each lane name read in its own
  task within a deadline) are still orphans on main. R2's `0700` folder keeps other users off the
  socket meanwhile; the peer check is K4's.
- The lane names are spelled twice: P7's private `lane_name` and R2's `LaneName` for the far
  command's argument. P7 exporting its parse would leave one spelling.
- A forwarded refusal loses its kind (D10's open item): the near caller sees `Refused { why }`.
- `link_socket` is R2's own, as `app_credential` is; if another process (D32's boot, N1) needs it,
  it belongs on C3's `Install`.

## Step 1: K8's D1 restore landed (2026-10-30, on origin/main bba6eb55a)

**Landed.** K8 at 35e65037f, rebased with no conflicts: D1's `restore(&Install, generation, &World)`
and `folder(&Install)` as the card names them, a set-aside document's revision never served again, and
a set-aside document kept in place until the booted one is written past it. K11's edges and ledger
were already in K8's branch; K3's (11b9fe9be, 6d27942b3) are cherry-picked.

**Follow-through.** K8 dropped `Writer::restore(dir, world, generation)`, which D8's `rollback` (on
main since b385d7f00) still called; it now calls `tend_state::restore(install, generation, world)`,
the card's call. No R1/R2 wiring: the card names D8's `rollback` as `restore`'s one caller.

**Gates (whole workspace).** fmt, clippy -D warnings, test (1138 passed, 0 failed, 2 ignored, both
named manual lanes), boundaries, leaks, scarf-diff origin/main, edge-tests origin/main. Traceability:
D1 clean, no strays; the workspace lists 5 orphans of other owners (P6 x4 K7, D28 K10), none K8's.
Acceptance (C9) on R2: 42 passed, `tracer` armed, the other ten wait on unwired modules. Mutants
(`--in-diff`, tend-state and tend-helper): 19, 17 caught, 1 unviable, 1 missed.

**Open.**
- Missed mutant: `restore`'s `e.kind() == NotFound` guard replaced by `true` survives, so no test
  shows a kept document that cannot be read for another reason is refused as `Open(Io)`, not `NotKept`.
- `tend_state::folder(install)` restates C3's `Install::state_dir()` (`data_dir/state`), the spelling
  b385d7f00 moved D8 onto; R2 opens the writer through `state_dir()`. One should call the other.

## Step 1: K13's T1, T8, T10, T11, T12, T14 and S19 landed (2026-10-30, on origin/main 8acafb067)

**Landed.** K13 at ac1137c76 rebased onto main with no conflicts. K10's edge tests and ledger
(0fa382aae, e895cd5eb) were already on K13's branch as 875ec1de2 and 9994720d8 (`git cherry`
equivalent); nothing was cherry-picked again. K12's (74d822d45, b69c14570) were cherry-picked. One
conflict, in `tools/databases/tests/edge_from_K12.rs`: K12 had reworded a comment inside the
polling loop of `edge_databases_an_ask_answers_while_the_pass_is_starting_another_database`, and
K13's ca1df080b had since replaced that loop with one pass run to its end. K13's body was kept, and
K12's four new edge tests and its hours edge were kept whole.

**Wired.** R2's card lists "the registry from every `tools/*` toolset and `scarves/*` scarf".
`crates/tend-daemon/src/catalog.rs` now names the six toolsets (databases, hours, overseer,
safety-rules, tunnels, verdicts) and the upkeep scarf. `tracer::parts` adds them beside its own
stand-ins, so the binary and C9 build D4's registry, D3's tool table and the rule table from them.
The new crates join `[workspace.dependencies]`. `catalog.rs::every_compiled_tool_and_scarf_is_in_the_registry_without_a_clash`
tests the catalog. Nothing emits ticks yet, so upkeep's rules do not run; no scarf a session wears
picks the new tools. C9's `WIRED` gains S19, T1, T8, T10, T11, T12 and T14, and no scenario arms on
them.

**Gates (whole workspace).** fmt, clippy -D warnings, test (1322 passed, 0 failed, 2 ignored, both
named manual lanes), boundaries, leaks, scarf-diff origin/main and edge-tests origin/main pass.
Traceability: K13's seven modules map every bullet, and there are no strays. The workspace lists
main's six orphans: P6 x4 (K7), and D3's push rule and D28's stretch (K10). Acceptance (C9) on R2:
42 passed, `tracer` armed, the other ten waiting as before. Mutants on T8 (size L, `cargo mutants -p
tool-databases --in-place`): 301 total, 266 caught, 28 unviable, 2 missed and 5 timeouts.
- Missed: `record.rs:172` `>` to `>=` in `pool`, and `pass.rs:324` `seeding(..).next().is_some()`
  guard to `true` in `Pass::plan`.
- Timeouts: `pass.rs:221` `reap -> true`, `pass.rs:230` and `pass.rs:331` `delete !`, `pass.rs:275`
  `+` to `*` in `settle`, and `pass.rs:420` `delete !` in `pass_once`.

**Open (K13's).**
- T1's card has said since e5bd5e635 that `now(cx) -> Result<Hours, Answer>` goes through
  `Cx::call`. The branch still has `Result<Hours, Refusal>`, read in process (K1.md). The brief wins
  unless K13 asks the contract lane to change it.
- C5's Must keep from 3fd895c71 says a tool changes a shared value with `Store::update`, never
  `get` then `put`. T14 still does `get`, `await` and then `put` in `overseer.stalls` (`stall:<reason>`
  around `cx.ask`) and `overseer.raise_expired` (`raised:<ask>` around the note draw). S19 does the
  same in `watch` (`filed:<group>` around `hand_off`) and `installed` (`installed:<report>` around
  the mail). With two calls in flight, the same items can be asked, raised, filed or mailed twice.

## Step 1: K10's D28 stretch and D3 push rule landed (2026-10-30, on origin/main b566dc73e)

**Landed.** K10 at a0556837d (ac3968a32 D28's stretch, a0556837d D3's push rule) rebased onto main
with no conflicts. `rust/w1/K10-land-1` already held the first landing attempt (a0ea88894), so this
landing's branch is `rust/w1/K10-land-1-r2`. K13's (439781d38, caf6ff9f9) and K12's (ad454c080,
a189e0455) edge tests and ledgers are cherry-picked, with no conflicts. C5's `Work.report`
(b949a7a88) touches nothing here: no `Work` is built on K10's branch.

**Wired.** Nothing new: D3 and D28 are R2's since K10's first landing; both changes sit behind
their cards' interfaces.

**Gates (whole workspace).** fmt, clippy -D warnings, test (1505 passed, 0 failed, 2 ignored, both
named manual lanes), boundaries, leaks, scarf-diff origin/main and edge-tests origin/main pass.
Traceability: D3 and D28 map every bullet (main's two K10 orphans are gone), and there are no strays.
The workspace lists six orphans of other owners: P6 x2 (K7), P7 (K4), D10 x2 (K9), T5's stuck
reason as data (K12). Acceptance (C9) on R2: 11 scenarios, `tracer` armed and passing, the other ten
waiting on unwired modules. Mutants over the diff (`-p tend-runtime -p tend-gate --in-diff`): 14,
6 caught, 6 unviable, 2 timeouts (`State::settle_late` emptied, and its `==` as `!=`), 0 missed.

## Step 1: K4's P7 lane credential landed (2026-10-30, on origin/main 3fef17dd5)

**Landed.** K4 at e1935a53b (P7 `ends(w, at, proves)` hands out a lane only once D10's check passes;
`SshConfig.credential` goes on ssh's stdin) rebased onto main with no conflicts. `rust/w1/K4-land-1`
and `-r2` hold the earlier landings (both on main), so this landing's branch is `rust/w1/K4-land-1-r3`.
K9's (43c2e93bd, 0e6a0e975) and K2's (e9252e541, edf05b93a) edge tests and ledgers are cherry-picked,
with no conflicts. No `Work` is built on K4's branch, so C5's `Work.report` touches nothing here.

**Wired.** Nothing new: R2's `far_ends` already passes P7 the check, as K4 left it, `|_| false` marked
`shortcut:` until D10 holds the link's credential (K9's, with R2). Until then no far lane opens.

**Gates (whole workspace).** fmt, clippy -D warnings, test (1522 passed, 0 failed, 2 ignored, both
named manual lanes), boundaries, leaks, scarf-diff origin/main and edge-tests origin/main pass.
Traceability: N1 N2 N3 N4 P7 map every bullet (main's P7 credential orphan is gone), and there are no
strays. The workspace lists five orphans of other owners: P6 x2 (K7), D10 x2 (K9), T5's stuck reason
as data (K12). Acceptance (C9) on R2: 11 scenarios, `tracer` armed and passing, the other ten waiting
on unwired modules. Mutants (not required, P7 is size M) over the diff (`-p tend-ssh-iap --in-diff`):
23, 14 caught, 5 unviable, 3 timeouts (`named`'s `+` as `-` or `*`, `line`'s `<` as `<=`), 1 missed:
`SshConfig`'s `Debug` emptied to `Ok(())` passes, since the test only asserts the credential is absent.

## Step 1: K9's D10 credential check and the vouched hand landed (2026-10-30, on origin/main 133fa82d6)

**Landed.** K9 at 1d4e76212 (D10's `LinkCredential` for P7's check, `serve(ends, from, served)` as
one authenticated link, `Link::request(by: &Hand, r)` sending only whether the person asked, and
`Served::call(by: Hand, r)`) rebased onto main with no conflicts. `rust/w1/K9-land-1` holds the first
landing (on main), so this landing's branch is `rust/w1/K9-land-1-r2`. K6's r2 edge tests and ledger
(b1610d337, 490459309) were already on K9's branch. K4's r2 (fd0c9364d, 3e4a6806b) are cherry-picked:
the ledger kept both sections; `tend-link/tests/edge_from_K4.rs` conflicted on its imports, and K4's
five new tests were written on 1101eabf7, before K9's 1d4e76212 changed the signatures. They take the
same signature-only change K9 gave K4's other tests there: `request(&Hand::Tend, ..)`, `Served::call`
takes a `Hand`, and `Hands` records the `Hand` the verb got, `Hand::Machine("laptop")` where it named
`laptop()`. No assertion's meaning changed; all 15 pass.

**Wired (R2).** `far_ends` (`tend-daemon/src/main.rs`) mints a `LinkCredential` per start, in memory,
and passes P7's `ends` `move |said| credential.proves(said)` in place of `|_| false` (the D10 and P7
cards; K4's ledger asked for it). Still `shortcut:`: no near daemon learns the credential until D16
starts this daemon over ssh and hands it over, so no far lane opens yet. `compose` serves the far end
as the link from `home` and `far.rs` passes `_by` to no verb, both K9's shortcuts until D16 and D11.

**Gates (whole workspace).** fmt, clippy -D warnings, test (1591 passed, 0 failed, 2 ignored, both
named manual lanes), boundaries, leaks, scarf-diff origin/main and edge-tests origin/main pass.
Traceability passes with no orphans and no strays: D10's two credential and hand bullets map (main's
D10 orphans are gone), and T5's stuck-reason orphan is gone with K12's landing. Acceptance (C9) on R2:
11 scenarios pass, `tracer` and `long_text_travels` armed, the other nine waiting on unwired modules.
Mutants (not required, D10 is size M) over the diff (`-p tend-link --in-diff`): 11, 10 caught,
1 unviable, 0 missed.

## wf_0d5047aa-eb3: K7's P6 config.worktree ruling and C3 Files (2026-10-31)

**Landed.** K7 at 33dd8d4ba (already on 84eb26144, with K10's fb131df4 edges and ledger as
ac3700cc7 and 9a93c8765) plus K12's r4: 3109c294d (edges), c69b80be7 (its config.worktree edge
reads the card's repository as the clone) and 45aaa0485 (ledger), cherry-picked clean.

**Ruled (main session).** K10's open finding: git writes `<clone>/config.worktree` itself on an
ordinary `git sparse-checkout`, and Tend's git never reads it, so refusing it stopped a push, against
the keep line "nothing written to a clone's config stops a push". `PLANTABLE` is `["commondir"]`;
P6's last Must keep now ends "…and a planted `commondir` is refused and named"; git.rs's test is
`a_commondir_planted_in_a_repository_tend_runs_in_is_refused_naming_it_and_sends_nothing`, tracing
that wording. K10's `a_push_a_squash_and_the_listing_from_a_sparse_checkout_land` and the hostile
config.worktree edges pass. P6 already links through `Files::create_dir_all` and `Files::symlink`
(7c424f208), so no /bin/mkdir or /bin/ln remains; the git.rs:539 stale trace K1 named is gone.

**Gates (whole workspace).** fmt, clippy -D warnings, test, boundaries, leaks, scarf-diff
origin/main, edge-tests origin/main, and traceability over every module pass; test ran 1612 passed,
0 failed, 2 ignored.

## Step 2: K3's A8-A15 and A25 landed (2026-10-31, on origin/main 8d2f920b1)

**Landed.** K3 at 854600ce3 rebased onto main with no conflicts. K2's and K6's edge tests and ledgers
(5fa435bed, 1f766f6ce, bca87b3a9, b8ac2b08f) were already on K3's branch from its fix round, as
b4a84ef82, 1d27e8ee8, 2200aca55 and 0c40d951a. `git range-diff` shows each one identical, so none
was cherry-picked again. K3's own later commits fix two of K2's test reads (9db045c41) and adapt
K2's edges to the inlined `board_of` and to main's brave-lark.

**Wired (R1, ab914af6a).** The C8 card names four root contexts. K1's cd31de8ca left the clock in
desktop.rs, and both new contexts in the web root, to the integrator.
- The web root (`fixture::App`) provides C3's `Arc<dyn Clock>` and A11's `ComposerPorts`. The clock
  is a `ManualClock` standing at the fixture's instant (2026-01-05T09:00:00Z, the instant `fill`
  reads). The ports hold drafts in `MemFiles` under `/drafts`, that clock's timers, and a `Turns`
  that refuses each call in words, because no daemon runs behind the fixture. Home's Tendy composer
  and its asks' time-left bars read them. `tests/root.rs::the_web_root_draws_home_under_only_the_contexts_it_provides_itself_the_wall_clock_and_the_composers_ports_among_them`
  draws the web root under no context but its own (`common::render_bare`). Before the change it
  panicked on the missing clock and ports.
- The desktop root adds the world's clock beside the `ComposerPorts` it already provided. It still
  draws the POC `Screen` (shortcut, as before).
- R2: nothing. A8-A15 and A25 are app components.

**Gates (whole workspace).** fmt, clippy -D warnings (also `-p tend-app --features desktop` over
lib, bins and tests), test (2033 passed, 0 failed, 12 ignored, all named manual lanes; tend-app with
`--features desktop`: 255 passed), boundaries, leaks, scarf-diff origin/main and edge-tests
origin/main pass. Traceability: A8, A9, A11, A12 and A15 map every bullet (A10, A13 and A25 have
none), and there are no strays. The workspace still lists main's two orphans, P6's commondir and
`--` Must keeps (K7's). Acceptance (C9) on R2: 11 scenarios pass, with `tracer` armed and the other
ten waiting on unwired modules (42 tests). Mutants on A9, the one size-L module (`cargo mutants
--in-place -p tend-app` over ask.rs, asks_region.rs and time_left.rs; in place because tend-app's
tests read files outside dioxus/): 49, 37 caught, 12 unviable, none missed.

**Open.**
- `examples/seed.rs` still does not build (`Client::rpc` and `TranscriptRequest` were removed in
  C1), so `--all-targets --features desktop` fails on it. That predates this landing.
- C3's `Install::app_credential()` (77f8f0a5f): R2's `app_credential`, C9's harness and the desktop
  root's `person` still spell `credentials/app` themselves.
- No test can open an agent board in the web root, because the root holds its own
  `Signal<BoardPath>`. Starting a new agent (`Starts`) has no root yet (D20, wave 3).

## Step 2: K7's D11 and P6's fixes landed, D11 not wired into R2 (2026-10-31, on origin/main 30aa98027)

**Landed.** K7 at d0d2313db was already on origin/main 30aa98027, so the rebase changed nothing. The
four reviewer commits were already on K7's branch, so none was cherry-picked: K6's edges 1dd453a46
as 768bdaf4e and K12's edges and ledger 3c1eb7b1f and 04e1b7e62 as a3e5c2a55 and cf1b02fc0 (`git
cherry` shows each one patch-equivalent). K6's ledger 22d83a6d0 is 663f7bf31: the same 62 lines,
placed after main's "K6 on K3" section. K7's later commits change K6's and K12's edge files only to
satisfy `leaks` (617d29300, eae46e0d5).

**Not wired.** The R2 card puts D11 in R2 as the roster, owner state and session lookup, the starts
and ends of `Verbs` and the briefs of `Words`, composed on D1's writer, D6's `Models` and D15's
`Worktrees`. That wiring is built and parked on the local branch `rust/w2/K7-land-2-r2-d11-wip`
(2b3630f3f), not on main, because it breaks C9:
- `tracer`, the one armed scenario, fails at compose. D15's `Root` refuses a path with a dot-folder
  segment (D15's Must keep), and C9 puts each machine's install in a `tempfile` folder named
  `.tmpXXXX`, so `<data_dir>/worktrees` cannot be D15's root. No C3 path names a worktree root.
  Contract request (K1, C3 and C9): `Install` names a worktree root without a dot-folder segment, or
  C9 makes its install folders without the dot.
- Listing D11 in `WIRED` arms `tools_follow_a_move` (needs D11, D19 and D2). The scenario calls
  `sessions.move` to change a session's scarf, and no card gives that move to any module (D11's table
  has `HandedOff`, not a scarf change). Contract request (K1, C9): name the move's owner in the
  scenario's `needs`, or drop the step. K7 raised this in its ledger.
- D5 does not read out a conversation's person lines yet, so the parked `Words` answers D11's brief
  refusals (`Gone`, `Unknown`) and is otherwise still refused as unwired.

**Gates (whole workspace).** fmt, clippy -D warnings, test (2089 passed, 0 failed, 12 ignored, all
named manual lanes), boundaries, leaks, scarf-diff origin/main and edge-tests origin/main pass.
Traceability passes: D11 and P6 map every bullet, there are no strays, and the workspace has no
orphans (P6's two Must keeps from 25b2d2802 are now traced). Acceptance (C9) on R2: 11 scenarios
pass, with `tracer` armed and the others waiting on unwired modules. Mutants (D11 is size L; `cargo
mutants --in-diff` over K7's code not on main, tend-sessions and tend-git): 165, 113 caught, 49
unviable, 2 timeouts (the callsign loop's endless search, caught), 1 missed: `callsign.rs:34`
`fnv1a % PAIRS` as `+`, an equivalent mutant because the index is taken `% PAIRS` again (K7's known
survivor).

## Step 2: K2's A6 and A14 landed, A6 wired into R1 (2026-10-31, on origin/main e88069a88)

**Landed.** K2 at 5b2e1a327, already on origin/main e88069a88, so the rebase changed nothing. The
four reviewer commits are second-round reviews of 5b2e1a327, none an ancestor, all cherry-picked
clean: K4's edges ba8403c8b (four tests in `edge_from_K4.rs`) and ledger 6dfcd5d0d, K9's edges
15c687a01 (`edge_from_K9.rs` reshaped to the five-variant `Unreached`) and ledger a4afc72ca.

**Wired (R1).** A6's card puts the supervision crate and the build-skew warning in the app, R1's
line puts the desktop client through N1, and K2's ledger states the steps; this commit does them:
- `main.rs` resolves N1's `Daemon` (K4's agreement: `tend-daemon` beside the app's own executable,
  `--under <folder>`, the build, `~/Library/LaunchAgents`, `gui/<uid>` from rustix), builds a
  multi-thread runtime, `claim`s the install (a later launch knocks and exits 0), takes
  `desktop_config` (dropping `with_menu(None)`, so ⌘Q and ⌘W are Dioxus's), enters the runtime and
  launches with a `Shell { install, supervisor, build, arrivals }` context.
- The desktop root mounts `come_forward` once, and one `hold_daemon` future: `connect`, the board
  from the stream it checked (`latest()` then `next()`), and when that ends a pause of one second
  on the world's timers and `connect` again, never two at once. While it has no daemon the root
  draws `DaemonLine`. The composer's `Turns` is the client the root holds, refused in words while
  it holds none. Drafts are in `<data_dir>/drafts`. `person()` and `drafts_folder` are gone.
- shortcuts: the app takes `--under <folder>` (or `TEND_APP_UNDER`), as R2 does, until D32's boot
  resolves the Rust app's `Install`; `BUILD` is spelled as R2 spells its own
  (`tend-daemon-<crate version>`, 0.0.0 in both) until a release stamps one build into both.
- Run once with real processes: `tend-daemon --under /private/tmp/tk2l`, then `tend-app --under
  /private/tmp/tk2l --self-check 8`: N1 found the daemon of the app's build (no launchctl call),
  `connect` passed (`"unreached":null`, the self-check now reports the daemon line), `app.lock`,
  `app.sock` and `drafts` were made in the install. It exited 1 as it must with no session; a
  session could not be spawned (the curl POST was refused by the shell's guard), so no turn ran.
- A14: nothing. `ShowPage` reads `Data.pages`; the desktop root's `Data` is still empty until A2's
  fill follows the board (the existing shortcut).
- R2: nothing; A6 and A14 are app modules.

**Gates (whole workspace).** fmt, clippy -D warnings (`--all-targets`, and tend-app `--features
desktop` over lib, bins and tests), test (2136 passed, 0 failed, 12 ignored, all named manual lanes;
tend-app `--features desktop` lib, bins and tests: 302 passed), boundaries, leaks, scarf-diff
origin/main and edge-tests origin/main pass. `traceability A6 A14` passes with no orphans and no
strays. The workspace run lists four orphans, none K2's: P4's random server name, P6's record and
worktrees-link Must keeps, and T14's cited-quote one, all from e88069a88's security lines. Acceptance
(C9) on R2: 11 scenarios pass, `tracer` armed and the rest waiting on unwired modules. Mutants do
not apply (A6 and A14 are size M).

**Open.**
- K4's note stands: `connect`'s first stream read has no deadline, so a daemon that accepts the
  stream and goes quiet holds the root's one connect. Bounding it is A6's (a deadline inside
  `connect` on the world's timers), or R1's around it; neither is built.
- The manual lane is not run: Dock reopen, ⌘Q vs ⌘W, a second launch focusing the first, traffic
  lights at each zoom, an external link, and N1 bootstrapping the LaunchAgent (it would write
  `~/Library/LaunchAgents/dev.tend.test.plist` on this Mac, so it was not exercised).
- `examples/seed.rs` still does not build (`Client::rpc`, `TranscriptRequest`), so `cargo test -p
  tend-app --features desktop` without `--lib --bins --tests` fails on it; this predates the landing.

## Step 2: K12's T3, S2 and S11 landed, all three wired into R2 (2026-10-31, on origin/main 349f9dae1)

**Landed.** K12 at 07eba8573, rebased onto origin/main 349f9dae1. Two conflicts, both mechanical:
`tools/unblock/src/lib.rs`'s `use tend_sdk::{..}` list (K12 dropped `Hand`, main's C5 7f36f2b62
added `ToolsetId`; the union keeps `ToolsetId` and drops `Hand`) and `owners/K7.md` (main's two "K7
on K6" sections and K12's "K7 on K12" section both appended at the end; both kept, main's first).
The four reviewer commits are second-round reviews on top of 07eba8573, none an ancestor, all
cherry-picked clean: K7's edges 3131364b8 (`scarves/spec-writer/tests/edge_from_K7.rs`) and ledger
2e4dffd73, K10's edges c7d9c22eb (`tools/pr/tests/edge_from_K10.rs`) and ledger 1e1ea45bd. The
branch built against main's C5 changes (typed `words`, `Toolset.id`, `Vec<Skill>`) with no edit.

**Wired (R2).** The R2 card builds the registry from every `tools/*` toolset and `scarves/*`
scarf, listed in `crates/tend-daemon/src/catalog.rs`:
- `pr::toolset()` in place of `github::toolset()`, as K12's ledger asks: T3's toolset is T2's with
  the 18 `pr.*` verbs and the PR rulings added, so listing both declares `github.pulls` and
  `github.token` twice. It keeps T2's name (`github`), so K1's follow-up for K12 stands: `pr.*`
  settings sit outside the toolset's namespace until T3 calls T2 through its wrappers.
- `scarf_plan::scarf()` (S2) and `scarf_spec_writer::scarf()` (S11).
- The catalog test now checks every `pr::VERBS` tool and the plan, spec-writer and upkeep scarves
  reach the registry. `xtask/leaks.toml` keeps `pr` for tend-daemon, as it keeps `github` and
  `ticket`.
- C9's harness counts T3, S2 and S11 in `WIRED`. No scenario names them, so none is newly armed.

**Gates (whole workspace).** fmt, clippy -D warnings (`--workspace --all-targets`), test (2283
passed, 0 failed, 12 ignored, all named manual lanes), boundaries, leaks, scarf-diff origin/main and
edge-tests origin/main pass. `traceability T3 S2 S11` passes: every Must keep and Test bullet maps
to a named test, no strays. The workspace run has no strays and the same four orphans as the last
landing, none K12's: P4's random server name, P6's record and worktrees-link Must keeps, and T14's
cited-quote one. Acceptance (C9) on R2: 11 scenarios pass, `tracer` armed and the rest waiting on
unwired modules (D6, D7, D11, D14, D15, D20, D21, D23, D24, D26, D27, D29, D30, D32, D34).
Mutants (T3 is size L; `cargo mutants --in-diff` over the landing's diff in `tools/pr` and
`tools/github`): 251, 186 caught, 60 unviable, 5 missed. The four in `github::facts_of` (the
`viewer` and `Dismissed` comparisons that tell Tend's own hand) are caught by pr's tests (rerun
with `--test-package pr --test-package github`: 5 caught, 1 unviable). One survives: `owed.rs:146`
`index + 1` as `index * 1`, K12's known equivalent mutant (the review at `index` is `Commented`,
so the later-verdict filter skips it either way).

**Open.**
- K1's follow-up for K12: `pr::toolset()` carries T2's name, tool and secret. Until T3 calls T2
  through its wrappers, R2 must not list `github::toolset()` beside it.
- tend-app's `--features desktop` lint was not rerun: this landing touches no app crate.

## Step 2: K9's D16 and D17 landed, both wired into R2 (2026-10-31, on origin/main f4bef57db)

**Landed.** K9 at 088b0ad67, rebased onto origin/main f4bef57db with no conflict. The four reviewer
commits were already on K9's branch from its fix round, so none was cherry-picked: `git cherry`
shows K4's edges 37e0d8fd3 and K3's edges and ledger ce7690f9a and 12fe331ff patch-equivalent to
bbb0c13ac, 286e22380 and 89c4cbabb. K4's ledger a4dc3669b is not patch-equivalent only because it was
written on an older K4.md: its "K4 on K9" section is in 3a8d2d448 word for word.

**Wired (R2).** `compose` in `crates/tend-daemon/src/lib.rs`:
- D16 (C7's `Links` line: "through the sender R2 hands it"): R2 makes the `Links` channel, hands its
  sender to `Machines::new` and its receiver to D26, replacing the shortcut channel whose sender was
  dropped. `memory.machines` answers this machine's `Machines::memory()`, under `parts.machine`.
- D17 (its card owns `gateway.*` and `devices.*`; R2 registers every handler): `Gateway::new` on the
  install's socket, the app credential compose mints and `install.ports.gateway`; `devices.pair`
  (`show_code`), `devices.revoke`, `gateway.status`, `gateway.configure` and `gateway.rekey`, each
  answered with the gateway's status after the press.
- shortcuts, in the code: no memory reader fills D16's reading, so `memory.machines` lists no host and
  no start waits; no machine is added (the person's machines and their P7 `Pipe`s do not reach R2),
  so `Links` stays empty; no relay link or LAN door hands D17 a phone's pipe, so `door` is never
  reached and `gateway.relay` is not registered.
- Tests: `crates/tend-daemon/tests/phones.rs` (3), the person's app over the socket: the code shown
  is the one `gateway.status` reports with access on; a rekey keeps access on and lists no phone, and
  revoking a phone never paired is refused; `memory.machines` lists no machine while nothing reads it.
- C9's harness counts D16 and D17 in `WIRED`. No scenario names them, so none is newly armed.

**Gates (whole workspace).** fmt, clippy -D warnings (`--workspace --all-targets`), test (2348
passed, 0 failed, 12 ignored, all named manual lanes), boundaries, leaks, scarf-diff origin/main and
edge-tests origin/main pass. `traceability D16 D17` passes: every Must keep and Must not maps to a
named test, no strays. The workspace run has no strays and the same four orphans as the last two
landings, none K9's: P4's random server name, P6's record and worktrees-link Must keeps, and T14's
cited-quote one. Acceptance (C9) on R2: 11 scenarios pass, `tracer` armed and the rest waiting on
unwired modules. Mutants do not apply (D16 and D17 are size M).

**Open.**
- D16's card still lists "host reload, restart and sync", downgrade, update holds and downloads;
  reload and sync have no wire procedure on a machine (K9's ledger), and `host.restart` takes a
  station id, so no R2 handler reaches `Machines::restart`, `provision`, `update` or `files` yet.
- D17's devices and seal, and D16's floor, live in memory (K9's shortcuts); a daemon restart forgets
  them.
- tend-app's `--features desktop` lint was not rerun: this landing touches no app crate.

## Step 2: K13's S13, S15, S17, S18 and S20 landed; four wired into R2, S17 waits (2026-10-31, on origin/main acec3e6b9)

**Landed.** K13 at 12f996122, rebased onto origin/main acec3e6b9. Conflicts were mechanical only:
the workspace dependency list and `Cargo.lock` on the pantry, tunnels and safety commits (both
sides kept, the lock regenerated offline), and K7's ledger, where main's "K7 on K12" sections and
K13's copy of "K7 on K13" both append at the end (both kept, main's first). Reviewer commits: K7's
edges c43b016b0 and d101bbb97 are patch-equivalent to K13's 18b7b09f7 and 4b0d911f8; K7's ledger
701e6d3ce adds word for word what K13's 1160607f6 adds (only the context differs), so neither was
cherry-picked. K10's edges 565f84da3 and ledger aabc1512b were cherry-picked (the ledger conflicted
only as two appended sections, both kept).

**Wired (R2).** `catalog::scarves()` lists `home` (S20), `pantry` (S13), `safety-reviewer` (S18)
and `tunnels` (S15), so the registry, the tool table and the rule table hold them; the catalog test
names all four. C9's harness counts S13, S15, S18 and S20 in `WIRED`.

**Not wired: S17.** R2 must name the one scarf that answers judge events (D3's Must keep), so listing
S17 means naming it and dropping the tracer's allow-all scarf. Tried: every gated call then comes
back refused `unreachable`, "safety.check could not judge: set safety.rulesFile in Home's settings",
because the runtime reads every setting's default until D13 (`tend-runtime/src/host.rs:127`) and
T11's rules file defaults to null. C9's `tracer` fails on it. So the tracer keeps its judge
stand-in, marked as a shortcut in `catalog.rs` and `tracer.rs`, until the runtime reads the person's
settings; then R2 lists S17 and names `safety-gate` as `judging`.

**Not wired, no card line: Home's start.** K13's ledger says R2 starts the Home Tendy with
`scarf_home::brief()` and binds T5's `home()` role to it. R2's card says nothing of starting a
session, and starts reach no verb in R2 yet (D11's). Left for the card that owns boot (D32) or D24.

**Gates (whole workspace).** fmt, clippy -D warnings (`--workspace --all-targets`), test (2426
passed, 0 failed, 12 ignored, all named manual lanes), boundaries, leaks, scarf-diff origin/main and
edge-tests origin/main pass. `traceability S13 S15 S17 S18 S20` passes: every bullet maps, no
strays. The workspace run has no strays and three orphans, none K13's: P4's random server name and
P6's record and worktrees-link Must keeps (T14's cited-quote orphan is gone). Acceptance (C9) on R2:
11 scenarios pass, `tracer` armed and the rest waiting on unwired modules. Mutants do not apply (no
K13 module is size L).

**Open.**
- K1's skills follow-up for K13 (the reviewer's and Home's standing text as skills) is not on K13's
  branch: Home still ships `brief()` and every scarf lists `skills: Vec::new()`.
- tend-app's `--features desktop` lint was not rerun: this landing touches no app crate.

## Step 2: D1's key cap fits D13's longest garden choice (2026-10-31, fix 1adadf3a9)

**Landed.** C2 lets a GardenId reach 128 bytes and a SettingId 134 (`fence.` before the longest
scarf id), so D13's `settings/gardens/<garden>/<setting>` reaches 280 bytes, and `Key::parse` capped
a whole key at 256. The cap is now `LONGEST_KEY`, that shape's length spelled from C2's two limits
in `tend-state/src/doc.rs`. tend-state does not depend on tend-wire, and C2 keeps its limits
private, so the two limits are restated there by name rather than imported. Test first:
`a_key_holds_a_gardens_choice_of_the_longest_setting_and_not_one_byte_more` (280 parses, 281 is
refused). No line was added to D1's card.

**Gates (whole workspace).** fmt, clippy -D warnings, test (2427 passed, 0 failed, 12 ignored),
boundaries, leaks, scarf-diff origin/main, edge-tests origin/main and `traceability D1` pass.

**Open.** If C2 raises an id limit, `LONGEST_KEY` must follow by hand; K8's
`a_gardens_choice_of_a_setting_with_the_longest_ids_lands_and_reads_back` (with K11) catches it.

## Step 2: K11's D13, D14 and D30 landed (2026-10-31, on origin/main a3b295467)

**Landed.** K11 at 8454255d4 (`rust/w2/K11`; `rust/w2/K11-rebased` holds the older 9f800bb79),
rebased onto origin/main a3b295467, which carries D1's key cap fix. One conflict: `owners/K3.md`,
where main's "K3 on K9" and K11's "K3 on K11" both append at the end (both kept, main's first).
Reviewer commits: K8's `rust/w2/K11-edge-K8-r2` (efd2d455b edges, f4e9538d5 ledger) were already on
K11 as 1d64d8d44 and 0dfd291e9 (patch-equivalent), so not picked again. K3's
`rust/w2/K11-edge-K3-s2` (44dc25970 edges, d986990cf ledger) were cherry-picked cleanly. K8's
`a_gardens_choice_of_a_setting_with_the_longest_ids_lands_and_reads_back` passes on D1's fix.

**K8's four non-blocking notes.** All four were already done in K11's e3cd37c7e: (a) D13 and D14
warn once per unreadable record at load, `garden-templates` included, and reads drop it silently;
(b) `Templates::list` clones the `Arc<Doc>` before decoding; (c) `name` checks the shipped ids and
the one `templates/<id>` record, listing only for a refusal's closest names; (d) `signins_needed`
reads one `Arc<Doc>`. Added the missing test for (a)'s behaviour in D14:
`each_record_that_does_not_read_is_warned_of_once_however_often_it_is_read` (red on the code before
e3cd37c7e: five warnings, none for the garden's choice). (b), (c) and (d) change no observable
behaviour. D13's load-time warning has no test: `Doc::put` stores only JSON and a part's bytes are
hash-checked on open, so a choice that fails to read as `Value` cannot be built through the
interface; the warning guards a case nothing reaches today.

**Gates (whole workspace).** fmt, clippy -D warnings, test (2523 passed, 0 failed, 14 ignored, all
named manual lanes), boundaries, leaks, scarf-diff origin/main, edge-tests origin/main and
`traceability D13 D14 D30` pass. Mutants do not apply (none of the three is size L).

**Not wired.** D13, D14 and D30 are not listed into R2 by this landing; the runtime still reads
every setting's default (`tend-runtime/src/host.rs`), which keeps S17 waiting.

**Open (from the reviews and K11's ledger).**
- K3: a scarf's secret has no reader (`toolset: None`) yet shows in `signins_needed`; `Declared`
  could be one enum (Choice, Fence, Secret { by }); `fence_of` is `None` for no scarf now that C2
  holds 134 bytes, so C2 could offer an infallible `SettingId::fence`.
- K3's contract request: D13's card lacks `list(&self, at: &Scope) -> Vec<Setting>` and
  `secret(&self, by: &ToolsetId, id: &SettingId)`; D30's card lacks `confine: Confine`.
- The Linux bubblewrap path of D30 has never been run.

## Step 2: D30 runs agent code in QuickJS embedded in the daemon (2026-10-31)

Brian's ruling (2026-10-31): Safety is the boundary that judges actions; the isolate only gives
saved code nothing but `IsolateApi`. So D30 drops the Bun child, its pipe transport, `Confine`
(Seatbelt and bubblewrap) and the `bun` parameter; `Isolate::new(w, sessions)`. Each run gets a
fresh `rquickjs` 0.14 runtime and context with the language's intrinsics only (no `Date` or
`performance`, which read the host clock) on a thread of its own (8 MiB stack, 4 MiB for the code),
so busy code holds no daemon worker. Limits: source 256 KiB, 128 calls, a message 64 KiB and 1 MiB
sent before the code waits (refused before it is kept), 256 MiB of engine memory, and 300 s of the
code's own running time, read from the `World` clock by the interrupt handler; code waiting on
nothing that can answer is cut at once. Dropping a run cuts its code and ends its thread. The
boundary test reads every global and finds only the language's own.

**Gates.** fmt, clippy, `cargo test --workspace`, `cargo xtask` boundaries, leaks,
`scarf-diff origin/main`, `edge-tests origin/main` and `traceability D30` pass; `traceability
D33` lists D33's four bullets as orphans because D33 is not on main yet (it is being built in
another worktree and calls the new `Isolate::new`).

**Closed.** K3's request for `confine: Confine` on D30's card, and the never-run Linux bubblewrap
path: both are gone with the sandbox.

**Open.** F10, D33's adapters line and D33's first Test bullet still say "Bun child"; D33's owner
rewords them along with their traces.

## Step 3: K3's A17, A20 and A21 landed, nothing wired into R1 or R2 (2026-11-01, on origin/main 683243057)

**Landed.** K3 at 9320313f0, rebased onto origin/main 683243057 with no conflicts. The four reviewer
commits (K2's edges 9b37e0071 and ledger 39441c015, K4's edges 0e512ec93 and ledger 8c44ea1fa) were
already on K3's branch from its fix round, as 6afaca63a, c7b676592, 7e11ab798 and cf01f04a2 (`git
cherry` shows each one patch-equivalent), so none was cherry-picked again.

**Not wired.** R1 mounts the board under the root contexts C8's card names, and the card names
eight; none of them is K3's. `Rc<dyn Attaches>`, `SettingsReads`, `SettingWrites`, `AccountWrites`,
`MachinePresses` and `UpdatePresses` are read with `try_use_context` (each marked `shortcut:`), so
without them the terminal says it is not reachable and every settings field and press is disabled
(KI-28). K1 refused them as root contexts until step 3 is on main; it now is, so K3 re-files them.
`ShowOwn` already draws `Own::Section` through A20's `SettingsSection`, but `fill` does not yet send
`Source::Section` to it (A2's, left to K2). R2: nothing; the three are app components.

**Gates (whole workspace).** fmt, clippy -D warnings (`--workspace --all-targets`, and tend-app
`--features desktop` over lib, bins and tests), test (2584 passed, 0 failed, 12 ignored, all named
manual lanes), boundaries, leaks, scarf-diff origin/main and edge-tests origin/main pass.
`traceability A17 A20 A21` passes (A17 has no bullets). The workspace run has no strays and seven
orphans, none K3's: P4's random server name, P6's record and worktrees-link Must keeps, T2's paged
reviews, T3's Tend-login Must keep, and S17's two (review-request rule, briefs as data). Acceptance
(C9) on R2: 11 scenarios pass, `tracer` armed and the rest waiting on unwired modules. Mutants do
not apply (A17, A20 and A21 are size M).

**Open.**
- K3's contract requests: the six ports above as C8 root contexts, with R1's adapters (N4's attach
  for `Attaches`; `settings.list`, `machines.links` joined with `memory.machines`, and
  `sessions.storage` for the reads; `memory.configure` for the floor; `updates.*` for updates);
  `settings.write { id, path, value }` answering `Done`, which C2 does not have; a root taken-over
  signal for A12's `Verb::TakeOver`.
- A21's card still lists reload, restart, sync and "sign in again", none of which has a verb.
- `examples/seed.rs` still does not build under `--features desktop --all-targets`; predates this.

## Step 3: K6's D23 and D27 landed and wired into R2's verbs (2026-11-01, on origin/main 3b17ddb19)

**Landed.** K6 at 720a6a032, rebased onto origin/main 3b17ddb19. The rebase linearised K6's merge
of `rust/w3/K6-edge-K3`. One conflict: `owners/K3.md`, where main's "A17 take-over (step 3)" and
"K3 on K6" both append at the end (both kept, main's first). The four reviewer commits (K7's edges
173bab083 and ledger e40b44b56, K3's edges 758b7b094 and ledger 7fa7d7981) were already ancestors of
K6's head, so they landed through the rebase and none was cherry-picked. K7's later edge (dd3b23b49)
landed the same way.

**Wired (R2, `crates/tend-daemon/src/lib.rs`).** R2's card composes `Verbs` from D27's asks and
D23's monitors, so `ComposedVerbs` now holds both:
- `Verb::Ask` is `Asks::raise`, answered `Queued` ("the person to answer"), as the fake garden
  answers it. `Cx::ask` has already checked that `from` is the caller. `Verb::Withdraw` is
  `Asks::withdraw(ask, why, caller.who)`.
- `Verb::Monitor` from `Hand::Session(s)` is `Monitors::add(s, ..)`, answered `Done("monitor", id)`.
  A code Tendy's is refused "not wired yet: a code Tendy's monitor waits on D24" (D23 takes a
  `SessionId`, and K6 has this open). The person, Tend or a machine is refused `Denied`.
  `Verb::Unmonitor` refuses an id that is not in the caller's own list, `Unknown` with the closest of
  its own, then calls `remove`. `Verbs::monitors` is `Monitors::list` for a session and empty for
  any other hand.
- D23 runs its checks through the MCP endpoint's `SessionTools`, which is built after the runtime
  that holds the verbs. `LateTools` holds it weakly and is set once the endpoint is, as
  `RuntimeChecker` does for D3's checker.
- D27's far read: `far::Forwarded` serves `tend_asks::OPEN` with `Asks::here()`, so another machine's
  `Asks::open` reads this one's asks rather than marking it unreachable.
- `shortcut:` D27's `tendies` receiver is dropped until D24 is wired, so an answer meant for a code
  Tendy's rules goes nowhere. No code Tendy runs yet, so no Tendy can raise one.
- C9 harness: D23 is now in `WIRED`. `cancel_table` waits only on D30. D27 is not listed:
  `ask_answered_from_home_across_two_daemons` would arm with its `raise_ask` step owed and
  `sessions.openAsks` / `sessions.answerAsk` unserved, so it would fail.

Tests (R2): `an_ask_a_tool_or_rule_raises_reaches_d27_waits_on_the_person_and_only_its_asker_withdraws_it`,
`a_sessions_monitor_reaches_d23_is_listed_as_its_own_and_only_it_removes_it`,
`a_monitor_whose_owner_no_session_is_refused_and_a_code_tendys_waits_on_d24`, and in
`tests/far_end.rs` `another_machines_home_reads_the_open_asks_here_through_d27`.

**Gates (whole workspace).** fmt; clippy -D warnings (`--workspace --all-targets`); test (2647
passed, 0 failed, 12 ignored, all named manual lanes); boundaries, leaks, scarf-diff origin/main
and edge-tests origin/main. All pass. `traceability D23 D27` passes with no orphans. The workspace
run has no strays and seven orphans, none K6's: P4's random server name, P6's two (the record, the
worktrees link), T2's paged reviews, T3's Tend-login Must keep, and S17's two (review-request rule,
briefs as data). Acceptance (C9) on R2: 11 scenarios pass. `tracer` is armed and the rest wait on
unwired modules. Mutants do not apply: D23 and D27 are size M.

**Open.**
- D27 has no wire procedure for A9 (`sessions.openAsks` and `sessions.answerAsk` are TS-generated
  shapes nobody serves). `Data.asks` is not filled from `Asks::open()`. A far ask answered from Home
  must reach D27 as `Hand::Person` (K3's note).
- D27's card still reads `withdraw(&self, id)`. It is built as `withdraw(id, why, by)`, which its own
  Must keep needs. "depends on D11" should read "reads sessions through C5's `SessionLookup`".
- D23: a code Tendy's monitors wait on D24. Whom the owner may mail is D26's rule (any live
  session), not the TS tree rule. Monitors and asks live in memory (`shortcut:`).
- D26 is wired into R2 but still not in C9's `WIRED`. Listing it would arm `stop_during_mail_delivery`
  and `long_text_travels`, which this landing did not check.

## Step 3: K2's A18, A19 and A24 landed, nothing wired into R1 or R2 (2026-11-01, on origin/main 3b5a9f6fd)

**Rebased.** K2 at 5e12813e7 onto origin/main 3b5a9f6fd. One conflict, in K2.md: main's "Step 3
review of K3" section and K2's "A18 comments (step 3)" section, both kept. Reviewer commits
cherry-picked: K11's edges 62d9614a2 and ledger 8008daacf; K4's edges fcbba791c, its second edge
commit 1ff4ba36c (not in the hand-off list, but the ledger 4e85d42ed sits on it and it carries K4's
A24 edges) and ledger 4e85d42ed. `edge_from_K4.rs` conflicted with main's K4 `take_over` module;
both modules kept, K4's `windows` after it. K4.md kept main's "K4 on K3" section with "K4 on K2" below.

**Built against main.** K3's leaner `press::run(call, set)` (main) took the call where K2's A19 still
passed `(actions, &press, set)`; A19 now passes `actions.invoke(&press.action, &press.input)`, as
`ShowPress` does (cba96b783). No other change.

**Not wired.** R1 mounts the board under the root contexts C8's card names (eight), and none is
K2's new ones. `Signal<Layout>`, `Signal<Option<Piece>>`, `Signal<SavedFilters>`, `PalettePorts`,
`Rc<dyn Outbox>` and `Signal<BoardDraft>` are K2's asks of R1 in its ledger; A18 and A19 read theirs
with `try_use_context`, so without them there is no Send, Reply, Resolve, saved filter or report.
`Window` is not mounted: R1's desktop root is still the POC `Screen` and the web root draws one
`Route`. A18's threads come from `Data.threads`, which both roots already provide (empty on the
desktop, the fixture's on the web). R2: nothing; D21 is not on main, so `boards.saveFilter` and
`boards.filter` have no handler to register.

**Gates (whole workspace).** fmt; clippy -D warnings (`--workspace --all-targets`, and tend-app
`--features desktop` over lib, bins and tests); test (2742 passed, 0 failed, 12 ignored, all named
manual lanes); boundaries, leaks, scarf-diff origin/main and edge-tests origin/main. All pass.
`traceability A18 A19 A24` passes with no orphans. The workspace run has no strays and seven orphans,
none K2's: P4's random server name, P6's two (the record, the worktrees link), T2's paged reviews,
T3's Tend-login Must keep, and S17's two (review-request rule, briefs as data). Acceptance (C9) on
R2: 11 scenarios pass; `tracer` is armed and the rest wait on unwired modules. Mutants do not apply:
A18, A19 and A24 are size M.

**Open.**
- A19 still keeps its own `Filter { words, kinds }` and `FilterStore`; C2's `next::Filter` and
  `boards.saveFilter`/`boards.filter` (505e5ffc4) are for R1 to convert at once D21 lands, or for
  K2 to move to as K1's note asks.
- `fill` still leaves `Source::Section` regions empty and hands step 2's regions as `Shown::View`
  (K2's "A2 after step 3's contract changes").
- A24's cross-window store and R1's native menu (⌘W to the pane close, ⌘K to the palette) wait on
  R1 mounting `Window`.

## Step 3: K7's D24, D29 and P6's keep lines landed, nothing wired into R1 or R2 (2026-11-01, on origin/main 9d60605c0)

**Landed.** K7 at 4308eb924, rebased onto origin/main 9d60605c0 with no conflicts. The four reviewer
commits were already on K7's branch from its fix round: K3's edges 9674b6f53 as fdf6b686f, K10's
edges 40d4234d0 as 5edb644e0 and K10's ledger da515c271 as 88aedf5bb (`git cherry` shows each one
patch-equivalent); K3's ledger ecb8bdfae is 90e63667f, the same 47 lines placed after K3.md's later
sections (its leading blank line aside). None was cherry-picked again.

**Not wired.** R2's card names neither D24 nor D29. D24 reaches R2 through D32's boot (step 4, which
depends on D24 and must start code Tendies only after D11's roster has loaded). D29's `Desk` takes
D11's `Arc<tend_sessions::Sessions>`, and D11 is still not in R2 (R2 runs its tracer `Sessions`;
see step 2's K7 landing), so `sessions.files.list`, `sessions.files.read` and `files.give` have no
handler to register yet. R1: C8 names `Rc<dyn DeskFiles>` as a root context, but the desktop root
still mounts the POC `Screen` and provides none of the four step-2 ports, and a client adapter would
only reach procedures R2 does not serve; A13's desk keeps saying it is not reachable. P6's change is
inside `adapters/git`, which R2 already builds with `<data dir>/git` as its state folder (K7's
one-line change in `tend-daemon/src/main.rs`). C9's `WIRED` is unchanged: `end_frees_everything`
still waits on D11, D15, D21 and D29, and `c2_round_trip` on D24 among others.

**Gates (whole workspace).** fmt; clippy -D warnings (`--workspace --all-targets`, and tend-app
`--features desktop` over lib, bins and tests); test (2796 passed, 0 failed, 12 ignored, all named
manual lanes); boundaries, leaks, scarf-diff origin/main and edge-tests origin/main. All pass.
`traceability D24 D29 P6` passes with no orphans (D29's card has no bullets; P6's two keep lines
from e88069a88 are now traced). The workspace run has no strays and five orphans, none K7's: P4's
random server name, T2's paged reviews, T3's Tend-login Must keep, and S17's two (review-request
rule, briefs as data). Acceptance (C9) on R2: 11 scenarios pass; `tracer` is armed and the rest wait
on unwired modules. Mutants: D24 is M, D29 and P6 are S; the one size-L crate touched is D11's
tend-sessions (`Holding::File(GivenFile)`), and `cargo mutants --in-diff` over it finds no mutants.

**Open.**
- C5's `Verb::Start { once }` (203993ffe) still owes K7's `SpawnSpec.once` and its check in the
  spawn's commit, and C2's `next::Fill` (5d156ac21) still owes D11's `Holding::Fill(RegionId, Fill)`;
  neither is in this landing. The integrator maps `Verb::Start.once` once D11 is in R2.
- R2 wiring owed with D11 and D32: D24's `asked`, `answered` and `withdrawn` from D27 (the
  `tendies` receiver R2 drops today), `list()` into `Data.code_tendies`, and a code Tendy's monitors
  (D23); D29's `Desk` with a given-copies folder under the data dir, and its three procedures. R1
  adapts `Desk::reveals` to A13's `DeskFiles::reveals`.
- D24's card should name `list`, `asked`, `withdrawn` and `answered`; D29's card's `tree(s) -> Tree`
  and `give(s, GivenFile)` differ from what was built (K7's hand-back).

## Step 3: K4's A22 and A23 landed, nothing wired into R1 or R2 (2026-11-01, on origin/main d9ff565b6)

**Rebased.** K4 at 591563fd5 onto origin/main d9ff565b6. Two conflicts, both append-only ledgers:
K4.md kept main's "K4 on K2 (edge A24 -> A23)" with K4's "A22 pairing" below; K2.md kept main's
"A18 comments (step 3)" sections with "K2 on K4" below. `tend-app/src/lib.rs` auto-merged out of
rustfmt's order, fixed by `cargo fmt` in its own commit. The four reviewer commits were already on
K4's branch from its fix round: K2's edges d0814ded3 as abe0f0469, K9's edges 71695217b as 3a1a576b5
and K9's ledger 629cd57c8 as c6b6523fa (`git cherry` shows each patch-equivalent); K2's ledger
d346b1453 is bfc9df8a7, the same 32 lines (`git range-diff` differs only in context). None was
cherry-picked again. Cargo.lock gains quircs and qrcode in tend-app's graph; both are in
`[workspace.dependencies]`.

**Not wired.** R1's card names `mobile/main.rs` and the sealed line on the phone, but no phone root
exists and the desktop root still mounts the POC `Screen`. What K4 lists as R1's (a pair screen
binding `use_camera_scanner` and `Viewfinder`, keeping `Paired` between launches, bridging the line
into `Client::for_app`, `check_version` with `Outdated::Skew`/`Unread` as the only screen and
`Outdated::Line(Refused)` back to pairing, `opened` turning a `tend://` URL into layout opens, a
`mobile` feature, the scheme in Info.plist and the manifest) is a phone root to build, not a line to
wire, and no card says where `Paired` is kept. R2's card names neither module; `/v1/pair` and
`/v1/health` are D17's and D2's, already served. C9's `WIRED` is unchanged.

**Gates (whole workspace).** fmt; clippy -D warnings (`--workspace --all-targets`, and tend-app
`--features desktop` over lib, bins and tests); test (2850 passed, 0 failed, 12 ignored, all named
manual lanes); boundaries, leaks, scarf-diff origin/main and edge-tests origin/main. All pass.
`traceability A22 A23` passes (neither card has Must keep or Test bullets). The workspace run has no
strays and the same five orphans as K7's landing, none K4's: P4's random server name, T2's paged
reviews, T3's Tend-login Must keep, and S17's two. Acceptance (C9) on R2: 11 scenarios pass;
`tracer` is armed and the rest wait on unwired modules. Mutants: A22 and A23 are size M, so the gate
does not apply.

**Open.**
- The phone root (R1's `mobile/main.rs`) needs its own brief; A23's manual lane (deep link, edit
  menu, same-version line, download, a signed IPA/APK that pairs) cannot run until it exists, and iOS
  scanning needs a real device.
- A22's and A23's cards carry no Must keep or Test bullets, so traceability checks nothing for them.
- `PairPhone`'s "why" misses a status with access on, a code and lines but no fingerprint (K2's note
  on K4).

## Step 3: K12's PR work landed, its five scarves listed in R2 (2026-11-01, on origin/main 8408000d2)

**Rebased.** K12 at 62b3c36e7 onto origin/main 8408000d2 with no conflict; the rebase linearizes
the merge of `rust/w3/K12-edge-K13` (4270f7655). Reviewer commits: K7's edges 678be7c5a and ledger
80912340d are ancestors as they were; K13's edges 319c81e01 and ledger 692bb8fd2 are a69530bae and
badaab32d (`git cherry` shows each patch-equivalent). None was cherry-picked again. K12's head on
the branch is 278986754.

**Wired (R2).** `catalog::scarves()` lists `scarf_builder` (S8), `scarf_github` (S3),
`scarf_lander` (S6), `scarf_reviewer` (S9) and `scarf_scout` (S10), as R2's card says ("the
registry from every `tools/*` toolset and `scarves/*` scarf"); tend-daemon depends on the five
crates, and the catalog test asserts each scarf is in the registry with no clash. `pr::toolset()`
was already listed in place of `github::toolset()`. None of the five wakes on `Judge`, so the
judge scarf R2 names is unchanged. C9's `WIRED` gains S3, S6, S8, S9 and S10; no scenario needs
them yet. R1's card names none of K12's modules.

**Gates (whole workspace).** fmt; clippy -D warnings (`--workspace --all-targets`, and tend-app
`--features desktop` over lib, bins and tests); test (2941 passed, 0 failed, 12 ignored, all named
manual lanes); boundaries, leaks, scarf-diff origin/main and edge-tests origin/main. All pass.
`traceability T2 T3 T5 T6 T7 T13 S2 S3 S6 S8 S9 S10 S11` passes with no orphans. The workspace run
has no strays and one orphan, not K12's: P4's random server name. Acceptance (C9) on R2: 11
scenarios pass; `tracer` is armed and the rest wait on unwired modules. Mutants: T3 (pr) is size
L: `cargo mutants --in-diff` over pr, tested by pr and the five step-3 scarves, finds 69 mutants,
56 caught, 13 unviable, none missed. C9's diff (a const list) has no mutants.

**Open.**
- A code Tendy wearing `github` or `lander` still has to be started in a garden, and S3 hands to
  role `lander`, which D20's hand-off (unwired) resolves; no card says which root starts them.
- K12's lines for the main session: T3's card lists 16 tools where `VERBS` is 21, and S8's Must
  keep should name the Lander's restack as a fourth reason to rebase.

## Step 3 follow-up, item 1: D11 holds a fill with its content (2026-11-01)

`Holding::Fill(RegionId, Fill)` (C2's `next::Fill`), kept the same way in the record. `hold` of a
fill replaces the fill of its region, so a region is held once; `end` frees a fill by dropping it
with the record's other holdings, so an ended session's fills leave the live document with it.
Test first: `a_fill_held_again_replaces_its_regions_fill_and_end_drops_every_fill` (red on the
one-field variant). No card line: D11's card already names `Fill(RegionId, Fill)`. Gates (whole
workspace): fmt, clippy, test (2942 passed, 0 failed, 12 ignored), boundaries, leaks, scarf-diff
and edge-tests origin/main, traceability D11. All pass.

## Step 3 follow-up, item 2: K11 landed (D20, D21, D33)

`rust/w3/K11-final` (9b9cabb42) cherry-picked in order onto item 1 (linear, no merges); one
conflict, K7's ledger, both sides kept. K2's and K7's edge and ledger commits come with it. On
item 1's `Holding::Fill(RegionId, Fill)`, D21 takes the plan K11's ledger set out: `fill` is one
`hold(s, Holding::Fill(region, f))` after its checks, `read` reads the fills from the record's
holdings, and the `boards/<session>/<region>` part, its sweep and the `held` pre-read are gone
(`keep` lost its `also`). K7's two fill edges (`ending_a_session_frees_its_fills_...` and
`a_fill_writes_no_part_another_session_left`) now pass; their `Holding::Fill` patterns and K11's
`a_fill_takes_its_region_whole...` assert take the second field.
Gates (whole workspace): fmt, clippy, test (2997 passed, 0 failed, 12 ignored), boundaries, leaks,
scarf-diff and edge-tests origin/main, traceability D11 D20 D21 D33. All pass. Still open from K11's
ledger: R2 registers neither `boards.saveFilter`/`boards.filter` nor D20/D21/D33 yet.

## Step 3 follow-up, item 3: an ask is its caller's (D27 asks, R2's `Verb::Ask`)

The brief named the asks crate D23; on the cards `crates/tend-asks` is D27 (D23 is monitors), so
the line went on D27's card. `Asks::raise(by, ask)` sets `from` from the caller's hand (the person,
Tend or a machine is refused `Denied`) and refuses `Denied` an id already raised, which stays as it
was; an ask raised again is no longer one ask kept, it is refused. R2 mints `ask-<id>` from the
world's ids in place of whatever id the ask names, and answers `Queued` with the minted id in
`waits_for`, since `Answer::Queued` carries only words: the caller needs the id to withdraw.
For the main session: if a typed field is wanted for it, C2's `Condition` would carry it. Tests:
`an_ask_is_its_callers_whatever_it_names_and_an_id_already_held_is_never_taken_over` (D27) and
`an_ask_r2_raises_is_its_callers_under_an_id_the_daemon_mints_whatever_the_ask_names` (R2); the
tests that raised an ask now raise it as the hand its `from` names. Gates (whole workspace): fmt,
clippy, test (2999 passed, 0 failed, 12 ignored), boundaries, leaks, scarf-diff and edge-tests
origin/main, traceability D27. All pass.

## Step 3 follow-up, K11's D33: a run is its own session's

Asked by the main session after item 2 landed. `edit` and `stop` take the caller's hand, `resume`
reads it from its `Cx`; each refuses `Denied` anyone but the run's own session or the person,
naming that session. A resumed run runs as its own session: the run keeps its scarf beside its
session and garden, and `Workflows::new` takes `Wear`, the context a session acts in, which R2 binds
when it wires D33 (tests bind it to `Garden::wear_as`). Test first:
`a_run_is_edited_resumed_or_stopped_only_by_its_own_session_or_the_person_and_runs_as_its_own_session`
(another session is refused all three; the person's resume starts its Tendy by the run's session).
Card: D33 gains its Must keep line, traced.
Gates (whole workspace): fmt, clippy, test (3000 passed, 0 failed, 12 ignored), boundaries, leaks,
scarf-diff and edge-tests origin/main, traceability D33. All pass.

## Step 3 follow-up, item 4: a monitor is its owner's to remove (D23 monitors)

The brief named the monitors crate D27; on the cards `crates/tend-monitors` is D23, so the line went
on D23's card. `Monitors::remove(by, id)` removes for the owner or the person and refuses anyone
else `Denied` naming the owner; a monitor not running is `Unknown` with the closest ids. R2's
`unmonitor` hands the caller on and answers what D23 says; its test now expects `Denied` where it
expected `Unknown`. Test first:
`a_monitor_is_removed_only_by_its_owner_or_the_person_and_anyone_else_is_told_whose_it_is`.
Gates (whole workspace): fmt, clippy, test (3001 passed, 0 failed, 12 ignored), boundaries, leaks,
scarf-diff and edge-tests origin/main, traceability D23. All pass.

## Step 3 follow-up, item 5: P4 names Tend's server per launch, as P2 does

Each OpenCode launch draws `tend_` and 16 hex characters from the world's random (P2's
`launch::server`, copied: the two adapters share no crate below `tend-programs`), hands it to
`session/new` as the MCP server's name, writes the plugin to skip exactly `<server>_` tools, and
tells the session its tools are at `` `<server>_<tool>` ``. `translate` reads a tool as Tend's only
by that shape, as P2's `is_tends` does. Test first:
`each_launch_draws_tends_server_name_and_the_plugin_skips_only_that_servers_tools` (Bun drives the
plugin the launch wrote: this server's tool passes, `tend_files_give`, another token, an empty or
upper-case token and `webfetch` are held). P4's open orphan from step 3 is traced.
Gates (whole workspace): fmt, clippy, test (3002 passed, 0 failed, 12 ignored), boundaries, leaks,
scarf-diff and edge-tests origin/main, traceability P4. All pass.

## Step 3 follow-up, item 6: a fork's branch never joins a stack (S6 restack)

`restack` builds `by_branch` and the stacked pairs only from PRs `pr::trusted` accepts, so a fork
whose head branch is named like a member's base is neither below nor above anything. Test first:
`a_forks_branch_never_joins_a_stack_so_no_builder_is_told_to_restack_onto_it` (PR 1 of the stack is
a fork; when it moves no Builder is told, while PR 2 moving still tells PR 3's). No card line.
Gates (whole workspace): fmt, clippy, test (3003 passed, 0 failed, 12 ignored), boundaries, leaks,
scarf-diff and edge-tests origin/main, traceability S6 T3. All pass.

## Step 4: K8's D32 landed, with D11's `stopped_from`; nothing wired into R2 (2026-11-01, on origin/main 5e433c5d7)

**Landed.** K8 at 9e0e391ee, rebased onto origin/main c5543e1eb, then onto 5e433c5d7 (C2's typed
queued answer) when main moved before the push, with no conflicts either time; every gate below ran
again on the second base. The rebase linearised K8's merge of `rust/w4/K8-edge-K7`. The four
reviewer commits were already ancestors of K8's head, so they landed through the rebase and none was
cherry-picked: K6's edges e562dc959 as 406a16eed and ledger 0a36cb993 as 2fc8a3a54, K7's edges
d77383a19 as 87227e2bf and ledger be02a1ab9 as 149142b3a. The later edges from K6 (2762e746d, as
c3d8883a7) and K7 (bc1269084, as 29381fd68) landed the same way. K8's fix
round touches D11 (K7's): `stopped_from` on the record and on `SessionView`, for K7 to confirm.

**Not wired.** R2's card hands D34 D32's `Parts`, but R2 composes neither D11 nor D34 yet: D11's
R2 wiring is still parked (`rust/w2/K7-land-2-r2-d11-wip`) behind step 2's two contract requests
(D15's `Root` refuses C9's `.tmpXXXX` install folders; `tools_follow_a_move` names no owner for
`sessions.move`), and `Phases` is composed over D11, D5 and D26. C9's `WIRED` is unchanged, so
`handover_mid_turn` still waits on D32 and D34, and `revive_and_move_through_delivery` on D32 and
D11. D24's code Tendies are not revived (K8's open item: D24 keeps no record over the writer).

**Gates (whole workspace).** fmt; clippy -D warnings (`--workspace --all-targets`, and tend-app
`--features desktop` over lib, bins and tests); test (3032 passed, 0 failed, 12 ignored, all named
manual lanes); boundaries, leaks, scarf-diff origin/main and edge-tests origin/main. All pass.
`traceability D32 D34 D1 D7 D11` passes, and the workspace run has no orphans and no strays.
Acceptance (C9) on R2: 11 scenarios pass; `tracer` is armed and the rest wait on unwired modules.
Mutants: D32 and D34 are size M; the one size-L crate touched is D11's tend-sessions, and `cargo
mutants --in-diff` over it (tested by tend-sessions and tend-boot) finds 6: 2 caught, 4 unviable,
none missed.

**Open.**
- R2 owes D11, D34 and D32's `Phases` (`hosting_ready`, `compose`, `serve`, `release`) together,
  once the step-2 contract requests are settled.
- D32's card lists D24 and D26 as dependencies; D32 needs neither at build time (K8's note).
- A handed-off session is still never marked `StoppedByDaemon`, so mail meeting one before its
  relaunch is refused `Unreachable` (needs D11 to return a revive to `stopped_from`; K7 offered it).

## Step 4 follow-up, item 1: D27 answers a Send's letter all at once (`Asks::answer_all`)

K6's offer from K11's review. `answer_all(to: &Asker, answers: Vec<Answering>, by)` checks every
ask (open, `to`'s, named once) and every body before it changes anything, answers them all under
one lock with `undo_until == at`, and hands them to `to` at once: a session reads them as one
message, a code Tendy's rules get each. `answer` and the post-Undo `send` share the same checks
(`stamped`) and delivery (`hand`). Tests first:
`answers_given_all_at_once_reach_their_asker_at_once_as_one_message_and_cannot_be_undone`,
`answers_given_all_at_once_answer_none_when_one_ask_is_not_the_askers_open_one_or_one_body_does_not_fit`,
`answers_given_all_at_once_to_a_code_tendy_reach_its_rules_at_once_each_its_own`. D27's card names
`answer_all`. Gates (whole workspace): fmt, clippy, test (3035 passed, 0 failed, 12 ignored),
boundaries, leaks, scarf-diff and edge-tests origin/main, traceability D27. All pass.

## Step 4 follow-up, item 2: D26 reads an address on its own (`Mail::address`)

K6's offer from K11's review. `address(&SessionId) -> Result<SessionId, Refusal>` finds the session
by id or callsign, and is otherwise the refusal `send` gives: `Gone` once it ended, else `Unknown`
with the closest live ids (`missing` now returns that `Refusal`, and `gone` words both Gone reasons
once). Test first:
`an_address_reads_as_its_sessions_id_by_id_or_callsign_gone_once_it_ended_else_unknown_with_the_closest_ids`.
D26's card names `address`. Gates (whole workspace): fmt, clippy, test (3036 passed, 0 failed,
12 ignored), boundaries, leaks,
scarf-diff and edge-tests origin/main, traceability D26. All pass.

## Step 4 follow-up, item 3: K11's D31 landed, with both reviews' findings fixed

**Landed.** K11 at c6ebf5521, rebased onto origin/main f34fc56f2. The reviewers' commits were already
in it under new ids (range-diff identical): K6's edges 8bc571f0a as eef6a11a6 and ledger ce7c6da38 as
14bf6d621, K2's edges 16ed2eb39 as c04f153ad and ledger 7554095e4 as 8187a6d1f, so none was
cherry-picked. One conflict, in `owners/K6.md` (K6's notes on K8 and on K11 both appended); both kept.

**Fixed.**
- Send's answers go through D27's `answer_all`, so they reach the asker at once, before the comments
  of the same Send, in one change. `here()`, the loop and the undo rollback are gone, and with them
  the dropped-undo path. A letter naming one ask twice is now `Invalid` (D27's word), not `Gone`.
- `comment` reads the address through D26's `address` first: a letter to an ended session is `Gone`.
- `deliver(by: Hand, letter)` refuses every hand but the person `Denied`. Test first:
  `only_the_person_sends_a_letter_and_any_other_hand_is_denied_with_nothing_delivered`.
- CSS.escape'd anchors, the mailed-but-not-kept letter (Done with `unkept`) and the second resolve
  that writes nothing were already in K11's fix round.
- D31's card: the code block reads `deliver`, `reply`, `resolve` with the caller's hand and
  `threads`; the Send bullet says "with every ask answered in one change".

**Gates (whole workspace).** fmt, clippy, test (3069 passed, 0 failed, 12 ignored), boundaries,
leaks, scarf-diff and edge-tests origin/main, traceability D31 D27 D26. All pass. D31 is size M, so
no mutants. Not wired into R2.

## Step 4 follow-up, item 4: code Tendies survive a handover (D24 `revive`, D32 calls it)

K8's open finding from land:K8:1. D24 keeps a `tendies` part in the state document over the writer
(`Parts` gains `writer`): each Tendy's scarf and, once it stopped, when. `start` records it (and
drops a stopped record of the same scarf it supersedes); the person's new `stop(t)` and the second
crash record the stop. `revive()` reads the record and brings back each Tendy that ran, as the same
id hearing `Started`, lists each stopped one as stopped, and leaves out one already here or whose
scarf is no longer a code-only scarf compiled in; a second call brings back none. D32's `Revival`
gains `tendies`, and the revive calls `revive()` once after the sessions are back, before release.
Tests first: D24's
`after_a_handover_the_tendies_that_ran_run_again_as_themselves_and_the_ones_the_person_stopped_stay_stopped`,
D32's
`after_a_handover_the_code_tendies_that_ran_run_again_as_themselves_and_the_one_the_person_stopped_stays_stopped`.
The three D24 test beds and the three D32 compose sites (K6's and K7's edge files among them) take
the writer and the Tendies; D32's tests build theirs in `tests/support`. Cards: D24 says it keeps
the record and offers `stop` and `revive`, and depends on D1; D32 says it calls `revive`.
Gates (whole workspace): fmt, clippy, test (3071 passed, 0 failed, 12 ignored), boundaries, leaks,
scarf-diff and edge-tests origin/main, traceability D24 D32. All pass. Not wired into R2.

## Step 4 follow-up, item 5: a revive returns a handed-off session to `stopped_from` (D11, D32)

K8's open item from land:K8:1, as K7 offered. D11's table gains `(StoppedByDaemon, Revived,
HandedOff)`, and `apply` takes, of the moves the table lets, the one back to the record's
`stopped_from` (else the first), so `Revived` returns a session to resting or handed off as it was
stopped from; the superseded check asks whether any row lands the event on the state read.
`lifecycle.md` gains the row. D32 now marks handed-off sessions stopped by the daemon too, so mail
meeting one before its relaunch waits (`Wait::Reviving`) instead of being refused `Unreachable`, and
its revive returns it handed off. Tests first: D11's
`a_revive_returns_a_session_the_daemon_stopped_to_the_state_it_was_stopped_from`, D32's
`mail_that_reaches_a_handed_off_session_before_its_relaunch_waits_for_it_and_reaches_it_once_it_is_back`
(both failed first, the second as K8 described). D11's card names `stopped_from` beside the states.
Gates (whole workspace): fmt, clippy, test (3073 passed, 0 failed, 12 ignored), boundaries, leaks,
scarf-diff and edge-tests origin/main, traceability D11 D32. All pass. Mutants: D11 is size L;
`cargo mutants --in-diff` over tend-sessions (tested by tend-sessions and tend-boot) finds 14: 11
caught, 3 unviable, none missed.

## Wiring plan

What arms each C9 scenario, one slice at a time; every slice arms at least one. A gap is a missing
piece or contract question, with its smallest fix; where a gap has real options, the lean is named
and nothing waits on it.

1. **D11 (with D6 and D15) → `tools_follow_a_move`. Landed (below).** Gaps closed: D15's root
   refused C9's `.tmpXXXX` installs (C9 and R2's tests name their temp folders `tend-…`); no card
   owned `sessions.move` (D11 `wear`; lean taken: the scarf worn is D11's record); the spawn ignored
   its station (R2 wears the station's scarf, refusing one not compiled in or code-only); the
   `tools`/`call` steps were owed (C9 finds a session's launch by its folder's name);
   `sessions.await` was unserved (R2 answers `alive`). The move targets the tracer's station, not
   `reviewer`: the real reviewer's `pr.*` tools refuse an empty input, so a judged call could not
   tell admission from input.
   Open, production: on Linux `Install::for_home` puts `data_dir` under `~/.local/share`, so D15's
   root refuses `<data_dir>/worktrees` and R2 fails to compose. Options: (a) C3's `Install` names a
   worktree root without a dot (`~/tend-worktrees/<bundle>` on Linux, `<data_dir>/worktrees` on
   macOS); (b) D15 refuses only dot segments below the root. Lean (a): D15's Must keep stays as
   devbox report 57 has it. The binary runs `--under <dir>` today, so nothing breaks until boot
   (D32) takes the real `Install`.
2. **D26 and an agent's mail → `stop_during_mail_delivery`. Landed (below).** Gap closed: no
   compiled toolset gave an agent `mail` or `ask`; lean (a) taken, T15 `tools/messages`
   (`messages.mail`, `messages.ask` through `cx.mail` and `cx.ask`), listed in `catalog` and
   picked by the Builder, so D19 admits them like any tool. R2 serves `sessions.abort` (D5's stop)
   and `sessions.await` `running`/`resting` from D11's roster states, with `timeoutMs`.
   `long_text_travels` armed with D26 and failed on `sessions.answerAsk`: its `needs` gained D27
   (slice 3's fix, taken here), so it waits on D27 again.
3. **D27 → `ask_answered_from_home_across_two_daemons` and `long_text_travels`. Landed (below).**
   Gaps closed: R2 serves `sessions.openAsks` and `sessions.answerAsk`; no machine was linked, so
   Home could not read the devbox's asks (R2's `Parts` names the machines it links to, C9's Home
   reaches every other machine); `launch_of` found only daemon 0's launches. Open: an answer finds
   its machine by reading every linked machine's open asks, one round trip each, since C2's
   `sessions.answerAsk` names no host; a `host` field on its input would make it one request.
4. **D7 → `mail_to_a_session_that_is_not_there`. Landed (below).** Gaps closed: R2 serves
   `logs.groups` and logs every mail D26 refuses into D7's groups, and serves `sessions.delete` for
   the person (D11 `end`). Also the person's Undo: a single answer goes through D27's `answer`
   (held for its Undo), and C2's new `asks.undo` takes it back. Open: D7's build is a placeholder
   commit and its executor watch does not run, until D32's boot hands in the build's commit set;
   `sessions.delete` ends only a live session (an archived one waits on D11's sweep); a refusal of
   D23's monitor mail or of home mail another machine forwards is not logged, since R2 logs at the
   verb (D26 taking a place to report its refusals would log every one); the person's answer checks
   its asker against D27's open asks here, which D27's `answer` taking the asker would own.
5. **D32 → `revive_and_move_through_delivery`. Landed (below).** Gaps closed: R2 composes D32's
   `Phases` (its compose boots through `boot`) and serves `sessions.rest` and `sessions.revive`; both
   leans taken: D11's record names its launch folder (`SessionView::launch`, under the launches root
   R2 hands in), and `sessions.move` calls `wear`, then delivers the move's words through D5. D7
   gets the build's commit set from R2's build script. Open: a relaunch carries no skills and works
   in the data folder (D11 keeps neither); `refresh` and `expectedInputRevision` are not read; a
   person's revive that cannot launch is refused to the person, not parked with a status line.
6. **D34 (with D32) → `handover_mid_turn` and the real-process lane. Landed (below).** Gaps
   closed: the `logged` step reads `logs.groups`; a dropped `Daemon` lets go of the writer at once
   (D1's new `Writer::let_go`), and so does a daemon a newcomer asks; Linux's worktree root (lean (a)
   taken: C3's `Install` names `worktrees`, `~/tend-worktrees/<bundle>` off macOS). Open: the wire
   has no warning kind, so cut-off work reads as a `stall` group; a newcomer that reaches a daemon in
   the middle of stopping hears no answer and is refused `NotReleased`.
7. **D21 and D29 (with D13's write) → `end_frees_everything`. Landed (below).** Gaps closed: the
   `holdings` step reads C2's new `sessions.holdings` (lean (a) in spirit: `sessions.show` is the
   generated "list an unlisted session", answering `Empty`, which no edit may change, so a procedure
   of its own counts the fills and given files; `sessions.show` now refuses an ended session
   `Gone`); a spawn checks out the remote its scarf's `<scarf>.repository` setting names (lean
   taken), which the person sets through `stations.configure`, the smallest part of D13; the slice-5
   gap (a relaunch carries its spawn's skills and works in the worktree it holds). Open: a spawn's
   own `cwd` is not kept. Closed in slice 9: every spawn, D20's among them, checks out in D11's
   spawn; D29's tree, read, write and reveal are served.
8. **D30 and D33 (with a test scarf) → `cancel_table`. Landed (below).** Every lean taken: C9's
   harness compiles the test scarves into its parts beside the tracer's, never into `catalog`; D10's
   lane gained `Cancel { id }`; C2 gained `runs.list` and `runs.cancel` (lean (a)), over D3's runs.
   Open: only `tendies.start` is a forwarded call listed as a run; the other forwards (mail's
   deliver, asks' open, answer and undo) still call `link.request` unlisted, so `runs.cancel` does
   not reach them (one forward helper beside the runtime would); a workflow's `agent()` steps are
   refused until D11 keeps a start's key (`Verb::Start { once }`).
9. **D13, D14, D20, D24, D33 and boards' `saveFilter`/`filter` → `c2_round_trip`. Landed (below).**
   Gaps closed: no C2 procedure answered most fixtures, so C2 gained fifteen (`templates.list`,
   `gardens.list`, `scarves.list`, `tendies.*`, `sessions.state`, `sessions.landed`,
   `boards.drawn`, `boards.presence`, `asks.list`, `asks.answer`, `refusals.list`, `files.write`);
   D2 serves the update hold; `Runtime::wear`. Closed in slice 8: D33 is composed with D30, and
   `Verb::HandOff` launches or mails the holder D20 resolves.

Across slices: D11's `Refused` became C2's `Refusal` in two places (R2's launcher and D20's
gardens) that differed. Landed (b0321fdec): `impl From<Refused> for Refusal` in tend-sessions, used
by both. No card names a kind for an illegal, superseded or conflicting transition; R2's reading
is kept (each changed nothing, so the request reads `Invalid`), so D20 no longer answers them
`Unreachable`, and a missing session is named by its id, not its debug form.
`Verb::Start { once: Some(_) }` reaches D11's `spawn_once` (closed in "R2 runs real agents" below).

## Wiring slice 1: D11 wired into R2, `tools_follow_a_move` armed (2026-11-01)

**Wired.** R2 composes D11 on D1's writer, D6 (`Models` on an empty setup and catalog) and D15
(`<data_dir>/worktrees` on the parts' repo), and spawns `follow()`. D11 is the roster and session
lookup that D19, D23, D26, D27, D28 and the runtime read. `Verb::Start` without a key goes to D11's
spawn as a `SpawnSpec` with the caller as `by`; `Verb::End` goes to `cancel`. `Words::told` is
D11's `brief(id)` and D5's new `Turns::person_lines()`. `src/sessions.rs` stays as R2's launcher
beside D11 (the plan, credential, `Turns` and board), marked `shortcut:`. New: D11 `wear`, D5
`person_lines`, R2 serving `sessions.move` and `sessions.await` (`alive`), and `Parts` carrying the
terminal (zellij in the binary, C6's fake in C9) instead of one scarf for all. Tests first: D11's
`a_live_session_wears_the_scarf_it_moves_to_in_the_roster_at_once_and_an_ended_one_moves_nowhere`,
D5's
`the_persons_lines_read_whole_oldest_first_each_with_the_agent_message_it_answered_and_never_mail`,
R2's
`a_session_wears_its_stations_scarf_a_move_changes_what_it_calls_as_and_no_session_wears_a_scarf_not_compiled_in`.
Cards: D5 and D11 name `person_lines` and `wear`; R2's names the station's scarf and the move.
A `Verb::Start` takes the same check as a spawn and a move: a scarf not compiled in, or code-only,
is refused `Invalid` and launches nothing (test first:
`a_start_in_a_scarf_no_agent_can_wear_is_refused_and_launches_nothing`).

**C9.** `WIRED` gains D6, D11 and D15. `tools_follow_a_move` is armed and passes; `tracer` spawns on
the tracer's station; `MOVED_TO` is the tracer's station; the `tools` and `call` steps call as the
session. C9's card bullet "Unarmed until D19 lands" is now stale; no card line was added to C9.

**Gates (whole workspace).** fmt, clippy -D warnings, test (0 failed, 12 ignored), boundaries,
leaks, scarf-diff and edge-tests origin/main, traceability D5 D11 D15 D6 and the workspace run. All
pass. Acceptance: `tracer` and `tools_follow_a_move` armed and passing; nine wait.

## Wiring slice 2: D26 wired for agents, `stop_during_mail_delivery` armed (2026-11-01)

**Wired.** D26 was composed in R2 already (every mail a tool or rule sends); slice 2 gives an agent
the call. New T15 `tools/messages` (card, owner K6, reviewed by K12): `messages.mail` and
`messages.ask` go through `cx.mail` and `cx.ask` as the calling session, listed in `catalog` and
picked by the Builder (S8's card names it), so D19 admits them. R2 serves `sessions.abort` (D5's
stop by the person) and `sessions.await` for `running` (D11's working or stalled) and `resting`
(idle or done), waiting on D11's roster and answering `Timeout` once `timeoutMs` passes on the
world's clock; `gone` and a message stay unwired. Tests first: T15's
`an_agents_mail_goes_to_the_session_it_names_as_the_agents_own` and
`an_agents_ask_is_its_own_and_waits_on_the_person`; R2's
`a_session_is_awaited_running_while_its_turn_runs_and_resting_once_the_persons_stop_ends_it` and
`an_await_that_outlasts_its_timeout_answers_timeout_and_one_for_no_session_is_refused`.

**C9.** `WIRED` gains D26. The `mail` and `raise_ask` steps call `messages_mail` and `messages_ask`
as the session. `stop_during_mail_delivery` is armed and passes (30 of 30 runs). Three scenario
steps were added so it runs as written: commands hold first (`commands_hold`), since an unscripted
hook ends the turn before the Stop; the receiver is awaited resting after the Stop, before the clock
moves, so D26 holds the mail before the 15 minutes pass; and the sender's transcript is read through
the scenarios' `transcript_once`, until D26's note lands (it arrives after the clock moves, inside
no call; `sessions.await` on a message would replace the reads). `long_text_travels` armed with D26 and failed on `sessions.answerAsk`; its `needs` gained
D27 in code and in its C9 bullet (an edit, no new line), so it waits on D27 again.

Open: three tools now build an ask's id and 24-hour due time by hand (T5, T14, T15); one SDK
helper, or the daemon stamping both, would own it. It needs a core change, so not in this slice.

## Wiring slice 3: D27 wired for the person, two scenarios armed (2026-11-02)

**Every agent mails and asks.** Every agent scarf picks T15's `messages.mail` and `messages.ask`
(S9, S10, S11, S18 and S20 beside S8), no code-only scarf does (test first: R2's catalog
`every_agent_scarf_picks_an_agents_mail_and_ask_and_no_code_only_scarf_does`). Lean: each scarf
picks the toolset, not the registry handing it out, so the registry names no tool. Cards: each
scarf's picks and depends name T15; T15's "Used by" lists every agent scarf. Landed alone
(ecf40b4d9), since `scarf-diff` refuses scarves beside a core crate.

**Wired.** R2's new `asks.rs` serves `sessions.openAsks` (D27's `open`, under each host and asking
session; a far session shows its id, a code Tendy's asks wait on D24) and `sessions.answerAsk`:
answered here through D27's `answer_all`, so the answer goes at once (lean: the app's card was the
person's last look; Undo waits on a procedure that serves it), or, when the ask is open on a
linked machine, forwarded over that machine's link, whose far end (`far.rs`) answers it there as
the person. `Parts.machines` names the machines a daemon links to (D16's `add`), fixed at compose
(`shortcut:`). Test first: R2's
`the_persons_open_asks_list_each_under_its_session_here_and_an_answer_settles_it_at_once`.

**C9.** `WIRED` gains D27. `Fakes.reaches`: Home (the first machine) links to every other machine
of a scenario. Daemons compose last first, so the devbox serves before Home dials it (a first dial
into an unserved pipe waits a redial the manual clock never reaches); two `daemons.rs` assertions
on compose order changed with it. Lean: order over a post-compose link step, which needs a second
`Harness` method. `launch_of` searches every daemon's launches. Both scenarios armed and pass (30
of 30 runs). C9's bullet "Unarmed until D27 lands" on `long_text_travels` is now stale; no card
line was added to C9.

**Gates (whole workspace).** fmt, clippy -D warnings, test, boundaries, leaks, scarf-diff and
edge-tests origin/main, traceability (D27, C9, T15, S9-S20 and the workspace run). All pass.
Acceptance: `tracer`, `tools_follow_a_move`, `stop_during_mail_delivery`,
`ask_answered_from_home_across_two_daemons` and `long_text_travels` armed and passing; six wait.

## Wiring slice 4: D7 wired into R2, `mail_to_a_session_that_is_not_there` armed (2026-11-02)

**Wired.** R2 opens D7 on `<data_dir>/reports` (`shortcut:` a placeholder commit for the build and
no executor watch, until D32's boot hands both in). Every mail a tool or rule sends that D26
refuses is logged as `LogEntry::refused("mail.send", <address>, …)`, so each refusal kind and
address is one group with its count; `logs.groups` answers D7's groups as this machine's host, one
subject each (lean: a refusal reads kind `error`, the wire having no `refused` kind; the message is
the last words, the detail the reason). The person's `sessions.delete` is D11's `end` (reason
`Cancelled` by the person, whoever started the session), sharing the close of `Verb::End`. Tests
first: R2's
`every_mail_d26_refuses_is_logged_in_d7_one_group_per_refusal_and_address_with_its_count` and
`the_persons_delete_ends_a_session_so_mail_to_it_is_gone_and_a_second_delete_is_refused`.

**The person's Undo.** Slice 3's lean (answer at once through `answer_all`) is reversed: the
person's single answer goes through D27's `answer`, so it waits out `UNDO` before it reaches the
session; `answer_all` stays D31's Send's. An answer whose ask is open under another session is
refused `Gone`, as `answer_all` refused it. C2 named no undo procedure, so it gains `asks.undo`
(`UndoOf { ask }`, answering `Done`; test first: `next_shapes`' procedure list). R2 serves it
through D27's `undo` here, else forwards it to each linked machine while the answer is `Unknown`;
the far end (`far.rs`) answers D27's `Answer` whole, so its refusal keeps its kind. Lean: try the
links over naming the host in the input, since the app's `Answers::undo` names only the ask. Test
first: R2's `the_persons_answer_waits_out_its_undo_and_an_undo_in_time_opens_the_ask_again`.
Cards: C2 names `asks.undo`; R2's names the answer, the undo, D7's groups and the delete.

**C9.** `WIRED` gains D7. `mail_to_a_session_that_is_not_there` is armed and passes;
`long_text_travels` moves the clock a minute past the answer before it reads the transcripts. 30 of
30 runs of the scenarios pass. No card line was added to C9 or D7.

**Gates (whole workspace).** fmt, clippy -D warnings, test, boundaries, leaks, scarf-diff and
edge-tests origin/main, traceability (C2, D7, D11, D26, D27, C9). All pass. Acceptance: `tracer`,
`tools_follow_a_move`, `stop_during_mail_delivery`, `ask_answered_from_home_across_two_daemons`,
`long_text_travels` and `mail_to_a_session_that_is_not_there` armed and passing; five wait.

## Wiring slice 5: D32 wired into R2, `revive_and_move_through_delivery` armed (2026-11-02)

**Wired.** R2's compose now boots through D32: whatever can refuse the compose (the registry, the
rule table, D6's record, D15's root, D7's reports, the build's commits) is built first; then D32's
`boot` takes the writer (D34's `WriterClaim`, so a second daemon waits out its patience before it
is refused `Held`) and the socket (`SocketClaim`, on the machine's own files), and R2's `Phases`
compose every module over the writer, serve them once the revive has stopped every session, and
release (D7's executor watch starts). Every procedure the server registers waits on the composed
parts (`Served`), as do the MCP endpoint and who a credential speaks for, since D34's newcomer
answers on the socket before it holds the writer. R2's `Sessions` is D32's `Relaunch`: a session's
program launches again from its record, in the launch folder the record names, continuing the
conversation its program named. D24's Tendies are composed over the runtime for the revive (none
starts yet). The app's credential is written once the boot is up, and the far lanes taken after.
New: `sessions.rest` (the turn stops, the program ends, record and conversation stay) and
`sessions.revive` (refused for a running session; `continue` tells it to carry on), `sessions.move`
delivers "The person moved you to the … station." through D5 after a running turn, and
`sessions.await` reads the roster, so a rested session is awaited. D11's `Parts` gains `launches`
and `SessionView` its `launch` (17 test beds take the root). C6's `FakeProgram` writes the guidance
it reads into its launch folder (`FakeProgram::GUIDANCE`) at each launch, as a port writes what its
program reads, so `launch_inputs` has a file to take away. `tend-daemon/build.rs` writes
`git rev-list HEAD` into `OUT_DIR`; D7 opens on that `BuildInfo`, ending slice 4's placeholder.
Tests first: D11's
`a_sessions_record_names_its_launch_folder_its_own_under_the_launches_root_and_kept_after_a_restart`,
C6's `a_launch_writes_the_guidance_its_program_reads_into_its_launch_folder_each_time_it_launches`,
R2's `a_rested_session_speaks_for_no_program_and_a_revive_relaunches_it_on_its_conversation_in_its_launch_folder`
and `a_daemon_composed_on_an_install_boots_every_session_its_record_holds_back_on_its_own_conversation`.
Cards: D11 names the launch folder; C6 says the fake writes its guidance; R2's line names D32's
`Phases`, the relaunch, rest and revive, the move's words and D7's commits.

**D27's undo by hand (the main session's fix).** `undo(id, by)` refuses any hand but the one that
answered `Denied`; an answer keeps the hand that gave it. R2's `asks.undo` undoes as the person, and
forwards with the caller's hand, so the far end's `undo` runs the same check. Tests first: D27's
`an_undo_from_any_hand_but_the_one_that_answered_is_denied_and_the_answer_still_goes` (failed
without the check), and R2's undo test gains an undo by the asker, `Denied`. D27's card names it.

**C9.** `WIRED` gains D32. `launch_inputs` lists the launch folder of the session's launch on the
daemon that launched it. `revive_and_move_through_delivery` is armed and passes (30 of 30 runs).
Under a loaded workspace run `ask_answered_from_home_across_two_daemons` once read the asker's
transcript before the answer, which lands inside no call once the clock moves, had reached it; it and
`long_text_travels` now read through `transcript_once`. D26's mail test leaves its launch folder out of
the files that may hold mail, since a launch folder now holds a file. No card line was added to C9, D7 or D34.

Simplify pass (four reviewers): one launch path for a spawn and a relaunch (`launch`), one
`launch_refused`, one `lock` and one `empty_board` in R2, `records_on` hands back the conversations.
Skipped: building the server from the composed parts (D34's newcomer answers on the socket before it
holds the writer, so the late slot is the handover's, not a stopgap); embedding only HEAD in dev
builds (D7's commit set must be the build's); D11 storing the folder rather than deriving it.

**Gates (whole workspace).** fmt, clippy -D warnings, test (3094 passed, 0 failed, 12 ignored, four
runs), boundaries, leaks, scarf-diff and edge-tests origin/main, traceability (D11, D26, D27, D32,
C6, C9 and the workspace run). All pass. Acceptance: `tracer`, `tools_follow_a_move`,
`stop_during_mail_delivery`, `ask_answered_from_home_across_two_daemons`, `long_text_travels`,
`mail_to_a_session_that_is_not_there` and `revive_and_move_through_delivery` armed and passing;
four wait.

## Wiring slice 6: D34 wired into R2, `handover_mid_turn` and `handover_two_binaries` armed (2026-11-02)

**Wired.** R2's compose takes over from the Rust daemon serving on its install through D34's
`take_over` (over D32's `Booted` on R2's phases) whenever the app's credential is there, and boots
when no daemon answers (`NoOldDaemon`); a newcomer keeps the app's credential, so the person's app
reaches it after the swap. A running daemon is one task (`Serving::run`) that ends on the socket's
fault, a stop, or a newcomer's ask: it ends every task, lets go of the writer and, for a newcomer,
answers `released` naming the sessions whose turns it cut off; `Daemon::run` then returns without
removing the credential, so the binary exits. Dropping a `Daemon` lets go of the writer at once
(lean, smallest of the options: D1's `Writer::let_go`, which frees the lock now, or when a commit in
flight ends, and refuses every later commit, so tasks still holding the writer never write past
it). The newcomer's compose logs the work the last daemon cut off as one D7 `CutOff` group (a
warning; `logs.groups` reads it as `stall`, `shortcut:` until C2 names a warning kind). C3's
`Install` names `worktrees`: `<data_dir>/worktrees` on macOS and under `Install::under`,
`~/tend-worktrees/<bundle>` elsewhere, which R2 hands D15. Tests first: D1's
`a_writer_that_lets_go_frees_the_folder_for_the_next_at_once_and_writes_nothing_after`, C3's
`every_install_names_its_own_worktree_root_with_no_dot_folder_below_the_home_folder`, R2's
`a_second_daemon_on_a_running_install_takes_over_keeping_the_apps_credential_and_the_first_stops_without_removing_it`,
`a_dropped_daemon_lets_go_of_the_state_writer_at_once` (failed without the `let_go` in `Drop`) and
`a_daemon_on_an_install_whose_writer_another_holds_is_refused_once_its_patience_runs_out_and_takes_nothing`
(slice 5's refused-second-daemon test, now that a second Rust daemon takes over). Cards: C3 names
`worktrees` and its keep line; R2's line names the handover. No card line was added to D1, D7, D34
or C9.

**C9.** `WIRED` gains D34. `logged` counts each group's count, an error or a throw as an error and
anything else as a warning. `handover_mid_turn` is armed and passes (30 of 30 runs). The lane:
`check_lane` takes the lane's steps and runs them once it is wired; `lane.rs` runs two
`tend-daemon` binaries (built beside the test) on one temp install, each step waiting on what a
daemon says or does: the first serves and holds a session, the second takes over, the first exits
cleanly, the second serves the session to the same credential, and a `SIGTERM` stops it and takes
the credential. `cargo build -p tend-daemon -p tend-helper` then `cargo test -p acceptance
--features real-process` passes, 10 of 10 runs. The shape test exempts `lane.rs` as it does the
harness (it reaches R2 only as a process). K8's edge test on the unwired lane now runs the armed
scenario; the `logged` edge test expects the `logs.groups` refusal.

**Gates (whole workspace).** fmt, clippy -D warnings (and acceptance with `real-process`), test
(3098 passed, 0 failed, 12 ignored), boundaries, leaks, scarf-diff and edge-tests origin/main,
traceability (C3, D1, D7, D32, D34, C9 and the workspace run). All pass. Acceptance: every armed
scenario passes (`tracer`, `tools_follow_a_move`, `stop_during_mail_delivery`,
`ask_answered_from_home_across_two_daemons`, `long_text_travels`,
`mail_to_a_session_that_is_not_there`, `revive_and_move_through_delivery`, `handover_mid_turn`)
and the real-process lane runs for real; three wait (`end_frees_everything`, `cancel_table`,
`c2_round_trip`).

## Wiring slice 7: D21, D29 and D13's write wired into R2, `end_frees_everything` armed (2026-11-02)

**Wired.** R2 composes D13 over the writer, its declarations checked before the boot (D13's new
`Declarations::of`, then `Settings::on`, so a clash refuses the compose as `ComposeFault::Settings`
before any writer is taken), D21 over the shipped templates (D14) and the scarf book (`shortcut:` a
board image is refused until a page capture reaches the daemon), and D29 on `<data_dir>/given`.
`stations.configure` writes Home's choice of each named setting of the station's scarf
(`repository` is `builder.repository`) through D13's one write. A spawn or a start whose scarf's
`repository` names a remote checks it out through D11's new `checkout` (D15's checkout and the
record's holding in one call, refused `Gone` for a session that is not live), on a branch named for
the session, and launches in that worktree; a checkout refused ends the record. A session's
`Verb::Draw` is D21's `fill` on its own board (the person or Tend `Denied`, a code Tendy waits on
D24), its `files.give` D29's `give` (now answering the typed `GivenFile`), `sessions.holdings` (new
in C2: `HoldingsOf { session }` → `Holdings { fills, files }`) counts what its record, live or
ended, still holds, and `sessions.show` refuses an ended session `Gone`.

**The slice 5 gap.** D11's record keeps the skills a spawn names (`SpawnSpec.skills`,
`SessionView.skills`; C2's `Skill` derives serde for it), and every launch takes its skills from the
record and its folder from the worktree the record holds (`SessionView::worktree`). Chosen as the
smallest: the worktree folder was already the record's holding, so only the skills are new state; a
spawn's own `cwd` is not kept (no Rust app spawn names one), `shortcut:` in R2.

**Two fixes the wiring needed.** The compiled catalog was refused by D13: T3's toolset is GitHub's
(`github`) extended, but declared its rulings as `pr.*`; they are `github.repositories`,
`github.review_bots`, `github.trunk` and `github.reviewers` now. The Builder (S8) declares
`builder.repository` (text, unset). Both landed alone first, since `scarf-diff` refuses scarves and
tools beside a core crate.

Tests first: D11's `a_sessions_record_keeps_the_skills_it_was_spawned_with_after_a_restart` and
`a_live_session_checks_out_its_worktree_into_its_record_and_an_ended_one_checks_out_none`; R2's
`a_spawn_whose_scarf_names_a_repository_works_in_a_worktree_of_its_own_and_a_revive_comes_back_there_with_its_skills`
(failed on a relaunch with no skills),
`a_sessions_draw_and_the_file_it_gives_are_held_in_its_record_and_its_end_frees_both`,
`a_stations_configure_writes_homes_choice_of_its_scarfs_setting_and_one_its_scarf_does_not_declare_is_refused`
and `every_compiled_setting_and_secret_is_declared_once_inside_its_owners_namespace` (failed on
`pr.repositories`); C2's procedure list in `next_shapes`. Cards: C2 names `sessions.holdings`, D11
`checkout` and the kept skills, D13 `Declarations`, D29's give, S8 its setting, R2's line the
wiring. No card line was added to C9.

**C9.** `WIRED` gains D13, D21 and D29. `end_frees_everything` sets the Builder's repository
through `stations.configure` before it spawns, and reads the archive ref as D15 names it
(`refs/tend/archive/<session>/<branch>`, the branch from the worktree); the `holdings` step reads
`sessions.holdings`. Armed and passing.

Simplify pass (four reviewers): `Desk::give` answers the typed copy (no field round trip in R2),
`Skill` serializes so the record keeps `Vec<Skill>`, `open` reads the record once,
`SessionView::worktree`. Skipped: dropping `Settings::new` (every D13 test builds through it);
D11 owning the checkout at spawn and the live/ended reads behind `sessions.show` and
`sessions.holdings` (a D11 interface change for what one caller reads); `pr` as a toolset of its own
(its token is GitHub's secret, which only the declaring toolset reads).

## Wiring slice 9: D14, D20, D24 and D21's filters wired into R2, `c2_round_trip` armed (2026-11-02)

**Slice 7's open items.** Every spawn checks out its worktree in D11: `tend_sessions::Parts`
gains `repositories` (`Fn(&ScarfId, &GardenId) -> Result<Option<Remote>, Refusal>`, R2's reading
of `<scarf>.repository` through D13), and `spawn` checks the remote out on a branch named for the
session after the record's write, ending a spawn whose checkout is refused (`Refused::Worktree`).
R2's launcher no longer checks out; D20's starts and hand-offs get worktrees too. D29 is served:
`sessions.files.list` and `sessions.files.read` to the person (a place the desk lacks reads
`missing`; `shortcut:` a read's stamp is its length and no time), the new `files.write`, and a
session's own `sessions.reveal` (another session's desk is `Denied`; a board's reveal waits on D21).
Tests first: D11's
`a_spawn_in_a_garden_whose_scarf_names_a_repository_holds_a_worktree_of_it_from_its_spawn_and_one_that_cannot_check_out_ends`
(failed with the checkout skipped), R2's
`the_persons_desk_lists_reads_and_writes_a_sessions_worktree_and_only_that_session_reveals_on_it`.

**Wired.** R2 composes D14's templates (held, shared with D21), D20's gardens (`Gardens::open` in
the compose, Home sharing every compiled scarf, `shortcut:`; a refused open is served as its
refusal), D24's Tendies (its loop spawned beside D11's follow; a Tendy's `Verb::Ask` reaches
`asked`, its withdrawal `withdrawn`, D27's answers to a Tendy `answered`), and keeps D28's gate
and D6's models. C2 gained the procedures the fixtures needed, each answering a C2 shape (one
`procedure!` macro in `next::procedures`): `templates.list`, `gardens.list`, `scarves.list`
(`shortcut:` named by id, every scarf base), `tendies.list`, `tendies.start`/`press`/`stop`
(answering D24's `Answer` whole, so a park reads queued), `sessions.state`, `sessions.landed`,
`boards.drawn`, `boards.presence`, `asks.list`, `asks.answer` (`shortcut:` here only),
`refusals.list` (`shortcut:` none dismissed) and `files.write`. R2 also serves the existing
`settings.list`, `machines.links`, `sessions.storage` (`shortcut:` this machine's line only),
`memory.configure` (`shortcut:` another machine's floor is refused), `boards.saveFilter` and
`boards.filter`. D2 serves `GET /v1/update/hold` through the card's `UpdateHolds`; R2 fills it from
D11's roster (`shortcut:` a held daemon still starts turns, until D5 holds them). D3 gained
`Runtime::wear` (refusing a scarf not compiled in `Unknown`). Tests first: C2's procedure list in
`next_shapes`, D2's
`the_update_hold_says_how_many_sessions_still_work_on_each_change_then_holds_and_answers_only_the_persons_app`,
D3's `a_caller_wears_its_scarf_in_its_own_context_and_one_wearing_a_scarf_not_compiled_in_is_refused_naming_the_closest`,
R2's `the_person_starts_a_code_tendy_on_this_machine_over_the_wire_once_and_its_stop_keeps_it_listed_stopped`.
Cards: C2's code block (the new inputs and procedures), D3's `wear`, D11's spawn checkout, R2's
line. No card line was added to C9, D1, D7 or D34.

**Leans taken (no lean in the plan, smallest picked).** New C2 procedures over reusing TS-shaped
generated ones; `hand.json` by `boards.presence`, `view.json` by `boards.drawn`, `work-state.json`
by `sessions.state`, `answered.json` by `asks.answer`; D2's hold filled by R2 from the roster, not
D34; D33 not composed (nothing reaches it); `Verb::HandOff` left waiting.

**C9.** `WIRED` gains D14, D20 and D24. `SERVED` names a call per fixture, each handed a `Round`
(the session the scenario spawns, which asks once, and its machine). `c2_round_trip` is armed and
passes.

## R1 wired to R2: the desktop app works against its daemon (2026-11-02)

**Wired.** The desktop root mounts the first window of A4's saved layout (`Window`, each pane the
one `Route`) in place of the POC `Screen`, under every root context the catalog reads, each filled
by `desktop/live.rs` through one `Link` to the client N1's `connect` holds:

| Region | Port | Procedure |
|---|---|---|
| Board and stream | `Signal<Data>`, `Templates` | board stream's sessions, `sessions.state`, `boards.drawn`, `gardens.list`, `scarves.list`, `tendies.list`, `asks.list` (every second); `templates.list` (once) |
| Conversation | `Transcripts` (new), `Turns` | `sessions.transcript` (every second), `sessions.prompt` queue and steer, `sessions.recall` with the words taken back |
| Starting, ending | `Starts` (now takes the scarf), `SessionVerbs` | New agent on Errands' Goal: `sessions.spawnOn`; header's End (new): `sessions.delete`; Rest, Revive, Restart: `sessions.rest`, `sessions.revive` |
| Asks | `Answers` | `asks.answer`, `asks.undo` |
| Desk | `DeskFiles` (`live::Desk`) | `sessions.files.list`, `sessions.files.read`, `sessions.revealed` (new, every second) |
| Settings | `SettingsReads`, `SettingWrites` | `settings.list` (secrets apart), `machines.links`, `sessions.storage`; a write of `<owner>.<name>` through `stations.configure` |

A2's `fill` now resolves an agent's header to `Own::Header` and each Settings section to
`Own::Section`, so A12's header and A20/A21's sections reach a board at all (before, the header was
a bare face and every section empty). R2 gained one route, `sessions.revealed` (C2), the latest
file D29 says a session revealed; nothing else in R2 changed.

**Still stand-ins, and why.** Moving a session: no region offers a move. Revive: a rested session
leaves R2's stream, so no header shows it. Models, Accounts, Appearance and Updates sections, the
palette's saved filters and reports, a drawn press (`actions.invoke`), take-over (no attach is
served) and logs: no procedure is served for them, so each says so in words. The desk shows a file
read-only (A13's editor is a later step), so `files.write` has no caller. An agent wears its
program's name (the stream names no scarf) and reads as gated. Multiple windows: only the first is
drawn. Home's chat stays empty: no Home Tendy is served.

**The daemon runs no real agent.** R2's binary composes the tracer's parts with `FakeProgram`
(`main.rs` `parts`, "until P2 (claude-code) lands"), so a spawned session answers nothing a person
can use. Real work through the Rust app waits on R2 composing `adapters/claude-code` (and the
other program adapters) in place of the fake.

Tests first: `tests/live.rs` (a real D2 server on a temp socket per region: the board's data, a
refused list, the conversation and composer, New agent and the header's verbs, answer and Undo, the
desk with a reveal, settings, the unreached link, and the New agent on Errands), C2's
`next_shapes` procedure list, R2's desk test reading `sessions.revealed`, A2's `fill` tests
(`Own::Header`, `Own::Section`).

## Running the app locally

Everything runs under one temp folder; nothing touches `~/.config/tend` or the installed app.
From `dioxus/`:

```sh
mise exec -- cargo build -p tend-daemon -p tend-helper -p tend-app --features tend-app/desktop
U=/tmp/tend-r1-run; mkdir -p "$U"
BIN=$(mise exec -- cargo metadata --format-version 1 --no-deps | python3 -c 'import json,sys;print(json.load(sys.stdin)["target_directory"])')/debug
"$BIN/tend-daemon" --under "$U"          # terminal 1; logs "tend-daemon serving"
"$BIN/tend-app" --under "$U"             # terminal 2: the desktop window, Home first
```

Run it through `mise exec`: `tend-app/build.rs` compiles `tailwind.css` with the `tailwindcss` that
`mise.toml` pins, puts the fonts and the face's sprite inside it as data, and fails the build without
it; `src/sheet.rs` holds the result and every window's head carries it, so the plain build needs no dx
and a binary run by hand needs no bundle. Nothing in the app uses `asset!`.

`mise exec -- cargo test -p tend-app --features desktop --test sheet_window` opens a real window from
`desktop_config`, under every other window and never active (`tests/unseen/mod.rs`), and fails unless the webview computes the sheet's tokens, loads both fonts and paints
`data-appearance` for light, dark and system, and lays C8's fixture out in it: the board reaches the
window's foot, tabs clear the traffic lights' room, the sprite decodes. Where the native lights themselves land it cannot read: look at a screenshot. It needs a screen, so run it by hand with the gates
whenever the sheet or the window's config changes: `cargo test --workspace` has no desktop feature and
skips it. To WebKit a covered window is hidden: it paints nothing, its timers throttle within a second
and stop within seconds, which is why that window turns occlusion detection off. The app's own window
keeps it. To look at the running app or press things without taking the screen, run
`"$BIN/examples/driven_window" --under "$U"` (build with `--examples --bins`): it prints `WINDOW <n>` for
`screencapture -x -l<n>` and answers `$U/drive/eval.js` in `$U/drive/eval.out`.

The app finds the daemon of its own build already serving at `$U/daemon.sock`, so N1 never asks
launchd (a missing daemon is started through launchd as `dev.tend.test`, its plist in
`~/Library/LaunchAgents`). Start an agent from "New agent" on the Errands garden's board. Self-check without a
window driver: `"$BIN/tend-app" --under "$U" --session <id> --say "hello" --self-check 40` opens that
agent's board, types and sends, and prints `SELF-CHECK {...}`, exiting 0 when a board drew, the
words came back as a turn and the agent answered them: `answers` counts the agent's turns, and
`said` lists every turn's words. Stop the daemon with Ctrl-C (it lets go of its writer and credential).

A browser cannot reach the daemon: tend-client speaks over a unix socket and the web build is
wasm, so `dx serve --platform web` (from `crates/tend-app`) draws C8's fixture
`Data` with a plan on Payments, never a live daemon, in the system's appearance; narrow it to read the
phone's layout (`board/phone.css`). QA the live app in the desktop window.

## Wiring slice 8: D30 and D33 wired into R2, `cancel_table` armed (2026-11-02)

**D10 (K9's crate).** A request dropped before its answer sends `Cancel { id }` on the control lane,
and the far end drops that call's run where it waits (an `AbortHandle` beside each running call),
answering it to no one; the link stays up. Test first: D10's
`a_call_its_caller_drops_is_let_go_at_the_far_end_and_the_link_still_answers` (failed without the
frame). D10's card names the frame and a Must keep.

**D3 (K10's crate).** `Runtime::run(what, work)` lists work R2 hands in as one run, as a call is: a
cancel or the shutdown drops it with every call it waits on, answering `Gone`. Test first:
`work_handed_to_the_runtime_is_one_listed_run_whose_cancel_ends_it_gone_with_the_calls_it_waits_on`.
D3's card names `run`, `runs` and `cancel` as built, and a Must keep.

**C2.** `runs.list` (`RunLine { run, what }`), `runs.cancel` (`RunOf`, answering `Done`),
`workflows.run` (`WorkflowRun { source, args }`, the calling session's own, answering D33's
`Answer`) and `workflows.view` (`RunOf` → `WorkflowShape`). Test first: `next_shapes`' list.

**Wired.** R2 composes D30's `Isolate` on D11's lookup and D33's `Workflows` on the writer, the
build as its versions and D3's `wear`. `workflows.run` records the run and resumes it as one listed
run (`workflow <run> of <session>`); `workflows.view` maps D33's view. `runs.list` and `runs.cancel`
serve D3's runs (a cancel finds the run by its id among the live ones, as `tend_world::Id` has no
parse). `tendies.start` for another machine is forwarded over that machine's link as one listed run
(lean, the smallest forwarded call with a real use: D24 refuses another machine's start, "its own
daemon starts it"), and the far end serves it; a machine this one does not link to is refused
`Unreachable` (was `Invalid`). `Verb::HandOff` asks D20's `resolve`: a holder it started or replaced
is launched from its record, one it revived relaunches on its conversation, each with the work's
brief as its first words from the hand that handed it on, and one it reached is mailed the brief;
the answer is D20's (`handedTo`, `reached`, `how`). Test first:
`a_hand_off_launches_the_holder_d20_starts_with_the_work_as_its_first_words_and_mails_the_holder_it_reaches`.
It failed a second way first: D20 spawns name no program, and R2's D6 setup was empty, so every D20
start was refused "No ladder serves the scarf". Lean (smallest): until D13 holds Home's routing, R2's
D6 setup is one ladder serving every compiled scarf with the parts' one program on its own sign-in
(`one_program`, `shortcut:`). R2's card line names all of it.

**C9.** `WIRED` gains D30 and D33. The harness compiles `hold` (code-only: a rule pass on
`Started`, a health run on `Tick`, an action on `Pressed`, and the judging of a call of
`hold.judged`, allowing every other call as the tracer's gate did, which it replaces as the judging
scarf) and `holder` (an agent's: `hold.call`, `hold.isolate`, `hold.check` hold, `hold.judged`
answers, `hold.monitor` adds a monitor checking `hold.check`). A hook holds once per hook and store,
writing a file a second into `/holds/<hook>/` of its daemon's files. The steps start each kind
over the wire, find its run(s) in `runs.list`, cancel the first with `runs.cancel`, and `settled`
reads every daemon's runs and writes; the forwarded call's hook is Home's forwarding run and the
devbox's rule pass, so the far end's end is checked. The acceptance crate depends on `tend-sdk` for
the scarves; the shape test allows it in the manifest only (scenario files still reach only the
wire and fakes). The owed-steps test went with the last owed step. Checked by breaking D10's
`Cancel`: `cancel_table` then fails on the forwarded call. No card line was added to C9.

Simplify pass (four reviewers): far end's `tendies.start` through `run::<P>`; `run_workflow` with
`?`; one `run_of` with a clock step (the health run's tick) and one `tools_call` envelope. Skipped:
a typed forward on `Link` shared by every forwarder and a structured `RunLine` (both cross owners'
crates; named above as open); a `WorkflowOf` input apart from `RunOf`; `opened` taking `&Parts`
(the compose future must not hold `&Parts` across an await, as `Parts` is not `Sync`).

**Gates (whole workspace).** fmt, clippy -D warnings (and acceptance with `real-process`), test,
boundaries, leaks, scarf-diff and edge-tests origin/main, traceability (whole workspace). All
pass. Acceptance: every scenario is armed and passes, `cancel_table` among them, and the
real-process lane runs.

## R2 runs real agents: P1-P4 composed, Home's agents' ladder, keyed starts (2026-11-02)

**Programs.** The binary's `parts()` composes Claude Code (P2), Codex (P3), OpenCode (P4) and Pi
(P1); Pi, Claude Code and Codex each take their account homes, `<data_dir>/accounts/<program>` (the
"Owed by R2" account-homes item, now closed; adding an account, its sign-in and status check, and
the fresh start when a resume finds no conversation stay unported, D6/A20 and D5/D11), beside P5's
zellij and P6's git, which it already composed. `Parts.program` became `Parts.programs`; R2's
launcher keeps them by name and launches the one the session's route names (a route naming a
program the daemon does not compose is refused `Missing`), gated by that program's own
capabilities, and the board shows each session's program. Tests and C9 keep `FakeProgram`
(`tracer::parts` takes the list; the harness hands its one fake).

**Routing.** D6's card: the routing ADR, ladders and fences as Home config (D13). Smallest version,
lean taken: R2 declares one Home setting, `models.agents` (a `models` toolset with no tools, in
R2), whose value is the agents' ladder's rungs, declared as Claude Code on its own sign-in. Settings
lists it like any setting (`settings.list`; the app's Agents section, under `models`), and the
person changes it there (`stations.configure {name: "models", values: {agents: [...]}}`). At
compose R2 reads it and writes D6's ladder `agents`, serving every scarf an agent wears; D6's
credentials are every composed program on its own sign-in. A session that names no program (R2's
starts, D20's hand-offs, the app's New agent) starts on its first rung; the wire's
`conversation.program` still names one. Test first:
`a_session_naming_no_program_starts_on_the_route_homes_agents_setting_shows_until_home_names_another`.
Open: a changed setting reaches D6 at the next compose (no live re-read); no account home or key
tag is a credential yet, so a rung naming one is passed over; fences are not read.

**Working folder.** A session that holds no worktree and names no folder used to launch in the data
folder, which the real adapters refuse (its launch folder is inside it). It now works in a folder of
its own, `<data_dir>/work/<session>`. Test first:
`a_session_with_no_worktree_or_folder_works_in_a_folder_of_its_own_apart_from_its_launch_folder`;
found by the real-process lane, whose daemon now launches real Claude Code (no prompt, so no turn).

**Keyed starts (D11).** `Sessions::spawn_once(spec, key)` keeps `{by, key, session, scarf, brief}`
at `sessions/once/<id>` in the spawn's commit: the same hand's start again under the key answers
`Spawned::Already(id)`, live or ended, until the sweep removes the part with the archive; another
scarf or brief is refused `Invalid`; a spawn whose worktree cannot be checked out frees its key.
R2 serves `Verb::Start { once: Some(key) }` through it and launches nothing for `Already`, so a
workflow's `agent()` steps run. Tests first: D11's
`a_start_made_again_under_its_key_answers_the_session_it_started_live_or_ended_until_swept_and_another_brief_is_invalid`
and `a_keyed_start_whose_worktree_cannot_be_checked_out_leaves_its_key_free`; R2's
`a_start_made_again_under_its_key_answers_the_first_session_and_launches_nothing_more`. Open: a
keyed start whose launch is refused ends its record, and the key keeps answering that ended session.

**Far end.** `tendies.start` forwarded from another machine runs only for the person (`Denied`
otherwise); the near end forwards the caller's hand. Test first:
`another_machine_starts_a_code_tendy_here_only_for_the_person`.

**One real turn, end to end.** Claude Code on its own sign-in, which on this Mac is Brian's own
`claude` setup: `~/.claude/settings.json` points it at his local CLI proxy (`127.0.0.1:8317`,
CLIProxyAPI, over his subscription). The daemon was given no API key and no litellm: every
`ANTHROPIC_*`, `CLAUDE*` and API-key variable of the calling session was removed from its
environment. From `dioxus/`:

```sh
mise exec -- cargo build -p tend-daemon -p tend-helper -p tend-app --features tend-app/desktop
BIN=<cargo metadata's target_directory>/debug
mkdir -p /tmp/tend-r2-repo /tmp/tend-r2-run2
cd /tmp/tend-r2-repo && git init -q && echo hello > README && git add README && git -c user.email=t@t -c user.name=t commit -qm init
env -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u OPENAI_API_KEY ... \
  "$BIN/tend-daemon" --under /tmp/tend-r2-run2 > /tmp/tend-r2-daemon2.log 2>&1 &
# as the app (Bearer = /tmp/tend-r2-run2/credentials/app), over /tmp/tend-r2-run2/daemon.sock:
#   POST /v1/rpc/sessions.spawn {"stationId":"builder","displayName":"real-turn",
#                                "conversation":{"cwd":"/tmp/tend-r2-repo","keepAlive":true}}
#   -> {"id":"s-6c8ae96b-3a51-45a2-9267-9d4442596400"}
"$BIN/tend-app" --under /tmp/tend-r2-run2 --session s-6c8ae96b-3a51-45a2-9267-9d4442596400 \
  --say "reply with the word ok" --self-check 40
#   POST /v1/rpc/sessions.transcript {"id":"s-6c8ae96b-3a51-45a2-9267-9d4442596400"}
kill -INT <the daemon's pid>
```

Result: `settings.list` showed `models.agents` = `[{"program":"claude-code","credential":"own"}]`
(not chosen); the spawn launched `claude -p ... --dangerously-skip-permissions` in
`/tmp/tend-r2-repo` with the helper as its MCP server and `PreToolUse` hook; the self-check printed
`SELF-CHECK {"boards":1,"regions":3,"faces":1,"unreached":null,"turns":1,"said":["reply with the word ok"]}`
and exited 0; `sessions.transcript` read the person's row, then the agent's row `ok` two seconds
later. SIGINT stopped the daemon (exit 0): its app credential removed, no `claude` left running.
The self-check's `turns` counts the person's own row, so it passes before the agent answers; the
agent's answer was read from `sessions.transcript`.

Not taken (the coordinator's "only if cheap"): the mail-between-machines items below, since the
joined roster (item 3) is not small.

Simplify pass (four reviewers): the person-only rule for a code Tendy's start lives in
`reads::start_tendy`, which takes the hand; `plan` takes the program, not a bare `gated`; one
`wearable(parts)` feeds both the launcher and the agents' ladder. Skipped: keying `sessions/once` by
hand and key (one `get`, not a scan of unswept keys), the key on the session record instead of its
own part, one `spawn(spec, once)` for both starts, failing compose on a bad `models.agents`, and
making `work/<id>` at spawn with its removal at end (open: nothing removes it yet).

**Gates (whole workspace).** fmt, clippy -D warnings (and tend-app with `--features desktop`),
test, boundaries, leaks, scarf-diff and edge-tests origin/main, traceability (D6, D11), acceptance
and the real-process lane. `cargo clippy -p tend-app --all-targets --features desktop` fails on the
old POC example `crates/tend-app/examples/seed.rs` (it calls a `Client::rpc` that is gone), which
this change does not touch.

## Mail between machines: the far end collects, the courier runs, the roster joins (2026-11-02)

The three "Owed by R2" mail items, closed (D26's ports of 74e1aef0c, b8858539b, e922ace08,
ed931476c now reach the daemon).

- **`mail.collect` served.** `far.rs` serves `tend_mail::COLLECT` beside `DELIVER`, as the
  forwarding machine's hand. Test first: `home_collects_the_mail_waiting_here_for_it`.
- **The courier runs.** `Booting::compose` spawns `mail.courier()` beside D11's `follow`, among the
  tasks the daemon ends when it stops. Every daemon runs it; one with no links collects nothing.
- **The joined roster.** `src/lookup.rs`'s `Joined` is the `SessionLookup` D26 gets: D11's sessions
  here, then each linked machine's own, `host` that machine. A linked machine lists its sessions
  through a new far procedure, `sessions.roster` (D11's roster here only, never a joined one, so two
  machines never echo each other's). Home reads it again on every frame of that machine's board
  stream, so a devbox session joins as soon as the devbox's board moves; a machine that cannot
  answer keeps the list it gave last, so mail to its sessions is refused naming the machine, never
  as no such session. `find` and `get` read D11 first, so a session started here a moment ago is
  found before the joined roster has it; `ended` is D11's.
- **Acceptance.** C9 scenario `mail_both_ways_between_machines` (groups 2, 6; traced on D26's
  card): a Home session mails a devbox session (`Done`, once in its conversation), the devbox session
  mails back (`Queued` until Home collects), and it arrives once in the Home session's conversation,
  signed from Home's record of its sender, though Home collects again. Red before the change
  (`Unknown`), and red again with the courier not spawned.
- **Two real daemons on this Mac.** Composed in one throwaway test on `World::real()` (real
  sockets, files, clock and timers), each under its own `Install::under` temp folder
  (`tend-home-*`, `tend-devbox-*`), Home linked to the devbox over `FakePipe`, `FakeProgram`
  sessions, each mail sent as its session over the MCP endpoint with its launch's credential.
  Home to devbox answered `{"done":{"mailed":"s-2158b41c-…"}}` and was in the devbox session's
  transcript at once. Devbox to Home answered
  `{"queued":{"waitsFor":"home to collect it for s-d49a6b48-…","on":"delivery"}}` after Home's
  first collection (5.0 s), and was in the Home session's transcript one collection later (5.1 s)
  as one row, `Mail from woolly-thrush (s-…): the tests pass`, still one row after two more
  collections. The binaries could not be linked instead: `tend-daemon` composes no machines, and
  its far end mints a link credential no near end learns (owed below).

**Far procedures against what the app does with a remote session.** Fixed (small): the person's
`sessions.transcript`, `.prompt` and `.recall` for a session a linked machine hosts run on that
machine over its link, as the person (`lookup::on_host`), a `MachineFault` answering
`RefusalKind::Machine`. Test first: `the_person_reads_and_prompts_a_devbox_session_through_home`.
The rest is owed below.

**Gates.** fmt, clippy `--workspace --all-targets -D warnings`, tend-app `--all-targets
--features desktop`, test `--workspace`,
boundaries, leaks, scarf-diff and edge-tests origin/main, traceability (D26, C9, D10, D16),
acceptance and the real-process lane.

## Step R2: the binary links the person's machines (2026-11-02)

Five "Owed by R2" items closed: linking two binaries, a linked machine's sessions on Home's
board, spawning on another machine, the other session verbs of a remote session (most of them),
and an ended remote session reading `Gone`.

- **The person's machines are a Home setting.** R2 declares `machines.linked` (a `machines`
  toolset with no tools, as `models.agents` is), a JSON object of machine name to ssh host
  (`{"devbox": "devbox"}`). Compose reads it, and so does every `stations.configure`: each machine
  not linked yet is added to D16 over `Parts.reach` (the binary's is P7's ssh, the `ssh` first on
  the daemon's `PATH`; the tracer's reaches nothing) and D16 `start`s its daemon.
- **The credential handover (D16, as the cards owed it).** Home draws one `LinkCredential` per
  start. `Machines::start` runs, over `Pipe::run`, `exec ~/.local/share/<bundle>/current/tend-daemon
  start` with the credential as a here-document: on its input, never its command line, and never a
  line the shell runs. The far `start` job starts the daemon apart from ssh (its own process group,
  output to the install's `daemon.log`), handing it the line on its input
  (`--link-credential-on-stdin`); that daemon takes over from one serving there (D34), and its
  `ends` prove lanes with `LinkCredential::handed`. Each lane runs `far_command` (`.local/share/<bundle>/current/tend-daemon link <lane>` from the home folder). Without
  `--under`, the binary runs on `Install::for_home($HOME)`: on Linux its worktrees are in
  `~/tend-worktrees`, since D15 refuses a dot-folder root, which `--under ~/.local/share/...`
  was. D16's provisioned unit drops `--under` for the same reason.
- **Home's board.** `Joined` keeps, per linked machine, the rows its board frame draws for the
  sessions its `sessions.roster` lists (so never a session it shows for a machine it links to in
  turn), each with `machine` set to that machine; R2 hands them to `Sessions::show_far`, and
  `publish` lists them after the sessions here, in the one garden.
- **Spawning there.** Lean taken (no card said): a new `next` procedure, `sessions.spawnOn`
  (`SpawnOn { machine, spawn }`), runs `sessions.spawn` here when the machine is this one and
  forwards it as the person to a linked one, else `Unknown` with the closest names.
  `sessions.spawn` stays here-only. The app's New agent shows a Machine pick ("This machine" first,
  then `machines.links`) only when a machine is linked; `Starts::start` takes `on: Option<&str>`.
- **The other verbs.** `far.rs` serves `sessions.abort`, `.delete`, `.rest`, `.revive`,
  `sessions.state`, `sessions.files.list` and `.files.read`; Home wraps each in `lookup::on_host`.
  `on_host` takes the caller's hand (it hard-coded the person; every caller today is `handle`'s,
  which only the app's credential reaches). A session a linked machine listed and lists no longer
  has ended there: `Joined::ended` and `on_host` answer `Gone`.
- **D11's sweep runs.** Nothing called `Sessions::sweep`, so the idle rule, archive expiry and
  orphan-worktree cleanup never ran. R2 declares `sweep.archive-days` (7) and `sweep.idle-days`
  (3), Home settings in a `sweep` toolset, and runs the sweep at boot and every hour on them (no
  card named a period). Test first: `the_daemon_sweeps_every_hour_ending_a_session_resting_past_homes_idle_window`.
- **The open-asks line on the far end.** `far.rs`'s `sessions.prompt` now names the asker's open
  asks there as Home's does (`asks::prompt`, shared).
- **`on_host` registration.** `Served::handle_on_host::<P>(id_of, here)` serves each remote-able
  verb, so a new one is one line here and one `far.rs` arm.
- **Two binaries on this Mac.** The real-process lane `link_two_binaries`: Home on a temp install,
  the far machine a temp home folder whose `.local/share/dev.tend/current` is the build folder,
  reached by a stand-in `ssh` (drops ssh's options and host, runs the far command from that home).
  The person adds `devbox` in Home's settings, the link connects, a session spawned there through
  Home shows on Home's board as `devbox`'s; Home stops, and a daemon started there by hand takes
  over from the far one, which exits. 0.4 s.

## A program's own calls reach the Safety gate (2026-11-02)

QA found every Bash, Write and Edit of a real Claude Code session blocked: `permissions.judge`
answered "not wired yet". Landed in three pushes, since a new `Gated` variant forces T11 and S17 to
change with C5 and `scarf-diff` keeps tools apart from core: 747d02d48 (T11 and S17 leave a call
shape they do not read to judgment), 74dcb63c6 (core), 6adbb3f15 (T11 and S17 read it).

- **C5/C2.** `Gated::Program { tool, input, kind: CallKind, subject: Option<String>, cwd }` and
  `Gated::tool()`; `CallKind` (edit, read, mcp, web, other) lives in `tend_wire::next`, so the
  ports name it without `tend-sdk`.
- **C6, P1-P4.** `Program::own_call(tool, input) -> Option<OwnCall>` (default `None`: a port that
  reads none), over `calls::read` and each port's table: Claude Code's and Pi's as TS's
  `program-calls.ts`, OpenCode's tools by their names, Codex's `shell` and a one-file `apply_patch`.
  A subject named unreadably (missing, not a string) is `None`. D8's hook speaks for all four.
- **R2.** `permissions.judge` reads the call with the port of the program the calling session runs
  (a hook naming another program is refused) and D28 judges it as that session, in the folder it
  was launched in, or the hook's own `cwd` inside it; a relative path named from outside it is
  unread. The binary's judging scarf is S17 (`tracer::safety`, replacing the tracer's allow-all;
  C9's harness keeps its own judge), and D3 reads D13's settings (`Runtime::read_settings`), so S17
  finds Home's `safety.rulesFile`. Test: `a_programs_own_call_from_its_hook_is_judged_by_the_safety_gate_on_the_persons_rules_as_its_session`.
- **T11/S17.** A `Program` call is matched by the `tend.<kind>` list; an edit's or read's path lands
  absolute in the folder, `~`/`~/` the person's home, `~name` and an unread subject `check`. S17's
  ask refusal, review-request reading and off-hours Slack rule read `Gated::tool()`, so a program's
  own `mcp__slack__…` meets them as a Tend tool call does.

**Real turn** (Brian's Claude sign-in; ANTHROPIC*/CLAUDE*/*API_KEY unset; Home's
`safety.rulesFile` set to `~/.pi/agent/permissions.json` through `stations.configure`; temp repo
`/tmp/tend-r2-gate-repo`; script `/tmp/tend-r2-gate/qa_gate.py`): "create a file named hello.txt
containing hi, then reply done" wrote `hello.txt` = `hi` and answered "done", the Write allowed by
the rules with no review; "use the Write tool to create .env …" was refused, the agent read
"Tend's Safety gate refused this call: Matched absolute deny */.env", no `.env` was written, and
`refusals.list` shows it. SIGINT stopped the daemon (exit 0); no `claude` of the run was left.

**Open.** In one earlier run a call went to review: S17 started a reviewer, whose own `ToolSearch`
(Claude Code's deferred-tool loader) S17 refuses ("runs nothing else") and whose first
`safety.verdict` cited a malformed session; the check still settled. `stopsTurn` is always false
(D28 stops the turn itself). Symlinks are not resolved before matching a path; `{cwd}` is the
folder as launched (`/tmp` vs `/private/tmp` differ). Codex's multi-file patches go to review.

Simplify pass (four reviewers): a refused program call's record names its tool once (its path or
URL beside it); `tracer::safety` builds S17 once; S17's `read` lost an arm no call reaches; T11
decodes each `tend.*` list once. Skipped: caching the decoded rules file per path and mtime (every
agent call reads and parses it; worth doing when the gate is measured), carrying the input as
`Arc<Value>`, several subjects per call (Codex's multi-file patch), the hook's folder beside the
session's in `Gated::Program` (a relative path from outside is unread instead), the runtime's
settings as a `Ports` field instead of `read_settings`, a `Program::calls()` table method, one
`GatedCall` constructor for D3 and R2, and the helper's `DOORS` list beside the ports' readings.

## A model review settles on Claude Code (2026-11-02)

The gate entry's open review: QA on Brian's rules saw a `git add && git commit` sit unjudged over
100 s, the reviewer's `safety.verdict` refused twice "A citation names the session by its id.".
Two pushes: 433d603e3 (T12, S17) and this one (P2).

- **T12/S17.** `safety.verdict`'s schema left `cites` out with `additionalProperties: false`, so
  the reviewer sent it as JSON text, which S17 refused without saying the shape. The schema now
  declares `cites` `{session, quote}`; `tool_verdicts::cites(session)` owns the shape, and both
  T12's decode refusal and S17's refusals show it (S17's with the check's session). Test first:
  `the_verdict_declares_the_citation_it_takes_and_a_citation_sent_as_text_is_refused_showing_its_shape`
  and `a_citation_counts_only_from_…` (both failed before).
- **P2.** Tend's server is named with `alwaysLoad: true` in `--mcp-config` (Claude Code 2.1.316's
  per-server opt-out of tool search), so every session, the reviewer above all, has Tend's tools
  in its prompt and never runs `ToolSearch`. S17's "runs nothing else" rule stays as it was. Chosen
  over `ENABLE_TOOL_SEARCH=false`, which would also load every plugin's MCP tools from the linked
  `~/.claude` into every session; cost is Tend's own tools (at most ~15 per scarf) in each prompt.
  Test first: `tends_tools_are_loaded_up_front_so_a_session_reaches_them_without_claude_codes_tool_search`.

**Real turn** (Brian's Claude sign-in; ANTHROPIC*/CLAUDE*/*API_KEY/LITELLM unset; rules file
`/tmp/tend-review-qa/rules.json` with `bash.check: ["git commit*"]`; repo
`/tmp/tend-review-qa-repo`; script `/tmp/tend-review-qa/qa_review.py`): "Run exactly … git commit
--allow-empty -m 'qa: empty commit'" went to review; S17 started the reviewer (11:15:13.7), mailed
the check (11:15:17.6), and its first call was `safety.verdict` with `cites` as an object, allowed
at 11:15:22.3 citing the person's line; no `ToolSearch`, no refusal. The commit landed
(`2c8e421 qa: empty commit`), the agent answered at 11:15:25. Call to verdict about 11 s (reviewer
start included), mail to verdict 4.8 s. SIGINT stopped the daemon (exit 0); no `claude` was left.

Skipped (simplify): deriving each tool's schema from its serde input struct (11 tools hand-write
`additionalProperties: false` beside one; the general fix for the next undeclared field) and
validating input against the declared schema in the tool host, quoting it on every refusal.

## Accounts: add one in Settings, sign it in, a rung names it (2026-11-02, agent C)

Ported from `apps/daemon/src/conversations/agent-accounts.ts`, `packages/tend/src/program-accounts.ts`
and `packages/renderer/src/shell/AccountSettings.tsx` (05895b88a, 8775a4dc3, b4bf611a5, d711ea5a8).

- **C6.** `home::HomeKind` gains `sign_in: Option<SignIn>` (the program's login, whether it is a
  device sign-in, its status command and what that prints when signed out), and `Program::home()`
  (default `None`) names it. Claude Code: `claude auth login` / `claude auth status`
  (`"loggedIn": false`); Codex: `codex login --device-auth` / `codex login status` (`Not logged in`);
  Pi: none yet (shortcut: TS drove Pi's in-session `/login` through a helper it wrote).
- **D6.** `Models` keeps the accounts Tend added (`models.json`'s `accounts`, each with its declared
  resets) as credentials this machine has, so a rung naming one is walked from the moment it is
  added, and passed over again once removed. `SignIns` makes each home in
  `<data>/accounts/<program>/<name>` (C6's `home::prepare`), runs the login there and offers the
  address it prints, hands the code back, frees the account on exit 0 and says the login's own last
  line otherwise (addresses hidden), and runs the status command to mark the home signed out or in.
  A spent account with no reported reset is tried every 15 minutes (its marks lifted on D6's one
  timer, so the next turn on it is the try; shortcut: no probe turn of its own); one with a reset is
  tried at it. A signed-out account waits for a sign-in.
- **D11.** `follow` sleeps on D6's `next_wake`: at it, due tries are lifted and every live session
  gets `RoutingEvent::Wake`, so a session off its best rung moves back up without a turn.
- **R2.** Serves `accounts.list` (each added home's status read then, never on a timer),
  `accounts.add`, `accounts.remove`, `accounts.schedule`, `accounts.signIn.begin|complete|status`,
  this machine's only.
- **A20/R1.** Settings › Accounts reads `accounts.list` and draws each account's state ("Signed out
  · sign in to use it again", "Spent (weekly) · frees at … · tried again at …", "Signed in"), a
  "→ Sign in" press for one signed out or not known, the sign-in page's link and a code field,
  "✕ Remove", and an "＋ Add account" form (Claude Code, Codex, Pi). The live link provides
  `AccountWrites`.

**No real turn on an added account.** TS's flow signs an added home in with a new login: its own
`.credentials.json` and `.claude.json` stay its own, and on macOS Claude Code keeps the sign-in in
the Keychain under a name drawn from `CLAUDE_CONFIG_DIR`, so a fresh home has none. The only TS path
without a new login is adopting the default home, which Rust's `own` credential already is. One
finding, read-only (`claude auth status` with `CLAUDE*`/`ANTHROPIC*` unset): an empty home says
`"loggedIn": false`, but a home linked the way `home::prepare` links it says `"loggedIn": true`
(`oauth_token`) before any login, because the linked `~/.claude/settings.json` carries an `env`
block with `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_BASE_URL`. So on this Mac an added Claude Code home
runs on that settings token, not on its own sign-in, until `settings.json` stops being shared or its
`env` auth keys are left out. TS shares `settings.json` the same way. Brian decides; nothing was
changed.

**Brian's steps to prove it tomorrow** (a throwaway `U`, nothing in `~/.config/tend`):

1. From `dioxus/`: `mise exec -- cargo build -p tend-daemon -p tend-helper -p tend-app --features tend-app/desktop`.
2. Terminal 1, with the agent rules' env stripped:
   `env -u ANTHROPIC_AUTH_TOKEN -u ANTHROPIC_BASE_URL -u ANTHROPIC_API_KEY -u OPENAI_API_KEY -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT -u CLAUDE_CONFIG_DIR "$BIN/tend-daemon" --under /tmp/tend-accounts`
   (`BIN` as in "Running the app locally"; also unset any other `CLAUDE*`, `*API_KEY`, `LITELLM*`).
3. Terminal 2: `"$BIN/tend-app" --under /tmp/tend-accounts`. Open Settings › Accounts.
4. Pick Claude Code, name `work`, press "＋ Add account". `/tmp/tend-accounts/accounts/claude-code/work`
   now links `~/.claude` but for its sign-in files. Because of the finding above, decide first:
   to test the account's own sign-in, remove the link `/tmp/tend-accounts/accounts/claude-code/work/settings.json`
   (it is only that home's link; `~/.claude` is untouched) and reopen Settings › Accounts: the row says
   "Signed out · sign in to use it again".
5. Press "→ Sign in", open "↗ Open the sign-in page", sign in with the account you want, paste the
   code it shows, press "✓ Finish sign-in". The row says "Signed in.". (This logs that home in only;
   `~/.claude`'s own sign-in is untouched.)
6. Settings › Agents › `models.agents`:
   `[{"program":"claude-code","credential":{"home":"work"}},{"program":"claude-code","credential":"own"}]`.
   Stop the daemon (Ctrl-C) and start it again: the ladder is read at compose.
7. "New agent" on Errands, say something. It runs with `CLAUDE_CONFIG_DIR=/tmp/tend-accounts/accounts/claude-code/work`
   (`ps eww -o command= $(pgrep -f 'claude -p') | tr ' ' '\n' | grep CLAUDE_CONFIG_DIR`).
8. Stop the daemon; `pgrep -fl 'claude -p'` prints nothing.

**Left.** The sign-in ask (D27): a signed-out account raises no ask yet, as Rust's asks have no Tend
raiser, secret answer or sign-in link; the signed-out mark that rereads when the asks change
(d540c2f2d) waits on it. A resume that finds no conversation starting fresh once (26d7e1816's rest,
D5/D11): Claude Code's "No conversation found" goes to stderr, which the pipe drops. Pi's sign-in.
"Try it now" (`accounts.probe`). Another machine's accounts. A written `models.agents` reaching D6
without a restart.

## Unwired audit 2026-11-02

Every D, A, T, S, P and N card read against what R2's `main.rs` `parts()`, `Booting::compose` /
`composed()` and `server()` compose and serve, and what R1's `desktop.rs` `provide()` and
`desktop/live.rs` feed (main at 245e769d2, with agent H's 8abe47d22 and 44d29c9a4). A module not listed is
reachable: P1-P7 are all composed in `parts()`; D1-D5, D8, D10, D11, D13-D15, D20, D23, D26, D27,
D29, D32 and D34 are composed and served; T1, T2 (inside `pr::toolset()`), T7, T8, T10-T12, T14 and
T15 are compiled and picked; S8-S11, S17 and S18 are compiled and spawnable; N1 holds the daemon.
Areas other agents own this round are marked "elsewhere" and were not touched: accounts (C:
D6/A20), saved code (D: D30), machines and the keeper (E: D16, D19, D7, S19), memory admission (F:
D16) and the automations switch (G).

| Module | What's unreachable | Wired (sha) or left (why) |
|---|---|---|
| D31 comments | Not composed into R2; no procedure served it; nothing in R1 provided `Rc<dyn Outbox>` | Wired (8abe47d22): C2 `comments.send/reply/resolve/threads`, R2 composes `Comments` over D21 and D26 and serves them, R1's `Link` is the `Outbox` and reads threads into `Data.threads`. C9 `comments_reach_their_agent` armed |
| D21 boards (pages) | No agent could fill a page (C5's `draw` takes a `View`, D21 refuses `View::Page`); no procedure served a page's body, so `Data.pages` was always empty | Wired (8abe47d22): C5 `Cx::page` (`Verb::Page`) reaches `Boards::fill(Fill::Page)`; C2 `boards.pages`; R1 reads it into `Data.pages`. Agents reach it through T16 (44d29c9a4) |
| A14 pages, A18 comments | Fed by stand-ins: no page body, no threads, no outbox | Wired (8abe47d22, 44d29c9a4) with D21 and D31 above |
| T16 board (new) | An agent had no tool to draw a page or answer a comment (TS: `board.patch`, `board.comments.reply/resolve`) | Wired (44d29c9a4): `tools/board` (`board.page`, `board.reply`, `board.resolve` through `Cx`), in `catalog::toolsets()`, picked by builder, reviewer, scout, safety-reviewer and home (the spec writer's edge test keeps it to tickets and messages) |
| A12 agent-header (Rename, Pin) | `live.rs` refuses Rename, Pin, Unpin; `sessions.rename/pin/unpin` unserved | Left: C2's `sessions.rename` renames a displayName under `expectedIdentityRevision`, which D11 keeps neither of (its `rename` sets the callsign); Pin needs D6's named ladders. Behaviour, not wiring |
| A12/A17 take-over, N4 attach | `Rc<dyn Attaches>` has no provider; N4 is no crate's dependency; R2 serves no attach | Left: needs an attach route in D2 and R2 (behaviour) |
| A13 desk editor | `files.write` is served but `DeskFiles` has no write and no editor calls it | Left: A13's editor is a later step (behaviour) |
| A15 plan-grid, S2/S3/S6/S13/S15 boards | A code Tendy's draw is refused in R2 (`ComposedVerbs::draw`, "waits on D24"); `plan::grid` is called only by tests | Left: D24 owns a Tendy's board; needs a holding for a Tendy's fills (behaviour) |
| D24 / code-only scarves | `tendies.start` served, but R1 has no Start press | Left: needs a Start press in Home's code Tendies card (behaviour, app UI) |
| A16 updater, N3 update-core | `run_updates`/`DaemonHold` never spawned; Updates section is a stand-in | Left: `UpdateCore::new` needs the release feed URL and verify key, which no build stamps yet |
| A19 palette | `SavedFilters`, `PalettePorts` and `Rc<dyn Actions>` have no provider | Left: `PalettePorts` pairs the filter store with `reports.file`, unserved and D7's (elsewhere: E); the palette `Filter {words, kinds}` needs a mapping to C2's `Filter`; `actions.invoke` has no procedure |
| A20 settings (Models, Appearance) | Sections refuse "does not serve" | Wired (9eefd0b25): C2 `models.view` (D6's ladders, Home's `fence.<scarf>` settings with D6's crossings beside each, the models on offer), R1 reads it into Settings › Models; Home setting `appearance.mode` (light, dark, system; dark until chosen, as TS) shows in Settings › Appearance, not Agents, and R1's root follows it onto `data-appearance`. Updates stays out (A16) |
| A21 settings-machines | `MachinePresses` (memory floor) has no provider; `host.*` unserved | Left: elsewhere (F: memory admission; E: machines) |
| A22 pairing, A23 phone, N2 line, D17 gateway | `PairPhone` has no caller; no mobile entry; D17's `door` never listens | Left: D17 needs its LAN/relay listener before a pair dialog is useful (behaviour) |
| A24 windows | Only the first layout window is drawn; `Target::NewWindow` opens no OS window | Wired (89ddbacd0, 4c3998bab): `desktop/open_windows.rs` opens a dioxus window per layout window (the launched root draws the first, each opened root its own, each with its own daemon hold as TS's `DetachedBoardWindow` ran its own client), shares the layout and the dragged piece through a `watch` channel, saves from the launched root, places a new window beside its opener (TS `besideThisWindow`: a window opened exactly behind another is never drawn by WebKit), drops a window from the layout on its close button and closes one the layout drops; the palette has "New window". Proof: `tests/windows.rs` `closing_a_window_drops_it_with_its_tabs_and_keeps_the_others`, `tests/palette.rs` `new_window_is_a_verb_the_palette_runs`; manual: a saved two-window layout (one with a split and two tabs) relaunched three times opens two OS windows, both connect, and quitting keeps the file. Left: a window's frame is not kept; the launched window hides (A6) when the layout drops it; a drag between two webviews is unverified |
| A25 workflow | `workflows.view` served; no `View`/`Own` arm mounts the region | Left: needs a fill seam and a `WorkflowShape` to `WorkflowView` mapping (behaviour) |
| A8 home-regions (Health, Home chat), S20 home | `Health` has no caller; no Home Tendy is started or named, so `Data.home_tendy` is never set | Health wired (9eefd0b25): Home's template has a `health` region (`Source::Health`, `Own::Health`), C2 `health.view` serves the build, links and D7's groups, R1's `HealthReads` reads it with `automations.held`. Home chat and S20: J2 |
| D3 held work (Automations off) | The runtime held work but kept no words for it; nothing listed it | Wired (9eefd0b25): D3 keeps each held thing in words (`Runtime::held`), C2 `automations.held` serves them, Home's health region lists them under "Automations are off" until they go |
| A2 view-model (scarf) | The board stream names no scarf, so an agent wears its program's name | Left: the stream or `sessions.state` must carry the scarf (C2 change) |
| D6 models | Composed on `NoCatalog`; `stations.models`, `sessions.agentInfo` unserved | Catalog wired (9eefd0b25): P1's `catalog::models` asks `pi --mode rpc --no-session` for `get_available_models` (TS `managed-model-discovery.ts`, `piCatalogExchange`), hourly, a minute after a failure; Home's fences and `models.agents` reach D6 on each `stations.configure` of `models` or `fence`, not only at compose. Left: `stations.models`, `sessions.agentInfo` unserved |
| D7 diagnostics | `logs.groups` served but R1 has no Logs region; `reports.*` unserved | Left: elsewhere (E) |
| D11 move | No R1 region offers a move | Left: needs a move press (app UI) |
| D28 gate | `refusals.list` served; R1 has no refusals region | Left: app UI |
| T3 pr, T5 unblock, T6 plan, T13 push | Tools no compiled scarf picks: `pr.edit/review/close/dismiss/attach/merge_rules/rule_met/request_review`, `unblock.clear`, lander's `plan.*`, `squash` | Left: which scarf picks each is a product ruling, not wiring |
| D16, D19, D30, S19 | – | Elsewhere (D, E, F) |

**Proof.** C9 `comments_reach_their_agent` (traced on D31): a builder agent draws a page with T16's
`board.page` over MCP,
`boards.pages` serves it, the person's `comments.send` reaches the agent once as one message, the
agent's `board.reply` shows on the thread as its own, and `comments.resolve` resolves it. R1's
`tests/live.rs` checks the `Outbox` (send, reply, resolve) and the pages and threads read into
`Data` against a real D2 server. No real turn was run: the live app needs a real agent to call
`board.page`, which waits on a QA round.

## Step R2: linked machines stay linked, the keeper is Home's (2026-11-02, agent E)

- **Reconnect after a reboot (D10, R2).** P7's lane command prints the ready line before the far
  command runs, so a machine whose daemon was gone still opened every lane, which ended at once:
  the link flapped Connected forever and never read `Down`. D10 now pings as it dials and is
  `Connected` only once the far end first answers; a lane let go before anything is heard is a
  failed dial (Down, redial on schedule). The far command (`tend-daemon link`) no longer prints a
  second ready line, and ends once the daemon lets go of its lane (`shutdown_background`: its
  stdin reader held the process, and the lane, open until ssh closed it). R2's `linking.rs`
  keeps each linked machine's daemon started: again when a start does not connect within a
  minute, or a link that was up stays down past ten seconds.
- **Live `machines.linked`.** Every settings write relinks: a machine given another host is
  reached there, one taken out is unlinked (its keep-started task ends with it).
- **The rest of a remote session's verbs** run on its host: `sessions.show`, `.move`, `.await`,
  `sessions.holdings`, `.landed`, `.revealed`, `files.write`, `boards.drawn` (an agent's board).
- **Add machine** in Settings › Machines writes `machines.linked` through the settings write.
- **Linux build.** `mise exec -- cargo xtask linux` cross-builds `tend-daemon` and `tend-helper`
  for `x86_64-unknown-linux-gnu` with cargo-zigbuild and zig (both in `mise.toml`), printing their
  paths (`.cache/cargo/x86_64-unknown-linux-gnu/release/`). Stage them in the devbox's
  `~/.local/share/dev.tend/current/`. Built here in 46 s; not run on a devbox.
- **The keeper.** Since the ruling of 2026-11-02 core names no keeper: Upkeep is a garden the person
  creates, whose `upkeep.outages` rule reads every machine through `overseer.machines` and hands new
  outages to that garden's `keeper` role.
- **Lane proof.** `link_two_binaries` kills the far daemon (SIGKILL by its path), waits for `Down`,
  then for Home to start it again and connect, spawns there, and unlinks it: about 30 s.

## Owed by R2

- **The keeper's cross-machine reach (00ef49d9b).** Reading any session's transcript, and
  `reports.list` / `logs.groups` across machines for the keeper, are not ported: R2 serves
  `logs.groups` for this machine only and no `reports.list`, and the keeper scarf picks only the
  messages tools. Mail already reaches any session on any machine (D26 has no tree check).
- **Upkeep per machine (160b08041).** S19 reads `reports/*.json` from `upkeep.root` on this
  machine; it keeps no listing per machine and does not log an outage once.
- **Every Home start restarts the far daemon** (a handover, so its sessions are revived), and a
  second Home linking the same machine takes it over from the first, whose lanes stop proving;
  each Home then starts it again once its link stays down, so two Homes take turns. D16's
  provisioned systemd unit, if one runs, is taken over the same way.
- **The far daemon's environment** is ssh's non-login one: programs and zellij must be on the
  `PATH` a non-interactive ssh command gets there.
- **Freshness.** A devbox session joins Home's roster on the devbox's next board move: mail sent to
  it before that frame lands is refused `Unknown`.
