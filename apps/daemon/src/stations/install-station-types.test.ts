import { beforeAll, describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import ts from "typescript"
import { buildStationViewModule } from "./station-view"
import { collectStationTransferSnapshotInProcess } from "./station-discovery"

import {
  installStationTypes,
  installStationTypesIfPossible,
} from "./install-station-types"
import type { ServedSurface } from "./install-station-types-plan"
import { STATION_VIEW_MODULES } from "../../../../packages/protocol/src/station-view-surface"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()
const configDirectory = temporary.createSync("tend-station-types-")
const olderInstallArtifact = join(configDirectory, "types", "from-an-older-build.d.ts")
const stationDirectory = join(configDirectory, "stations", "sample")
const servedContract = join(import.meta.dir, "../../../../examples/test-support/served-contract")

const surface: ServedSurface = {
  root: temporary.createSync("tend-served-surface-"),
  entries: {
    tend: "tend/index.ts",
    "tend/terminals": "tend/terminals.ts",
    "tend/agents": "tend/agents.ts",
    "tend/settings": "tend/settings-values.ts",
    "tend/kit": "kit/index.ts",
    "tend/testing": "tend/testing.ts",
  },
}
const surfaceSources: Readonly<Record<string, string>> = {
  tend: `export type Station = { readonly id: string; readonly title: string }\nexport const defineStation = <S extends Station>(station: S): S => station\n`,
  "tend/terminals": `export const tmux = { id: "tmux" } as const\n`,
  "tend/agents": `export const pi = { program: "pi" } as const\n`,
  "tend/settings": `const values: Readonly<Record<string, unknown>> = {}\nexport default values\n`,
  "tend/kit": `export const Row = (props: { readonly name: string }): null => {\n  void props\n  return null\n}\n`,
  "tend/testing": `export const fixedClock = (): number => 0\n`,
}

let previousProgram: ts.Program | undefined
const diagnose = (): string[] => {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    join(configDirectory, "tsconfig.json"),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
        )
      },
    },
  )
  if (parsed === undefined) {
    throw new Error("the installed tsconfig did not parse")
  }
  const program = ts.createProgram(
    parsed.fileNames,
    parsed.options,
    ts.createCompilerHost(parsed.options),
    previousProgram,
  )
  previousProgram = program
  return ts
    .getPreEmitDiagnostics(program)
    .filter(
      (diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error,
    )
    .map((diagnostic) =>
      ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
    )
}

let bestEffortInstallSentence = ""
beforeAll(() => {
  for (const [name, entry] of Object.entries(surface.entries)) {
    mkdirSync(join(surface.root, entry, ".."), { recursive: true })
    writeFileSync(join(surface.root, entry), surfaceSources[name]!)
  }
  mkdirSync(join(configDirectory, "types"))
  writeFileSync(olderInstallArtifact, "export declare const stale: true")
  writeFileSync(join(configDirectory, "types", ".installed-by"), "an-older-build")
  bestEffortInstallSentence = installStationTypesIfPossible(configDirectory, surface)
  mkdirSync(stationDirectory, { recursive: true })
  writeFileSync(
    join(stationDirectory, "tend.station.ts"),
    [
      `import { defineStation } from "tend"`,
      `import { tmux } from "tend/terminals"`,
      `import values from "tend/settings"`,
      `import { readFile } from "node:fs/promises"`,
      ``,
      `const settings: Readonly<Record<string, unknown>> = values`,
      `void settings`,
      `void readFile(process.env.HOME ?? "/", "utf8")`,
      `void Bun.spawn(["true"], { stdout: "pipe" }).exited`,
      `// @ts-expect-error A station needs a title.`,
      `void defineStation({ starterBoard: "blank", childRoles: [], id: "untitled" })`,
      `export default defineStation({ starterBoard: "blank", childRoles: [], id: "sample", title: \`Sample on \${tmux.id}\` })`,
    ].join("\n"),
  )
  writeFileSync(
    join(stationDirectory, "tend.view.tsx"),
    [
      `import { Row } from "tend/kit"`,
      `import { ${STATION_VIEW_MODULES["lucide-react"][0]} as Icon } from "lucide-react"`,
      `import { useState } from "react"`,
      ``,
      `export default function View() {`,
      `  const [name] = useState("one")`,
      `  return <div><Icon size={12} /><Row name={name} /></div>`,
      `}`,
    ].join("\n"),
  )
}, 60_000)

