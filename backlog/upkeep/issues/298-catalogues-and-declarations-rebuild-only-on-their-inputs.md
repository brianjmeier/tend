# UPK-298 — Tool catalogues and capability declarations are rebuilt only when an input they read changes

ID: UPK-298
Status: done
Type: bug
Created: 2026-10-30
Project: upkeep

## Why

R-415 (report 247). The devbox main thread spent most of its busy minutes on `tools from station "safety" ×53 (49 feed reads, 50 catalogue builds, 50 capability declarations)`. A session's tool-list feed re-reads its list whenever `agentToolInputs` changes. That key (`apps/daemon/src/sessions/agent-tool-inputs.ts`) held every station's `frame.kind` and `view.fingerprint` plus the session's subtitle (`toolSurfaceOf`, `session-host.ts`), so churn in any station meant a feed read and a catalogue build for every session, and each build ran the station's `forSession` declaration again.

## What

- The catalogue key holds what the catalogue reads: the holding station, the session's id, display name, liveness and refs, its grant generation and the station's capability generation, each station's activation (`actionToolsRevision`) and each station's declared `actions`/`actionsFingerprint`. Other stations' view fingerprints and frame kinds and the session's subtitle are gone. Remote discovery keeps its own wider sources.
- `forSession` and `mail` run through `rememberedDeclarations` (`apps/daemon/src/stations/remembered-declarations.ts`). An answer given at once (not a promise) is kept per station activation and session. The fields it touched on the session summary and on the props are recorded, and it runs again exactly when one of them changes. A declaration that awaits may read files or a roster Tend cannot see (Workers, PRs, Upkeep), so it runs every time, as before, and its grants cannot go stale. The SDK doc on `sessionCapabilities` says so.
- `capability declarations` now counts station code that actually ran, not daemon rounds; the per-minute counts stay in the busy-warning line.

Measured: before, on the devbox journal 2026-10-30 ~10:10Z, the tools call ran ×53 with 49 feed reads, 50 catalogue builds and 50 capability declarations. After, in the Safety-shaped test (5 judge calls and listings while another station's view and frame churn), there are 0 catalogue builds and 0 declarations beyond the warm-up. The devbox numbers after the fix need the install.

Tests: `procedures.test.ts` (one build at the same inputs; unrelated view/frame churn and subtitle do not rebuild; refs and actions do), `station-hosting.test.ts` ("a capability declaration is asked again only when what it read changes": session-only, live-sessions, awaiting, Safety reviewer). The `session-host.test.ts` pinning tests ("session mail policy is reevaluated…", "snapshot churn reevaluates both capability callbacks…") still pass.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
- Follow-up from the push security review: a declaration that enumerates the session's or props' keys records the key list, so a field that appears later re-runs it; one that reads a value plain data cannot compare (the props' `signal`, a non-plain object, a non-finite number) is not remembered. Kept as accepted: a declaration that answers at once but reads module state outside its arguments would be cached. The SDK doc forbids it and none of Brian's stations do it. Tests: `remembered-declarations.test.ts`.
