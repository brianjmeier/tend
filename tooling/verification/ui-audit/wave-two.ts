import { cp, mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { publishOwnedStation } from "./publish"
import type { AuditManifest } from "./serve"

export async function prepareWaveTwoSources(scratch: string, stations: string) {
  const prepared: Record<string, string> = {}
  for (const name of ["backlog", "tunnels"]) {
    const source = join(scratch, "qa-wave-two-" + name + "-" + crypto.randomUUID())
    await mkdir(source, { mode: 0o700 })
    await cp(join(stations, name), source, { recursive: true, dereference: true })
    prepared[name] = source
  }
  const backlog = prepared.backlog!
  const data = JSON.parse(await readFile(join(backlog, "seed.json"), "utf8"))
  data.rows[0].body = "## Expected result\n\nKeep the request readable, and show the evidence beside it.\n\n- Preserve normal prose.\n- Keep a long token inside its reading column.\n\n### Example\n\nUse `queueNotifications` for the local fixture.\n\n```ts\nexport const ready = true;\n```\n\nLong reference: https://fixture.invalid/" + "x".repeat(350)
  data.filter.choices = { assignees: [{ id: "qa-person", name: "Fixture colleague" }, { id: "qa-reviewer", name: "Fixture reviewer" }], projects: ["Tend", "Navigation", "Notification rollout"], cycles: [{ number: 17, relative: "previous" }, { number: 18, relative: "current" }, { number: 19, relative: "next" }] }
  data.filter.current = [{ assignee: "me" }]
  data.filter.saved = [{ assignee: "me" }]
  data.filter.isDefault = true
  await writeFile(join(backlog, "seed.json"), JSON.stringify(data, null, 2))
  const terminal = `const terminal = { id: "ui-audit-no-terminal", spawn() { throw new Error("No terminal or provider in this fixture") }, async alive() { return false }, async kill() {}, attach() { throw new Error("No native attachment") } };`
  await writeFile(join(backlog, "tend.station.ts"), `import { defineStation, local } from "tend";
import { filtersInput, modeInput, idInput, patchInput } from "./action-inputs";
import initial from "./seed.json";
${terminal}
let draw = initial;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const publish = async tend => { await tend.draw(draw); return {}; };
export default defineStation({ id: "backlog", title: "Backlog", machine: local({ terminal }), loop: { every: "60s", run: publish }, actions: {
  refresh: { description: "Restate the deterministic local fixture.", access: "all", input: {}, run: publish },
  filters: { description: "Select fixture filter clauses; no tracker is contacted.", access: "user", delegable: true, input: filtersInput, async run(tend, input) { draw = { ...draw, filter: { ...draw.filter, current: input.clauses, isDefault: same(input.clauses, draw.filter.saved) } }; return publish(tend); } },
  saveFilters: { description: "Save the fixture filter default.", access: "user", delegable: true, input: {}, async run(tend) { draw = { ...draw, filter: { ...draw.filter, saved: draw.filter.current, isDefault: true } }; return publish(tend); } },
  resetFilters: { description: "Restore the fixture's saved filter.", access: "user", delegable: true, input: {}, async run(tend) { draw = { ...draw, filter: { ...draw.filter, current: draw.filter.saved, isDefault: true } }; return publish(tend); } },
  setSwitch: { description: "Set a fixture lane word; starts no program.", access: "user", delegable: true, input: modeInput, async run(tend, input) { draw = { ...draw, switches: { ...draw.switches, [input.name]: input.mode } }; return publish(tend); } },
  update: { description: "Update only the fixture row draw.", access: "user", delegable: true, input: patchInput, async run(tend, input) { draw = { ...draw, rows: draw.rows.map(row => row.id === input.id ? { ...row, ...input.patch } : row) }; return publish(tend); } },
  notNow: { description: "Mute only a fixture row.", access: "user", delegable: true, input: idInput, async run(tend, input) { draw = { ...draw, rows: draw.rows.map(row => row.id === input.id ? { ...row, isMuted: true, plate: "notNow" } : row) }; return publish(tend); } },
  unmute: { description: "Restore only a fixture row.", access: "user", delegable: true, input: idInput, async run(tend, input) { draw = { ...draw, rows: draw.rows.map(row => row.id === input.id ? { ...row, isMuted: false, plate: "next" } : row) }; return publish(tend); } }
} });
`)
  await writeFile(join(prepared.tunnels!, "tend.station.ts"), `import { defineStation, local } from "tend";
import initial from "./seed.json";
${terminal}
let draw = initial;
export default defineStation({ id: "tunnels", title: "Tunnels", machine: local({ terminal }), loop: { every: "60s", async run(tend) { await tend.draw(draw) } }, actions: {
  list: { description: "Restate the local fixture tunnel draw.", access: "all", input: {}, async run(tend) { await tend.draw(draw); return {}; } },
  open: { description: "Acknowledge a private fixture intent; port 4321 refuses; no SSH is run.", access: "all", input: { port: "number" }, async run(tend, input) {
    if (!Number.isInteger(input.port) || input.port < 1024 || input.port > 65535) throw new Error("Use a whole port from 1024 to 65535.");
    if (input.port === 4321) throw new Error("Fixture refuses port 4321. Try another port.");
    draw = { ...draw, outcomes: [{ request: "open " + input.port, result: "refused", message: "Fixture acknowledged the intent; no SSH tunnel is created.", at: "2026-10-04T12:00:00.000Z" }] };
    await tend.draw(draw); return { fixture: true, acknowledgedIntent: true };
  } },
  close: { description: "Refuse an absent fixture tunnel.", access: "all", input: { port: "number" }, async run() { throw new Error("Fixture boundary: no SSH tunnel exists.") } }
} });
`)
  return prepared
}

export async function applyWaveTwoFixtures(manifest: AuditManifest) {
  const sources = await prepareWaveTwoSources(manifest.scratch, manifest.stations)
  const receipts = []
  for (const name of ["backlog", "tunnels"]) receipts.push(await publishOwnedStation(manifest, name, sources[name]!))
  await writeFile(join(manifest.scratch, ".ui-audit-wave-two.json"), JSON.stringify({ prepared: true }))
  await writeFile(join(manifest.evidence, "wave-two-fixtures.json"), JSON.stringify({ receipts, boundaries: "Opaque Markdown/filter fixture writes use the real SDK draw; all tracker and SSH behavior is explicitly doubled. Port 4321 rejects before a draw; 3000 acknowledges intent only." }, null, 2) + "\n")
  return receipts
}

if (import.meta.main) {
  const [file] = Bun.argv.slice(2)
  if (!file) throw new Error("Usage: wave-two.ts /absolute/owned-manifest.json")
  const { doctor } = await import("./serve")
  const manifest: AuditManifest = JSON.parse(await readFile(file, "utf8"))
  await doctor(manifest)
  console.log(JSON.stringify(await applyWaveTwoFixtures(manifest), null, 2))
}
