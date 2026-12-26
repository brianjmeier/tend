ID: QA-14
Status: backlog
Landed:
Type: task
Created: 2026-12-25
Project: self-testing

# The test of a development Tend killed hard is fast by design

**Why**: The test that a development Tend killed hard leaves neither its
daemon nor its page's server (`tests/journeys/cut-off.test.ts`) starts a
whole Tend, kills it, and looks every 50 ms for three seconds whether its
processes are gone. On a busy machine it runs past its five seconds, about
one run in two.

**What**:

- How a child notices that its parent is gone, and what it does then, is
  tested through that function, with the injected processes and clock.
- One real kill stays, on two small stand-in processes instead of a whole
  Tend, and waits for their exit rather than looking again and again.
- No limit is raised.

**How to verify**:

- The test takes under a second alone and passes twenty times in a row at a
  machine load of 50.
- With the daemon's or the page server's own watch on its parent taken out,
  it fails.
