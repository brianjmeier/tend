import { expect, test } from "bun:test"
import { mkdir, open, rm, symlink, unlink, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"

import {
  collectStationTransferSnapshotInProcess,
  type TransferFilesystem,
} from "./station-discovery"
import { digestStationTransferBytes } from "./station-transfer"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

test("the transfer digest canonically binds logical paths and exact bytes", () => {
  const entry = {
    path: "tend.station.ts",
    bytes: Buffer.from("station"),
  }
  const note = { path: "notes/input.txt", bytes: Buffer.from("evidence") }

  const digest = digestStationTransferBytes([entry, note])
  expect(digestStationTransferBytes([note, entry])).toBe(digest)
  expect(
    digestStationTransferBytes([
      entry,
      { ...note, bytes: Buffer.from("different") },
    ]),
  ).not.toBe(digest)
  expect(
    digestStationTransferBytes([
      entry,
      { ...note, path: "notes/other.txt" },
    ]),
  ).not.toBe(digest)
})

test("a bare package reached through an external node_modules link keeps nested and hoisted versions", async () => {
  const root = await temporary.create("tend-external-package-transfer-")
  const workspace = join(root, "workspace")
  const station = join(workspace, "stations", "workers")
  const installRoot = join(root, "installed", "node_modules")
  const writePackage = async (directory: string, value: string) => {
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, "package.json"), JSON.stringify({ name: "versioned", type: "module", exports: "./index.js" }))
    await writeFile(join(directory, "index.js"), `export const version = ${JSON.stringify(value)}\n`)
  }
  try {
    await mkdir(station, { recursive: true })
    await mkdir(join(installRoot, "fixture-pkg"), { recursive: true })
    await writeFile(join(installRoot, "fixture-pkg", "package.json"), JSON.stringify({ name: "fixture-pkg", type: "module", exports: "./index.js", dependencies: { versioned: "nested", "shared-pkg": "workspace" } }))
    await writeFile(join(installRoot, "fixture-pkg", "index.js"), 'import { version as nested } from "versioned"\nimport { value as shared } from "shared-pkg"\nexport const value = `${nested}+${shared}`\n')
    await writePackage(join(installRoot, "fixture-pkg", "node_modules", "versioned"), "nested")
    await writePackage(join(installRoot, "versioned"), "hoisted")
    await mkdir(join(installRoot, "shared-pkg"), { recursive: true })
    await writeFile(join(installRoot, "shared-pkg", "package.json"), JSON.stringify({ name: "shared-pkg", type: "module", exports: "./index.js" }))
    await writeFile(join(installRoot, "shared-pkg", "index.js"), 'export const value = "shared"\n')
    await mkdir(join(installRoot, "unused-pkg"), { recursive: true })
    await writeFile(join(installRoot, "unused-pkg", "package.json"), JSON.stringify({ name: "unused-pkg", type: "module", exports: "./index.js" }))
    await writeFile(join(installRoot, "unused-pkg", "index.js"), 'export const value = "unused"\n')
    await symlink(installRoot, join(workspace, "node_modules"), "dir")
    await writeFile(join(station, "tend.station.ts"), 'import { value } from "fixture-pkg"\nimport { version as rootVersion } from "versioned"\nexport default `${value}+${rootVersion}`\n')

    const snapshot = await collectStationTransferSnapshotInProcess(station)
    const paths = new Set(snapshot.files.map((file) => file.path))
    expect(paths).toContain("node_modules/fixture-pkg/package.json")
    expect(paths).toContain("node_modules/fixture-pkg/node_modules/versioned/package.json")
    expect(paths).toContain("node_modules/versioned/package.json")
    expect(paths).toContain("node_modules/shared-pkg/package.json")
    expect([...paths].some((path) => path.includes("unused-pkg"))).toBe(false)

    const rebuilt = join(root, "rebuilt")
    await mkdir(rebuilt)
    for (const file of snapshot.files) {
      const destination = join(rebuilt, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await Bun.build({ entrypoints: [join(rebuilt, "tend.station.ts")], format: "esm", target: "bun", throw: false })
    expect(built.success, built.logs.map((log) => log.message).join("\n")).toBe(true)
    const module = await import(`data:text/javascript;base64,${Buffer.from(await built.outputs[0]!.text()).toString("base64")}`)
    expect(module.default).toBe("nested+shared+hoisted")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a view-only browser export is projected through its ancestor node_modules link", async () => {
  const root = await temporary.create("tend-view-package-transfer-")
  const workspace = join(root, "workspace")
  const station = join(workspace, "stations", "workers")
  const installRoot = join(root, "installed", "node_modules")
  try {
    await mkdir(station, { recursive: true })
    await mkdir(join(installRoot, "conditional-view-pkg"), { recursive: true })
    await writeFile(
      join(installRoot, "conditional-view-pkg", "package.json"),
      JSON.stringify({
        name: "conditional-view-pkg",
        type: "module",
        exports: { ".": { browser: "./browser.js", default: "./runtime.js" } },
      }),
    )
    await writeFile(join(installRoot, "conditional-view-pkg", "browser.js"), 'export const value = "browser"\n')
    await writeFile(join(installRoot, "conditional-view-pkg", "runtime.js"), 'export const value = "runtime"\n')
    await mkdir(join(installRoot, "browser-only-pkg"), { recursive: true })
    await writeFile(
      join(installRoot, "browser-only-pkg", "package.json"),
      JSON.stringify({
        name: "browser-only-pkg",
        type: "module",
        exports: { ".": { browser: "./browser-only.js" } },
      }),
    )
    await writeFile(join(installRoot, "browser-only-pkg", "browser-only.js"), 'export const value = "browser-only"\n')
    await symlink(installRoot, join(workspace, "node_modules"), "dir")
    await writeFile(join(station, "tend.station.ts"), 'export default "entry"\n')
    await writeFile(
      join(station, "tend.view.tsx"),
      'import { value as conditional } from "conditional-view-pkg"\nimport { value as browserOnly } from "browser-only-pkg"\nexport default `${conditional}+${browserOnly}`\nexport const present = () => ({})\n',
    )

    const snapshot = await collectStationTransferSnapshotInProcess(station)
    const paths = new Set(snapshot.files.map((file) => file.path))
    expect(paths).toContain("node_modules/conditional-view-pkg/package.json")
    expect(paths).toContain("node_modules/conditional-view-pkg/browser.js")
    expect(paths).not.toContain("node_modules/conditional-view-pkg/runtime.js")
    expect(paths).toContain("node_modules/browser-only-pkg/package.json")
    expect(paths).toContain("node_modules/browser-only-pkg/browser-only.js")

    const rebuilt = join(root, "rebuilt")
    await mkdir(rebuilt)
    for (const file of snapshot.files) {
      const destination = join(rebuilt, file.path)
      await mkdir(dirname(destination), { recursive: true })
      await writeFile(destination, Buffer.from(file.contents, "base64"))
    }
    const built = await Bun.build({
      entrypoints: [join(rebuilt, "tend.view.tsx")],
      format: "esm",
      target: "browser",
      throw: false,
    })
    expect(built.success, built.logs.map((log) => log.message).join("\n")).toBe(true)
    const module = await import(
      `data:text/javascript;base64,${Buffer.from(await built.outputs[0]!.text()).toString("base64")}`
    )
    expect(module.default).toBe("browser+browser-only")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("an ancestor node_modules link that retargets during collection is refused", async () => {
  const root = await temporary.create("tend-retargeted-package-transfer-")
  const workspace = join(root, "workspace")
  const station = join(workspace, "stations", "workers")
  const installRoot = join(root, "installed", "node_modules")
  const replacementRoot = join(root, "replacement", "node_modules")
  const linkPath = join(workspace, "node_modules")
  try {
    await mkdir(station, { recursive: true })
    await mkdir(join(installRoot, "fixture-pkg"), { recursive: true })
    await writeFile(
      join(installRoot, "fixture-pkg", "package.json"),
      JSON.stringify({ name: "fixture-pkg", type: "module", exports: "./index.js" }),
    )
    await writeFile(join(installRoot, "fixture-pkg", "index.js"), 'export const value = "installed"\n')
    await mkdir(join(replacementRoot, "fixture-pkg"), { recursive: true })
    await writeFile(
      join(replacementRoot, "fixture-pkg", "package.json"),
      JSON.stringify({ name: "fixture-pkg", type: "module", exports: "./index.js" }),
    )
    await writeFile(join(replacementRoot, "fixture-pkg", "index.js"), 'export const value = "installed"\n')
    await symlink(installRoot, linkPath, "dir")
    await writeFile(join(station, "tend.station.ts"), 'import { value } from "fixture-pkg"\nexport default value\n')

    let retargeted = false
    const filesystem: TransferFilesystem = {
      open: (async (path: Parameters<typeof open>[0], flags?: Parameters<typeof open>[1], mode?: Parameters<typeof open>[2]) => {
        const handle = await open(path, flags, mode)
        if (!String(path).endsWith("/fixture-pkg/index.js")) return handle
        return new Proxy(handle, {
          get(target, property, receiver) {
            if (property === "close") {
              return async () => {
                await target.close()
                if (retargeted) return
                retargeted = true
                await unlink(linkPath)
                await symlink(replacementRoot, linkPath, "dir")
              }
            }
            const value = Reflect.get(target, property, receiver)
            return typeof value === "function" ? value.bind(target) : value
          },
        })
      }) as typeof open,
    }

    await expect(
      collectStationTransferSnapshotInProcess(station, filesystem),
    ).rejects.toThrow("The station changed during transfer collection.")
    expect(retargeted).toBe(true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
