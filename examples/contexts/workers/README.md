# Workers

Assigned Linear tickets each get one worker session that drives the ticket to done.

Requires an authenticated Linear CLI.

## Starting a worker by hand

The page's + (`New worker…`) and Delegate… on a whiteboard shape both open
the view's intake, which answers the context's `delegate` action with
`{ goal, link? }`. The goal is the conversation's first prompt; `link` —
`{ session?, board, shape }`, filled in by `present`'s `boardIntake` when the
intake was opened from a shape — is handed to `tend.sessions.spawn`
unchanged, so the daemon writes the session and the shape's link in one
accept. A shape or board that does not exist, or a shape already standing
for a session, refuses the spawn with the daemon's own words in the intake
card; nothing is launched or drawn and the drawing is untouched. The action
is `access: "user"`: agents never see it as a tool. A hand-started worker is
named `by hand · <goal's first line>`; the Linear loop claims a session by the
identifier before its first ` · `, and `by hand` is never one — so a goal
that itself begins `TEN-9 · …` stays the person's worker, never renamed,
revived or archived as the ticket's.

A copier of `@ui/delegated-presentation` ports the consumer with it: a
`boardIntake` needs a view whose `RegionIntake` reads the prefill's `prompt`
and `link` (`onRequest`) and an action whose schema admits
`link: { session?, board, shape }` and passes it to `tend.sessions.spawn`.

## Bringing an existing pi session in as a worker conversation

A conversation spawned into this context (`tend spawn workers "<name>" --cwd
<dir>`) is an ordinary pi session file, so a session that already lives in
`~/.pi/agent/sessions` can be carried over — archive the fresh conversation,
copy the JSONL over its file, restore and revive. The exact steps and the
caveats (copy not move, archive not kill, one writer at a time) are in
[`docs/import-pi-session.md`](../../../docs/import-pi-session.md).
