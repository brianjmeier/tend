# Alpha.53 daily-driver install — 2026-09-28

## Source and gate

- Installed exact `main` commit `75485fa62` after the reviewed and merged PR #440. Day PR #439 and the newer four-provider model-catalog branch were excluded from this build.
- PR #440's remote conversation decoder accepts the strictly validated optional `interruptedTurn` already emitted by the state document and accepted by the renderer. Its 125 focused tests passed outside the sandbox; the sandbox-only Unix-listener denial was reproduced and resolved by that rerun.
- Exact merged source: type checks, dependency boundaries, and runtime ownership checks passed. The packaged/local gate passed 169, failed 0, skipped 11. The full-tree suite on the preceding `bde337a95` passed 9,624, failed 0, skipped 139, with 18 TODOs; PR #440's two changed files were covered by its focused suite, not another full-tree run.
- `bun run tauri:build` succeeded. The alpha.53 bundle passed `codesign --verify --deep --strict`; its packaged daemon started and drained from the signed bundle in a private environment (`/private/tmp/tend-packaged-daemon-LHSiqO`). The locally built app is ad hoc signed; no updater archive or notarization is claimed.

## Cutover and observed operation

- The alpha.52 app was quit and its LaunchAgent booted out. With the daemon stopped, the installed app, `~/.config/tend/`, app support state, and LaunchAgent plist were copied privately under `.cache/install-backups/20260928-alpha53-pr440/` with restrictive permissions. The original alpha.52 app bundle remains there for rollback.
- The staged, signature-checked alpha.53 bundle replaced `/Applications/Tend.app`; the existing LaunchAgent was bootstrapped. The installed Mac daemon reported HTTP 200, `buildId: 0.0.1-alpha.53`, `status: ready` from its Unix socket. The native app opened and the Workers view rendered 19 dev-brian Workers and existing conversations. The repeated remote board-stream protocol refusals recorded by alpha.52 ended at shutdown; none were observed after alpha.53 started.
- The dev-brian user service restarted automatically. A read-only check of its own Unix-socket health reported `buildId: 0.0.1-alpha.53`, `status: ready` and artifact generation `ed903aa4d0a47076c5bf35b8c589894f8d8538d84d8dbe2c9d43184af1d850c7`.

No disposable Worker was started during this live cutover. The installed alpha.53 build is the stable work version; later Day/model changes should stay isolated until their gates pass and Brian is done working before another installation.
