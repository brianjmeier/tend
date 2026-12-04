ID: SC-02
Status: wontfix
Status was: built, on branch
Type: task
Created: 2026-10-23
Spec: [Saved code as a Tend primitive](https://claude.ai/artifact/4GZwthmYkcHAUCfBLxcUE1)

# Saved code is a session resource Tend keeps, next to the session's boards

**Why**: The only working route on 22 Oct kept the renderer inside one Pi transcript, where Tend cannot list it, Brian cannot see it, and a switch to Claude Code (which happened to five Workers at 19:44 that evening) loses it. Brian expects "saved code that can take arguments and call station actions" that is not station editing.

**What**: Four verbs on the session's own catalogue: `code.save {name, kind, source, args?}`, `code.list`, `code.get {name}`, `code.remove {name}`. `kind` is `program` (body of `async (tools, args)`), `render` (pure `(data) => html`, no tools) or `check` (a monitor body). The record keeps name, kind, source, sha256, revision, `savedBy` (session and callsign) and `savedAt`. Saving the same name bumps the revision. The records go when the session is archived or deleted, and no other session can read them.

**How**: Store them in the daemon beside session boards, with the same per-session discipline (cap the count and bytes; refuse over 64 KiB a source). The daemon only stores: it never compiles or runs a record. Name rule and limits copy the monitor ones (names of at most 40 characters). A stored record that breaks a limit makes the state file refuse to load, so the limits may only rise.

**Ruling**: SC-Q1 ruled 25 Oct: core.

**Ref**: `apps/daemon/src/sessions/session-boards.ts` (per-session storage and caps to copy); `examples/stations/brian/lib/worker-monitors.ts:57-80` (name and count limits); `packages/tend/src/catalogue.ts`

**Now**: Four verbs, one store, no runner.

**Toward Tendy**: A sprout's working code, kept where Tendy can see it and offer to lock it (SC-05).

## Comments

- 4 Dec: station app retired; what is still wanted, a program kept as the Tendy's own resource, is SC-11.
