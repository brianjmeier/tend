ID: COMP-5
Status: backlog
Landed:
Type: task
Created: 2026-12-22
Project: companion

# Watching the screen costs little

**Why**: While Tend watches, it looks every 1 to 5 seconds. Each look starts a
helper, lists the screen's windows twice and reads the names of every running
app twice, to leave out an excluded app that opens meanwhile (`captured` in
`native/computer/Main.swift`). One pass over the names took 12 to 20 ms for 93
apps on 22 December. A picture is also taken, and dropped, while an excluded
app is in front.

What this costs over time has not been measured.

**What**:

- Measure the CPU over a few minutes of watching, on a signed Mac build.
- If it matters, read each app's name once for each look, and take no picture
  while an excluded app is in front. An excluded app that opens during a look
  still stays out.

**How to verify**:

- The same measurement before and after.
- `native/computer/test.sh` still passes.
