import { SettingId } from "../../../../packages/protocol/src/index"
import { PHONE_RELAY_HERE_SETTING, type RelayHere } from "../../../../packages/protocol/src/relay-here"
import { lines } from "../../../../packages/programs/src/lines"
import type { SettingDecl } from "../../../../packages/tend/src/declare"
import type { Command, Exit, Piped, Processes, SpawnFault } from "../../../../packages/world/src/index"
import { RELAY_MAIN } from "../../../pack/src/relay"
import type { Report } from "../scope/task"
import { relayRefusal } from "./index"

export const PHONE_RELAY_HERE = SettingId.spelled(PHONE_RELAY_HERE_SETTING)

export const RELAY_HERE_SETTING: SettingDecl = {
  id: PHONE_RELAY_HERE,
  label: "Run a relay on this computer",
  default: "off",
  control: { kind: "select", options: [{ value: "off", words: "Off" }, { value: "on", words: "On" }] },
  refuses: (value) => (value === "on" || value === "off" ? null : "the relay on this computer is on or off"),
  critical: { why: "it opens a port on this computer that phones' sealed messages pass through" },
}

export const RELAY_HERE_PORT = 8080

const SAYS = "tend relay: "

const LISTENING = /^tend relay: listening on (\S+)$/

export const localRelayOf = (port: number): string => `http://127.0.0.1:${port}`

export const relayCommand = (program: string, code: string, port: number, publicUrl: string | null): Command => ({
  program,
  args: [`${code}/${RELAY_MAIN}`, "--port", String(port), ...(publicUrl === null ? [] : ["--public-url", publicUrl])],
  cwd: code,
  env: [["BUN_BE_BUN", "1"]],
  stdin: new Uint8Array(),
})

export type RelayWanted = { readonly on: false } | { readonly on: true; readonly publicUrl: string | null }

export type RelayChoice = { readonly wanted: RelayWanted; readonly dialled: string }

export const relayChoiceOf = (here: unknown, written: unknown, port: number): RelayChoice => {
  const address = typeof written === "string" ? written : ""
  if (here !== "on") return { wanted: { on: false }, dialled: address }
  const answersTo = address !== "" && relayRefusal(address) === null ? new URL(address).origin : null
  return { wanted: { on: true, publicUrl: answersTo }, dialled: address === "" ? localRelayOf(port) : address }
}

export type RelayRunner = {
  turn(wanted: RelayWanted): Promise<void>
  shown(): RelayHere
  stop(): Promise<void>
}

export type RelayRunnerOptions = {
  readonly processes: Pick<Processes, "pipe">
  readonly program: string
  readonly code: string
  readonly port: number
  readonly changed: () => void
  readonly report: Report
}

type Run = { readonly wanted: RelayWanted; readonly piped: Piped | null; shown: RelayHere; ending: boolean }

const OFF: Run = { wanted: { on: false }, piped: null, shown: { kind: "off" }, ending: false }

const same = (left: RelayWanted, right: RelayWanted): boolean => left.on === right.on && (!left.on || !right.on || left.publicUrl === right.publicUrl)

const faultWords = (fault: SpawnFault): string => (fault.kind === "other" ? fault.why : `${fault.program} was ${fault.kind === "denied" ? "denied" : "not found"}`)

const endedWords = (exit: Exit, errors: Uint8Array): string => {
  const said = new TextDecoder().decode(errors).split("\n").filter((line) => line.startsWith(SAYS)).at(-1)
  if (said !== undefined) return said.slice(SAYS.length)
  if (exit.kind === "not-started") return exit.why
  return exit.kind === "code" ? `it ended with code ${exit.code}` : `it ended on signal ${exit.signal}`
}

export const relayRunner = (options: RelayRunnerOptions): RelayRunner => {
  let run: Run = OFF
  let following: Promise<void> = Promise.resolve()

  const shownAs = (watched: Run, shown: RelayHere): void => {
    if (watched.ending) return
    watched.shown = shown
    options.changed()
  }

  const watch = async (watched: Run, piped: Piped): Promise<void> => {
    for await (const line of lines(piped.output)) {
      const listening = LISTENING.exec(line)
      if (listening !== null) shownAs(watched, { kind: "listening", url: listening[1]! })
    }
    const exit = await piped.group.wait()
    shownAs(watched, { kind: "stopped", why: endedWords(exit, piped.errors()) })
  }

  const start = async (wanted: RelayWanted & { readonly on: true }): Promise<Run> => {
    const started = await options.processes.pipe(relayCommand(options.program, options.code, options.port, wanted.publicUrl))
    if (started.kind !== "started") return { wanted, piped: null, shown: { kind: "stopped", why: faultWords(started) }, ending: false }
    const watched: Run = { wanted, piped: started.piped, shown: { kind: "starting" }, ending: false }
    void watch(watched, started.piped).catch((error: unknown) => options.report("watching the relay on this computer", error))
    return watched
  }

  const end = async (): Promise<void> => {
    const ending = run
    ending.ending = true
    run = OFF
    if (ending.piped !== null) await ending.piped.group.kill()
  }

  const inTurn = (work: () => Promise<void>): Promise<void> => {
    const ran = following.then(work)
    following = ran.catch(() => undefined)
    return ran
  }

  return {
    turn: (wanted) =>
      inTurn(async () => {
        if (same(run.wanted, wanted)) return
        await end()
        if (wanted.on) run = await start(wanted)
        options.changed()
      }),
    shown: () => run.shown,
    stop: () => inTurn(end),
  }
}
