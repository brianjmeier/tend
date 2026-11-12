import { expect, test } from "bun:test"
import { mkdtemp, readFile, realpath } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { closeWorlds, expectOk, openWorld, until } from "../../../tests/acceptance/world"
import { seedAuditStations } from "./seed"
import { readJoinedStateDocument } from "../../../apps/daemon/src/state/state-document-store"
import { tendiesIn } from "../../../apps/daemon/src/state/tendies"

test("owned copied views activate, local writes persist, and requests survive this world's restart", async () => {
  const repo = resolve(import.meta.dir, "../../..")
  const world = await openWorld()
  try {
    await seedAuditStations(world, repo)
    await until("fixture station draws", () => {
      const stations = world.writer.current().stations
      expect(stations.map(station => station.id).sort()).toEqual(["backlog", "retrospective", "tunnels"])
      expect(stations.flatMap(station => station.conditions)).toEqual([])
      return stations.every(station => station.view !== null && station.draw !== null) ? true : undefined
    })
    expect(await readFile(join(world.stationsRoot, "backlog/desk.tsx"), "utf8")).toBe(await readFile(join(repo, "examples/stations/brian/stations/backlog/desk.tsx"), "utf8"))
    const accepted = await expectOk(world, "actions.tunnels.open", { port: 3000 })
    expect(accepted).toEqual({ fixture: true })
    const disk = await readJoinedStateDocument(world.stateDirectory, 0) as any
    expect(disk.stations.find((station: any) => station.id === "tunnels").draw.outcomes[0]).toMatchObject({ request: "open 3000", result: "refused", message: "Fixture boundary: no SSH tunnel is created." })
    await expectOk(world, "requests.open", { id: "qa-isolation-request", to: "backlog", kind: "fixture", input: { goal: "Keep this private durable request" } })
    await world.restart()
    const restored = await expectOk(world, "requests.list", { id: "qa-isolation-request" })
    expect(restored.requests[0]).toMatchObject({ to: "backlog", outcome: { state: "pending" } })
    expect(tendiesIn(world.writer.current())).toEqual([])
    await expectOk(world, "requests.settle", { id: "qa-isolation-request", refusal: "Isolated QA refusal" })
    const settled = await expectOk(world, "requests.list", { id: "qa-isolation-request" })
    expect(settled.requests[0].outcome).toMatchObject({ state: "refused", by: { kind: "user" }, refusal: "Isolated QA refusal" })
  } finally {
    await closeWorlds()
  }
}, 60000)

test("a served harness owns SIGTERM and completes its daemon and socket cleanup", async () => {
  const evidence = await realpath(await mkdtemp(join(tmpdir(), "tend-ui-audit-stop-proof-")))
  const child = Bun.spawn([process.execPath, join(import.meta.dir, "serve.ts"), "serve"], { env: { PATH: "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: tmpdir(), VERIFY_TEND_EVIDENCE: evidence }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const output = Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()])
  let exited = false
  void child.exited.then(() => { exited = true })
  try {
    await until("subprocess launch manifest", async () => {
      if (exited) throw new Error("The fixture exited before readiness: " + (await output).join("\n"))
      return readFile(join(evidence, "launch.json"), "utf8").then(text => JSON.parse(text), () => undefined)
    })
    child.kill("SIGTERM")
    expect(await child.exited).toBe(0)
    expect(JSON.parse(await readFile(join(evidence, "cleanup.json"), "utf8"))).toEqual({ scratchRemoved: true, socketRemoved: true, errors: [] })
  } finally {
    if (!exited) child.kill("SIGKILL")
    await child.exited
    await output
  }
}, 60000)
