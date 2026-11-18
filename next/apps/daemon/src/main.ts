import { resolve } from "node:path"

import { LISTENING } from "../../helper/src/start"
import { ADAPTERS } from "../../../packages/programs/src/adapters"
import { lines } from "../../../packages/programs/src/lines"
import type { BuildId } from "../../../packages/protocol/src/index"
import * as tendSdk from "../../../packages/tend/src/index"
import { gitRepo } from "../../../packages/repo/src/real"
import { parseMachineId, type MachineId } from "../../../packages/world/src/index"
import { realWorld } from "../../../packages/world/src/real"
import { compose, NO_MODEL_SETTINGS, type Composed } from "./compose"
import { diagnostics } from "./diagnostics/index"
import { gitReach } from "./git-reach"
import { ISOLATE_FLAG } from "./isolate/index"
import { BUILD_FLAG, buildOf, HELPER_MODE, runsAgain, type Itself } from "./itself"
import { handedLinkCredential } from "./link/index"
import { FAR_FLAG, reachOver, readFarFile } from "./machines/far-file"
import type { ThisMachine } from "./machines/here"
import { CREDENTIAL_FLAG, MACHINE_FLAG } from "./machines/start"
import { realBuild } from "./loader/real"
import { fileSecretStore } from "./settings/real"
import { createDaemonRuntime, DaemonStartupInterrupted } from "./scope/daemon-runtime"
import { daemonStop, type Ending } from "./scope/stop"

const VALUED = ["--under", "--code", BUILD_FLAG, MACHINE_FLAG, FAR_FLAG]

const usageOf = (itself: Itself): string => {
  const told = `--under <folder> --code <folder>${itself.kind === "source" ? ` ${BUILD_FLAG} <name>` : ""} [${FAR_FLAG} <file> | ${MACHINE_FLAG} <id> ${CREDENTIAL_FLAG}]`
  return itself.kind === "source" ? `usage: bun next/apps/daemon/src/tend-daemon.ts ${told}` : `usage: tend-daemon ${told}`
}

type Here = { readonly kind: "home"; readonly far: string | null } | { readonly kind: "linked"; readonly machine: MachineId }

type Flags = { readonly under: string; readonly code: string; readonly build: BuildId; readonly here: Here }

const flagsOf = (args: readonly string[], itself: Itself): Flags | string => {
  const USAGE = usageOf(itself)
  const read = new Map<string, string>()
  let handed = false
  let at = 0
  while (at < args.length) {
    const flag = args[at]!
    if (flag === CREDENTIAL_FLAG) handed = true
    else if (VALUED.includes(flag)) read.set(flag, args[at + 1] ?? "")
    else return `unknown flag ${flag}; ${USAGE}`
    at += flag === CREDENTIAL_FLAG ? 1 : 2
  }
  const missing = ["--under", "--code", ...(itself.kind === "source" ? [BUILD_FLAG] : [])].filter((flag) => (read.get(flag) ?? "") === "")
  if (missing.length > 0) return `${USAGE} (missing ${missing.join(", ")})`
  const named = read.get(MACHINE_FLAG) ?? null
  if ((named === null) !== !handed) return `${MACHINE_FLAG} and ${CREDENTIAL_FLAG} are given together or not at all; ${USAGE}`
  if (named !== null && read.has(FAR_FLAG)) return `${FAR_FLAG} is told to Home alone, never to a daemon started with ${MACHINE_FLAG}; ${USAGE}`
  const build = buildOf(itself, read.get(BUILD_FLAG) ?? null)
  if (build.kind === "refused") return build.why
  const flags = { under: read.get("--under")!, code: read.get("--code")!, build: build.build }
  if (named === null) return { ...flags, here: { kind: "home", far: read.get(FAR_FLAG) ?? null } }
  const machine = parseMachineId(named)
  if (typeof machine !== "string") return `${MACHINE_FLAG} ${named} is not a machine's name: letters, digits, dots and dashes, at most 64`
  return { ...flags, here: { kind: "linked", machine } }
}

