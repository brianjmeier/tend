# UPK-448 — A stopped loop pass no longer strands Worker launches: cached services take the caller's handle per call

ID: UPK-448
Status: done
Type: bug
Created: 2026-11-12
Project: upkeep

## Why

R-621 (report 296). On the devbox after the 21:48 restart, the first Workers loop pass ran past 10 minutes and was stopped. From then on every `actions.workers.delegate` that needed an isolated checkout answered "accepted", then mailed a launch failure: "The workers loop pass was stopped; its Tend handle refuses every further call." Workers e4844033, 9903cc2c, 69b55aa8 and 73f85400 never started, and only a station reload cleared it.

`createWorkspaces` in `lib/profile-workers.ts` cached one `ManagedWorkspaces` per namespace, built with `runner: runnerFor(tend)` and `host: tend` from whichever caller asked first. After a restart that is usually the loop pass, whose handle is pass-bound. Once the pass was stopped, that handle refused every call, and the cached service kept it for every later prepare and warm.

## What

- `lib/managed-workspaces.ts`: `createWorkspaceNamespace` owns a namespace's state (its spares and their queue) and returns a binder that takes the caller's runner and host per call. `createManagedWorkspaces` binds both at once for callers that hold one handle. `lib/profile-workers.ts` caches only the namespace and binds each pass's or action's own handle.
- `lib/workspace-spares.ts`: each background warm or fetch runs on the host of the caller that asked for it. A warm refused because its pass was stopped is kept, and the next caller that binds the namespace warms it again.
- `lib/worker-launch.ts`: a launch that fails with a stopped pass records no failure the first time. The next Workers pass launches it under its own handle, and only a second stop becomes the launch failure that is mailed. `lib/errors.ts` gains `isStoppedPass`.
- The same pattern elsewhere:
  - `stations/pantry/station.ts` built its Supabase and storage drivers and its `memory` once from the first caller's handle. They now resolve the running pass's or action's handle per call, through the activation scope that already carried its stop signal.
  - `stations/workers/ogidoc/controller.ts` kept a follower's entry after the pass that started it was stopped, so later ticks never followed that session again. A follower now drops its entry when its run ends.
- Checked and left alone: `lib/github-service.ts` coalesces identical reads only while one is in flight, like the other in-flight dedupe maps. Handle-keyed `WeakMap` caches (`pr-station/io.ts`, `backlog/io.ts`) were already correct.

Tests:
- `lib/profile-workers.test.ts`: a pass-bound handle builds the clones first and is stopped, and a later action still prepares its checkout. A spare warm refused by the stopped pass stands up under the next live caller.
- `lib/worker-launch.test.ts`: a launch stopped once is launched by the next pass with no failure recorded. A second stop is recorded.
- `stations/pantry/station.test.ts`: each pass runs its commands through its own handle.
- `stations/workers/ogidoc/ogidoc.test.ts`: a follower stopped with its pass is followed again by a later live tick.
- `lib/handle-caches.test.ts`: no non-`WeakMap` cache in `lib/` or `stations/` keeps a service built from a `tend` argument.

## Comments

- Size: reload. Landed in the commit carrying this ticket.
