# Workers

Assigned Linear tickets each get one worker session that drives the ticket to done.

Requires an authenticated Linear CLI.

## Bringing an existing pi session in as a worker conversation

A conversation spawned into this context (`tend spawn workers "<name>" --cwd
<dir>`) is an ordinary pi session file, so a session that already lives in
`~/.pi/agent/sessions` can be carried over — archive the fresh conversation,
copy the JSONL over its file, restore and revive. The exact steps and the
caveats (copy not move, archive not kill, one writer at a time) are in
[`docs/import-pi-session.md`](../../../docs/import-pi-session.md).
