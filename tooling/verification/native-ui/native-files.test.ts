import { afterEach, expect, test } from "bun:test"
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync, renameSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { readOwnedProbe, withStageLock } from "./native-files"

const roots: string[] = []
const temporary = () => { const root = mkdtempSync(join(tmpdir(), "tend-native-files-")); roots.push(root); return root }
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

test("stage locks exclude another owner until the asynchronous stage settles", async () => {
  const root = temporary()
  let release!: () => void
  const held = withStageLock(root, () => new Promise<void>(resolve => { release = resolve }))
  await expect(withStageLock(root, async () => {})).rejects.toThrow("Another stage")
  release()
  await held
  await withStageLock(root, async () => {})
  await expect(withStageLock(root, async () => { throw new Error("stage failed") })).rejects.toThrow("stage failed")
  await withStageLock(root, async () => {})
})

test("kernel releases the lock when its process is killed", async () => {
  const root = temporary()
  const script = join(root, "holder.ts")
  writeFileSync(script, `import { withStageLock } from ${JSON.stringify(join(import.meta.dir, "native-files.ts"))};
await withStageLock(${JSON.stringify(root)}, async () => { console.log("locked"); await Bun.sleep(30000) });`)
  const child = Bun.spawn([process.execPath, script], { stdout: "pipe", stderr: "pipe" })
  try {
    const reader = child.stdout.getReader()
    const first = await reader.read()
    expect(new TextDecoder().decode(first.value)).toBe("locked\n")
    reader.releaseLock()
    await expect(withStageLock(root, async () => {})).rejects.toThrow("Another stage")
  } finally { child.kill("SIGKILL"); await child.exited }
  await withStageLock(root, async () => {})
})

test("probe collection holds directories and rejects symlink redirection and oversize", () => {
  const root = temporary()
  const documents = join(root, "Documents")
  mkdirSync(documents)
  const path = join(documents, "tend-appearance-probe.jsonl")
  writeFileSync(path, "record\n")
  expect(readOwnedProbe(root).toString()).toBe("record\n")
  writeFileSync(path, Buffer.alloc(262145))
  expect(() => readOwnedProbe(root)).toThrow("bound")
  writeFileSync(path, "record\n")
  renameSync(documents, join(root, "outside"))
  symlinkSync(join(root, "outside"), documents)
  expect(() => readOwnedProbe(root)).toThrow()
})
