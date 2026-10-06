import assert from "node:assert/strict"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { callOwned, publishOwnedStation } from "./publish"
import { doctor, type AuditManifest } from "./serve"

const [file] = Bun.argv.slice(2)
assert.ok(file)
const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
await doctor(manifest)
const before = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
const station = before.stations.find((station: { id: string }) => station.id === "qa-source")
assert.ok(station?.draw)
const source = join(manifest.scratch, "qa-source-outgoing-" + crypto.randomUUID())
await mkdir(source, { mode: 0o700 })
await cp(join(manifest.stations, "qa-source"), source, { recursive: true, dereference: true })
const view = await readFile(join(source, "tend.view.tsx"))
const entryFile = join(source, "tend.station.ts")
let entry = await readFile(entryFile, "utf8")
assert.ok(entry.includes('credentials:["UI_AUDIT_TOKEN"]'))
assert.ok(entry.includes('let state="ready";'))
entry = entry.replace('let state="ready";', `let state=${JSON.stringify(station.draw.state)};`)
if (!entry.includes("qaOutgoing:")) {
  assert.ok(entry.includes("actions:{"))
  entry = entry.replace("actions:{", 'actions:{qaOutgoing:{description:"Open a real durable request from this owned station to Backlog; no external work is performed.",access:"user",delegable:true,input:{},async run(tend){return tend.requests.open({to:"backlog",kind:"fixture",input:{goal:"Keep private next result visible"},id:"qa-outgoing-before"});}},')
}
new Bun.Transpiler({ loader: "ts" }).transformSync(entry)
await writeFile(entryFile, entry)
const receipt = await publishOwnedStation(manifest, "qa-source", source)
const outgoing = await callOwned(manifest, "actions.qa-source.qaOutgoing", {})
const requests = await callOwned(manifest, "requests.list", { stationId: "qa-source" })
const after = JSON.parse(await readFile(join(manifest.state, "state-document.json"), "utf8"))
assert.deepEqual(after.stations.find((station: { id: string }) => station.id === "qa-source").draw, station.draw)
assert.deepEqual(await readFile(join(manifest.stations, "qa-source/tend.view.tsx")), view)
assert.deepEqual(after.agents, before.agents)
const proof = { receipt, outgoing, requests, sourceViewAndDrawPreserved: true, credentialDeclarationPreserved: true, policyPreserved: true, boundary: "Normal authored station SDK request; local fixture receiver only, no external messages/provider/grants." }
await writeFile(join(manifest.evidence, "source-outgoing-fixture.json"), JSON.stringify(proof, null, 2) + "\n")
console.log(JSON.stringify(proof, null, 2))
