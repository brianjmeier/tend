# LD-10a evidence: a device proof names its route, and no other route accepts it

Branch `claude/ld10a-audience-bound-proofs`, 2026-09-24. D038 as amended by
LD-10a (`docs/decisions.md`).

Every key, secret, seal and route id in this folder was minted at random for
one run in a throwaway directory and is gone. The seal fingerprints and route
ids on screen are public values of those throwaway keys. No real key, token
or credential appears here.

## 1. The refusal test: failing on main, passing on the branch

`tests/acceptance/phone/audience-binding.test.ts` runs a real relay, three
real gateways (the home and machines A and B, each with its own seal key),
their sealed lines, and the page's real credential and session port over
WebCrypto.

| File | What it shows |
|---|---|
| `refusal-test-main.png` / `.txt` | The same test file copied into a detached `origin/main` checkout (`53cfb005`): **2 pass, 6 fail**. On main the home opens a session for a nonce machine B relayed (`opened`, not `refused`), a version 1 proof opens every route (`200`, not `426`), a page behind a door with no audience still signs and opens, and a LAN secret opens a machine's route as a proof and as a bearer. The two passes are the setup check and the page opening each route through its own door, which main also does, only without binding it. |
| `refusal-test-branch.png` / `.txt` | The branch (`ebad2d07`): **8 pass, 0 fail**, 90 `expect()` calls. |

## 2. The native door and launcher tests

| File | What it shows |
|---|---|
| `native-tests.png` / `.txt` | The CI job's own command (`cargo test --test fault_harness --test interop` in `native/tend-shell`) cannot build in this sandbox, because the GTK development files are missing (`gdk-3.0`). Plain `origin/main` stops at the same line. The same sources were therefore run from a tauri-free copy of the crate (`harness/gen-native-harness.py`): `connection/` and `tests/` are symlinked, and `mod.rs` has `tauri::Url` read as `url::Url` and the `#[tauri::command]` entry points dropped. Results on the branch: **24 unit tests pass**, including the launcher tests (`only_the_native_observed_bundled_launcher_may_switch_credential_origins`, `home_and_machine_share_only_their_derived_installation_origin`) and the new `the_audience_is_the_route_the_lines_serve_and_their_pinned_seal`; **6 fault-harness tests pass**; **17 interop tests pass (1 ignored)** against the Bun home, including the new `the_door_names_the_audience_on_the_nonce_alone_and_caches_nothing_a_machine_serves`. The same harness on main gives 23, 6 and 16. |

## 3. The phone, live: headless Chromium at 390×844, light and dark

The phone is headless Chromium (mobile, touch, 390×844 at 2×). Behind it:

- a real relay (`apps/relay`);
- a real **home** daemon (`daemon-sidecar.ts`, local, phone home on) serving
  its built mobile app;
- a real **machine** daemon (`daemon-sidecar.ts --machine-id tend@devbox.test`)
  holding a machine credential and fence minted for the run, with a context
  deployed through `host.sync`/`host.activate`. Its gateway document holds
  the Mac's key-holding phones, as the maintenance bootstrap copies them.
- a Bun stand-in for the native shell's local door
  (`native/tend-shell/src/connection/proxy.rs`): one loopback origin, one
  pinned sealed line at a time, the session cookie held by the door behind a
  browser gate, `tend-line-audience` stamped on the nonce's answer only and
  any upstream copy dropped, machine answers `no-store`, service-worker
  scripts refused. The native door itself is proven by section 2; this
  stand-in lets a browser drive the real page against real gateways.

The phone pairs once, at home. It keeps that one key for every step below.

| Shot | What it shows |
|---|---|
| `01-home-signed-in-{light,dark}.png` | Paired through the door on the home's line; the page signed `…home.<home seal>` and the home opened the session. |
| `02-machine-signed-in-{light,dark}.png` | The door switched to the machine's line; the same key signed `…<route id>.<machine seal>` and the machine opened the session. The line runs from the relay to the machine's daemon, and the home is not on that path. |
| `03-machine-line-refuses-home-proof-{light,dark}.png` | A harness page on the same origin, holding the same key, asks the machine's line for a nonce and signs a proof naming the **home**: `403 session-refused`. The proof naming the machine's own route opens (`200`). |
| `04-home-line-refuses-machine-proof-{light,dark}.png` | The other direction: on the home's line, a proof naming the **machine** is refused (`403 session-refused`); the home proof opens. |
| `05-old-door-app-out-of-date-{light,dark}.png` | A door from before LD-10a (no audience stamp): the page signs nothing and says "This phone's Tend app is out of date. Update Tend on this phone, then open it again." The device and its key stay (`tend.device` still stored). |
| `06-machine-signed-in-again-{light,dark}.png` | With the audience back, the same key signs in to the machine again. No pairing code. |

The out-of-date screen renders light under a dark system scheme. So does the
pairing screen on main: the screens before `TendApp` mounts carry no
`data-appearance`. That is existing behaviour, listed as an open question in
the PR, not something this branch changed.

`live-result.json` is the driver's own pass/fail record. `live-log.txt` is
the harness log plus every `/v1/session*` request the door carried, with the
line it rode and the audience it stamped.

## 4. Reproduce

`harness/harness.ts`, `harness/drive.mjs` and `harness/cross-route.html` made
section 3. `harness/term-shot.mjs` rendered the terminal captures, and
`harness/gen-native-harness.py` built the tauri-free copy for section 2. The
driver imports Playwright from the worktree's `node_modules` by absolute path,
and it launches the Chromium at `/opt/pw-browsers/chromium`.

```sh
export PATH=/root/.bun142/bin:$PATH
cd <worktree> && bun run build:mobile
bun <evidence>/harness/harness.ts /tmp/ld10a-live &      # writes /tmp/ld10a-live/state.json
node <evidence>/harness/drive.mjs /tmp/ld10a-live <shots-dir>
```
