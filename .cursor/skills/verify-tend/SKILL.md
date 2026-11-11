---
name: verify-tend
description: "Verify Tend's desktop renderer, station requests, navigation and board gestures using isolated real daemon state, the Tend CLI and Playwright. Use after a user-facing Tend change to capture behavior and durable evidence without driving the installed app."
---

# Verify Tend

Read `AGENTS.md` and the relevant architecture and SDK documentation before planning a verification. Then
read [the feature index](features/README.md) and the matching feature recipe.

Tend's primary surface is the desktop app. This skill drives its production
`TendApp` renderer and production HTTP client through a private Unix-socket
proxy. It reuses `tests/acceptance/world.ts`: real daemon owners, station
compilation, RPC routes, streams and durable state, launched in one owned
process. It does not launch the native Tauri shell. Native window, detached
window, attachment and signed sidecar behavior require the separate reviewed
`tooling/verification/desktop-preview.md` workflow; do not claim those from a
browser run. Mobile pairing and SSH also need their own proofs.

## Launch

From the repository root, with already installed Bun >=1.4.2, dependencies,
Playwright and Chrome/Chromium, run:

```sh
VERIFY_TEND_BUN=/opt/homebrew/bin/bun \
VERIFY_TEND_DEPENDENCIES=/Users/brianmeier/dev/tend/node_modules \
TEND_CHROMIUM='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
.cursor/skills/verify-tend/helpers/verify-tend run
```

Those paths were observed on Brian's workstation. On another host, point the
same variables at its existing installations. This skill installs no package,
browser, toolchain or app. If the checkout already has `node_modules`, leave
`VERIFY_TEND_DEPENDENCIES` unset. Missing prerequisites are a failed launch,
not a passed proof.

The wrapper temporarily links existing dependencies only when the checkout
lacks them. It creates the link before starting Bun because Bun caches module
resolution misses. The owned link is removed on exit and its cleanup is
recorded. Borrowed dependency runs are serialized with a lock. With normal
checkout dependencies, multiple runs can coexist: each has an OS-selected
loopback port, temporary state/stations/socket, and a fresh browser context.
A strict port bind refuses a race with another listener; it never reuses it.
Vite's cache is also private to the run.

`Ready: http://127.0.0.1:.../ (build)` means the real daemon and proxy passed
doctor. `run` then drives the request feature, captures proof and cleans up.
No auth, provider prompt or real-service seed is needed. The two fixture
stations declare the shipped terminal adapter, but this request proof never
spawns a terminal or provider. The acceptance world also creates an unused
local fixture Git repository and empty service-data files in its scratch root.

`gardens` in place of `run` seeds five Tendies under the fixture Workers
station, adopts three into two gardens, proposes one region, builds the page
with `TEND_SHELL=gardens`, and captures Home, a garden and a Tendy tab.

For interactive recipes, run the same environment command with `serve` in
place of `run`. Open only its printed URL, and copy the printed `launch.json`
path into `TEND_VERIFY_MANIFEST` in a second terminal. Stop `serve` with Ctrl+C
when finished; the owning process closes its server/runtime before the wrapper
removes its dependency link. No installed app or default socket is involved.

The repository's ordinary commands are `bun run dev` (desktop Vite on :5173),
`bun run tauri:dev` (native app) and `bun run dev:mobile` (mobile page). Do not
use them as substitutes for this isolated launch: the desktop entry needs
native adapters and the default socket proxy selects the daily app. The desktop
Vite config proxies `/v1`, but `live.html` is absent in this checkout; the skill
supplies its own browser entry.

## Doctor

Whenever an instance looks wrong, run this read-only check first:

```sh
.cursor/skills/verify-tend/helpers/verify-tend doctor "$TEND_VERIFY_MANIFEST"
```

It checks the owning PID exists, the loopback server returns this run's exact
manifest/nonce, the socket exists, and `/v1/health` answers HTTP 200 with the
same ready daemon instance, protocol version and this checkout's `TEND_BUILD_ID`.
It prints JSON and changes no app state. A refused doctor means stop driving
that instance and inspect its evidence. A manifest from a cleaned run must fail.

## Drive

