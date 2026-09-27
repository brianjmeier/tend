# AL-01 stock station source audit

Reviewed against main `7b5597515` on 2026-09-27. This is a source and packaging
map, not proof of a fresh-profile install. No private home configuration was
read or changed.

## Current bundle and first-install path

| Concern | Owner | Current behavior |
| --- | --- | --- |
| Source selection and staging | `tooling/build/context-source-bundle.ts` | `NATIVE_STATIONS` contains only `workers`; its entire tree is copied from `examples/contexts/brian/contexts/workers`. Packaged settings are rewritten to `{ machine: "local", repositories: [] }`. |
| Bundle build | `tooling/build/build-sidecar.ts` | Calls `writeContextSourceBundle`; this writes the resource tree consumed by the native shell. |
| App resource mapping | `native/tend-shell/tauri.conf.json` | Bundles `binaries/tend-context-sources/` as `tend-context-sources`. |
| Initial examples delivery | `native/tend-shell/src/desktop/initial-sources.rs` and `tooling/build/context-source-bundle.ts` manifest | Copies Builder into the contexts root and Shells/PR Babysitters into examples. This path is distinct from native station discovery. It does not install the native station directories into the user's contexts root. |
| Managed station discovery | `apps/daemon/src/contexts/context-discovery.ts`, supplied `nativeStationsRoot` from `apps/daemon/src/bootstrap/daemon-sidecar.ts` | Reads managed station source directly from the bundled `native/` directory. The stock station set therefore has to be present there; initial example-copy metadata cannot make a missing managed station appear. |
| Customize | `apps/daemon/src/contexts/context-hosting.ts` | Copies a managed station into the authored stations root. This is a later ownership transition, not first-run delivery. |

The generated `native/tend-shell/binaries/tend-context-sources/` tree is an
ignored build output. Edit the source inventory and source owners, then rebuild;
do not hand-edit generated files.

## Station source ownership and dependencies

| Stock name | Candidate source today | Personal or external coupling found | Safe packaging conclusion |
| --- | --- | --- | --- |
| Workers | `examples/contexts/brian/contexts/workers/` | The settings file currently gives an empty repository list and local machine, but the implementation is a large Brian-owned workflow. `lib/workflow-profile.ts` includes optional gcloud and tunnel providers, remote machine and shell wrapping, GitHub identity, model naming/catalog behavior, and repository policy. `context.ts` supports a scratch/folder workspace path, but the accepted first-worker experience still needs a fresh-profile prompt and restart proof. | Existing bytes happen to have empty repository settings; that does not make the source a reviewed portable stock implementation. Keep existing packaging behavior for this slice; do not extend it to PRs/Tunnels by copying sibling trees. |
| Pull Requests | `examples/contexts/brian/contexts/prs/` | `tend.context.ts` imports `EXAMPLE_WORKFLOW_SETTINGS`; `context.ts` constructs a configured owner/repository and uses the GitHub CLI/API, PR worker delegation, durable report/mail state and Git checkouts. Tests and copy are Brian's composition. No shipped empty configuration or no-account view has been identified. | Needs a separately owned stock source/configuration decision, including the no-account first frame and what actions are available before GitHub is configured. |
| Tunnels | `examples/contexts/brian/contexts/tunnels/` | The entry defaults host to `dev-example`, reads `WORK_USER` and `~/.ssh/config`, defaults the script to `~/.local/bin/tunnel`, and assumes the Brian setup script plus GCP IAP. The README explicitly documents the Mac/devbox route. Its managed loop attempts reconciliation without user configuration. | Must be redesigned around empty optional configuration and an inert/healthy empty first frame; current source must not be copied into stock `native/`. |

Shared workflow declarations are in
`examples/contexts/brian/contexts/workers/lib/workflow-profile.ts` and
`examples/contexts/brian/contexts/prs/example-settings.ts`. They are Brian's
composition, not a public stock-settings contract. `workers` also imports many
local helpers; `prs` imports `tend/kit` and a large station-local graph; and
`tunnels` imports its mailbox, SSH, command-runner, request, and controller
helpers. A source copy would need a complete import-closure audit, not just a
new `NATIVE_STATIONS` string.

## Required next slice

The safe implementation boundary is a separately owned `examples/contexts/stock/`
source set (or equivalent explicitly public source tree), with empty settings
and no references to `brian/`, example account names, private host aliases,
home-directory setup scripts, or credentials. The packaging test should build
the source bundle, materialize the fresh-profile result in a temporary root,
host all three managed station entries, and assert their first-frame draws and
empty settings. It should also prove first Worker start/restart in a scratch
workspace without GitHub setup. The present source contracts do not establish
those behaviors, so making that test pass requires new station authoring and
the Worker intake/restart behavior in AL-01; a test asserting only the current
manifest would certify the known gap.

This audit makes no source migration or bundle membership change. Those would
silently promote Brian's private station implementations to public managed
defaults and are not a safe packaging-only change.
