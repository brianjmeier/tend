import { expect, test } from "bun:test"
import { mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createContextSourceFingerprinter } from "./context-build"

const withContextDirectory = async (
  run: (contextDirectory: string) => Promise<void>,
) => {
  const contextDirectory = await mkdtemp(join(tmpdir(), "tend-build-"))
  try {
    await run(contextDirectory)
  } finally {
    await rm(contextDirectory, { recursive: true, force: true })
  }
}

test("an unchanged tree is answered from the stamps, without reading a byte", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const sourcePath = join(contextDirectory, "tend.context.ts")
    await writeFile(sourcePath, "export const version = 1")
    const { atime, mtime } = await stat(sourcePath)

    const fingerprint = createContextSourceFingerprinter()
    const first = await fingerprint(contextDirectory)

    // Same byte length, same modification time, different bytes. This is the
    // trade decision 7 accepted, stated out loud: the pre-check compares size
    // and mtime, so a write preserving both is invisible and the context does
    // not reload. It takes a deliberate `utimes` to produce — an editor writing
    // a file moves the mtime — and the alternative is hashing every source
    // file of every context several times a second, forever.
    await writeFile(sourcePath, "export const version = 2")
    await utimes(sourcePath, atime, mtime)

    expect(await fingerprint(contextDirectory)).toBe(first)
  })
})

test("a real edit still changes the fingerprint", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const sourcePath = join(contextDirectory, "tend.context.ts")
    await writeFile(sourcePath, "export const version = 1")

    const fingerprint = createContextSourceFingerprinter()
    const first = await fingerprint(contextDirectory)

    await writeFile(sourcePath, "export const version = 22")
    expect(await fingerprint(contextDirectory)).not.toBe(first)
  })
})

test("a touched-but-unedited file keeps its fingerprint", async () => {
  // The stamp changes, so the contents are read again — and the answer is the
  // same one, which is what keeps a `touch` from restarting a context.
  await withContextDirectory(async (contextDirectory) => {
    const sourcePath = join(contextDirectory, "tend.context.ts")
    await writeFile(sourcePath, "export const version = 1")

    const fingerprint = createContextSourceFingerprinter()
    const first = await fingerprint(contextDirectory)

    const touched = new Date(Date.now() + 5_000)
    await utimes(sourcePath, touched, touched)
    expect(await fingerprint(contextDirectory)).toBe(first)
  })
})

test("each fingerprinter caches on its own, so one runtime cannot answer for another", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const sourcePath = join(contextDirectory, "tend.context.ts")
    await writeFile(sourcePath, "export const version = 1")
    const { atime, mtime } = await stat(sourcePath)

    const first = createContextSourceFingerprinter()
    const before = await first(contextDirectory)

    await writeFile(sourcePath, "export const version = 2")
    await utimes(sourcePath, atime, mtime)

    // A fingerprinter that never saw the old tree has nothing to short-circuit
    // against, so it reads and sees the truth.
    const second = createContextSourceFingerprinter()
    expect(await second(contextDirectory)).not.toBe(before)
  })
})

test("the fingerprint follows nested sources and ignores files that are not source", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const nested = join(contextDirectory, "support")
    await writeFile(join(contextDirectory, "tend.context.ts"), "export const a = 1")
    await Bun.write(join(nested, "helper.ts"), "export const b = 1")

    const fingerprint = createContextSourceFingerprinter()
    const first = await fingerprint(contextDirectory)

    await writeFile(join(contextDirectory, "NOTES.md"), "not source")
    expect(await fingerprint(contextDirectory)).toBe(first)

    await Bun.write(join(nested, "helper.ts"), "export const b = 2")
    expect(await fingerprint(contextDirectory)).not.toBe(first)
  })
})
