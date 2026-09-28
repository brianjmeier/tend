# Alpha.53 Worker preview QA — 2026-09-28

## Reviewed code and local gates

- Isolated convergence branch: `codex/alpha53-convergence`; installed alpha.52 was not replaced.
- Final Worker candidate five-shard run: 9,585 passed, 0 failed, 139 expected skips, 18 TODOs (`/private/tmp/tend-alpha53-final-test.log`). The later mobile-only QA harness and launcher changes have focused checks and need to be included in the final combined Day/release pass.
- Final Worker candidate packaged gate: 169 passed, 0 failed, 11 loopback-SSH environment skips (`/private/tmp/tend-alpha53-final-gate.log`). Rust: 221 passed, 0 failed, 3 ignored (`/private/tmp/tend-alpha53-rust-test-escalated.log`). Types, dependency/runtime ownership, desktop web build, sidecar build and alpha.53 release version check passed.
- Independent reviews caught and prompted fixes for repeated intake IDs, cross-program catalog scope, resting refusal state, menu focus/default scope and optimistic-label races. Current named model clicks make one atomic `sessions.configure` call; target catalogs carry exact program values and validated public model facts.

## Disposable Desktop preview

- Preview root: `/private/tmp/tend-preview-9dya04`; app identity `dev.tend.qa.726cf776`. Its packaged daemon reported `alpha.53 / ready` on its own socket. The reviewed preview harness created a private `XDG_STATE_HOME` at `/private/tmp/tend-preview-9dya04/state` with mode 0700. The earlier preview was stopped and cleaned before any Worker was started when this isolation gap was found.
- The computer-use API could not initialize (root Node runtime missing; a separate agent's app selection stalled). A targeted macOS window capture yielded a dark frame, so it does not certify native WebKit rendering. Automatic review rejected fullscreen capture because it could include unrelated windows. A headless Chrome tab drove the current renderer through the preview daemon's private socket; page screenshots cover only the QA page.
- Browser checks: New Worker opened as an in-region chat without a modal; the single-device Where and shared-checkout choices were absent. Draft text and exact OpenCode model choice survived backing out and reopening. Sending with no configured repository kept the text and showed the setup reason. Screenshots: `/private/tmp/tend-alpha53-draft-e2e.png`, `/private/tmp/tend-alpha53-worker-draft.png`.
- After saving only the disposable station's local settings and reloading it, one fresh `tend` clone launched one Worker on `opencode-go/gpt-5.6-luna`. The visible turn answered **“Tend QA ready.”** and settled. The private roster held exactly one slot and session with program `opencode`, the exact route and a checkout under the preview's private state. Screenshot: `/private/tmp/tend-alpha53-worker-desk.png`.
- The first run exposed a blank optional naming model being treated as a Pi request without a LiteLLM key. The reviewed blank-setting fix was applied to the disposable station source and reloaded. The same Worker acquired a durable naming receipt, the failure cleared, and no second prompt or Worker was created. Its combined model menu was opened read-only; the final renderer shows OpenCode routes without a context-default star in this Pi-declared station. Screenshot: `/private/tmp/tend-alpha53-worker-model-menu.png`.
- The one QA Worker was archived through its row menu. The private roster marked it archived; active count was zero and its checkout no longer existed. The preview app then quit, and the owned cleanup removed only `dev.tend.qa.726cf776` app data and `/private/tmp/tend-preview-9dya04/state`; staged bundle and screenshots remain as evidence. The localhost QA browser harness was stopped.

## Still required

- Review and run the Day PR's own QA plan once the other session opens it, then repeat integrated Worker/Day smoke. PR #395 remains on hold.
- Review the iOS/Android [phone-and-tablet emulator evidence](./2026-09-28-mobile-emulators.md). The final combined Day/release tree still needs its own fixed-tree gates. Mobile failures must not block the Desktop readiness decision.
- Native-window computer-use QA remains indirect because the API failed and the targeted window capture was dark; preserve that limitation when reporting Desktop readiness.
