# The containerized devbox stand-in

2026-07-27. `dev-brian` dies at banner exchange through its gcloud IAP
`ProxyCommand`, and every live check phase 5 needs sits behind it. This is a
Docker stand-in: an ssh-reachable Linux host the app's provisioning flow drives
with the same argv, built to be as unkind as the real box rather than as
convenient as possible.

The question it answers is Brian's: is a container "equivalent enough" for §0?
**For the machine half, yes — and for two things it is better than the real box,
because a scripted outage repeats and a laptop lid does not.** For two other
things it is not equivalent at all, and those are listed under *Live-only
residue* rather than buried.

## Running it

```sh
./scripts/devbox-container.sh up          # build, start, wait for ssh
./scripts/devbox-provision.sh provision   # the six stages of Settings → "Set up"

# the board the stub posts: pr-medics' fleet board, compiled by src/board.ts.
# Without this file the stub prints "skipping the board rail" and carries on —
# the run still passes everything else, and the board line quietly proves
# nothing. Generate it first.
bun run scripts/devbox-board-fixture.ts placeholder > /tmp/board.json

TEND_DEVBOX_HOST=tend-devbox-local \
TEND_DEVBOX_CLONE_SOURCE=/opt/seed/michiadas \
TEND_DEVBOX_CODEX_STUB="$PWD/scripts/devbox-stub-session.sh" \
TEND_DEVBOX_STUB_BOARD=/tmp/board.json \
  ./scripts/devbox-test-setup.sh          # the kit, parameterized — not forked

bun run scripts/devbox-checklist.ts ~/.config/tend-devbox-container/homes/tend-devbox-local.sock
```

Teardown is the real off switch plus the container:

```sh
./scripts/devbox-scope-check.sh capture /tmp/scope-before.txt
TEND_DEVBOX_HOST=tend-devbox-local ./scripts/devbox-uninstall.sh
./scripts/devbox-scope-check.sh verify /tmp/scope-before.txt
./scripts/devbox-container.sh destroy
```

`destroy` removes the container, the image, the generated ssh Include and the
marked block in `~/.ssh/config`. The generated keypair stays in
`~/.config/tend-devbox-container` — it is yours to delete. Brian's credentials
are never read or copied; `~/.ssh/google_compute_engine` is never touched.

## What is deliberately unkind, and why

A stand-in friendlier than the real host is the same mistake as a test fake that
skips the codec: unexamined ground wearing a green checkmark. Every item below
reproduces a devbox fact that has already cost this project time.

| Fact | Why it is here |
| -- | -- |
| zellij at `~/.local/bin/zellij`, on the **login** PATH only | `ssh host -- zellij` answers `command not found`, exit 127. On 2026-07-16 exactly this made a "zero zellij sessions" baseline claim wrong. Put zellij on the default PATH and the hazard is deleted. |
| Six **live** sessions in the DEFAULT zellij namespace | The uninstaller kills only `/tmp/tend-zellij-$(id -u)`. A namespace with nothing in it cannot show that it spared anything. They run `sleep infinity`, because a background session holding only a shell exits instantly and lists as `(EXITED - attach to resurrect)` — corpses would let a bug that kills live sessions pass. |
| `~/beehive`, `~/.pi`, dotfiles, other `~/.local/bin` binaries, all with real bytes | §2's scope contract is law, and a contract with nothing to protect proves nothing. Against a fresh container `devbox-uninstall.sh` passes vacuously. |
| Non-root user `brian_theoai_ai`, real login shell | Same `$HOME` shape as the devbox, so nothing passes on a shorter path. |
| `linux/amd64` even on Apple Silicon | The real box is x86_64. A native arm64 stand-in exercises the wrong branch of provisioning's arch mapping. `uname -sm` answers `Linux x86_64`. |
| zellij **0.44.3** | The version this codebase is verified against. See *What the harness got wrong*. |

## What it proves

All seven provisioning stages, run headlessly by `devbox-provision.sh` with the
argv `provision.rs` builds:

```
probe-ssh      ok
detect-arch    ok (Linux x86_64 → x86_64-unknown-linux-gnu)
create-root    ok
push-binary    ok (106277810 bytes)
start-daemon   ok
tunnel         ok
verify-health  ok {"protocolVersion":1,"daemonInstanceId":"ceeb72a8-…","status":"ready"}
```

A second run returns the same `daemonInstanceId` — the lock guard declining to
start a daemon that is already alive.