`run` is the executable request recipe: launch → doctor → CLI station action →
receiver's Requests UI → enter a refusal → press Refuse → independent CLI and
disk reads → sender's Requests UI → cleanup. The trace records the user input
and actual `requests.settle` network request; it uses no internal UI setter or
test-only route. [Requests](features/requests.md) names its exact handles.

For an instance owned by `serve`, catalogue calls go through the real Tend CLI:

```sh
.cursor/skills/verify-tend/helpers/verify-tend call "$TEND_VERIFY_MANIFEST" \
  requests.list '{"stationId":"verify-receiver"}'
```

The helper doctors the instance before the call and records its argv, stdout,
stderr and exit code in the evidence directory. It selects the private socket
explicitly and removes an inherited session token from that CLI child's
environment, so the call is the person's. It never prints environment secrets.

Use Playwright's `getByRole` and accessible names for UI recipes. The navigation
map's snippets assume `page` is a fresh Playwright page at the printed URL,
1440×1000, with a 20-second default timeout. Capture screenshots, body
`ariaSnapshot()` and a Playwright trace before/after each named action. Always
close the context and browser in `finally`. The board map uses the existing
`tooling/visual/board-proof.mjs` driver instead, with its stable SVG handles and
mouse/touch/pen drivers.

## Evidence

Every launch prints a unique directory under `.cache/verification/tend/`.
The request proof retains:

- `launch.json` and `doctor.json`: PID, identity, URL, socket and build.
- `cli-*.json`: exact CLI action/read commands, outputs and exit codes.
- `01-waiting`, `02-reason`, `03-refused` as PNGs and ARIA snapshots.
- `trace.zip`: the interaction, screenshots and DOM snapshots.
- `browser-requests.json`: actual production RPC requests.
- `request-before.json`, `request-after.json`, `state-after.json`: pending
  and user-stamped refused state, including the actual persisted document.
- `browser-errors.json`, `cleanup.json`, `dependency-cleanup.json`,
  `result.json`; `failure.txt` and failure screenshots when an attempt fails.

Require the real user action and its resulting state, not just a final screen.
For mutations, also require an independent read of the durable effect. Record
the feature and entry points actually covered, and describe skipped ones. A
passing renderer fixture does not establish daemon persistence, provider
behavior, native platform behavior or physical-device input. Doubles belong
only at a declared production port; describe exactly which boundary is doubled.

This is not a dry-run flag: the request proof performs real writes in its own
temporary state, checks the stored bytes and actual RPC, and asserts no external
browser request occurred. It does not contact a provider or external service.
Evidence is ignored local output; copy a cited run to an authorized ticket's
evidence destination if it must travel with a change. Never infer a whole-suite
pass from this one-feature proof.

## Cleanup

`run` cleans up in `finally` on success and failure. `serve` uses the same
cleanup after Ctrl+C/SIGTERM. It closes the exact Vite server, disposes the
acceptance world, removes that world's scratch state/socket, and removes only
the wrapper's captured dependency symlink. It never kills a process by name.
Check `cleanup.json` has both removal fields true and no errors, and
`dependency-cleanup.json` has true when dependencies were borrowed (null when
no link was created). Retain every evidence file.

After cleanup, confirm `result.json`, `trace.zip`, the screenshots and state
copies still exist at the printed path. Both a verification failure and a
cleanup failure make the command fail. If an abrupt harness death leaves its
dependency lock, inspect the owning process/link before recovery; do not delete
a lock or replace a link just to obtain a pass.

Never access `~/.config/tend/`, install over the daily driver, select the default
daemon socket, launch agents against user credentials, or run remote/external
actions as part of this skill. Extra actions must stay within the task's scope.

## Helpers

- `helpers/verify-tend` is executable: `run`, `serve`, `doctor manifest`, and
  `call manifest procedure input-json` are shown above.
- `helpers/verify-tend.ts` is the Bun implementation; invoke the wrapper so
  dependencies are available before Bun resolves imports.
- `helpers/browser.tsx` and `helpers/index.html` are the browser entry. Vite
  serves them automatically; they use the actual renderer/client.
- `fixtures/requester/` and `fixtures/receiver/` are trusted authored station
  source copied only into the acceptance world's temporary stations root.

Keep this map current when user paths change. The upstream companion command
is `/maintain-verification-skill`; it is not installed by this skill's installer.
