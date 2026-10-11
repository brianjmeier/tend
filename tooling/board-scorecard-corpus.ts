import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { applyBoardPatch } from "../apps/daemon/src/sessions/session-boards"
import { boardActions } from "../packages/kit/src/board-authoring/board-actions"
import type { BoardRecord } from "../packages/boards/src/board-geometry"
import type { ActionProps, Tend } from "../packages/tend/src/index"
import type { BoardOp, BoardPatchInput } from "../packages/tend/src/handle"

const BOARD = "b"
const SESSION = "agent"

const agentBoard = () => {
  let board: BoardRecord | undefined
  const apply = (ops: readonly BoardOp[]) => {
    board = applyBoardPatch(board === undefined ? undefined : { [BOARD]: board }, BOARD, ops, () => true,
      board === undefined ? { artifacts: "agent", create: true } : { artifacts: "agent", selector: { session: SESSION } })![BOARD]!
    return { revision: board.revision }
  }
  const tend = {
    board: {
      read: async () => ({ boards: board === undefined ? {} : { [BOARD]: board } }),
      patch: async (patch: BoardPatchInput) => apply(patch.ops),
    },
  } as unknown as Pick<Tend, "board">
  const ctx = { sessions: [{ id: SESSION }], caller: { kind: "agent", sessionId: SESSION } } as unknown as ActionProps
  const run = <K extends keyof typeof boardActions>(action: K, input: object) =>
    (boardActions[action].run as (tend: Pick<Tend, "board">, input: never, ctx: ActionProps) => Promise<unknown>)(tend, { board: BOARD, ...input } as never, ctx)
  return {
    patch: (ops: readonly BoardOp[]) => { apply(ops) },
    flowchart: (source: string, namespace: string, at: object = { x: 0, y: 0 }) => run("boardFlowchart", { source, namespace, ...at }),
    mermaid: (source: string, namespace: string, at: object = { x: 0, y: 0 }) => run("boardMermaid", { source, namespace, ...at }),
    revise: (source: string, namespace: string) => run("boardFlowchartRevise", { source, namespace }),
    board: () => board!,
  }
}

type Build = () => Promise<BoardRecord>

const flowchart = (source: string, namespace: string): Build => async () => {
  const agent = agentBoard()
  await agent.flowchart(source, namespace)
  return agent.board()
}

const nativeClass = (source: string, namespace: string): Build => async () => {
  const agent = agentBoard()
  await agent.mermaid(source, namespace)
  return agent.board()
}

const handPlaced = (ops: readonly BoardOp[]): Build => async () => {
  const agent = agentBoard()
  agent.patch(ops)
  return agent.board()
}

const SIGTERM = `flowchart TD
  tests[tests: restarts] --> why{who handles it?}
  logs[logs: stays up] --> why
  why -->|because| sup[supervisor swallows it]
  sup --> fix[trap in the unit]
  fix --> ok(restarts)`

const DECISION_LOOP = `flowchart TD
  A[Receive request] --> B{Valid?}
  B -->|yes| C[Publish]
  B -->|no| D[Revise]
  D --> A`

const DECISION_LOOP_REVISED = `${DECISION_LOOP}
  C --> E[Notify subscribers]
  B -->|unsure| F[Ask a human]
  F --> C`