Then the test plan's checklist, **9/9**. Each line says what would have made it
fail, because a line that passes because the harness was too gentle to fail it
is worth nothing:

| Check | Result | What would have failed it |
| -- | -- | -- |
| Home joins | PASS — `GET /v1/health` → 200 `status: ready` through the forwarded socket | Any break in the tunnel. It **did** fail before the forward path was fixed; see below. |
| Context appears | PASS — `codex-smoke` is a region with `ready — codex on the test clone` | The context failing to load on the home, or the snapshot not carrying its presentation. Read from `/v1/canvas/stream`, the same frames the app renders. |
| Board chip, no sessions | PASS — the context board reads `no codex sessions yet` | `setBoard` never reaching the daemon, or the board route not being served on a remote home. |
| Start a session | PASS — action → 200, session `codex · michiadas` | Session creation failing. It **did** fail (503) until the zellij version was corrected — the failure was real and visible, not swallowed. |
| Session scope | PASS — display name names the test clone | codex-smoke resolving a different repo path than the kit cloned. |
| Board live refs | PASS — the context board carries a `session-ref` for the new session id | The board not refreshing after a session starts, or refs pointing at a stale id. |
| **Agent board rail** | PASS — the session program wrote artifact `board`, title `Fleet`, revision 1 | The capability not being minted, the bearer token being rejected, or the artifact route refusing a document the board compiler produced. The document is pr-medics' own fleet board, compiled by `src/board.ts` (`scripts/devbox-board-fixture.ts`) — not an imitation. |
| **Capability rail** | PASS — `agentStatus` = `stub session idle on the test clone in /home/brian_theoai_ai/.tend/test/michiadas` | The session getting no `TEND_AGENT_CAPABILITY_FILE`. This is decision 6's claim measured: **a session on a daemon home does get a capability and can use it**, which is exactly what an ssh execution target could not do. |
| Ask archives sessions | PASS — wrap-up archives, board returns to its placeholder | The archive not propagating, or the board not recomputing. |

**Outage and recovery.** `docker pause` freezes the box without closing its
sockets — closer to a sleeping host than `docker stop`, which sends a clean RST.
While paused, `/v1/health` never answers (timeout at 6003ms). After `unpause`:
same `daemonInstanceId`, the session still `alive`, its agent status intact.
That is the lid-close/reopen promise, repeatable on demand.

**The scope contract, verified rather than asserted.** `devbox-uninstall.sh`
ends by *printing* what it did not touch; nothing checked it.
`devbox-scope-check.sh` captures a checksum of every protected file plus the
live default-namespace session names, and diffs after uninstall:

```
Uninstall PASS — Tend's devbox footprint is gone.
PASS: every protected path and every default-namespace session is untouched
```

All six decoy sessions survived; every protected file is byte-identical. On an
empty box both lines would have been true and meaningless.

## Live-only residue

Everything above is the machine half. These are not covered:

1. **The app's rendering.** Every checklist line names something a human sees —
   the home's status dot, the context region on the canvas, the board chip and
   its attention state, the staged progress in the Set up dialog. The driver
   asserts the *data those pixels are a projection of*, read over the same
   forwarded socket the app reads. A line ticked here and a line ticked in the
   app are different claims and this document does not merge them. Driving the
   real GUI needs a human or a Tauri automation path that does not exist.
2. **One sleep/wake over the real IAP tunnel, with its real latency.** `docker
   pause` reproduces "the host stopped answering". It does not reproduce
   gcloud's `ProxyCommand` restarting, IAP re-authenticating, or the
   multi-second RTT that makes timing bugs visible. The ensure loop's grace
   windows are tuned against that, not against a loopback socket.
3. **The real box's own facts**, which a container can only guess: its sshd
   version and config, its zellij version, whether ~30 real sessions behave like
   six, `gh` auth, and codex itself.

## What the harness got wrong (and what that taught)

Three failures during the build, all mine, all worth recording because each
looked at first like a Tend bug:

- **zellij 0.43.1** has no `--layout-string`; every session creation failed with
  zellij's usage text and the context action returned 503. The version this
  codebase targets — 0.44.3 — is recorded only in prose, in
  `docs/local-test-findings-2026-07-25.md` and a comment in
  `src-tauri/src/attachment.rs`. Nothing pins it mechanically, so a stand-in
  that guesses gets a failure that reads like a product defect.
