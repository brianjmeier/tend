import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rmSync as removeTemporaryDirectory } from "node:fs"

const createdTemporaryDirectories: string[] = []
const mkdtempSync = (prefix: string): string => {
  const directory = createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

/**
 * §12 carried as a test: the installed contract is exercised the way an
 * editor exercises it — a real TypeScript program over the written
 * tsconfig — against a context and a view written to the served surfaces,
 * and against an import the daemon does not serve, which must be named.
 */

import { beforeAll, describe, expect, test } from "bun:test"
import {
  existsSync,
  mkdirSync,
  mkdtempSync as createTemporaryDirectory,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import ts from "typescript"
import { buildContextViewModule } from "./context-view"
import { collectContextTransferSnapshotInProcess } from "./context-discovery"

import {
  installContextTypes,
  installContextTypesIfPossible,
} from "./install-context-types"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"

const configDirectory = mkdtempSync(join(tmpdir(), "tend-context-types-"))
const contextDirectory = join(configDirectory, "contexts", "sample")

/** The editor's own read: a program over the installed tsconfig. Each call
 *  sees its own root files, but the ambient declarations (now including the
 *  vendored @types/node) never change between calls — threading the prior
 *  program through lets the compiler reuse their parsed source files. */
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

/* The suite's one full emission doubles as the best-effort path's install
   case — a second emission just to watch the wrapper install would cost
   seconds for no extra coverage. */
let bestEffortInstallSentence = ""
beforeAll(() => {
  bestEffortInstallSentence = installContextTypesIfPossible(configDirectory)
  mkdirSync(contextDirectory, { recursive: true })
  writeFileSync(
    join(contextDirectory, "tend.context.ts"),
    [
      `import { defineContext, local, type ManagedWork, type Terminal } from "tend"`,
      `import { tmux } from "tend/terminals"`,
      `import values from "tend/settings"`,
      `import { readFile } from "node:fs/promises"`,
      `import { homedir } from "node:os"`,
      ``,
      `type Region = { headline: string }`,
      `type Card = { title?: string; chips?: string[] }`,
      ``,
      `const home = homedir()`,
      `const homeFile = readFile(process.env.HOME ?? home, "utf8")`,
      `void homeFile`,
      `const settings: Readonly<Record<string, unknown>> = values`,
      `void settings`,
      ``,
      `const terminal: Terminal = {`,
      `  id: "owned-operation",`,
      `  spawn: () => ({`,
      `    result: Promise.resolve("terminal-session"),`,
      `    retire: async () => {},`,
      `  }),`,
      `  alive: async () => true,`,
      `  kill: async () => {},`,
      `  attach: () => ({ argv: ["owned-operation"] }),`,
      `}`,
      `const retiredContract: Terminal = {`,
      `  ...terminal,`,
      `  // @ts-expect-error Terminal.spawn returns an owned retirable operation.`,
      `  spawn: async () => "terminal-session",`,
      `}`,
      `void retiredContract`,
      `void tmux`,
      `const managed: ManagedWork<number> = {`,
      `  result: Promise.resolve(1),`,
      `  teardown: () => {},`,
      `}`,
      ``,
      `export default defineContext<Region, Card>({`,
      `  id: "sample",`,
      `  title: "Sample",`,
      `  machine: local({ terminal }),`,
      `  loop: {`,
      `    every: "30s",`,
      `    async run(tend, ctx) {`,
      `      await tend.manage(() => managed)`,
      `      const loaded = await tend.stations.load({ requestId: "load-sample", source: { machine: "local", directory: "/tmp/authored" }, destinationName: "sample", operation: { kind: "create" } })`,
      `      const loadedId: string = loaded.contextId`,
      `      void loadedId`,
      `      // @ts-expect-error Managed work must register synchronously.`,
      `      void tend.manage(async () => managed)`,
      `      await tend.draw({ headline: \`\${ctx.sessions.length} sessions\` })`,
      `      for (const session of ctx.sessions) {`,
      `        await tend.sessions.draw(session.id, { title: session.displayName })`,
      `      }`,
      `    },`,
      `  },`,
      `})`,
    ].join("\n"),
  )
  writeFileSync(
    join(contextDirectory, "tend.view.tsx"),
    [
      `import { Row, DefaultConversationFooter, type ConversationPresentation, type ConversationFooterProps, type ConversationToolBodyProps, type DeskProps, type RegionProps } from "tend/kit"`,
      `function Footer(props: ConversationFooterProps) {`,
      `  const modelValue: string | null = props.modelValue`,
      `  const effort: string | null = props.effort`,
      `  const chips: readonly { readonly id?: string; readonly label: string; readonly value: string }[] = props.chips`,
      `  const statusLine: string | null = props.statusLine`,
      `  void modelValue; void effort; void chips; void statusLine`,
      `  return <DefaultConversationFooter {...props} />`,
      `}`,
      `function ToolBody({ tool, fallback, Diff }: ConversationToolBodyProps) {`,
      `  const raw: unknown = tool.call?.arguments; void raw`,
      `  return <>{fallback}<Diff file="sample.ts" lines={[{ text: "+sample", tone: "added", anchor: "1" }]} /></>`,
      `}`,
      `export const conversation = { Footer, ToolBody, Activity: null } satisfies ConversationPresentation`,
      `export function Desk({ Conversation }: DeskProps) { return <Conversation sessionId="sample" presentation={{ InitialLoading: null }} /> }`,
      ``,
      `type Region = { headline: string }`,
      ``,
      `export default function View(props: RegionProps<Region>) {`,
      `  return (`,
      `    <div>`,
      `      <h3>{props.draw?.headline ?? "quiet"}</h3>`,
      `      <Row name="one" state="settled" word="settled" age="" />`,
      `      <button onClick={() => void props.dispatch("plan", { url: "x" })}>`,
      `        Plan`,
      `      </button>`,
      `    </div>`,
      `  )`,
      `}`,
    ].join("\n"),
  )
}, 15000)

describe("install-context-types", () => {
  test("the adapter is captured through an owned shared-ui copy, while escaping relatives refuse", async () => {
    const root = mkdtempSync(join(tmpdir(), "tend-tool-adapter-capture-"))
    const context = join(root, "contexts", "demo")
    mkdirSync(context, { recursive: true })
    mkdirSync(join(root, "ui"))
    const adapter = readFileSync(join(import.meta.dir, "../../../../examples/ui/conversation-pi.tsx"), "utf8")
    writeFileSync(join(root, "ui", "conversation-pi.tsx"), adapter)
    writeFileSync(join(context, "tend.context.ts"), "export default {}")
    const view = (specifier: string) => `import { PiConversationToolBody } from "${specifier}"; export const conversation = { ToolBody: PiConversationToolBody }; export default () => null`
    writeFileSync(join(context, "tend.view.tsx"), view("../../ui/conversation-pi"))
    await expect(collectContextTransferSnapshotInProcess(context)).rejects.toThrow("outside that context")
    writeFileSync(join(context, "tend.view.tsx"), view("@ui/conversation-pi"))
    const captured = await collectContextTransferSnapshotInProcess(context)
    expect(captured.files.find(file => file.path === ".tend-ui/conversation-pi.tsx")).toBeDefined()
    expect(await buildContextViewModule(join(context, "tend.view.tsx"))).toContain("PiConversationToolBody")
  })

  test("the selected shared Pi adapter bundles through the real Workers view", async () => {
    const source = await buildContextViewModule(join(import.meta.dir, "../../../../examples/contexts/brian/contexts/workers/tend.view.tsx"))
    expect(source).toContain("PiConversationToolBody")
    expect(source).toContain("ToolBody")
    expect(source).not.toMatch(/from ["']@ui\//)
  })

  test("the authored conversation export builds through the served view pipeline", async () => {
    const source = await buildContextViewModule(join(contextDirectory, "tend.view.tsx"))
    expect(source).toContain("conversation")
    expect(source).toContain("DefaultConversationFooter")
    expect(source).not.toMatch(/from ["']tend\/kit["']/)
  })

  test("a context with station settings and view written to the served surfaces typecheck clean", () => {
    expect(diagnose()).toEqual([])
  })

  test("an import the daemon does not serve is named", () => {
    writeFileSync(
      join(contextDirectory, "broken.ts"),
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

  test("reinstalling regenerates its own artifacts and stays whole", () => {
    installContextTypes(configDirectory)

    /* The world after a second install reads exactly as after the first:
       the two unserved names still named, nothing else broken. */
    const problems = diagnose()

    expect(problems).toHaveLength(2)
    expect(
      problems.some((message) => message.includes("activateHyperdrive")),
    ).toBe(true)
    expect(problems.some((message) => message.includes("SecretButton"))).toBe(
      true,
    )
  }, 15_000)

  test("a config directory that does not exist is refused speakably", () => {
    expect(() =>
      installContextTypes(join(configDirectory, "not-here")),
    ).toThrow("does not exist — install-context-types writes into a directory")
  })

  test("best-effort installation stamps this build and leaves a current contract alone", () => {
    expect(bestEffortInstallSentence).toContain("Context types installed at")
    expect(
      readFileSync(join(configDirectory, "types", ".installed-by"), "utf8"),
    ).toBe(TEND_BUILD_ID)

    const marker = join(configDirectory, "types", "survives-current")
    writeFileSync(marker, "present")

    expect(installContextTypesIfPossible(configDirectory)).toContain(
      "Context types are already current at",
    )
    expect(readFileSync(marker, "utf8")).toBe("present")
  })

  test("best-effort installation returns a sentence for a missing config directory", () => {
    const missingDirectory = join(configDirectory, "best-effort-not-here")

    expect(installContextTypesIfPossible(missingDirectory)).toContain(
      "Context types were not installed:",
    )
  })
})

removeTemporaryDirectoriesAfterAll(() => {
  for (const directory of createdTemporaryDirectories.splice(0)) removeTemporaryDirectory(directory, { recursive: true, force: true })
})
