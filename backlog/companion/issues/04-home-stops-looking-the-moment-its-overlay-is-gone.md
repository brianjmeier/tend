ID: COMP-4
Status: done
Landed: 4c3d2b8cbf
Type: bug
Created: 2026-12-22
Project: companion

# Home stops looking the moment its overlay is gone

**Why**: The overlay's page says it is there with a call the daemon holds
open. When the page goes away during that call, looking and listening end at
once. When it dies in the short time between two calls, the daemon counts it
as shown for up to 60 more seconds (`PAGE_GONE_MS` in
`apps/daemon/src/overlay/page.ts`), so Home can still take a picture, and
nothing runs what a page that leaves should run (`left`). The microphone has
its own 60 second limit.

Found by reading. It has not been seen.

**What**:

- A page that does not call again within a few seconds counts as gone, and
  what a page that leaves runs is run then.
- A page that only reconnects does not lose its microphone.

**How to verify**:

- On a controlled clock: a page whose call ended and that never calls again.
  Home's look is refused and the microphone closes within that time.
- A page that calls again in time changes nothing.

**Done**:

- A page that does not call again within 8 s of its last answer counts as
  gone. Home's look is refused from then on, and `left` runs once, which
  closes the microphone if nobody is reading what it hears.
- The 8 s are the 5 s the page waits before it tries again after an error
  (`HERE_AGAIN_MS`), plus 3 s for that call to arrive. The daemon's number is
  built from the page's, so the two cannot drift apart.
- A page cut off during a call still ends everything at once.
- The microphone keeps its own 60 second limit, for a page that is there but
  stopped reading.

**Not checked**: a running Tend, with a real page that dies between two calls
or a real microphone. The tests use a controlled clock and a stand-in helper.