- **ssh re-parses the remote argv on the far side**, so `sh -lc 'script'` arrives
  torn apart unless the script is one already-quoted word. `src-tauri/src/ssh.rs`
  knows this; the first status probe did not, and reported an empty login PATH
  and zero sessions on a box that had both.
- **A backgrounded ssh inherits the caller's stdout** and holds the pipe open,
  so the first provisioning run appeared to hang for ten minutes after it had
  already succeeded.

## Running the suite on Linux (the signal no local run can give)

Phase 5 runs `bun test` on a remote home, which is Linux. The container can run
it — a one-off, but a repeatable one:

```sh
docker exec -u root tend-devbox sh -c 'apt-get install -y unzip'
# baseline bun, because the emulated CPU has no AVX; kept in /opt/tend-suite/bin
# and deliberately NOT in ~/.local/bin, which the scope contract fingerprints
COPYFILE_DISABLE=1 tar czf /tmp/tend-suite.tgz --exclude=node_modules --exclude=.git \
  --exclude=target --exclude=dist --exclude=binaries --exclude=resources tend
docker cp /tmp/tend-suite.tgz tend-devbox:/opt/tend-suite/
docker exec -u brian_theoai_ai tend-devbox sh -lc \
  'cd /opt/tend-suite && tar xzf tend-suite.tgz && cd tend \
   && PATH=/opt/tend-suite/bin:$PATH bun install --frozen-lockfile && bun test'
```

`COPYFILE_DISABLE=1` matters: without it macOS packs `._*` AppleDouble files,
bun collects them as test files, and the run reports 744 tests across 96 files
with 48 errors that are nothing but resource forks.

**The first clean Linux run was 695 pass / 1 fail** where macOS was 696 / 0. The
failure was real and is now fixed: `agent-bridge.test.ts` asserted a two-entry
`readdir` against an ordered array. Directory order is hash-derived on
ext4/overlayfs and incidentally sorted on APFS, so the test was green on every
Mac and red the first time it ran where a remote home actually runs. What it
means is *which* capability files survive a refresh; what it asserted was the
order the filesystem hands them back. Sorted on both sides, Linux is **696 / 0**,
matching macOS.

It is the second filesystem-semantics assumption found this session — `dec78`
hit `utimes` truncation against nanosecond timestamps — and both were invisible
on APFS. Worth re-running here whenever the suite grows a filesystem
dependency.

## Container-only artifacts

- **`warn: CPU lacks AVX support, strange crashes may occur`** appears in the
  remote daemon log. That is emulated x86_64 on Apple Silicon; a GCE instance has
  AVX. Nothing has misbehaved because of it, but if flake ever appears here and
  not on the real box, this is the first suspect. `TEND_DEVBOX_PLATFORM=linux/arm64`
  gives a native, faster, less arch-faithful box — the trade is stated, not
  chosen silently.
- **`push-binary` is not slow, and an earlier version of this document said it
  was.** 106 MB through an emulated sshd sounds like it should be, and the first
  run took ten minutes — but that was the backgrounded tunnel holding the
  caller's pipe open long after provisioning had finished, not the transfer. A
  cold run measured end to end — destroy the image and the ssh config, rebuild,
  provision, install the kit, run the checklist — is **57 seconds**. The claim
  was a guess dressed as a measurement, which is the thing this harness exists
  to stop, so it is corrected rather than quietly deleted.

## Two findings the container produced

1. **The remote-home tunnel forwards to a path sshd resolves against `/`.**
   `homes.rs` forwards to the relative `.tend/tend.sock`; sshd resolves a
   relative remote socket path against its own working directory, not the user's
   home. The local bind still succeeds, so `ExitOnForwardFailure` never trips and
   the home reports `home-daemon-unreachable` forever with a healthy daemon
   behind it. Measured three ways, including a symlink at `/.tend/tend.sock`
   making the identical forward work. The harness resolves `$HOME` over ssh and
   forwards absolutely; `scripts/devbox-recipe.test.ts` pins that divergence so
   fixing `homes.rs` makes it red.
2. **`devbox-test-setup.sh` checked the wrong machine for rsync.** It asked the
   Mac, then ran a command whose remote half needs rsync on the devbox. A box
   without it failed with `rsync: command not found` and an unexplained
   "unexpected end of file", with the scp fallback right there and unreachable.
   Now it asks both sides — and the container has no rsync, so the fallback is
   exercised rather than assumed.
