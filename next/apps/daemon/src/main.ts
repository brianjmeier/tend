import { resolve } from "node:path"

import { claudeCode } from "../../../packages/programs/src/claude-code/index"
import { gitRepo } from "../../../packages/repo/src/real"
import { realWorld } from "../../../packages/world/src/real"
import { compose, NO_MODEL_SETTINGS } from "./compose"
import { realBuild } from "./loader/real"
import { fileSecretStore } from "./settings/real"
import { createDaemonRuntime } from "./scope/daemon-runtime"

const FLAGS = ["--under", "--code", "--program"] as const

type Flag = (typeof FLAGS)[number]

const flagsOf = (args: readonly string[]): Readonly<Record<Flag, string>> | string => {
  const read = new Map<string, string>()
  for (let at = 0; at < args.length; at += 2) read.set(args[at]!, args[at + 1] ?? "")
  const unknown = [...read.keys()].filter((flag) => !(FLAGS as readonly string[]).includes(flag))
  if (unknown.length > 0) return `unknown flags: ${unknown.join(", ")}`
  const missing = FLAGS.filter((flag) => (read.get(flag) ?? "") === "")
  if (missing.length > 0) return `usage: bun next/apps/daemon/src/main.ts --under <folder> --code <folder> --program <path> (missing ${missing.join(", ")})`
  return { "--under": read.get("--under")!, "--code": read.get("--code")!, "--program": read.get("--program")! }
}

const flags = flagsOf(process.argv.slice(2))
if (typeof flags === "string") {
  console.error(flags)
  process.exit(2)
}

const world = realWorld()
const runtime = createDaemonRuntime()
const report = (what: string, error: unknown): void => {
  console.error(`[tend] ${what}:`, error)
}

let stopping: Promise<void> | null = null
const stop = (code: number): Promise<void> => {
  stopping ??= runtime.dispose().then(
    () => process.exit(code),
    (error: unknown) => {
      report("the daemon did not stop cleanly", error)
      process.exit(1)
    },
  )
  return stopping
}

process.on("unhandledRejection", (error) => {
  report("a rejection reached no owner", error)
  void stop(1).catch((failure: unknown) => report("the stop failed", failure))
})
process.on("uncaughtException", (error) => {
  report("an exception reached no owner", error)
  void stop(1).catch((failure: unknown) => report("the stop failed", failure))
})
process.on("SIGINT", () => {
  void stop(0).catch((failure: unknown) => report("the stop failed", failure))
})
process.on("SIGTERM", () => {
  void stop(0).catch((failure: unknown) => report("the stop failed", failure))
})

const composed = await runtime.boot(() =>
  compose({
    world,
    runtime,
    program: claudeCode(world, { executable: resolve(flags["--program"]) }),
    helper: { command: process.execPath, args: [resolve(import.meta.dir, "../../helper/src/main.ts")] },
    build: realBuild(`${resolve(flags["--under"])}/builds`, { tend: resolve(import.meta.dir, "../../../packages/tend/src/index.ts") }),
    report,
    repo: gitRepo(world, `${resolve(flags["--under"])}/repos`, [
      ["PATH", world.env.var("PATH") ?? "/usr/bin:/bin"],
      ["HOME", world.env.var("HOME") ?? "/"],
    ]),
    holder: `the tend daemon with pid ${process.pid}`,
    under: resolve(flags["--under"]),
    code: resolve(flags["--code"]),
    home: world.env.var("HOME") ?? "/",
    system: process.platform === "darwin" ? "macos" : "other",
    models: NO_MODEL_SETTINGS,
    secrets: fileSecretStore(world.files, `${resolve(flags["--under"])}/secrets`),
  }),
)

if (composed.kind === "refused") {
  console.error(`[tend] the daemon did not start: ${composed.why}`)
  await stop(1)
} else {
  console.log(`[tend] listening on ${composed.socket}`)
}
