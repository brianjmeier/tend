/* Agent-drawing audit: build boards the way the guidance tells an agent to,
 * through the real helpers and the daemon's own patch law, then render the
 * image the agent sees (board.read as image) and dump the final record. */
import { writeFileSync, mkdirSync } from "node:fs"
const W = "/home/user/wt-board-audit"
const { mermaidFlowchart } = await import(`${W}/examples/board-authoring/mermaid-flowchart.ts`)
const { relativePlacement } = await import(`${W}/examples/board-authoring/relative-placement.ts`)
const { reviseFlowchart, flowchartSource } = await import(`${W}/examples/board-authoring/flowchart-revision.ts`)
const { applyBoardPatch } = await import(`${W}/apps/daemon/src/sessions/session-boards.ts`)
const { boardToImage } = await import(`${W}/apps/daemon/src/boards/board-image.ts`)

const OUT = process.argv[2]!
mkdirSync(OUT, { recursive: true })
type Board = { revision: number; shapes: any[] }

const patch = (board: Board | undefined, ops: any[]): Board => {
  const next = applyBoardPatch(board === undefined ? undefined : { b: board }, "b", ops, () => true, { session: "agent" })
  return next!.b
}
const dest = { session: "agent", board: "b" }
const flow = (board: Board | undefined, source: string, namespace: string, origin: { x: number; y: number }) => {
  const b = board ?? { revision: 0, shapes: [] }
  const plan = mermaidFlowchart(source, { destination: dest, board: b, namespace, origin })
  return patch(board, plan.patch.ops)
}
/* boardFlowchart with an anchor, exactly as board-actions.ts originOf does. */
const flowBeside = (board: Board, source: string, namespace: string, anchor: string, relation: "below" | "rightOf", gap: number, alignment: "start" | "center" | "end" = "start") => {
  const measured = mermaidFlowchart(source, { destination: dest, board: { revision: board.revision, shapes: [] }, namespace, origin: { x: 0, y: 0 } }).extent
  const placed = relativePlacement(board, { anchor, relation, gap, alignment, size: { w: measured.w, h: measured.h } })
  return flow(board, source, namespace, { x: placed.x - measured.x, y: placed.y - measured.y })
}

const cases: Record<string, Board> = {}

/* 1. The guidance's own flowchart example (tend-board skill "As a drawing"). */
const sigterm = `flowchart TD
  tests[tests: restarts] --> why{who handles it?}
  logs[logs: stays up] --> why
  why -->|because| sup[supervisor swallows it]
  sup --> fix[trap in the unit]
  fix --> ok(restarts)`
cases["01-guidance-sigterm-flowchart"] = flow(undefined, sigterm, "sig", { x: 0, y: 0 })

/* 2. The tend-pairing worked example, verbatim board.patch ops. */
cases["02-guidance-sigterm-patch"] = patch(undefined, [
  { op: "add", shape: { id: "tests", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "tests: restarts on SIGTERM" } },
  { op: "add", shape: { id: "logs", kind: "rect", x: 260, y: 0, w: 160, h: 60, text: "logs: stays up" } },
  { op: "add", shape: { id: "why", kind: "diamond", x: 110, y: 150, w: 200, h: 80, text: "who handles the signal?" } },
  { op: "add", shape: { id: "answer", kind: "rect", x: 130, y: 320, w: 160, h: 60, text: "supervisor swallows it", color: "accent" } },
  { op: "add", shape: { id: "t-why", kind: "arrow", from: "tests", to: "why" } },
  { op: "add", shape: { id: "l-why", kind: "arrow", from: "logs", to: "why" } },
  { op: "add", shape: { id: "why-a", kind: "arrow", from: "why", to: "answer", text: "because" } },
])

/* 3. The acceptance/board-helpers example: decision + loop back. */
cases["03-flowchart-decision-loop"] = flow(undefined, `flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Publish]
  B -->|no| D[Revise]
  D --> A`, "review", { x: 0, y: 0 })

/* 4. Architecture, LR: how a board patch reaches the screen — fan-in and fan-out. */
cases["04-architecture-lr"] = flow(undefined, `flowchart LR
  agent[agent tool call] --> cli[tend CLI]
  user[pen on canvas] --> opt[optimistic overlay]
  cli --> rpc[daemon RPC]
  opt --> rpc
  rpc --> apply[apply patch]
  apply --> fit[fit text]
  apply --> route[route arrows]
  fit --> store[state document]
  route --> store
  store --> stream[board stream]
  store --> image[board image]
  stream --> canvas[canvas]
  image --> agent`, "arch", { x: 0, y: 0 })

