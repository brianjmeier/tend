# TENDY-08 isolated bridge and mobile frontier — 2026-10-06

The generic bridge is implemented and its full browser fixture passes. **TENDY-08 remains open:** the actual Day Goals dialog is too small or clipped on phone/tablet at the existing canvas placement. Brian's interaction preference is pending; no expanded host has been implemented.

The bridge executes named `boardViews` entries inside the existing opaque `allow-scripts` iframe. Desktop and isolated loaders share checked own-entry/component validation. Source updates reuse the frame and draft; replacement retires the action/navigation channel and fences old imports/results. Source-scoped dispatch uses the existing SDK action identifier grammar, including `openTodayBoard` and `reviseGoal`.

An isolated authored Desk can request one explicitly addressed board surface through the same channel. The parent renders the production board while retaining the desk iframe. Plain authored navigation/search/menu projections come from a hidden isolated presenter, validated by the existing presentation validator. Callback-bearing projections are refused with a diagnostic. Authored Conversation composition, multiple simultaneous board slots and board-slot callback props are not supported. The ordinary session renderer supplies history/composer fallback without importing authored conversation parts into the privileged parent.

Focused controls report a bounded focus boolean through the channel; the canvas drawing strip yields while editing and returns with canvas focus. Native modal Escape remains the authored dialog's cancel action; Escape outside a modal returns to the board. The iframe uses a real viewport-height root for inner scrolling, its existing screen marks and the parent's appearance.

## Evidence

All runs used the private root-owned daemon in `run-dckq3iJo`, existing Bun 1.4.2 and Chromium. The installed app, daily configuration, native shells and external providers were not driven.

- [Generic pass](evidence/2026-10-06/generic-pass/result.json): actual TendApp → isolated presenter/region → isolated Desk → BoardCanvas → compiled named component. Fresh source values preserve draft/node/focus/geometry; refusal and durable save use the real action route and independent source/document reads. Actual inner scrolling moves from 0 to 180 without moving the board. Existing 100% zoom, focus clearance/return, missing-entry recovery and native browser touch resize preserve layout/selection and the draft. Frame selection uses mouse; this does **not** establish complete touch selection. The pass precedes the one-line native modal Escape fix, whose actual Day receipt is separate.
- [Actual Day frontier](evidence/2026-10-06/actual-day-blocked/result.json): the real compiled Day region opens the existing customized Today board through its camelCase action and isolated Desk. The designated Goal dialog retains its draft/node across phone, reduced viewport and tablet sizes. Desktop placement, annotation, selection and durable Goal state stay identical. No Goal save was claimed because the controls miss the bounds.
- [Native modal Escape repair](evidence/2026-10-06/native-escape-fix.json): red actual Day capture and clean post-fix capture are retained separately.
- [Failed touch selection](evidence/2026-10-06/generic-failed-touch-selection/receipt.json): the screenshot/ARIA snapshot survives; the failed trace/result were overwritten by repeated runs. The reconstructed receipt states this limitation. The later mixed-input resize pass does not close this failed scenario.

The actual phone fit is about 37%; a logical 24px Edit Goal control renders at **8.88px**. At 100%, the Goal input is **13.5px/40px** and Save is **32px**, outside the 393px phone canvas; the 560px modal is clipped. The 704px iframe classifies its own logical viewport as tablet. The tablet capture still has a 13.5px input and 32px Save. Measurement projects inner DOM rectangles through the actual iframe/canvas transform; Playwright frame locator boxes alone omit that transform.

Keyboard occlusion uses a reduced browser viewport, and enlargement uses frame CSS zoom 125%. These are browser proxies, not OS keyboard, accessibility setting, emulator, packaged-shell, physical-device or enrollment/transport evidence. No latency/performance budget has been established.

## Costs and remaining work

There is one hidden presenter iframe per active station with a view href, one isolated region while shown, one retained authored Desk iframe while its board is shown, and one iframe per mounted named board element. The actual Day capture has **five** frames, including the separate generic fixture station's presenter. All still read the one daemon-owned source; no producer is created on element mount. Resource/performance budgets remain unmeasured.

The current question is whether phone boards keep overview scale and expose an explicit **Open view** surface, or open live views at full size by default. Either implementation must retain the same iframe/draft and user-owned placement. Complete touch frame selection, full-size modal/input bounds, OS keyboard/text settings, native/device behavior and compatible code-replacement draft handling remain unverified. Geometry/source persistence is independent of ephemeral drafts; no renderer restart draft persistence is claimed.

## Reproduce

Use an already running, doctored `verify-tend serve` manifest and its owned dependency setup. Do not select the default socket or run a second borrowed dependency wrapper.

```sh
/opt/homebrew/bin/bun backlog/tendy-companion/implementation/mobile/verify-isolated-board.ts /absolute/path/to/launch.json
/opt/homebrew/bin/bun backlog/tendy-companion/implementation/mobile/verify-day-mobile.ts /absolute/path/to/launch.json /absolute/path/to/day-proof/fixture.json
```

The generic recipe owns only `isolated-proof` and restores that fixture's declared starting geometry before comparing source updates. The actual Day recipe preserves the existing desktop board and can save only the designated completed-desktop-proof Goal when its measured controls are usable. Both close their browser context and preview server in `finally`; the root owns daemon/world cleanup.

Verification: 154 scoped tests / 751 assertions; UI typecheck, dependency/runtime boundary checks and mobile build (`--configLoader runner`, avoiding the borrowed dependency cache) are recorded with this evidence. The earlier isolated clock browser gate passed before the final source edits; the actual generic/Day runs establish the later frame behavior. No whole-suite or native claim.
