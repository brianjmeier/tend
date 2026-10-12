# Mobile remote access reset: unit 2 and 3 plans

These plans follow the unit contract format from `.claude/workflows/mobile-remote-access-reset.js`: scope, states/owners/refusals, files, acceptance proofs, main drift, test-first build steps, and blocked decisions. The shared floor is the one in `.scratch/mobile-remote-access-reset/plan.md`: no plaintext content path, user isolation, private keys stay with owners, trust from QR/HOME catalog only, peer-served code never runs where a key lives, desktop stays UDS+SSH, and one implementation.

Base for future unit branches: `origin/main` at `aaa3e665bc1f56b79298877a3dde106c01c3135d` when this plan was written.

## Unit 2 — `admission`

Branch: `claude/mra-admission`  
Worktree: `.claude/worktrees/mra-admission`  
Plan scope: S4, every sealed door: HOME, machine routes, and carried doors.

### States, owners, and refusals

| Concern | Owner | Contract |
| --- | --- | --- |
| In-flight requests | Sealed door connection owner | Each connection reserves a bounded request slot before work starts. Over-capacity requests receive a normal `busy` refusal; they do not allocate unbounded work and do not close the seal. |
| Receive custody | Sealed decoder | Pre-seal frames have the smallest queue; post-seal frames still remain bounded. Queue exhaustion refuses or drops at the connection boundary before daemon work is admitted. |
| Message size | Shared phone-gateway wire framing | A configured maximum chunk size is enforced on every sealed door. Head/chunk/end boundaries stay exact. |
| Existing transfer limits | Existing large-transfer owner | Main's exact-byte soft ceiling and stall cutoff remain; the candidate's hard close on overshoot is not restored. |
| Desktop SSH | Existing desktop transport | Out of scope. Desktop continues over private UDS+SSH and does not receive relay-door admission machinery. |

### Files to rewrite or extend

| File | Role |
| --- | --- |
| `apps/daemon/src/phone/sealed-door.ts` | Own request slots, receive queue bounds, and busy refusal at the sealed door seam. |
| `apps/daemon/src/phone/sealed-line.test.ts` | Existing seal/framing proof; extend for chunk and queue boundaries. |
| `apps/daemon/src/phone/phone-gateway.test.ts` | End-to-end HOME/machine sealed-door admission behavior. |
| `packages/protocol/src/phone-gateway-wire.ts` and `.test.ts` | Wire limits and frame-shape contract pins, if the limit belongs in shared vocabulary. |
| `apps/mobile/test/reconnect.test.js` | Keep reconnect behavior unchanged when a request is refused busy. |

### Acceptance proof

| Row | Required proof |
| --- | --- |
| Admission | With injected small limits over real sealed encoding: over-cap answers `busy`; receive queues are bounded before and after seal setup; max chunk holds; head/chunk/end boundaries are exact; two competing sends work; a terminal stream works under load; one request failure does not poison the connection; the existing large-transfer regression remains unchanged. |

### Main drift since `08f861b2e`

| Commit | Impact |
| --- | --- |
| `f185ba8fe` — attachments have no size cap; uploads travel in 8 MiB pieces | Admission must not reintroduce a global attachment cap. Chunk tests need to distinguish protocol chunk size from attachment size. |
| Unit 1 branch commits | The old plaintext path and legacy relay are gone; all admission tests should use route-relay sealed fixtures only. |

### Ordered test-first build steps

1. Add a sealed-door fixture with tiny request, queue, and chunk limits; prove today's unbounded/over-admitted behavior with failing tests.
2. Introduce the in-flight slot owner at the sealed door seam; return `busy` without closing the connection; prove two competing sends and one isolated failure.
3. Bound pre-seal and post-seal receive queues through the decoder, not in individual handlers; prove queue exhaustion cannot enqueue daemon work.
4. Enforce maximum chunk size in the shared framing owner; prove exact head/chunk/end accounting and preserve the large-transfer soft ceiling/stall behavior.
5. Run `bun test` for the touched phone/protocol/mobile suites, then `bun run check-types` and `bun run check-deps`.

Blocked decisions: none known beyond Brian approving this unit contract before build.

## Unit 3 — `owner-truth`

Branch: `claude/mra-owner-truth`  
Worktree: `.claude/worktrees/mra-owner-truth`  
Plan scope: S1, S5, and the install-handover `updating` fix.

