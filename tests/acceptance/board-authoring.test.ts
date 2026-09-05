import { afterEach, expect, test } from "bun:test"
import { cp, mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { closeWorlds, expectOk, openWorld, rpc, installTerminal, TEST_TIMEOUT_MS } from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  test("copied board helpers work through authored actions and preserve editable geometry", async () => {
    const world = await openWorld()
    const directory = join(world.contextsRoot, "drawing")
    await mkdir(directory)
    const { import: terminalImport, terminal } = await installTerminal(world, directory)
    await Promise.all(["relative-placement.ts", "mermaid-flowchart.ts"].map((helper) =>
      cp(join(import.meta.dir, "../../examples/board-authoring", helper), join(directory, helper))))
    await writeFile(join(directory, "tend.context.ts"), `
import { defineContext, local } from 'tend'
${terminalImport}import { relativePlacement } from './relative-placement'
import { mermaidFlowchart } from './mermaid-flowchart'
const terminal = ${terminal}
const boardId = 'design'
async function read(tend, context) {
  const answer = await tend.board.read({ context, board: boardId })
  if (!('boards' in answer) || !answer.boards[boardId]) throw new Error('Missing drawing')
  return answer.boards[boardId]
}
export default defineContext({ id: 'drawing', title: 'Drawing', machine: local({terminal}), actions: {
  place: {
    description: 'Place one box beside an existing box.',
    input: { anchor: 'string', relation: 'string', newId: 'string' },
    async run(tend, input, ctx) {
      const { basedOnRevision, ...geometry } = relativePlacement(await read(tend, ctx.id), {
        anchor: input.anchor, relation: input.relation, gap: 30, alignment: 'start', size: { w: 160, h: 80 },
      })
      await tend.board.patch({ context: ctx.id, board: boardId, ops: [{op: 'add', shape: {id: input.newId, kind: 'rect', ...geometry, text: 'Work'}}] })
      return { basedOnRevision }
    },
  },
  diagram: {
    description: 'Insert an editable flowchart into this drawing.',
    input: { source: 'string', namespace: 'string' },
    async run(tend, input, ctx) {
      const plan = mermaidFlowchart(input.source, {
        destination: {context: ctx.id, board: boardId}, board: await read(tend, ctx.id),
        namespace: input.namespace, origin: {x: 600, y: 100},
      })
      await tend.board.patch(plan.patch)
      return { basedOnRevision: plan.basedOnRevision }
    },
  },
} })
`)
    await world.host.tick()
    const target = { context: "drawing", board: "design" }
    await expectOk(world, "board.patch", { ...target, ops: [
      { op: "add", shape: { id: "plan", kind: "rect", x: 100, y: 50, w: 200, h: 100, text: "Plan" } },
      { op: "add", shape: { id: "note", kind: "text", x: -200, y: -100, text: "Keep this note" } },
    ] })
    const read = async () => (await expectOk(world, "board.read", target)).boards.design
    const initial = await read()
    const placed = await expectOk(world, "actions.drawing.place", { anchor: "plan", relation: "below", newId: "implementation" })
    expect(placed.basedOnRevision).toBe(initial.revision)
    await expectOk(world, "actions.drawing.place", { anchor: "plan", relation: "rightOf", newId: "verification" })
    const positions = await read()
    expect(positions.shapes.find((shape: { id: string }) => shape.id === "implementation")).toMatchObject({ x: 100, y: 180 })
    expect(positions.shapes.find((shape: { id: string }) => shape.id === "verification")).toMatchObject({ x: 330, y: 50 })
    const source = "flowchart TD\nA[Request] --> B{Valid?}\nB -->|yes| C[Publish]\nB -->|no| D[Revise]\nD --> A"
    await expectOk(world, "actions.drawing.diagram", { source, namespace: "review" })
    const converted = await read()
    expect(converted.shapes).toHaveLength(12)
    for (const original of positions.shapes) expect(converted.shapes).toContainEqual(original)
    await expectOk(world, "board.patch", { ...target, ops: [
      { op: "set", id: "review:node:A", fields: { x: 650, text: "Edited request" } },
      { op: "set", id: "review:edge:0", fields: { text: "Check" } },
    ] })
    const edited = await read()
    expect(edited.shapes.find((shape: { id: string }) => shape.id === "review:node:A")).toMatchObject({ x: 650, text: "Edited request" })
    expect(edited.shapes.find((shape: { id: string }) => shape.id === "review:edge:0")).toMatchObject({ text: "Check" })
    for (const [name, input] of [
      ["place", { anchor: "missing", relation: "below", newId: "bad" }],
      ["diagram", { source: "flowchart TD\nA[Unsafe]\nclick A call()", namespace: "invalid" }],
      ["diagram", { source, namespace: "review" }],
    ] as const) {
      expect((await rpc(world, `actions.drawing.${name}`, input)).status).toBe(400)
      expect(await read()).toEqual(edited)
    }
  }, TEST_TIMEOUT_MS)
}
