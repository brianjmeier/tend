# LD-07a dependency decision

Added **wrangler 4.131.1**, exactly pinned in root `devDependencies`, for the
existing `bunx --no-install wrangler dev` Worker/Durable Object acceptance
harness. It is development/test tooling, not a Tend application dependency.
Brian directly authorized installation in this task on 2026-09-14. Installation
succeeded through normal approval tooling after earlier rejected attempts.

## Alternatives and choice

| Option | Benefit | Cost / decision |
| --- | --- | --- |
| Existing dependencies only | No added footprint | Cannot execute the existing Worker harness; inadequate proof. |
| Wrangler | Uses current wrangler.toml, real local workerd and existing harness | Adds CLI/emulation/native dependencies. Selected. |
| Direct Miniflare | Programmatic requests, storage and Durable Object emulation | Requires changing the harness; no benefit for this removal. |
| Direct workerd | Direct access to underlying runtime | More low-level configuration and test integration. |
| Remote Worker environment | Hosted behavior proof | Requires external deployment/state and does not replace isolated local QA. |

Research preceded installation: [Cloudflare local development](https://developers.cloudflare.com/workers/local-development/),
[Wrangler installation](https://developers.cloudflare.com/workers/wrangler/install-and-update/),
[Miniflare API](https://developers.cloudflare.com/workers/testing/miniflare/get-started/),
plus npm registry metadata queried for the exact selected version.

## Impact and constraints

- Manifest: root package.json adds one exact dev dependency. Lockfile: bun.lock
  adds 87 entries including optional platform variants; no existing locked
  package entry changes. Complete exact package/version inventory is
  [dependencies.json](dependencies.json). Bun reports 33 locally installed packages.
- Wrangler license: MIT OR Apache-2.0. Node >=22 required; local Node v24.21.0.
  Miniflare is MIT; workerd is Apache-2.0.
- Principal dependencies: Miniflare 5.20260911.0-alpha, workerd 1.20260911.1,
  esbuild 0.28.1, unenv 2.0.0-rc.24. The upstream Wrangler release selects an
  alpha Miniflare and prerelease unenv; exact lock/pin limits unreviewed drift.
  This does not establish that future tool upgrades are compatible.
- Native runtime variants in the lock include Darwin x64/ARM64, Linux x64/ARM64,
  and Windows x64. Only the local Darwin ARM64 executable has been probed here.
- Registry unpacked Wrangler size: 15,270,864 bytes. Local directory allocation
  from du: Wrangler 15M, Miniflare 27M, workerd 155M. These are not total unique
  dependency size or download measurements; optional foreign binaries are not
  implied installed. No application bundle size change is expected from a
  dev-tool addition; release build proof is separate.
- Normal supported WRANGLER_LOG_PATH points QA logs into /tmp rather than a
  sandbox-prohibited user preferences directory; WRANGLER_SEND_METRICS=false
  disables tooling telemetry for local tests. Existing temporary persistence
  setup remains the harness owner. No Cloudflare login/deploy performed.

## Verification

`bun add --dev --exact wrangler@4.131.1` succeeded. `bunx --no-install wrangler
--version` exited 0 and printed 4.131.1; workerd printed 2026-09-11. The initial
Wrangler probe reported refused default log writes, hence explicit temporary
log configuration for QA. Behavioral Worker test results remain in the slice
evidence; version probes alone are not Worker acceptance.