export const CORPUS_BUILDS: Record<string, Build> = {
  "01-guidance-sigterm-flowchart": flowchart(SIGTERM, "sig"),
  "02-guidance-sigterm-patch": handPlaced([
    { op: "add", shape: { id: "tests", kind: "rect", x: 0, y: 0, w: 160, h: 60, text: "tests: restarts on SIGTERM" } },
    { op: "add", shape: { id: "logs", kind: "rect", x: 260, y: 0, w: 160, h: 60, text: "logs: stays up" } },
    { op: "add", shape: { id: "why", kind: "diamond", x: 110, y: 150, w: 200, h: 80, text: "who handles the signal?" } },
    { op: "add", shape: { id: "answer", kind: "rect", x: 130, y: 320, w: 160, h: 60, text: "supervisor swallows it", color: "accent" } },
    { op: "add", shape: { id: "t-why", kind: "arrow", from: "tests", to: "why" } },
    { op: "add", shape: { id: "l-why", kind: "arrow", from: "logs", to: "why" } },
    { op: "add", shape: { id: "why-a", kind: "arrow", from: "why", to: "answer", text: "because" } },
  ]),
  "03-flowchart-decision-loop": flowchart(DECISION_LOOP, "review"),
  "04-architecture-lr": flowchart(`flowchart LR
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
  image --> agent`, "arch"),
  "05-architecture-td": flowchart(`flowchart TD
  ui[desktop app] --> daemon[tend daemon]
  phone[iPad Safari] --> daemon
  daemon --> reg[registry]
  daemon --> ctx[station code]
  daemon --> boards[session boards]
  ctx --> zellij[zellij sessions]
  ctx --> gh[GitHub]
  boards --> store[state document]
  reg --> store
  zellij --> agents[agent programs]
  agents --> daemon
  gh --> ctx`, "sys"),
  "06-comparison-options": async () => {
    const agent = agentBoard()
    await agent.flowchart(`flowchart LR
  q{which transport?} -->|fast| a[zellij]
  q -->|portable| b[tmux]
  q -->|native| c[own PTY host]
  q -->|remote| d[ssh multiplexer]`, "cmp")
    agent.patch([
      { op: "set", id: "cmp:0:node:a", fields: { color: "accent" } },
      { op: "set", id: "cmp:0:node:b", fields: { color: "muted" } },
      { op: "set", id: "cmp:0:node:d", fields: { color: "muted" } },
    ])
    return agent.board()
  },
  "07-comparison-two-columns": handPlaced([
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
  ]),
  "08-file-card-notes": handPlaced([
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
  ]),
  "09-fanout-join-td": flowchart(`flowchart TD
  plan[plan the release] --> a[update docs]
  plan --> b[bump versions]
  plan --> c[run the suite]
  plan --> d[build the app]
  plan --> e[write notes]
  a --> ship(ship)
  b --> ship
  c --> ship
  d --> ship
  e --> ship`, "rel"),
  "10-one-long-label": flowchart(`flowchart TD
  a[parse] --> b[rank]
  b --> c[supervisor swallows SIGTERM on reload]
  c --> d[done]`, "long"),
  "11-beside-user-drawing": async () => {
    const agent = agentBoard()
    agent.patch([
      { op: "add", shape: { id: "u1", kind: "rect", x: 0, y: 0, w: 180, h: 70, text: "my idea" } },
      { op: "add", shape: { id: "u2", kind: "ellipse", x: 0, y: 160, w: 180, h: 70, text: "ship friday" } },
      { op: "add", shape: { id: "ua", kind: "arrow", from: "u1", to: "u2" } },
      { op: "add", shape: { id: "scribble", kind: "path", points: [{ x: 210, y: 60 }, { x: 230, y: 40 }, { x: 260, y: 80 }, { x: 290, y: 30 }, { x: 320, y: 70 }] } },
    ])
    await agent.flowchart(`flowchart LR
  i[idea] --> r{risky?}
  r -->|no| s[ship friday]
  r -->|yes| f[flag it]
  f --> s`, "risk", { anchor: "u1", relation: "rightOf", gap: 60, alignment: "start" })
    await agent.flowchart(`flowchart TD
  q{who reviews?} -->|agent| a[critic worker]
  q -->|human| h[Brian]`, "who", { anchor: "u2", relation: "below", gap: 60, alignment: "start" })
    return agent.board()
  },
  "12-revised-flowchart": async () => {
    const agent = agentBoard()
    await agent.flowchart(DECISION_LOOP, "review")
    await agent.revise(DECISION_LOOP_REVISED, "review")
    return agent.board()
  },
  "13-worker-lifecycle": flowchart(`flowchart TD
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
  retire --> done(done)`, "life"),
  "14-two-diagrams": flowchart(`flowchart LR
  a[read board] --> b[plan patch]
  b --> c[send patch]
flowchart TD
  x{fits?} -->|no| y[grow box]
  x -->|yes| z[keep size]`, "two"),
  "15-class-inheritance": nativeClass(`classDiagram
  direction TB
  class Animal {
    <<abstract>>
    +String name
    +move() void
  }
  class Mammal {
    +feed() void
  }
  class Bird {
    +fly() void
  }
  class Dog {
    +bark() void
  }
  class Cat {
    +purr() void
  }
  class Eagle {
    +hunt() void
  }
  Animal <|-- Mammal
  Animal <|-- Bird
  Mammal <|-- Dog
  Mammal <|-- Cat
  Bird <|-- Eagle
  Dog "1" --> "*" Cat : knows
  Eagle ..> Cat : watches`, "classproof"),
}

export const fixtureText = (board: BoardRecord): string => JSON.stringify(board, null, 1)

export const regenerate = async (dir: string): Promise<string[]> => {
  mkdirSync(dir, { recursive: true })
  const written: string[] = []
  for (const [name, build] of Object.entries(CORPUS_BUILDS)) {
    const file = join(dir, `${name}.json`)
    writeFileSync(file, fixtureText(await build()))
    written.push(file)
  }
  return written
}
