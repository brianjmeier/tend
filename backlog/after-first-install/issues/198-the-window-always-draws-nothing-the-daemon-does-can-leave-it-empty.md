ID: AFTER-198
Status: done
Type: bug
Created: 2026-12-02
Project: upkeep
Spec: [After the first install](../spec.md)

# The window always draws: nothing the daemon does can leave it empty

**Why**

On 2 Dec the owner opened the installed app (0.1.28) after a night of
the machine sleeping and got a window with its title bar and nothing
else: no word, no press. His words: "It never gets to show the sign in
button because it fails first". The daemon was alive and the linked
machine's sign-in held, so the window had nothing to say and nothing to
offer for a state it could have named.

**What**

- The window's first paint waits on no call to the daemon.
- A start whose calls fail, or do not answer in time, says what failed
  in plain words and offers one press, "Try again".
- A throw at the root of the window, the overlay or the phone draws
  words and "Try again", never nothing.
- A read of this machine's own settings never waits on another machine.

**How**

`apps/app/src/main.tsx` awaits the kept appearance (`settings.listHere`)
and the kept overlay before it draws; a call that never settles or
rejects leaves the root empty. The only boundary that catches a throw is
inside descriptions (`apps/app/src/descriptions/could-not-draw.tsx`).
The start takes its ports as required parameters so its order is tested.

**How it is proved**

Tests through the start as `main.tsx` calls it: calls that never settle,
a call that rejects, calls that answer late, the press starting again, a
child that throws at the root; the same for the overlay. On the daemon's
bench, a linked machine that never answers and `settings.listHere` still
answers at once. Pictures of the three states at 1440 light and dark and
390 with touch, measured.

- 2 Dec, 07:40: on main at cd5b5d131e. What left the window empty that
  morning: the daemon accepted every call and answered none, after about
  14 hours and a night of sleep. A restart of the daemon and reopening
  the window cleared it. Why the daemon stopped answering is AFTER-208.
