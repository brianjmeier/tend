# Ogimap on a Worker's board

[Ogimap](https://github.com/brianjmeier/ogidoc/tree/main/labs/ogimap) is a proof of
concept beside Ogidoc. You change an existing codebase by editing a flow map of it:
boxes of pseudocode for its abstractions, arrows between them, flows you can play. In
a big codebase you can't start from the map, so a task starts as a conversation, and
in Workers that conversation is the Worker's own.

1. **Scope, in the Worker's chat.** The person asks for a change. The Worker reads the
   code and asks only what the code can't tell it: at most two questions a reply, each
   with its pick. It changes nothing yet.
2. **The Worker decides it's ready** and calls `ogimapStart({ title, prompt, brief })`.
   The brief is what will change, in a few pseudocode-ish lines.
3. **Ogimap draws the task's map, through the Worker.** Workers starts Ogimap in the
   Worker's checkout with `--task-file` and `--agent-cmd` set to
   [Ogidoc's turn bridge](../ogidoc/turns.ts). Ogimap's first turn asks for the part of
   the map the task touches, with the change on it as a plan: nodes that will change
   are "to build" and keep `was`, new ones are "proposed", and decisions carry other
   ways. Workers hands that prompt to the Worker. The Worker writes `.ogimap/map.json`
   and answers with `ogimapReply`. Ogimap puts back anything the frame turn changed
   outside `.ogimap/`.
4. **The person works on the map** in Ogimap's editor (the URL is on the board's task
   page): rewrite pseudocode, sketch boxes, draw or cross out arrows, pick a way, and
   pass the pen. The diff of the map is the whole message. Each build turn is handed to
   the same Worker the same way, and Ogimap commits code and map together.
5. **Done** when nothing on the task's map waits for a build.

The Worker's board mirrors it all: a task page (prompt, brief, whose pen, the last
turn, the editor's URL), then one page per top-level abstraction with the plan on it
(`+` lines to add, struck lines to remove). Pages are redrawn only when they change.

## Setup

Clone `github.com/brianjmeier/ogidoc` and point `TEND_OGIMAP` at
`labs/ogimap/ogimap.ts` in the daemon's environment. Node 22.18+ runs it directly.

## Tests

`ogimap.test.ts` covers the pages, start, hand-over, reply and stop against fakes. Its
live test runs the real Ogimap through the real bridge in a temporary Git repository,
with the test taking the Worker's turns: brief, then the Worker draws the map, the
person passes the pen, the Worker builds, and the task is done. Run it with
`TEND_OGIMAP=…/labs/ogimap/ogimap.ts bun test ogimap/`. It is skipped without that.
