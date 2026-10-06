import { expect, test } from "bun:test"
import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { closeWorlds, expectOk } from "../../../tests/acceptance/world"
import { openAuditWorld } from "./audit-world"
import { publishOwnedStation } from "./publish"
import type { AuditManifest } from "./serve"

test("the QA settings routes use the real host schema and persist through its configure owner", async () => {
  const world = await openAuditWorld()
  try {
    const directory = join(world.stationsRoot, "settings-proof")
    await mkdir(directory)
    await writeFile(join(directory, "tend.station.ts"), `import { defineStation, local, setting } from "tend"; const terminal = { id:"qa", spawn(){throw new Error("No process")},async alive(){return false},async kill(){},attach(){throw new Error("No attach")} }; export default defineStation({id:"settings-proof",title:"Settings proof",machine:local({terminal}),settings:{hours:setting.text({title:"Working hours",default:"09:00–17:00"})}});`)
    await world.host.tick()
    const catalog = await expectOk(world, "stations.list", {})
    expect(catalog.directory).toBe(world.stationsRoot)
    expect(catalog.stations[0].settings.schema.hours.title).toBe("Working hours")
    await expectOk(world, "stations.configure", { name: "settings-proof", values: { hours: "10:00–18:00" } })
    expect(JSON.parse(await readFile(join(directory, "settings.json"), "utf8"))).toEqual({ hours: "10:00–18:00" })
    const pending = world.writer.current().stations[0]!.pendingVersion!
    await world.host.reload("settings-proof", pending.fingerprint)
    expect((await expectOk(world, "stations.list", {})).stations[0].settings.values.hours).toBe("10:00–18:00")
  } finally { await closeWorlds() }
}, 30000)

test("an owned restart re-admits real file settings after an SDK source replacement", async () => {
  const world = await openAuditWorld()
  try {
    const directory = join(world.stationsRoot, "settings-proof")
    await mkdir(directory)
    const source = `import { defineStation, local, setting } from "tend"; const terminal = { id:"qa", spawn(){throw new Error("No process")},async alive(){return false},async kill(){},attach(){throw new Error("No attach")} }; export default defineStation({id:"settings-proof",title:"Settings proof",machine:local({terminal}),settings:{zone:setting.text({title:"Zone"}),hours:setting.text({title:"Working hours",default:"09:00–17:00"}),wrapUp:setting.text({title:"Wrap up",default:""}),repository:setting.text({title:"Repository",default:""})}});`
    const values = { zone: "America/Argentina/Buenos_Aires", hours: "09:00–17:00", wrapUp: "16:00", repository: "tend" }
    await writeFile(join(directory, "tend.station.ts"), source)
    await writeFile(join(directory, "settings.json"), JSON.stringify(values))
    await world.host.tick()
    expect((await expectOk(world, "stations.list", {})).stations[0].settings.values).toEqual(values)
    const replacement = join(world.root, "settings-replacement")
    await cp(directory, replacement, { recursive: true })
    await writeFile(join(replacement, "tend.station.ts"), source.replace('title:"Settings proof"', 'title:"Settings proof published"'))
    const manifest = { socket: world.socketPath, scratch: world.root, stations: world.stationsRoot, state: world.stateDirectory, evidence: world.root } as AuditManifest
    await publishOwnedStation(manifest, "settings-proof", replacement)
    const afterSource = (await expectOk(world, "stations.list", {})).stations[0]
    expect(afterSource.title).toBe("Settings proof published")
    expect(JSON.parse(await readFile(join(directory, "settings.json"), "utf8"))).toEqual(values)
    await world.restart()
    const restored = (await expectOk(world, "stations.list", {})).stations[0]
    expect(restored.settings.values).toEqual(values)
    expect(restored.settings.file).toBe(join(directory, "settings.json"))
    console.log(JSON.stringify({ ownedSourceReplacementCachedValues: afterSource.settings.values, ordinaryOwnerRestartRestoredValues: restored.settings.values, realFileReadNoCatalogueOverride: true }))
  } finally { await closeWorlds() }
}, 60000)
