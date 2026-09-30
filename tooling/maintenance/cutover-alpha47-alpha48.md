# One-shot alpha.47 → alpha.48 devbox cutover

This command applies only to the installed `dev-brian` persistent daemon at
`0.0.1-alpha.47` with artifact generation
`d6581f89cb1d849d33e2292a533b313568601e446291861256819744126fe773`.
It derives the target generation from the **final** alpha.48 Linux artifact
descriptor and bytes. It has no general force mode. Active Pi turns are
interrupted at the stop; their prompts and external actions are not replayed.

## Before either command

Build the final alpha.48 sidecar and package after the release source stops
changing. The script checks the TypeScript, Cargo and Tauri version pins,
descriptor, archive, expanded Linux x64 runtime and daemon bundle. A
provisional artifact cannot be used. Close Tend on the Mac, stop its local
daemon, and move the installed app bundle aside so it cannot relaunch during
maintenance. The existing Mac maintenance boundary enforces these conditions.
Stop new prompts from the phone and authored producers. Alpha.47 cannot
atomically fence them.

Use the real machine id from the installed configuration. A read-only
`ssh -G -- dev-brian` on 2026-09-25 resolved user `brian_theoai_ai` and
hostname `dev-brian`, yielding `brian_theoai_ai@dev-brian`. The exact unit
proof refuses a different installed identity. Both commands also refuse any
other running build, artifact generation, process identity or state authority.

```sh
bun tooling/maintenance/cutover-alpha47-alpha48.ts stage \
  --host dev-brian --machine-id brian_theoai_ai@dev-brian \
  --artifacts native/tend-shell/binaries --interrupt-active-turns

bun tooling/maintenance/cutover-alpha47-alpha48.ts cutover \
  --host dev-brian --machine-id brian_theoai_ai@dev-brian \
  --artifacts native/tend-shell/binaries --interrupt-active-turns
```

Run `stage` while the alpha.47 service is still running. It uploads only inert
`active.incoming-*` files under the persistent provision gate, hashes them
again remotely, and rechecks the exact standing alpha.47 service. If staging
fails, inspect the partial incoming directory before retrying; the command
does not delete an uncertain stage.

Run `cutover` once. It rechecks alpha.47, holds the gate continuously, stops
the exact systemd-user unit, proves `inactive/dead` and `MainPID=0` and no
responding daemon socket, copies the entire persistent root to a private
mode-preserving sibling, compares the copy, and syncs it. Only then does it
rename the exact active pair to `active.previous-*`, promote the staged pair,
and attempt to start the same unit. It retains both the backup and previous
generation. The command streams phase progress and has a 30-minute SSH bound
for the private copy. The post-start proof checks exact service/process/manifest/health
build and artifact generation, then compares the old and new station and
session identities and requires schema 8. Inspect the sessions in the Mac app
and phone after installing the alpha.48 Mac build.

If a failure occurs before the candidate start attempt, the remote script
restores and starts only the exact alpha.47 active pair while the state bytes
still match the stopped backup. A failed or ambiguous candidate start never
starts alpha.47 automatically: alpha.48 may already have written schema 8.
Preserve the private backup, `active.previous-*` and current state. Determine
the actual service, state schema and writer before any manual recovery; never
copy the backup over a live writer.

## Gates and limits

The disposable Linux filesystem/fake systemd fixture runs with:

```sh
docker run --rm --network none --platform linux/amd64 \
  -v "$PWD":/src:ro \
  -v /private/tmp/tend-install-alpha48/node_modules:/src/node_modules:ro \
  -w /src oven/bun:1.4.2 \
  bun test tooling/maintenance/cutover-alpha47-alpha48.test.ts
```

This fixture covers exact identity refusal, backup and promotion failure,
success, and a failed candidate start after a schema-8 write. It does not
exercise a real systemd-user manager, two compiled daemon bundles, a live SSH
disconnect, or the actual devbox state. Those and the final artifact build,
Mac replacement and cross-daemon health proof remain release gates. The
command has intentionally not been run on `dev-brian`.

GNU `sync -f` uses `syncfs(2)` on the containing filesystem; Linux waits for
the pending file and metadata writes to finish. Thus the backup directory
sync covers its copied descendants ([GNU Coreutils](https://www.gnu.org/s/coreutils/manual/html_node/sync-invocation.html),
[Linux sync(2)](https://man7.org/linux/man-pages/man2/sync.2.html)).
