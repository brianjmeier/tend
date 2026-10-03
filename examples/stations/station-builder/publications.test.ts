import { afterEach, expect, test } from "bun:test"
import { Database } from "bun:sqlite"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { StationLoadInput, StationLoadReceipt, Tend } from "tend"

import { createBuilder, digestOf } from "./builder"
import { MAXIMUM_PUBLICATION_ATTEMPTS, publicationHistory } from "./publications"
import type { BuilderDraw } from "./types"

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }) })
const receiptOf = (input: StationLoadInput): StationLoadReceipt => ({
  requestId: input.requestId, stationId: "notes", sourceDigest: "a".repeat(64), destinationName: input.destinationName,
  activation: { machine: "local", fingerprint: "published-original", revision: 7 }, viewStatus: "built",
})
const fixture = async (load: (input: StationLoadInput) => Promise<StationLoadReceipt>) => {
  const root = await mkdtemp(join(tmpdir(), "tend-builder-publications-"))
  roots.push(root)
  const draftsRoot = join(root, "drafts")
  const directory = join(draftsRoot, "notes")
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, "tend.station.ts"), 'export default { id: "notes", title: "Notes" }')
  const draws: BuilderDraw[] = []
  const tend = { draw: async (draw: BuilderDraw) => { draws.push(draw) }, stations: { load } } as unknown as Tend<BuilderDraw>
  let compiles = 0
  let nextId = 0
  const newId = () => `publication-${++nextId}`
  const owner = () => createBuilder(tend, { newId, templatesRoot: null, draftsRoot, compile: async () => { compiles += 1; return { status: "compiles" } } })
  return { root, draftsRoot, directory, owner, last: () => draws.at(-1)!, compiles: () => compiles }
}

test("intent is saved before dispatch; reload recovers original inputs before reading edited source and restores the full receipt", async () => {
  const inputs: StationLoadInput[] = []
  let pending = true
  const f = await fixture(async input => {
    inputs.push(input)
    expect(publicationHistory(f.draftsRoot).read().attempts[0]!.input).toEqual(input)
    if (pending) throw new Error("Publication outcome pending; retry the same request ID")
    return receiptOf(input)
  })
  await expect(f.owner().activate({ id: "notes" })).rejects.toThrow("Publication outcome pending")
  const originalDigest = await digestOf(f.directory)
  await writeFile(join(f.directory, "tend.station.ts"), "invalid edited source")
  pending = false
  const receipt = await f.owner().activate({ id: "notes" })
  expect(inputs).toEqual([inputs[0]!, inputs[0]!])
  expect(f.compiles()).toBe(1)
  const restarted = f.owner()
  await restarted.draw()
  expect(f.last().drafts[0]).toMatchObject({ state: "active", requestId: inputs[0]!.requestId, requestDigest: originalDigest, failure: null })
  expect(await restarted.activate({ id: "notes", requestId: inputs[0]!.requestId })).toEqual(receipt)
  expect(publicationHistory(f.draftsRoot).read().attempts[0]!.receipt).toEqual(receipt)
  expect(inputs).toHaveLength(2)
})

test("only an explicit new attempt rotates the identity, and previous attempts stay selectable after discard", async () => {
  const inputs: StationLoadInput[] = []
  let pending = true
  const f = await fixture(async input => { inputs.push(input); if (pending) throw new Error("Unconfirmed"); return receiptOf(input) })
  const builder = f.owner()
  await expect(builder.activate({ id: "notes", requestId: "original" })).rejects.toThrow("Unconfirmed")
  await writeFile(join(f.directory, "README.md"), "edited after uncertain publication")
  await expect(builder.activate({ id: "notes", requestId: "automatic-reset" })).rejects.toThrow("Only the user can start a new attempt")
  await expect(builder.activate({ id: "notes" })).rejects.toThrow("Unconfirmed")
  expect(inputs.map(input => input.requestId)).toEqual(["original", "original"])
  await expect(builder.startNewAttempt("notes")).rejects.toThrow("Unconfirmed")
  expect(inputs[2]!.requestId).not.toBe("original")
  expect(publicationHistory(f.draftsRoot).read().attempts).toHaveLength(2)
  await builder.discard("notes")
  const restarted = f.owner()
  await restarted.draw()
  expect(f.last().drafts).toEqual([])
  expect(f.last().publications?.map(attempt => attempt.requestId)).toEqual(["original", inputs[2]!.requestId])
  pending = false
  expect(await restarted.activate({ id: "notes", requestId: "original" })).toEqual(receiptOf(inputs[0]!))
  expect(inputs[3]).toEqual(inputs[0])
  expect(f.compiles()).toBe(2)
  expect(f.last().drafts).toEqual([])
})

