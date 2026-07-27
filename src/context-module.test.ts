import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, utimes, writeFile } from "node:fs/promises"
import { statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import {
  buildContextModule,
  contextRuntimeValueExports,
  createContextSourceFingerprinter,
  loadContextModule,
} from "./context-module"

const repositoryRoot = resolve(import.meta.dir, "..")

/** A timestamp nothing else moves, so a stamp comparison stays exact. */
const pinnedTime = new Date("2026-07-26T00:00:00.000Z")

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

/**
 * The module `"tend"` resolves to, read off the tsconfig that declares it
 * rather than named here — so the ratchet below breaks if the mapping moves
 * and the bundler's injection list does not follow.
 */
const mappedTendModule = async (tsconfigPath: string): Promise<string> => {
  const source = await readFile(join(repositoryRoot, tsconfigPath), "utf8")
  const mapping = /"tend"\s*:\s*\[\s*"([^"]+)"\s*\]/.exec(source)
  if (mapping?.[1] === undefined) {
    throw new Error(`${tsconfigPath} no longer maps "tend" at anything`)
  }
  return join(repositoryRoot, mapping[1])
}

test("the names a context receives from `tend` are the mapped module's value exports", async () => {
  // Both configs map the package: the outer one is what `check-types` reads,
  // the inner one is what `bun test` resolves example contexts through.
  const mapped = await Promise.all([
    mappedTendModule("examples/tsconfig.json"),
    mappedTendModule("examples/contexts/tsconfig.json"),
  ])
  expect(new Set(mapped).size).toBe(1)

  const surface: Record<string, unknown> = await import(mapped[0]!)
  expect(Object.keys(surface).sort()).toEqual([
    ...contextRuntimeValueExports,
  ].sort())
})

test("a context importing a name `tend` does not export is told which name", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const entryPath = join(contextDirectory, "tend.context.ts")
    await writeFile(
      entryPath,
      [
        `import { ContextCommandError, defineContext } from "tend"`,
        `export default defineContext({ id: "x", title: "X" })`,
        `export const unused = ContextCommandError`,
      ].join("\n"),
    )

    const failure = await buildContextModule(entryPath).then(
      () => undefined,
      (error: unknown) => error,
    )

    expect(failure).toBeInstanceOf(Error)
    // Bun's own sentence, not a sentence about Bun: it names the symbol the
    // author got wrong, which is the entire reason to pass it through.
    expect((failure as Error).message).toContain("No matching export")
    expect((failure as Error).message).toContain("ContextCommandError")
  })
})

test("a context that throws while evaluating is quoted, not summarised", async () => {
  // A context command is declared during module evaluation, so a rejected
  // command id lands here rather than at the bundler. This is the fact an
  // author needs and the one a summary destroys: "context entry could not be
  // loaded" reads the same for a typo'd id, a missing file, and a bad import.
  await withContextDirectory(async (contextDirectory) => {
    const artifactPath = join(contextDirectory, "context.mjs")
    await writeFile(
      artifactPath,
      `throw new Error("A context command id has to be usable as a tool name. \\\`sync report\\\` is not.")`,
    )

    const failure = await loadContextModule(artifactPath).then(
      () => undefined,
      (error: unknown) => error,
    )

    expect(failure).toBeInstanceOf(Error)
    expect((failure as Error).message).toContain(
      "A context command id has to be usable as a tool name.",
    )
    expect((failure as Error).message).toContain("sync report")
  })
})

test("failing to build and failing to run the top level stay different sentences", async () => {
  // An author has two very different jobs depending on which of these it is,
  // so passing the underlying error through must not collapse them into one.
  await withContextDirectory(async (contextDirectory) => {
    const entryPath = join(contextDirectory, "tend.context.ts")
    await writeFile(entryPath, `import { nope } from "tend"\nexport default nope`)
    const buildFailure = await buildContextModule(entryPath).then(
      () => undefined,
      (error: unknown) => error as Error,
    )

    const artifactPath = join(contextDirectory, "context.mjs")
    await writeFile(artifactPath, `throw new Error("top level said no")`)
    const loadFailure = await loadContextModule(artifactPath).then(
      () => undefined,
      (error: unknown) => error as Error,
    )

    expect(buildFailure?.message).toContain("context build failed")
    expect(loadFailure?.message).toContain("context entry could not be loaded")
    expect(loadFailure?.message).not.toContain("context build failed")

    // The heading is the only machinery an author should read. `String(error)`
    // renders "Error: …", and Bun's build messages "BuildMessage: …", which is
    // a class name wedged into the middle of a sentence written for a person.
    expect(buildFailure?.message).not.toContain("BuildMessage:")
    expect(loadFailure?.message).not.toContain("Error:")
    expect(loadFailure?.message).toBe(
      "context entry could not be loaded: top level said no",
    )
  })
})

test("a context that does build is bundled without complaint", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const entryPath = join(contextDirectory, "tend.context.ts")
    await writeFile(
      entryPath,
      [
        `import { defineContext } from "tend"`,
        `export default defineContext({ id: "x", title: "X" })`,
      ].join("\n"),
    )
    const output = await buildContextModule(entryPath)
    expect(await output.text()).toContain("defineContext")
  })
})

