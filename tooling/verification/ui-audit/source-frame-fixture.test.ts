import { expect, test } from "bun:test"
import { join } from "node:path"
import { closeWorlds, expectOk, region, until } from "../../../tests/acceptance/world"
import { tendiesOfRole } from "../../../apps/daemon/src/state/tendies"
import { openAuditWorld } from "./audit-world"
import { prepareSourceFrameFixture } from "./source-frame-fixture"

test("source fixture emits authored preparing/empty DTOs and the real daemon loop frame", async () => {
  const world = await openAuditWorld()
  try {
    await prepareSourceFrameFixture(join(world.stationsRoot, "qa-source"), world.stateDirectory)
    await world.host.tick()
    await expectOk(world, "actions.qa-source.qaSourceState", { state: "preparing" })
    await until("preparing source DTO", () => region(world, "qa-source")?.state === "preparing" ? true : undefined)
    expect(region(world, "qa-source").rows).toEqual([])
    await expectOk(world, "actions.qa-source.qaSourceState", { state: "failed" })
    await until("real loop-failing frame", () => world.writer.current().stations[0]!.conditions.some(condition => condition.kind === "loop-failing") ? true : undefined)
    expect(world.writer.current().stations[0]!.conditions[0]!.detail).toContain("no external service")
    await expectOk(world, "actions.qa-source.qaSourceState", { state: "empty" })
    await until("ordinary loop recovery", () => region(world, "qa-source")?.state === "empty" && world.writer.current().stations[0]!.conditions.length === 0 ? true : undefined)
    expect(tendiesOfRole(world.writer.current(), world.writer.current().stations[0]!.id)).toEqual([])
    expect((await expectOk(world, "credentials.list", {})).hosts[0].credentials[0].name).toBe("UI_AUDIT_TOKEN")
    await expectOk(world, "actions.qa-source.qaModelCatalog", { mode: "unknown" })
    expect(await Bun.file(join(world.stateDirectory, "qa-model-catalogue.json")).json()).toEqual({ mode: "unknown" })
  } finally { await closeWorlds() }
}, 30000)
