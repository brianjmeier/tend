# Brief: saved code as a Tend primitive

Written 2026-10-23 for the session that specs this. Brian's words:

> One thing that we can do immediately that I think is super cool is allow workers to save code that calls Tend for them to reuse. This should be disposable code, so not the same as editing the station. Maybe we can use the same primitive, the board, and have the agents save code snippets they can reuse there? Let's spec this and have multiple options. I think this could be a powerful primitive in general and the foundation for letting Tendy propose things (scarves, components, etc.) that you can later lock.

## What you deliver

A spec page (Artifact, HTML, the design rules below) with several options, a debate between them, a "how does this solve problem X" slot per option, your recommendation marked as yours, questions for Brian with ids, and tickets in Why / What / How / Ref shape written to `backlog/saved-code/issues/` with a README. Do not commit, push, install or change any code. Read the repo freely.

## Why now: the 22 Oct evidence

On 22 Oct a read-only "status board" Worker (session `sess-9d750cb7-5616`, DeepSeek flash, $0.73) redrew a board every 15 minutes. Its friction log, `~/.local/state/tend/workers/handoffs/document-identity/status-board-log.md` on dev-brian (`ssh dev-brian`), says, in its 18:56 and 19:16 entries:

- `tool_code`'s saved-snippet route (`saveAs` + `saved` + `args`) takes arguments but its tool surface excludes the Tend MCP tools: naming `mcp__tend__board_patch` in `allowedTools` is refused.
- `codemode` has `store(key, value)` / `load(key)` which persist JSON across calls, and `eval` is live in the sandbox. It stored its 2,393-byte renderer under `di-board-renderer-v1` and each refresh became `eval('(' + load(key) + ')')(data)` plus one `board_patch`. Cost per refresh fell from about 12 KB to 7 KB. "Nobody should have to discover this by accident: saved code is a real capability of codemode, and the catalogue does not say so."
- It searched for a "reload" tool and found none; the only station-source path is `actions.workers.stationSource` → `replaceStation` → `landReplacement`, which changes shared station code on the person's press. It did not take that without Brian's word. Brian had told it (via sandy-bear): "Saved code CAN take arguments and call station actions — that's what the reload station tool is for." So Brian expects a sanctioned primitive that is not station editing.

The review herald (session `sess-ac13b696-8c7c`) wrote its check as a monitor: TypeScript Tend compiles and runs every ~30 s while the session rests (`actions_workers_addMonitor` with `source`, `when`, `then`, `api.run`, `api.previous.data`). That is the closest existing primitive for "code a Worker wrote that Tend runs for it". Its notes are in `herald-notes.md` in the same folder: `setMonitor` only enables or disables, so changing a check is remove plus add, which wipes state.

## Principles the options must respect

- AGENTS.md at the repo root: stations assist agents, never take control of what an agent owns; what a tool makes carries provenance ("drawn by"), not ownership; nothing refuses the owner's own edits.
- Brian's rulings on the Tendy page (https://claude.ai/artifact/7hEnngQsEPRGB1uY6MMXGc): Tendy proposes a layout, the person locks it, lock is a press (Q7). One board per sprout plus Tendy's board; nobody draws on someone else's; a sprout's locked components are written to station state before it ends (Q9). Determinism: models never choose verbs or plates; code decides, the model writes words (`docs/adr/` and `backlog/stations/issues/12`).
- The live-board contract, `backlog/tendy-companion/live-board-elements/spec.md`: compiled authored elements, source projections, three owners, no model between an edit and its render.
- Disposable means: it dies with the session or on a TTL, it is never station source, and it is never on the path another session depends on unless it was locked (promoted) by the person.
- Permissions: code that calls Tend tools runs through the same checker as the agent's own calls (the codemode mod runs nested calls against real permissions, see memory `claude-codemode-mod`). A saved snippet must not become a way around a denial.
- Vocabulary: Tendy wears scarves (not hats); a sprout is a session wearing a scarf; a kit is the folder a sprout reads first (`backlog/tendy-path/issues/03-delegate-takes-kit-and-reports-to.md`).

## Options to develop (at least these four, add your own)

A. **Snippets as board shapes.** A code shape on the session's own board (`board_patch` add, kind code) with a name, args schema and the source; a press or a tool runs it; the board shows the last result and provenance. Promotion: lock the shape → it becomes a locked component (Q7) → a later step lands it as station source through `landReplacement`.

B. **A session snippet store in the station,** shaped like monitors: `saveCode`, `runCode`, `listCode`, `removeCode` on Workers, source compiled once, run on demand with args, state in `data` like a monitor's. Same runner, same `api`, same permissions.

C. **codemode `store`/`load` made official:** document and type it, give it a listing, a TTL and provenance, and let snippets name Tend tools. Smallest change; the question is whether a per-process KV is the right owner.

D. **Files in the kit folder:** `kit/snippets/<name>.ts` that codemode or the runner loads by name; shareable across the sprouts of one scarf; promoted by moving the file into the scarf folder. Visible to Brian in the file explorer today.

For each: who owns it (which module hides it), the interface a Worker learns, what "disposable" means concretely, how it is run (codemode in the agent's process, or the daemon's monitor runner), how arguments and results travel, provenance, how it is listed and seen by Brian, and the promotion path to a locked component and then to station code.

## Where to read in the repo

- `AGENTS.md`, `docs/architecture.md`, `docs/agents/station-rules.md`, `docs/daemon-runtime-ownership.md`.
- Monitors: grep `addMonitor` under `examples/stations/brian/stations/workers/` and `apps/daemon/src/stations/`; the runner that compiles `source` and offers `api`.
- Boards: `packages/boards/`, the `board_patch` / `board_read` tools in `apps/daemon/src/`, `backlog/tendy-companion/live-board-elements/spec.md`, `backlog/board/`.
- Station replacement: grep `stationSource`, `replaceStation`, `landReplacement`.
- codemode: the Pi extension in the setup repo (ask Brian for the path if `grep -r "store(" ~/.pi` finds nothing; memory `claude-codemode-mod` names `brianjmeier/claude-codemode` for Claude Code).
- Tickets filed yesterday, for shape and vocabulary: `backlog/tendy-path/issues/`. Ticket style: `backlog/agent-spend/issues/04-brief-once-per-head.md`.
- Design system for the page: `backlog/tendy-companion/design-system-2026-10-07/` (canvas tokens), or match the Tendy page's own style.

## How this scales into the plan

Say explicitly, per option, how it becomes: Tendy proposing a scarf (a kit folder with a brief and a `status.tsx`), a component on Tendy's board, or a rule; and how the person's lock press turns a proposal into something locked without a rewrite. Point at TP-07 (board writes confirm), TP-11 (status board as a kit view) and TP-06 (monitors) where the option depends on them.

## Rules for the page

Author HTML, both themes, phone width, no legends. Lead with the idea, then the options as cards, then the debate, the problem grid, the recommendation, the questions with ids, the tickets. Say what you checked in code and what is only argued. No flattery, no "AI slop" layout.
