import { expect, test } from "bun:test"
import { join } from "node:path"
import { closeWorlds, expectOk } from "../../../tests/acceptance/world"
import { openAuditWorld } from "./audit-world"

test("owned Connections use the production durable gateway with the LAN line off", async () => {
  const world = await openAuditWorld(undefined, { gateway: true })
  try {
    const initial = await expectOk(world, "gateway.status", {})
    expect(initial.enabled).toBe(false)
    const enabled = await expectOk(world, "gateway.configure", { enabled: true })
    expect(enabled.listening).toBe(false)
    expect(enabled.away).toBeNull()
    expect((await Bun.file(join(world.stateDirectory, "qa-phone/gateway.json")).json()).enabled).toBe(true)
    await expectOk(world, "gateway.configure", { enabled: false })
    expect((await expectOk(world, "gateway.status", {})).listening).toBe(false)
  } finally { await closeWorlds() }
}, 30000)
