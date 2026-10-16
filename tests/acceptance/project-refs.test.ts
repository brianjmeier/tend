import { afterEach, expect, test } from "bun:test"
import { join } from "node:path"

import { closeWorlds, expectOk, installStation, openWorld, sessionById, TEST_TIMEOUT_MS } from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)
  test("a session wearing a project keeps it, once, through two moves, and a peer on the project finds it in the station it stands in", async () => {
    const world = await openWorld()
    for (const station of ["asker", "shells", "answerer"] as const) await installStation(world, station)
    const launch = { executable: world.dependencies.runtimeExecutable, args: [join(import.meta.dir, "fixtures/idle-process.ts")] }
    const project = { kind: "project", id: "p-namer", target: { station: "backlog", desk: "project:p-namer" } }
    const ticket = { kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }
    const builder = await expectOk(world, "sessions.spawn", { stationId: "asker", displayName: "Build THE-1", refs: [ticket, project], launch })
    const peer = await expectOk(world, "sessions.spawn", { stationId: "answerer", displayName: "Spec THE-2", refs: [{ kind: "ticket", id: "THE-2" }, project], launch })

    await expectOk(world, "sessions.move", { id: builder.id, stationId: "shells" })
    await expectOk(world, "sessions.move", { id: builder.id, stationId: "answerer" })

    expect(sessionById(world, builder.id)).toMatchObject({ stationId: "answerer", refs: [ticket, project] })
    const found = await expectOk(world, "sessions.peers", { ref: { kind: "project", id: "p-namer" } }, sessionById(world, peer.id).token)
    expect(found.sessions).toMatchObject([{ id: builder.id, refs: [ticket, project], station: { id: "answerer" }, archived: false }])
  }, TEST_TIMEOUT_MS)

  test("mail between two sessions on a project is read back by either, and mail from a session off the project is not", async () => {
    const world = await openWorld()
    for (const station of ["asker", "answerer"] as const) await installStation(world, station)
    const launch = { executable: world.dependencies.runtimeExecutable, args: [join(import.meta.dir, "fixtures/idle-process.ts")] }
    const project = { kind: "project", id: "p-thread", target: { station: "backlog", desk: "project:p-thread" } }
    const builder = await expectOk(world, "sessions.spawn", { stationId: "asker", displayName: "Build THE-1", refs: [project], launch })
    const spec = await expectOk(world, "sessions.spawn", { stationId: "answerer", displayName: "Spec THE-2", refs: [project], launch })
    const stranger = await expectOk(world, "sessions.spawn", { stationId: "answerer", displayName: "Elsewhere", launch })
    const tokenOf = (id: string) => sessionById(world, id).token

    await expectOk(world, "sessions.send", { requestId: "schema-note", id: spec.id, body: "THE-2 assumes the old schema", delivery: "steer", when: "now" }, tokenOf(builder.id))
    await expectOk(world, "sessions.send", { requestId: "revised-reply", id: builder.id, body: "revised, thanks", delivery: "queue", when: "now" }, tokenOf(spec.id))
    await expectOk(world, "sessions.send", { requestId: "stranger-note", id: spec.id, body: "not on the project", delivery: "queue", when: "now" }, tokenOf(stranger.id))

    const ask = { ref: { kind: "project", id: "p-thread" }, before: null, limit: 32 }
    const thread = await expectOk(world, "sessions.mailAmong", ask, tokenOf(spec.id))
    expect(thread.older).toBeNull()
    expect(thread.messages).toHaveLength(2)
    expect(thread.messages).toEqual(expect.arrayContaining([
      expect.objectContaining({ from: { id: builder.id, callsign: expect.any(String) }, to: { id: spec.id, callsign: expect.any(String) }, delivery: "steer", body: "THE-2 assumes the old schema" }),
      expect.objectContaining({ from: { id: spec.id, callsign: expect.any(String) }, to: { id: builder.id, callsign: expect.any(String) }, delivery: "queue", body: "revised, thanks" }),
    ]))
    expect(await expectOk(world, "sessions.mailAmong", ask, tokenOf(builder.id))).toMatchObject({ messages: thread.messages.map(({ id }: { id: string }) => ({ id })) })
  }, TEST_TIMEOUT_MS)

  test("a project's lead, wearing the project beside the lead's role, is its peers' peer: they list it, and its mail is in the project's thread", async () => {
    const world = await openWorld()
    for (const station of ["asker", "answerer"] as const) await installStation(world, station)
    const launch = { executable: world.dependencies.runtimeExecutable, args: [join(import.meta.dir, "fixtures/idle-process.ts")] }
    const desk = { station: "answerer", desk: "project:p-lead" }
    const project = { kind: "project", id: "p-lead", target: desk }
    const builder = await expectOk(world, "sessions.spawn", { stationId: "asker", displayName: "Build THE-1", refs: [project], launch })
    const lead = await expectOk(world, "sessions.spawn", { stationId: "answerer", displayName: "Lead · p-lead", refs: [project, { kind: "project-lead", id: "p-lead", target: desk }], launch })
    const tokenOf = (id: string) => sessionById(world, id).token

    const found = await expectOk(world, "sessions.peers", { ref: { kind: "project", id: "p-lead" } }, tokenOf(builder.id))
    expect(found.sessions).toMatchObject([{ id: lead.id, station: { id: "answerer" } }])
    await expectOk(world, "sessions.send", { requestId: "lead-note", id: builder.id, body: "the payload moved to ISO dates", delivery: "steer", when: "now" }, tokenOf(lead.id))
    const thread = await expectOk(world, "sessions.mailAmong", { ref: { kind: "project", id: "p-lead" }, before: null, limit: 32 }, tokenOf(builder.id))
    expect(thread.messages).toEqual([expect.objectContaining({ from: { id: lead.id, callsign: expect.any(String) }, to: { id: builder.id, callsign: expect.any(String) }, body: "the payload moved to ISO dates" })])
  }, TEST_TIMEOUT_MS)
}
