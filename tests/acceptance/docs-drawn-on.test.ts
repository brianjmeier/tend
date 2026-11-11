import { afterEach, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { SessionRecord } from "../../apps/daemon/src/state/state-document"
import { testClock } from "../../packages/protocol/src/test-clock"
import { TEST_TIMEOUT_MS, closeWorlds, expectOk, openWorld, rpc, installTerminal } from "./world"

afterEach(closeWorlds)

test("the person revises a doc label, marks its row, and sends one durable batch to its agent", async () => {
  const world = await openWorld({ clock: testClock({ startsAt: 1000000000000 }) })
  const session: SessionRecord = {
    id: "sess-docs", callsign: "docs", identityRevision: 0, displayName: "Docs", alive: true, machine: "local", terminal: "fixture", terminalSessionId: null, token: "d".repeat(32), launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: "/fixture/docs.jsonl", summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } },
  }
  const directory = join(world.stationsRoot, "docs")
  await mkdir(directory)
  const fixture = await installTerminal(world, directory)
  await writeFile(join(directory, "tend.station.ts"), `import { defineStation, local } from "tend"
${fixture.import}export default defineStation({ starterBoard: "blank", childRoles: [], id: "docs", title: "Docs", machine: local({ terminal: ${fixture.terminal} }), actions: {} })`)
  await world.host.tick()
  await world.writer.write(document => ({ ...document, stations: document.stations.map(station => station.id === "docs" ? { ...station, sessions: [...station.sessions, session] } : station) }))
  await world.sessions.verbsFor("docs").mintGrant!({ sessionId: session.id, for: "session", resources: [session.id], operations: ["board.read", "board.comments.list"], epoch: "docs" })
  const on = { session: session.id, board: "review" }
  await expectOk(world, "board.patch", { ...on, create: true, ops: [
    { op: "add", shape: { id: "doc", kind: "html", x: 100, y: 200, w: 744, h: 700, html: '<h1 id="title">Before</h1><p id="row">Row 3806</p>' } },
    { op: "add", shape: { id: "ink", kind: "path", points: [{ x: 4, y: 5 }, { x: 40, y: 5 }], anchor: { page: "doc", element: "row" }, placement: { x: 32, y: 180, scale: 1 } } },
    { op: "mark", id: "ink", part: "shape", quote: { selector: "#row", text: "Row 3806" } },
  ] })
  await expectOk(world, "board.patch", { ...on, expectedRevision: 1, ops: [{ op: "edit", id: "doc", element: "title", before: "Before", after: "<After> & true" }] })
  const drafts = await expectOk(world, "board.comments.list", on, session.token)
  expect(drafts.boards.review.comments).toEqual([])
  const stale = await rpc(world, "board.patch", { ...on, expectedRevision: 1, ops: [{ op: "edit", id: "doc", element: "title", before: "Before", after: "Stale" }] })
  expect(stale.status).not.toBe(200)
  await expectOk(world, "board.comments.send", { ...on, to: session.id })
  const sent = await expectOk(world, "board.comments.list", on, session.token)
  expect(sent.boards.review.comments.map((comment: { state: string }) => comment.state)).toEqual(["sent", "sent"])
  const heard = world.writer.current().stations.flatMap(station => station.sessions).find(held => held.id === session.id)!.mail!.messages[0]!.body
  expect(heard).toContain('[tend board comments] 2 comments')
  expect(heard).toContain('edited: {"selector":"#title","before":"Before","after":"<After> & true"}')
  expect(heard).toContain('marked: {"shape":"ink","selector":"#row","text":"Row 3806"}')
  await world.restart()
  const read = await expectOk(world, "board.read", on)
  expect(read.boards.review.shapes.find((shape: { id: string }) => shape.id === "doc").html).toBe('<h1 id="title">&lt;After&gt; &amp; true</h1><p id="row">Row 3806</p>')
  expect(world.writer.current().stations.flatMap(station => station.sessions).find(held => held.id === session.id)!.mail!.messages[0]!.body).toBe(heard)
}, TEST_TIMEOUT_MS)
