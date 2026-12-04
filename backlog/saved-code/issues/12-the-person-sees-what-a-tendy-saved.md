ID: SC-12
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: saved-code
Spec: [Saved code](../README.md)
Blocked by: SC-11 for the saved half

# The person sees what a Tendy saved and what its listeners are doing

**Why**: SC-04 gave the person one place to see what a session saved and what its monitors did, so a check that flaps reads as flapping. In Gardens `tendy.listeners` tells a Tendy about its own listeners, but the person sees neither its listeners nor, once SC-11 lands, what it saved.

**What**: A Tendy's card says how many programs it saved and how many listeners it runs, and how many of those are failing. Opening it shows each program's name, revision, when it was saved and its source, and each listener's id, how often it looks, its last looks as a strip, and its errors in words. It only reads.

**How**: Reads of SC-11's store and of the listener records the daemon already keeps, drawn with the kit.

**How it is proved**: In a browser on a scratch daemon: a Tendy with one saved program and a listener that fails every other look shows both, and the strip shows the alternation.