test("a receipt save failure leaves the original intent recoverable on restart", async () => {
  const inputs: StationLoadInput[] = []
  let refuseSave = true
  const f = await fixture(async input => {
    inputs.push(input)
    if (refuseSave) {
      const db = new Database(join(f.draftsRoot, ".builder", "publications.sqlite"))
      try { db.exec("CREATE TRIGGER refuse_receipt BEFORE UPDATE ON attempts BEGIN SELECT RAISE(FAIL, 'receipt write refused'); END") }
      finally { db.close() }
    }
    return receiptOf(input)
  })
  await expect(f.owner().activate({ id: "notes" })).rejects.toThrow("receipt write refused")
  expect(publicationHistory(f.draftsRoot).read().attempts[0]!.receipt).toBeNull()
  const db = new Database(join(f.draftsRoot, ".builder", "publications.sqlite"))
  try { db.exec("DROP TRIGGER refuse_receipt") } finally { db.close() }
  refuseSave = false
  expect(await f.owner().activate({ id: "notes" })).toEqual(receiptOf(inputs[0]!))
  expect(inputs).toEqual([inputs[0]!, inputs[0]!])
})

test("the user's new attempt can publish a correction without erasing a previous refusal", async () => {
  const inputs: StationLoadInput[] = []
  const f = await fixture(async input => {
    inputs.push(input)
    if (input.requestId === "refused-original") throw new Error("The original source was refused")
    return receiptOf(input)
  })
  const builder = f.owner()
  await expect(builder.activate({ id: "notes", requestId: "refused-original" })).rejects.toThrow("original source was refused")
  await writeFile(join(f.directory, "README.md"), "Corrected source")
  const receipt = await builder.startNewAttempt("notes")
  expect(inputs[1]!.operation).toEqual({ kind: "create" })
  expect(receipt.requestId).not.toBe("refused-original")
  await expect(f.owner().activate({ id: "notes", requestId: "refused-original" })).rejects.toThrow("original source was refused")
  expect(f.last().drafts[0]!.activation?.requestId).toBe(receipt.requestId)
  expect(publicationHistory(f.draftsRoot).read().attempts[0]!.failure).toBe("The original source was refused")
})

test("concurrent owners cannot start or discard an in-flight publication", async () => {
  let finish!: (receipt: StationLoadReceipt) => void
  const inputs: StationLoadInput[] = []
  const f = await fixture(input => { inputs.push(input); return new Promise(resolve => { finish = resolve }) })
  const running = f.owner().activate({ id: "notes" })
  while (inputs.length === 0) await Bun.sleep(1)
  try {
    await expect(f.owner().startNewAttempt("notes")).rejects.toThrow("Another builder action owns publication recovery")
    await expect(f.owner().discard("notes")).rejects.toThrow("Another builder action owns publication recovery")
    expect(inputs).toHaveLength(1)
    expect(await readFile(join(f.directory, "tend.station.ts"), "utf8")).toContain('id: "notes"')
  } finally { finish(receiptOf(inputs[0]!)); await running }
})

test("the history bound refuses before dispatch without evicting recovery identities", async () => {
  const inputs: StationLoadInput[] = []
  const f = await fixture(async input => { inputs.push(input); return receiptOf(input) })
  const history = publicationHistory(f.draftsRoot)
  for (let index = 0; index < MAXIMUM_PUBLICATION_ATTEMPTS; index += 1) {
    history.begin({
      draft: { id: "notes", title: "Notes", template: null, directory: f.directory },
      input: { requestId: `retained-${index}`, source: { machine: "local", directory: f.directory }, destinationName: "notes", operation: { kind: "create" } },
      digest: "d".repeat(64), receipt: null, failure: "Unconfirmed",
    })
  }
  await expect(f.owner().startNewAttempt("notes")).rejects.toThrow("No history was removed and no new request was sent")
  expect(inputs).toHaveLength(0)
  expect(history.read().attempts).toHaveLength(MAXIMUM_PUBLICATION_ATTEMPTS)
  await f.owner().activate({ id: "notes", requestId: "retained-0" })
  expect(inputs[0]!.requestId).toBe("retained-0")
})

test("process death releases exclusion but retains the pre-dispatch intent", async () => {
  const inputs: StationLoadInput[] = []
  const f = await fixture(async input => { inputs.push(input); return receiptOf(input) })
  const script = join(f.root, "publishing.ts")
  await writeFile(script, `import { createBuilder } from ${JSON.stringify(join(import.meta.dir, "builder.ts"))}
    const builder = createBuilder({ draw: async () => {}, stations: { load: async input => {
      process.stdout.write(JSON.stringify(input) + "\\n")
      await Bun.sleep(60000)
      throw new Error("not settled")
    } } } as any, { newId: () => "interrupted-publication", templatesRoot: null, draftsRoot: ${JSON.stringify(f.draftsRoot)}, compile: async () => ({ status: "compiles" }) })
    await builder.activate({ id: "notes" })
  `)
  const child = Bun.spawn([process.execPath, script], { stdout: "pipe", stderr: "pipe" })
  const errors = new Response(child.stderr).text()
  const reader = child.stdout.getReader()
  let output = ""
  try {
    while (!output.includes("\n")) {
      const chunk = await reader.read()
      if (chunk.done) throw new Error(await errors)
      output += new TextDecoder().decode(chunk.value)
    }
  } finally {
    reader.releaseLock()
    child.kill("SIGKILL")
    await child.exited
    await errors
  }
  const original = JSON.parse(output.trim()) as StationLoadInput
  await rm(f.directory, { recursive: true })
  expect(await f.owner().activate({ id: "notes" })).toEqual(receiptOf(original))
  expect(inputs).toEqual([original])
  expect(f.compiles()).toBe(0)
})