/* 5. Architecture TD, a realistic 12-node system map with shared services. */
cases["05-architecture-td"] = flow(undefined, `flowchart TD
  ui[desktop app] --> daemon[tend daemon]
  phone[iPad Safari] --> daemon
  daemon --> reg[registry]
  daemon --> ctx[context code]
  daemon --> boards[session boards]
  ctx --> zellij[zellij sessions]
  ctx --> gh[GitHub]
  boards --> store[state document]
  reg --> store
  zellij --> agents[agent programs]
  agents --> daemon
  gh --> ctx`, "sys", { x: 0, y: 0 })

/* 6. Comparison — the "fan-out of options" recipe as flowchart then colour. */
let cmp = flow(undefined, `flowchart LR
  q{which transport?} -->|fast| a[zellij]
  q -->|portable| b[tmux]
  q -->|native| c[own PTY host]
  q -->|remote| d[ssh multiplexer]`, "cmp", { x: 0, y: 0 })
cmp = patch(cmp, [
  { op: "set", id: "cmp:0:node:a", fields: { color: "accent" } },
  { op: "set", id: "cmp:0:node:b", fields: { color: "muted" } },
  { op: "set", id: "cmp:0:node:d", fields: { color: "muted" } },
])
cases["06-comparison-options"] = cmp

/* 7. Comparison as a two-column table-ish drawing via board.patch (what agents
 * actually do when asked "compare X and Y"): titles + attribute rows. */
cases["07-comparison-two-columns"] = patch(undefined, [
  { op: "add", shape: { id: "title", kind: "text", x: 0, y: 0, text: "Zellij vs tmux for sessions", size: "l", bold: true } },
  { op: "add", shape: { id: "z", kind: "rect", x: 0, y: 40, w: 220, h: 50, text: "zellij", color: "accent" } },
  { op: "add", shape: { id: "t", kind: "rect", x: 260, y: 40, w: 220, h: 50, text: "tmux" } },
  { op: "add", shape: { id: "z1", kind: "rect", x: 0, y: 110, w: 220, h: 50, text: "layouts as KDL" } },
  { op: "add", shape: { id: "t1", kind: "rect", x: 260, y: 110, w: 220, h: 50, text: "layouts by script" } },
  { op: "add", shape: { id: "z2", kind: "rect", x: 0, y: 180, w: 220, h: 50, text: "plugin API in wasm" } },
  { op: "add", shape: { id: "t2", kind: "rect", x: 260, y: 180, w: 220, h: 50, text: "no plugin API" } },
  { op: "add", shape: { id: "z3", kind: "rect", x: 0, y: 250, w: 220, h: 50, text: "session resurrection built in", color: "green" } },
  { op: "add", shape: { id: "t3", kind: "rect", x: 260, y: 250, w: 220, h: 50, text: "resurrect via tmux-resurrect plugin", color: "amber" } },
  { op: "add", shape: { id: "l1", kind: "line", from: "z", to: "t" } },
])

/* 8. Notes beside a file card — the evidence-card use (WB-04 / DK-04). */
cases["08-file-card-notes"] = patch(undefined, [
  { op: "add", shape: { id: "card", kind: "file", x: 0, y: 0, w: 260, h: 64, source: { machine: "dev-brian", root: "tend", path: "packages/boards/src/board-route.ts" }, range: { from: 214, to: 232 } } },
  { op: "add", shape: { id: "n1", kind: "text", x: 300, y: 20, text: "straight shaft wins whenever nothing is in the way" } },
  { op: "add", shape: { id: "n2", kind: "text", x: 300, y: 50, text: "so siblings get diagonal arrows" } },
  { op: "add", shape: { id: "claim", kind: "rect", x: 0, y: 140, w: 180, h: 60, text: "diagonal arrows" } },
  { op: "add", shape: { id: "fix", kind: "rect", x: 260, y: 140, w: 180, h: 60, text: "prefer orthogonal", color: "accent" } },
  { op: "add", shape: { id: "c1", kind: "arrow", from: "card", to: "claim", text: "shows" } },
  { op: "add", shape: { id: "c2", kind: "arrow", from: "claim", to: "fix", text: "so" } },
  { op: "add", shape: { id: "card2", kind: "file", x: 0, y: 260, w: 260, h: 64, source: { machine: "dev-brian", root: "tend", path: "examples/board-authoring/mermaid-flowchart.ts" }, range: { from: 150, to: 168 } } },
  { op: "add", shape: { id: "n3", kind: "text", x: 20, y: 240, text: "lanes fill from the left" } },
  { op: "add", shape: { id: "c3", kind: "arrow", from: "card2", to: "claim" } },
])