describe("install-station-types", () => {
  test("the adapter is captured through an owned shared-ui copy, while escaping relatives refuse", async () => {
    const root = temporary.createSync("tend-tool-adapter-capture-")
    const station = join(root, "stations", "demo")
    mkdirSync(station, { recursive: true })
    mkdirSync(join(root, "ui"))
    const adapter = readFileSync(join(import.meta.dir, "../../../../examples/stations/brian/stations/workers/conversation-tools.tsx"), "utf8")
    writeFileSync(join(root, "ui", "conversation-tools.tsx"), adapter)
    writeFileSync(join(station, "tend.station.ts"), "export default {}")
    const view = (specifier: string) => `import { ConversationToolBody } from "${specifier}"; export const conversation = { ToolBody: ConversationToolBody }; export default () => null`
    writeFileSync(join(station, "tend.view.tsx"), view("../../ui/conversation-tools"))
    await expect(collectStationTransferSnapshotInProcess(station)).rejects.toThrow("outside that station")
    writeFileSync(join(station, "tend.view.tsx"), view("@ui/conversation-tools"))
    const captured = await collectStationTransferSnapshotInProcess(station)
    expect(captured.files.find(file => file.path === ".tend-ui/conversation-tools.tsx")).toBeDefined()
    expect(await buildStationViewModule(join(station, "tend.view.tsx"))).toContain("ConversationToolBody")
  })

  test("the Workers conversation tools bundle through the real Workers view", async () => {
    const source = await buildStationViewModule(join(import.meta.dir, "../../../../examples/stations/brian/stations/workers/tend.view.tsx"))
    expect(source).toContain("ConversationToolBody")
    expect(source).toContain("ToolBody")
    expect(source).not.toMatch(/from ["']@ui\//)
  })

  test("the authored conversation export builds through the served view pipeline", async () => {
    const source = await buildStationViewModule(join(servedContract, "tend.view.tsx"))
    expect(source).toContain("conversation")
    expect(source).toContain("DefaultConversationFooter")
    expect(source).not.toMatch(/from ["']tend\/kit["']/)
  })

  test("a station and view written to the served surfaces typecheck clean against the installed types", () => {
    expect(diagnose()).toEqual([])
  })

  test("an import the daemon does not serve is named", () => {
    writeFileSync(
      join(stationDirectory, "broken.ts"),
      [
        `import { activateHyperdrive } from "tend"`,
        `import { SecretButton } from "tend/kit"`,
        ``,
        `export const nonsense = [activateHyperdrive, SecretButton]`,
      ].join("\n"),
    )

    const problems = diagnose()

    expect(
      problems.some((message) => message.includes("activateHyperdrive")),
    ).toBe(true)
    expect(problems.some((message) => message.includes("SecretButton"))).toBe(
      true,
    )
  })

  test("reinstalling over an older build regenerates its own artifacts and stays whole", () => {
    expect(existsSync(olderInstallArtifact)).toBe(false)

    const problems = diagnose()

    expect(problems).toHaveLength(2)
    expect(
      problems.some((message) => message.includes("activateHyperdrive")),
    ).toBe(true)
    expect(problems.some((message) => message.includes("SecretButton"))).toBe(
      true,
    )
  })

  test("types packaged for a build carry Bun's types and that build's stamp", () => {
    const packaged = temporary.createSync("tend-packaged-station-types-")

    installStationTypes(packaged, surface, "0.0.1-alpha.200+0123456789ab")

    expect(readFileSync(join(packaged, "types", ".installed-by"), "utf8")).toBe("0.0.1-alpha.200+0123456789ab")
    expect(existsSync(join(packaged, "types", "vendor", "bun", "index.d.ts"))).toBe(true)
    expect(JSON.parse(readFileSync(join(packaged, "tsconfig.json"), "utf8")).compilerOptions.types).toEqual(["node", "bun"])
  })

  test("a config directory that does not exist is refused speakably", () => {
    expect(() =>
      installStationTypes(join(configDirectory, "not-here"), surface, TEND_BUILD_ID),
    ).toThrow("does not exist — install-station-types writes into a directory")
  })

  test("best-effort installation stamps this build and leaves a current contract alone", () => {
    expect(bestEffortInstallSentence).toContain("Station types installed at")
    expect(
      readFileSync(join(configDirectory, "types", ".installed-by"), "utf8"),
    ).toBe(TEND_BUILD_ID)

    const marker = join(configDirectory, "types", "survives-current")
    writeFileSync(marker, "present")

    expect(installStationTypesIfPossible(configDirectory, surface)).toContain(
      "Station types are already current at",
    )
    expect(readFileSync(marker, "utf8")).toBe("present")
  })

  test("best-effort installation returns a sentence for a missing config directory", () => {
    const missingDirectory = join(configDirectory, "best-effort-not-here")

    expect(installStationTypesIfPossible(missingDirectory, surface)).toContain(
      "Station types were not installed:",
    )
  })
})
