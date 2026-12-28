ID: COMP-5
Status: done
Landed: 16f0ee2182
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
- `bun run test computer` still passes.

**Done on 22 December**:

- One look reads the apps around each process once. The list after the
  picture is still fresh, so an app that opened meanwhile is read then, and
  the picture is dropped if it is excluded.
- A glance decides on the front app first, and takes no picture while that
  app is excluded or cannot be placed. A `shot` with an excluded app in front
  is still taken, without that app's windows.
- `bun run test computer` covers both.

Reading the names of 160 running apps, in a fresh process each time, with no
screen captured (middle of 8 runs):

| Names read         | Before | After |
| ------------------ | ------ | ----- |
| First pass         | 18 ms  | 21 ms |
| Second pass        | 9 ms   | 1 ms  |
| Both, for one look | 28 ms  | 22 ms |

The first pass costs a little more because it now also reads the names of the
app around a helper, for
[COMP-3](03-every-window-of-an-excluded-app-stays-out-of-a-look.md).

**Still open, needs the person**: the CPU over minutes of watching. Do it
once on Tend 0.0.24 and once on a signed build with this change, on the same
Mac with the same apps open and no Tendy working:

1. Turn watching on and bring an app that is not excluded to the front. Check
   that the eye shows under Tendy.
2. Run this, and keep using that app for the three minutes it takes:

   ```bash
   sudo powermetrics --samplers tasks --show-process-coalition -i 180000 -n 1 | grep -E "CPU ms/s|tend|replayd|WindowServer"
   ```

3. Note the CPU ms/s of the group that holds `tend-daemon`, of `replayd` and
   of `WindowServer`. The helper ends after each look, so read the group's
   line and not the helper's own.
4. Do the same with an excluded app in front, and with watching off.

The command was not tried, because it needs an administrator's password.
With an excluded app in front, `replayd` should fall to about what it is with
watching off. If watching costs little next to watching off, close this.