test("an unchanged tree is answered from the stamps, without reading a byte", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const sourcePath = join(contextDirectory, "tend.context.ts")
    await writeFile(sourcePath, "export const version = 1")
    // Both timestamps below are set rather than observed, so the comparison
    // does not depend on how finely the filesystem under /tmp keeps time.
    await utimes(sourcePath, pinnedTime, pinnedTime)

    const fingerprint = createContextSourceFingerprinter()
    const first = await fingerprint(contextDirectory)

    // Same byte length, same modification time, different bytes. This is the
    // trade decision 7 accepted, stated out loud: the pre-check compares size
    // and mtime, so a write preserving both is invisible and the context does
    // not reload. It takes a deliberate `utimes` to produce — saving a file in
    // an editor moves the mtime — and the alternative is hashing every source
    // file of every context several times a second, forever.
    await writeFile(sourcePath, "export const version = 2")
    await utimes(sourcePath, pinnedTime, pinnedTime)

    expect(await fingerprint(contextDirectory)).toBe(first)
  })
})

/* The blind spot above is real and accepted, but its *cost* was stated wrong:
   the comment said it "takes a deliberate `utimes` to produce". Measured, it
   takes two same-size writes inside one millisecond — twelve back-to-back
   writes of equal length produced two distinct `(mtimeMs, size)` stamps.
   `mtimeMs` truncates to the millisecond; the filesystem keeps nanoseconds
   (`mtimeNs` gave ten distinct values for the same ten writes, and the
   container's overlayfs stores nanoseconds too). So the resolution was thrown
   away by the stat call, not by the disk.

   That matters because an agent editing a context file, a formatter, or a
   codegen step all write faster than a millisecond, and they are the normal
   writers in this product — not the exotic ones the comment implied.

   The precondition is *forced* rather than hoped for: the loop retries until
   two writes genuinely land in the same millisecond, which is the state
   production reaches by chance when a poll falls between them. Given that
   state, the fingerprint must still tell them apart. No `utimes` anywhere —
   this is the ordinary path. */
test("two writes inside one millisecond are still two writes", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const sourcePath = join(contextDirectory, "tend.context.ts")
    const fingerprint = createContextSourceFingerprinter()

    for (let attempt = 0; attempt < 200; attempt += 1) {
      await writeFile(sourcePath, `export const version = ${attempt}0`)
      const before = statSync(sourcePath).mtimeMs
      const first = await fingerprint(contextDirectory)

      // Same byte length, different bytes.
      await writeFile(sourcePath, `export const version = ${attempt}1`)
      if (statSync(sourcePath).mtimeMs !== before) continue

      // The two writes share a millisecond. They do not share content.
      expect(await fingerprint(contextDirectory)).not.toBe(first)
      return
    }
    throw new Error(
      "could not land two writes in one millisecond in 200 attempts — the " +
        "precondition never held, so this test proved nothing",
    )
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

    await utimes(sourcePath, pinnedTime, pinnedTime)
    expect(await fingerprint(contextDirectory)).toBe(first)
  })
})

test("each fingerprinter caches on its own, so one runtime cannot answer for another", async () => {
  await withContextDirectory(async (contextDirectory) => {
    const sourcePath = join(contextDirectory, "tend.context.ts")
    await writeFile(sourcePath, "export const version = 1")
    await utimes(sourcePath, pinnedTime, pinnedTime)

    const first = createContextSourceFingerprinter()
    const before = await first(contextDirectory)

    await writeFile(sourcePath, "export const version = 2")
    await utimes(sourcePath, pinnedTime, pinnedTime)

    // A fingerprinter that never saw the old tree has nothing to short-circuit
    // against, so it reads and sees the truth.
    const second = createContextSourceFingerprinter()
    expect(await second(contextDirectory)).not.toBe(before)
  })
})

test("a context that is no longer on disk is dropped from the cache", async () => {
  // The cache is keyed by directory and a directory can be deleted, so the
  // sweep tells the fingerprinter what still exists. Without that, every
  // context a long-running daemon ever saw stays remembered.
  await withContextDirectory(async (contextDirectory) => {
    const sourcePath = join(contextDirectory, "tend.context.ts")
    await writeFile(sourcePath, "export const version = 1")
    await utimes(sourcePath, pinnedTime, pinnedTime)

    const fingerprint = createContextSourceFingerprinter()
    const before = await fingerprint(contextDirectory)

    await writeFile(sourcePath, "export const version = 2")
    await utimes(sourcePath, pinnedTime, pinnedTime)
    // Still remembered, so the stamp-preserving edit is still invisible.
    expect(await fingerprint(contextDirectory)).toBe(before)

    fingerprint.retain(new Set())
    // Forgotten, so it reads and sees the truth.
    expect(await fingerprint(contextDirectory)).not.toBe(before)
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

    // A longer edit, because these writes land microseconds apart and mtime
    // here is whole milliseconds: a same-length rewrite inside one tick is
    // precisely the blind spot the test above pins, and this test is asking a
    // different question.
    await Bun.write(join(nested, "helper.ts"), "export const b = 22")
    expect(await fingerprint(contextDirectory)).not.toBe(first)
  })
})
