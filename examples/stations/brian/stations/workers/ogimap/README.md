# Ogimap on a Worker's board

[Ogimap](https://github.com/brianjmeier/ogidoc/tree/main/labs/ogimap) is a proof of
concept beside Ogidoc. You change an existing codebase by editing a flow map of it:
boxes of pseudocode for its abstractions, arrows between them. In a big codebase you
can't start from the map, so a task starts as a conversation, and in Workers that
conversation is the Worker's own.

1. **Scope, in the Worker's chat.** The person asks for a change. The Worker reads the
   code and asks only what the code can't tell it: at most two questions a reply, each
   with its pick. It changes nothing yet.
2. **The Worker decides it's ready** and calls `ogimapStart({ title, prompt, brief })`.
   The brief is what will change, in a few pseudocode-ish lines.
3. **The Worker draws the task's part of the map.** Workers starts Ogimap in the
   Worker's checkout with `--task-file` and `--agent-cmd` set to
   [Ogidoc's turn bridge](../ogidoc/turns.ts), so every Ogimap turn goes to the same
   Worker. The first asks for the part of the map the task touches, with the change on
   it as a plan: boxes that will change say "to build", new ones say "proposed". The
   Worker writes it to `.ogimap/region.json` and answers with `ogimapReply`.
4. **The person works on the board.** Workers draws the map on the Worker's board,
   `ogimap`, in the board's own shapes:
   - a box per abstraction: a rectangle coloured by its state (green built, accent to
     build, amber proposed, brick when its code changed under the map), a bold title
     that says the state in words, and its pseudocode as text, the plan's new lines
     marked `+ `;
   - a washed frame per module, around its boxes;
   - an arrow per call, bound to the two boxes, with its label.

   The person edits it like any drawing: rewrite a box's pseudocode or title, delete a
   box or an arrow, draw an arrow from one box to another, or draw a rectangle (first
   line its name, the rest its pseudocode) inside a module's frame. Then
   `ogimapHand` hands the pen over: Workers reads the board, sends the edits to Ogimap
   as the person's draft, and the Worker takes the build turn. Flows and the other
   ways a box could be built are in Ogimap's own editor, at the address on the board.
5. **Done** when nothing in the task's part of the map waits for a build.

A redraw sets only what the map changed. The person's pending edits stand until the
map changes there, a shape they deleted stays deleted, and nothing they moved is moved
back. Close the `ogimap` board to start it over: the next tick draws it whole, every
shape where the map puts it.

Each box's title and code sit inside its rectangle. Workers measures them with the
board's own `boardShapeBounds`, so the board's layout leaves them there, and its router
takes arrows around boxes and through the gaps between columns.

## A map to understand code, not to change it

Ogimap also explains code you already have. The person asks how something works and
wants a map to come back to; the Worker draws it as it is, with nothing to build:

1. A fresh Worker in a new worktree off origin/main, on a scratch branch named for the
   topic (`brian/ogimap-doc-identity`). Ogimap commits its map there; nothing is pushed.
2. `ogimapStart` with a brief that says "as it is": every box built, pseudocode in the
   person's style with `file:line` on main, code only on a PR drawn and labelled so.
3. Open decisions go on their boxes as other ways, not as a plan.
4. The Worker says in a few lines what is on the map, and waits. An edit the person hands
   over is a real request to build on that branch.

To come back to it, start Ogimap on that branch again: the map is in `.ogimap/map.json`,
and every box whose files changed since says "code changed". Merge the branch (or just
its `.ogimap/` commits) into main to share the map with every Worker.

## The map grows

The map belongs to the checkout, not to a task. Each task works in its region, which
is the boxes it touches plus what calls in and what they call. Ogimap merges the
Worker's region back into `.ogimap/map.json`, so the next task finds every box drawn
before it, and a box whose code changed outside Ogimap says "code changed" until a turn
re-reads it.

## Each Worker has its version of the map

The map lives in the checkout as `.ogimap/map.json`, committed with the code, so each
Worker's branch carries its own version, cut from main's. When a Worker rebases onto
main, its map rebases too: Ogimap registers a git merge driver in the checkout that
merges maps box by box, so nothing conflicts line by line, and a box both sides rewrote
shows the other side's pseudocode as another way to choose. Boxes remember the hash of
each file they point at, so after a rebase every box whose code main changed says
"code changed" on the board until a turn re-reads it. When the branch merges, main's
map gains the Worker's boxes. The task and the board's layout stay in the checkout.

## When a Worker reaches for it

The Workers setting **Map changes in Ogimap** (`ogimap`) decides:

- **ask** (the default): for a change whose shape matters (responsibility moving
  between modules, a flow rewired, a data model or algorithm changed), the Worker offers
  the map in one line before changing code, and uses it if the person says yes.
- **auto**: the Worker takes such a change to the map without asking.
- **off**: only when the person asks for Ogimap by name.

## Setup

Install ogidoc 0.3.0 or later on the machine Workers runs on: `npm install -g ogidoc`.
Ogimap ships in it as `ogidoc map`, and Workers runs the installed one, the way the
Ogidoc integration runs `ogidoc`.

## The contract

Workers reads Ogimap only through its contract (`state.ts`, mirroring ogidoc's
`labs/ogimap/contract.ts`):

- Before starting, Workers runs `ogidoc map --api` and refuses an Ogimap whose
  contract it doesn't speak, saying what to update.
- `GET /api/state` is decoded, not trusted. It carries the contract's version and a view
  in which Ogimap has decided what the map means: each box's state, the plan's added and
  removed lines, its other ways, and whether the task works in it. `board.ts` only lays
  that out. An Ogimap that starts answering in another shape stops, and the board says
  why.
- The person's hand goes back to Ogimap as edits (`POST /api/turn`): rewrite, rename,
  remove, add, connect, disconnect. Ogimap builds its own draft from them.

`contract-example.json` is a copy of ogidoc's own example response. The tests decode
and draw it, so a contract change in Ogimap shows up here as a new example to copy and
a version to match.

## Tests

`ogimap.test.ts` covers the contract (the example decodes; another version or shape is
refused), the board drawing, reading the person's hand back as edits, and start,
hand-over, reply and stop against fakes, with an in-memory board. Its live test runs
the installed `ogidoc map` through the real bridge in a temporary Git repository, with
the test taking the Worker's turns: brief, then the Worker draws its region, the person
edits a box on the board and hands over, the Worker builds, and the task is done. It
runs wherever ogidoc 0.3.0 or later is installed, and is skipped elsewhere.
`guidance.test.ts` covers the setting and the Worker's skill.
