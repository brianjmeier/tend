import { afterEach, describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { buildContextViewModule } from "./context-view"
import { DAEMON_SDK_SPECIFIERS } from "../../../../packages/protocol/src/context-view-surface"

const temporaryRoots: string[] = []
afterEach(() => {
  for (const root of temporaryRoots.splice(0)) rmSync(root, { recursive: true, force: true })
})

const viewFixture = () => {
  const root = mkdtempSync(join(tmpdir(), "tend-context-view-"))
  temporaryRoots.push(root)
  const directory = join(root, "contexts", "demo")
  mkdirSync(directory, { recursive: true })
  return {
    directory,
    viewPath: join(directory, "tend.view.tsx"),
  }
}

const buildFailure = async (viewPath: string): Promise<string> => {
  let failure: unknown
  try {
    await buildContextViewModule(viewPath)
  } catch (error) {
    failure = error
  }
  expect(failure).toBeInstanceOf(Error)
  return (failure as Error).message
}

describe("context view world fence", () => {
  test("refuses a transitive node module with its complete local chain", async () => {
    const { directory, viewPath } = viewFixture()
    writeFileSync(viewPath, `import { middle } from "./middle"\nexport default middle`)
    writeFileSync(join(directory, "middle.ts"), `export { middle } from "./deep"`)
    writeFileSync(
      join(directory, "deep.ts"),
      `import { homedir } from "node:os"\nexport const middle = homedir`,
    )

    const message = await buildFailure(viewPath)

    expect(message).toBe(
      [
        "context view build failed: ",
        "tend.view.tsx -> middle.ts -> deep.ts -> node:os -- ",
        "a view renders in the browser, where node:os does not exist; ",
        "do that work in tend.context.ts and put its result in the draw.",
      ].join(""),
    )
    expect(message).not.toContain("\n")
    expect(message.length).toBeLessThanOrEqual(240)
  })

  test("refuses node:fs/promises directly from the view", async () => {
    const { viewPath } = viewFixture()
    writeFileSync(
      viewPath,
      `import { readFile } from "node:fs/promises"\nexport default readFile`,
    )

    const message = await buildFailure(viewPath)

    expect(message).toContain("tend.view.tsx -> node:fs/promises")
  })

  test("refuses bare node builtins", async () => {
    const { viewPath } = viewFixture()
    writeFileSync(viewPath, `import { readFile } from "fs"\nexport default readFile`)

    const message = await buildFailure(viewPath)

    expect(message).toContain("tend.view.tsx -> fs")
    expect(message).toContain("do that work in tend.context.ts")
  })

  /* Derived from the one list, so a fourth SDK entry point cannot ship
     with its refusal unverified. */
  test.each([...DAEMON_SDK_SPECIFIERS])(
    "refuses the daemon SDK specifier %s",
    async (specifier) => {
      const { viewPath } = viewFixture()
      writeFileSync(
        viewPath,
        `import daemon from "${specifier}"\nexport default daemon`,
      )

      const message = await buildFailure(viewPath)

      expect(message).toContain(`tend.view.tsx -> ${specifier}`)
      expect(message).toContain("the daemon SDK does not reach the browser")
    },
  )

  test("builds served modules and a pure local helper", async () => {
    const { directory, viewPath } = viewFixture()
    writeFileSync(
      join(directory, "label.ts"),
      `export const label = (value: string) => "hello " + value`,
    )
    writeFileSync(
      viewPath,
      [
        `import { useMemo } from "react"`,
        `import { Chip } from "tend/kit"`,
        `import { label } from "./label"`,
        `export default () => Chip({ children: label(useMemo(() => "view", [])) })`,
      ].join("\n"),
    )

    await expect(buildContextViewModule(viewPath)).resolves.toContain("hello ")
  })

  test("a view naming tend/ui fails at the bundler — the one module is tend/kit (slice 6)", async () => {
    const { viewPath } = viewFixture()
    writeFileSync(viewPath, `import { Chip } from "tend/ui"\nexport default () => Chip({ children: "x" })`)
    await expect(buildContextViewModule(viewPath)).rejects.toThrow(/tend\/ui/)
  })

  test("builds a shared @ui module from the carried copy", async () => {
    const { directory, viewPath } = viewFixture()
    const shared = join(directory, ".tend-ui")
    mkdirSync(shared)
    writeFileSync(
      join(shared, "badge.ts"),
      `export const badge = (label: string) => label.toUpperCase()`,
    )
    writeFileSync(
      viewPath,
      `import { badge } from "@ui/badge"\nexport default () => badge("ready")`,
    )

    await expect(buildContextViewModule(viewPath)).resolves.toContain("toUpperCase")
  })

  test("refuses node modules reached through a shared @ui module", async () => {
    const { directory, viewPath } = viewFixture()
    const shared = join(directory, ".tend-ui")
    mkdirSync(shared)
    writeFileSync(
      join(shared, "unsafe.ts"),
      `import { homedir } from "node:os"\nexport const unsafe = homedir`,
    )
    writeFileSync(
      viewPath,
      `import { unsafe } from "@ui/unsafe"\nexport default unsafe`,
    )

    const message = await buildFailure(viewPath)

    expect(message).toContain("tend.view.tsx -> ... -> .tend-ui/unsafe.ts -> node:os")
  })
})
