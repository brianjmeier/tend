ID: LINK-12
Status: backlog
Landed:
Type: bug
Created: 2026-12-23
Project: machines

# Two Macs can send the same build to one machine at once

**Why**: An upload to a linked machine uses one partial file for each build
(`PEER_ARCHIVE` in `packages/pipe/src/ssh.ts`). When two Macs upload the same
build together, one is placed. The other shows "tend-hand: line 32:
…tend-handing: No such file or directory", which counts as a refusal, so it
does not go on by itself. The machine usually downloads the build itself, so
this needs a machine with no way to do that.

The sweep after a link also deletes every other build's folder at once
(`SWEEP` in `apps/daemon/src/machines/placer.ts`), so it can take the folder
that another Mac is unpacking into. That Mac then has to start over.

**Trigger**: a person links one machine from two Macs and reports that error.

**What**: An upload whose partial file another one took goes on by itself and ends
with the build in place. The sweep leaves a folder that is still being unpacked
alone, as it leaves an upload younger than 30 minutes.

**How to verify**: on a machine with no `curl`, upload one build over two links at the same
time: both end linked, and neither shows a failure.
