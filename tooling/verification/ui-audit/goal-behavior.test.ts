import { expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { closeWorlds, expectOk, rpc } from "../../../tests/acceptance/world"
import { openAuditWorld } from "./audit-world"
import { prepareGoalBehavior } from "./goal-behavior"

test("Goal behavior control refuses before commit and bounds pending work through the real action path", async () => {
  const world = await openAuditWorld()
  try {
    const directory = join(world.stationsRoot, "goal-proof")
    await mkdir(directory)
    await writeFile(join(directory, "tend.station.ts"), `import { defineStation, local } from "tend"; const terminal={id:"qa",spawn(){throw new Error("No program")},async alive(){return false},async kill(){},attach(){throw new Error("No attach")}};let goals=[];export default defineStation({ starterBoard: "blank", childRoles: [], id:"goal-proof",title:"Goal proof",machine:local({terminal}),actions:{createGoal:{description:"Create a fixture Goal",access:"all",input:{line:"string"},async run(tend,input){goals=[...goals,input.line];await tend.draw({goals});return {}}}}});`)
    await prepareGoalBehavior(directory)
    await world.host.tick()
    await expectOk(world, "actions.goal-proof.qaGoalBehavior", { mode: "refuse" })
    expect((await rpc(world, "actions.goal-proof.createGoal", { line: "Refused goal" })).body.error.message).toContain("Keep the draft")
    expect(world.writer.current().stations[0]!.draw).toBeNull()
    await expectOk(world, "actions.goal-proof.qaGoalBehavior", { mode: "delayed" })
    const pending = expectOk(world, "actions.goal-proof.createGoal", { line: "Accepted later" })
    await Bun.sleep(50)
    expect(world.writer.current().stations[0]!.draw).toBeNull()
    await pending
    expect(world.writer.current().stations[0]!.draw).toEqual({ goals: ["Accepted later"] })
  } finally { await closeWorlds() }
}, 30000)
