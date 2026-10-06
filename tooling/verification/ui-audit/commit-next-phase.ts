import assert from "node:assert/strict"
import { readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { doctor } from "./serve"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const plan = JSON.parse(await readFile(file, "utf8"))
await doctor(plan.predecessor)
const state = JSON.parse(await readFile(join(plan.predecessor.state, "state-document.json"), "utf8"))
for (const expected of plan.expected.stations) assert.deepEqual(state.stations.find((station: { id: string }) => station.id === expected.id)?.draw, expected.draw, `${expected.id} draw moved since preparation; re-plan before replacement`)
await writeFile(join(plan.predecessor.scratch, ".ui-audit-next-phase.json"), JSON.stringify(plan.profile, null, 2) + "\n", { mode: 0o600 })
console.log("Committed only the owned next-boot capability profile; prepare/join the exact old owner before replacing it.")
