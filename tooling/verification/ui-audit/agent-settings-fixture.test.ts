import { expect, test } from "bun:test"
import { join, resolve } from "node:path"
import { closeWorlds, expectOk } from "../../../tests/acceptance/world"
import { tendiesOfRole } from "../../../apps/daemon/src/state/tendies"
import { decodeAgentPolicyListing } from "../../../packages/protocol/src/agents-wire"
import { openAuditWorld } from "./audit-world"
import { prepareWorkersFixture } from "./workers-fixture"
import { prepareOwnedAgentPolicy } from "./agent-settings-fixture"

test("owned agent settings use the real private policy writer with an explicit model port double", async () => {
  const world = await openAuditWorld(undefined, { agentSettings: true })
  try {
    await prepareWorkersFixture({ repo: resolve(import.meta.dir, "../../.."), scratch: world.root, directory: join(world.stationsRoot, "workers"), executable: process.execPath })
    await world.host.tick()
    const listing = decodeAgentPolicyListing(await expectOk(world, "agents.policy", {}))
    expect(listing.hosts[0]!.stations[0]!.programs[0]!.id).toBe("fake-agent")
    expect(listing.hosts[0]!.accounts).toEqual([])
    await expectOk(world, "agents.configure", { machine: listing.hosts[0]!.machine, default: { program: "fake-agent", model: { modelId: "fake-2" } } })
    expect(world.writer.current().agents?.default).toEqual({ program: "fake-agent", model: { modelId: "fake-2" } })
    expect(decodeAgentPolicyListing(await expectOk(world, "agents.policy", {})).hosts[0]!.default?.model).toEqual({ modelId: "fake-2" })
    expect((await expectOk(world, "credentials.list", {})).hosts[0].credentials).toEqual([])
    expect(tendiesOfRole(world.writer.current(), world.writer.current().stations[0]!.id)).toEqual([])
    const unknown = await prepareOwnedAgentPolicy(world, "configured", "unknown")
    expect((await unknown.policy()).stations[0]!.programs[0]!.catalog).toMatchObject({ status: "unavailable" })
    const fallback = await prepareOwnedAgentPolicy(world, "fallback")
    expect((await fallback.policy()).ladders.default?.rungs).toHaveLength(2)
    expect(tendiesOfRole(world.writer.current(), world.writer.current().stations[0]!.id)).toEqual([])
  } finally { await closeWorlds() }
}, 60000)