### States, owners, and refusals

| Concern | Owner | Contract |
| --- | --- | --- |
| Peer-served view code | Region view / isolated frame owner | Any view bundle not served by the reader's own machine runs in the existing sandboxed iframe. It has no native API, no key vault, no `sync_destinations`, and no parent storage access. |
| Cross-machine view actions | `isolated-view-bridge` parent | The frame may name an optional `stationId`; the parent validates and dispatches through the installation client. The frame never receives authority beyond bounded actions. |
| Device revocation | Device-grant owner on every machine | Any owner may revoke locally, including while HOME is off. Revocation is monotonic and immediate on that owner. Granting remains HOME-only. |
| Grant sync | HOME grant sync owner | HOME revocation reaches every peer through the existing durable acknowledgment path. Unreachable peers remain pending until they acknowledge. |
| Updating truth | HOME catalog / routing owner | The phone reads `updating` from HOME's catalog. Presses on updating peer rows stay frozen/read-only and receive the same refusal as desktop. A peer does not invent its own updating status for the phone. |

### Files to rewrite or extend

| File | Role |
| --- | --- |
| `packages/renderer/src/stations/isolated-view-bridge.ts` and `.test.ts` | Add optional `stationId` to bounded view actions and prove parent-side dispatch. |
| `packages/renderer/src/stations/RegionView.tsx` and `.test.tsx` | Choose direct import only for same-machine views; peer/native-machine selection uses the isolated frame. |
| `apps/mobile/web/src/isolated-view.tsx` and related tests | Keep phone behavior aligned with the shared frame contract. |
| `apps/daemon/src/machines/machine-device-grants.ts` and `.test.ts` | Local revoke semantics and monotonic grant revision behavior. |
| `apps/daemon/src/machines/home-machine-grant-sync.ts` and `.test.ts` | HOME grant/revoke propagation and durable acknowledgment. |
| `apps/daemon/src/machines/remote-stations-phone-controller.test.ts` | Phone-visible updating catalog behavior. |
| `packages/renderer/src/shell/StationPage.test.tsx` / `Sidebar` tests as needed | Updating peer rows frozen/read-only with desktop-equivalent refusal. |

### Acceptance proofs

| Row | Required proof |
| --- | --- |
| View sandbox | Peer views on desktop and every view on phone run in the frame with no native API, key, or `sync_destinations` access. Cross-machine `dispatchStation` works through the bridge. HTML pages stay in the page bridge. |
| Revoke anywhere | A device revoked at a peer with HOME off is refused there at once. A HOME revocation reaches every peer. Only HOME can grant. |
| Updating | A phone shows an updating peer's rows frozen using HOME's catalog and receives the same refusal as desktop. |

### Main drift since `08f861b2e`

| Commit | Impact |
| --- | --- |
| `094f0d1a6` — a machine that is updating keeps its rows frozen/read-only | Unit 3 should reuse this row model; do not invent a phone-only updating state. |
| `b215b9a8b` — pressing an updating machine routes to daemon refusal | Phone refusal must match this desktop behavior. |
| `bfd938179` — station views carry `lastPromptAt` | Frame projections must preserve current view props while moving peer bundles into the frame. |
| Unit 1 branch commits | Machine routes are independent and HOME remains pairing/catalog authority; revocation/update tests should not use legacy relay or D037 bootstrap paths. |

### Ordered test-first build steps

1. Characterize current desktop peer-view import behavior and write a failing RegionView/bridge test proving peer code must run in the isolated frame.
2. Add optional `stationId` to the frame action contract; dispatch through the parent installation client; prove same-machine direct views remain direct and peer views cannot reach native/key APIs.
3. Add local-revoke tests with HOME off; implement monotonic peer revocation at the device-grant owner; prove grant creation still requires HOME.
4. Extend HOME sync tests so a HOME revocation reaches peers and unreachable peers remain pending until acknowledgment.
5. Add phone updating tests from HOME's catalog; align phone row/refusal copy with existing desktop updating refusal.
6. Run `bun test` for renderer station tests, mobile isolated-view tests, machine grant/sync tests, and phone controller tests, then `bun run check-types` and `bun run check-deps`.

Blocked decisions: none known beyond Brian approving this unit contract before build.
