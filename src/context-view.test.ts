import { expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { buildContextViewModule } from "./context-view"
import {
  CONTEXT_VIEW_MODULES,
  MAXIMUM_CONTEXT_VIEW_BYTES,
} from "./context-view-surface"

const withViewDirectory = async (
  run: (directory: string) => Promise<void>,
): Promise<void> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-view-"))
  try {
    await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

const writeView = async (directory: string, source: string) => {
  const viewPath = join(directory, "tend.view.tsx")
  await writeFile(viewPath, source)
  return viewPath
}

/* `tend/ui` is checked from the renderer's own project (`tend-ui.test.tsx`),
   where the library is resolvable and JSX is configured. Here: the three
   modules a view gets from React, which this project can import directly. */
test("every React name the view surface promises exists on the real module", async () => {
  for (const specifier of ["react", "react/jsx-runtime", "react/jsx-dev-runtime", "react-dom"]) {
    const module: Record<string, unknown> = await import(specifier)
    const missing = (CONTEXT_VIEW_MODULES[specifier] ?? []).filter(
      (name) => !(name in module),
    )
    expect({ specifier, missing }).toEqual({ specifier, missing: [] })
  }
})

test("a built view reads its React and its library off the runtime globals", async () => {
  await withViewDirectory(async (directory) => {
    const viewPath = await writeView(
      directory,
      [
        `import { useMemo } from "react"`,
        `import { SessionList, useContextView } from "tend/ui"`,
        "export default function View() {",
        "  const { name, sessions } = useContextView()",
        "  const count = useMemo(() => sessions.length, [sessions])",
        "  return <SessionList><p>{name} · {count}</p></SessionList>",
        "}",
      ].join("\n"),
    )

    const source = await buildContextViewModule(viewPath)

    expect(source).toContain('Symbol.for("tend.view.react")')
    expect(source).toContain('Symbol.for("tend.view.tend/ui")')
    expect(source).toContain("as default")
    // Nothing of React itself travels in the bundle — a second copy would have
    // its own hooks dispatcher and every hook in the view would throw.
    expect(source).not.toContain("react.production")
    expect(source).not.toContain("react.development")
  })
})

test("a view importing a name `tend/ui` does not export is told which name", async () => {
  await withViewDirectory(async (directory) => {
    const viewPath = await writeView(
      directory,
      [
        `import { Handwritten } from "tend/ui"`,
        "export default function View() {",
        "  return <Handwritten>no</Handwritten>",
        "}",
      ].join("\n"),
    )

    // Deliberately absent, and the reason a view learns that from the bundler
    // rather than from a blank region: the hand is the agent's alone.
    await expect(buildContextViewModule(viewPath)).rejects.toThrow(
      /Handwritten/,
    )
  })
})

test("a view too large to cross the socket fails with its own size", async () => {
  await withViewDirectory(async (directory) => {
    const filler = "x".repeat(MAXIMUM_CONTEXT_VIEW_BYTES + 1024)
    const viewPath = await writeView(
      directory,
      [
        `export const note = ${JSON.stringify(filler)}`,
        "export default function View() {",
        "  return <p>{note.length}</p>",
        "}",
      ].join("\n"),
    )

    await expect(buildContextViewModule(viewPath)).rejects.toThrow(
      new RegExp(`at most ${MAXIMUM_CONTEXT_VIEW_BYTES} cross the daemon socket`),
    )
  })
})
