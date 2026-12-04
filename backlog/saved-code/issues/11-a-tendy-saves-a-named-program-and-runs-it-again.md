ID: SC-11
Status: needs-triage
Type: feature
Created: 2026-12-04
Project: saved-code
Spec: [Saved code](../README.md)

# A Tendy saves a named program and runs it again with new arguments, every call judged as its own

**Why**: Brian, 4 Dec, picked saved code among what Gardens lost. A Tendy that gathers, checks or reshapes the same thing many times writes the same code each time, or someone writes a toolkit for it. Before Gardens a session saved a program once and ran it by name with new arguments, in an isolate whose only reach was the session's own tools, each call judged by its gate (SC-02, SC-03 as amended on 26 Oct, SC-10; `apps/daemon/src/sessions/saved-code.ts` and `code-run.ts` on `origin/backup/main-before-gardens`). Gardens already runs a Tendy's code in an isolate for its listeners (`apps/daemon/src/isolate`), with `call` judged as the Tendy's own, but nothing keeps a program to run once, on demand. `toolkits/saving` saves toolkits and roles, which outlive the Tendy and go into the person's folder.

**What**:

- A Tendy saves a program under a name: the body of `async (tend, args) => …`, with the same `tend` a listener gets (call, mail, its store). Saving a name again replaces it and raises its revision. The Tendy can list, read and remove what it saved.
- It runs a saved program by name with arguments. The program runs in the listeners' isolate; every call it makes is judged as the Tendy's own, by Safety where Safety is on. The run answers what the program returned, or its error in words, within a time limit.
- What a Tendy saved is its own: no other Tendy reads or runs it, it is archived with the Tendy and back on a restore, and it is never shared until the person keeps it (SC-13).
- One kind only. A render is a page on the board and a check is a listener, so the station era's three kinds are not needed.
- For a Tendy on Pi this is the one route: Pi's own saved snippets are not a second mechanism for the same job (carried from SC-09).

**How**: Kept beside the Tendy's listeners and their store, with the listeners' limits on name and source size. The run reuses `isolate` and the listener's bridge; no new runner.

**How it is proved**: Through the fake garden and the daemon bench: a saved program runs twice with two arguments and answers both; a call inside it that Safety refuses comes back refused; another Tendy cannot run it; after an end and a restore it is there; a source over the limit is refused in words.