export const runDaemon = async (args: readonly string[], itself: Itself): Promise<void> => {
  const world = realWorld()
  const watching = new AbortController()
  const diagnosing = diagnostics({
    clock: world.clock,
    gauges: world.gauges,
    write: (line) => {
      process.stderr.write(`[tend] ${line}\n`)
    },
  })
  diagnosing.watch(watching.signal)
  const report = diagnosing.report

  const flags = flagsOf(args, itself)
  if (typeof flags === "string") {
    console.error(flags)
    process.exit(2)
  }

  const runtime = createDaemonRuntime()
  const helper = runsAgain(itself, [HELPER_MODE])

  const ended = (why: string): never => {
    report("the daemon did not start", new Error(why))
    process.exit(2)
  }

  const thisMachine = async (here: Here): Promise<ThisMachine> => {
    if (here.kind === "linked") {
      const first = await lines(Bun.stdin.stream()).next()
      const credential = handedLinkCredential(first.done ? "" : first.value)
      if (credential === null) return ended(`${CREDENTIAL_FLAG} reads the link's credential as the first line of the input, and the first line is not one`)
      const askToStop = (pid: number): void => {
        try {
          process.kill(pid, "SIGTERM")
        } catch (error) {
          report(`the daemon with pid ${pid} that holds this folder could not be asked to stop`, error)
        }
      }
      return { kind: "linked", machine: here.machine, credential, askToStop }
    }
    if (here.far === null) return { kind: "home", far: { kind: "not-told" } }
    const read = readFarFile(await world.files.read(resolve(here.far)).catch((error: unknown) => ended(`${FAR_FLAG} ${here.far} could not be read: ${String(error)}`)))
    if (read.kind === "refused") return ended(read.why)
    const ssh = Bun.which("ssh", { PATH: world.env.var("PATH") ?? "" })
    if (ssh === null) return ended(`${FAR_FLAG} was given, but no ssh is on the PATH to reach a linked machine with`)
    return { kind: "home", far: { kind: "told", far: read.far, reach: reachOver(world, ssh, read.far) } }
  }

  const machine = await thisMachine(flags.here)

  const stop = daemonStop({
    timers: world.clock,
    drain: () => {
      watching.abort()
      return runtime.dispose()
    },
    unsettled: runtime.unsettled,
    report,
    exit: (code) => process.exit(code),
  })

  const stopFor = (ending: Ending): void => {
    void stop(ending).catch((failure: unknown) => report("the stop failed", failure))
  }

  process.on("unhandledRejection", (error) => {
    report("a rejection reached no owner", error)
    stopFor("failed")
  })
  process.on("uncaughtException", (error) => {
    report("an exception reached no owner", error)
    stopFor("failed")
  })
  process.on("SIGINT", () => {
    stopFor("asked")
  })
  process.on("SIGTERM", () => {
    stopFor("asked")
  })

  const interrupted = async (error: unknown): Promise<Composed> => {
    if (error instanceof DaemonStartupInterrupted) {
      await stop("asked")
      return { kind: "refused", why: error.message }
    }
    report("the daemon's start failed", error)
    await stop("failed")
    return { kind: "refused", why: String(error) }
  }

  const composed = await runtime.boot(() =>
    compose({
      world,
      runtime,
      adapters: ADAPTERS,
      helper: { command: helper.program, args: helper.args },
      isolate: runsAgain(itself, [ISOLATE_FLAG]),
      build: realBuild(`${resolve(flags.under)}/builds`, { tend: tendSdk }),
      report,
      repo: gitRepo(world, `${resolve(flags.under)}/repos`, gitReach(world.env)),
      worktrees: `${resolve(flags.under)}/worktrees`,
      holder: { pid: process.pid, words: `the tend daemon with pid ${process.pid}` },
      machine,
      under: resolve(flags.under),
      code: resolve(flags.code),
      home: world.env.var("HOME") ?? "/",
      models: NO_MODEL_SETTINGS,
      secrets: fileSecretStore(world.files, `${resolve(flags.under)}/secrets`),
      buildId: flags.build,
      diagnostics: diagnosing,
    }),
  ).catch(interrupted)

  if (composed.kind === "refused") {
    report("the daemon did not start", new Error(composed.why))
    await stop("failed")
  } else if (machine.kind === "linked") {
    process.stdout.write(`${LISTENING}\n`)
  } else {
    console.log(`[tend] listening on ${composed.socket}`)
  }
}