/* 9. Wide fan-out TD: one root, five children, then a join. */
cases["09-fanout-join-td"] = flow(undefined, `flowchart TD
  plan[plan the release] --> a[update docs]
  plan --> b[bump versions]
  plan --> c[run the suite]
  plan --> d[build the app]
  plan --> e[write notes]
  a --> ship(ship)
  b --> ship
  c --> ship
  d --> ship
  e --> ship`, "rel", { x: 0, y: 0 })

/* 10. One long label widens every box (label at the 40-char practice limit). */
cases["10-one-long-label"] = flow(undefined, `flowchart TD
  a[parse] --> b[rank]
  b --> c[supervisor swallows SIGTERM on reload]
  c --> d[done]`, "long", { x: 0, y: 0 })

/* 11. Beside the user's drawing: a user sketch exists, agent adds a diagram
 * rightOf the user's box with an anchor, then a second question below. */
let beside = patch(undefined, [
  { op: "add", shape: { id: "u1", kind: "rect", x: 0, y: 0, w: 180, h: 70, text: "my idea" } },
  { op: "add", shape: { id: "u2", kind: "ellipse", x: 0, y: 160, w: 180, h: 70, text: "ship friday" } },
  { op: "add", shape: { id: "ua", kind: "arrow", from: "u1", to: "u2" } },
  { op: "add", shape: { id: "scribble", kind: "path", points: [{ x: 210, y: 60 }, { x: 230, y: 40 }, { x: 260, y: 80 }, { x: 290, y: 30 }, { x: 320, y: 70 }] } },
])
beside = flowBeside(beside, `flowchart LR
  i[idea] --> r{risky?}
  r -->|no| s[ship friday]
  r -->|yes| f[flag it]
  f --> s`, "risk", "u1", "rightOf", 60, "start")
beside = flowBeside(beside, `flowchart TD
  q{who reviews?} -->|agent| a[critic worker]
  q -->|human| h[Brian]`, "who", "u2", "below", 60, "start")
cases["11-beside-user-drawing"] = beside

/* 12. Revise: add a node and an edge to 03 via boardFlowchartRevise. */
{
  const base = cases["03-flowchart-decision-loop"]!
  const plan = reviseFlowchart(`flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Publish]
  B -->|no| D[Revise]
  D --> A
  C --> E[Notify subscribers]
  B -->|unsure| F[Ask a human]
  F --> C`, { destination: dest, board: base, namespace: "review" })
  cases["12-revised-flowchart"] = patch(base, plan.patch.ops)
}

/* 13. A realistic mid-size agent diagram: 16 nodes, cross edges, two decisions. */
cases["13-worker-lifecycle"] = flow(undefined, `flowchart TD
  spawn(spawn worker) --> brief[write brief]
  brief --> clone[clone workspace]
  clone --> run[run agent]
  run --> ask{needs input?}
  ask -->|yes| wait[wait for Brian]
  wait --> run
  ask -->|no| test[run tests]
  test --> green{green?}
  green -->|no| run
  green -->|yes| pr[open PR]
  pr --> review[critic review]
  review --> ok{approved?}
  ok -->|no| run
  ok -->|yes| land[land PR]
  land --> retire[retire worker]
  retire --> done(done)`, "life", { x: 0, y: 0 })

/* 14. Two questions in one source (multi-diagram). */
cases["14-two-diagrams"] = flow(undefined, `flowchart LR
  a[read board] --> b[plan patch]
  b --> c[send patch]
flowchart TD
  x{fits?} -->|no| y[grow box]
  x -->|yes| z[keep size]`, "two", { x: 0, y: 0 })

for (const [name, board] of Object.entries(cases)) {
  writeFileSync(`${OUT}/${name}.json`, JSON.stringify(board, null, 1))
  const image = await boardToImage(board as any)
  writeFileSync(`${OUT}/${name}.agent-image.png`, Buffer.from(image.data, "base64"))
  console.log(name, board.shapes.length, "shapes", image.width + "x" + image.height)
}
console.log("revision source 12:", JSON.stringify(flowchartSource(cases["12-revised-flowchart"]!, "review")))
