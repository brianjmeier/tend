import { expect, test } from "bun:test"
import { resolve } from "node:path"
import { readJoinedStateDocument } from "../../../apps/daemon/src/state/state-document-store"
import { closeWorlds, expectOk, region, rpc } from "../../../tests/acceptance/world"
import { openAuditWorld } from "./audit-world"
import { seedAuditStations } from "./seed"
import { prepareWaveTwoSources } from "./wave-two"
import { publishOwnedStation } from "./publish"
import type { AuditManifest } from "./serve"

test("wave-two fixture filter writes persist and the promised tunnel refusal has no draw effect", async () => {
  const world = await openAuditWorld()
  try {
    await seedAuditStations(world, resolve(import.meta.dir, "../../.."))
    const sources = await prepareWaveTwoSources(world.root, world.stationsRoot)
    const manifest = { socket: world.socketPath, scratch: world.root, stations: world.stationsRoot, state: world.stateDirectory, evidence: world.root } as AuditManifest
    await publishOwnedStation(manifest, "backlog", sources.backlog!)
    await publishOwnedStation(manifest, "tunnels", sources.tunnels!)
    const clauses = [{ project: "Navigation", status: ["prioritized"] }]
    await expectOk(world, "actions.backlog.filters", { clauses })
    expect(region(world, "backlog").filter.current).toEqual(clauses)
    await expectOk(world, "actions.backlog.saveFilters", {})
    await expectOk(world, "actions.backlog.filters", { clauses: [{ assignee: "anyone" }] })
    await expectOk(world, "actions.backlog.resetFilters", {})
    const disk = await readJoinedStateDocument(world.stateDirectory, 0) as any
    expect(disk.stations.find((station: any) => station.id === "backlog").draw.filter.current).toEqual(clauses)
    const before = region(world, "tunnels")
    const refused = await rpc(world, "actions.tunnels.open", { port: 4321 })
    expect(refused.status).toBe(400)
    expect(refused.body.error.message).toContain("Fixture refuses port 4321")
    expect(region(world, "tunnels")).toEqual(before)
    expect(await expectOk(world, "actions.tunnels.open", { port: 3000 })).toEqual({ fixture: true, acknowledgedIntent: true })
    expect(region(world, "tunnels").outcomes[0].message).toContain("no SSH tunnel")
  } finally { await closeWorlds() }
}, 60000)
