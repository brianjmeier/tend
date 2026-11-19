import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { resolve } from "node:path"

import { lines } from "../../packages/programs/src/lines"
import { startedBy, type Answer, type Pickable, type TendyHosting, type TendyLine, type TranscriptPage, type TranscriptRow } from "../../packages/protocol/src/index"
import { installUnder } from "../../packages/world/src/install"
import { CODE, DAEMON_ENV, MAIN, programmed, sender, STAND_IN } from "./daemon"

const PI_STAND_IN = resolve(import.meta.dir, "../../packages/programs/src/pi/stand-in.ts")
const READS = 400
const MOVED = "Moved from claude-code to pi. pi gets this conversation's history with the next message."

const launcher = (kind: string, standIn: string, root: string): string => `#!/bin/sh
model=none
effort=none
before=""
for one in "$@"; do
  if [ "$before" = "--model" ]; then model="$one"; fi
  if [ "$before" = "--effort" ]; then effort="$one"; fi
  before="$one"
done
if [ "$1" != "--version" ]; then printf '%s %s %s %s\\n' "${kind}" "$model" "$effort" "$PWD" >> "${root}/launched"; fi
exec "${process.execPath}" "${standIn}" "$@"
`

type Seen = {
  readonly started: Answer
  readonly picks: Pickable
  readonly startPicks: Pickable
  readonly first: TendyHosting
  readonly pinned: Answer
  readonly moved: TendyHosting
  readonly rows: readonly TranscriptRow[]
  readonly launched: readonly string[]
}

let root = ""
let seen: Seen | null = null

const ran = async (): Promise<Seen> => {
  const under = `${root}/u`
  const socket = installUnder(under).socket
  for (const [kind, standIn] of [["claude-code", STAND_IN], ["pi", PI_STAND_IN]] as const) {
    await writeFile(`${root}/${kind}`, launcher(kind, standIn, root))
    await chmod(`${root}/${kind}`, 0o755)
  }
  const daemon = Bun.spawn([process.execPath, MAIN, "--under", under, "--code", CODE, "--build", "tracer"], { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" })
  try {
    const first = await lines(daemon.stdout).next()
    if (first.done || !first.value.includes(socket)) throw new Error(`the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`)
    const app = await readFile(`${under}/credentials/app`, "utf8")
    await programmed(socket, app, {
      programs: [
        { name: "claude-code", kind: "claude-code", machine: "local", executable: `${root}/claude-code` },
        { name: "pi", kind: "pi", machine: "local", executable: `${root}/pi`, passes: ["PATH", "HOME"] },
      ],
      ladders: [],
    })
    const send = sender(socket)
    const rpc = async (procedure: string, input: unknown): Promise<unknown> => (await send("POST", `/v1/rpc/${procedure}`, app, input)).body
    const home = ((await rpc("tendies.list", {})) as readonly TendyLine[]).find((one) => one.parent === null)!
    await rpc("settings.write", { tendy: home.id, id: "gate.safety", path: [], value: "yolo" })
    const started = (await rpc("tendies.start", { name: null, role: "builder", parent: home.id, brief: "", machine: "local", route: { program: "claude-code", credential: { kind: "own" }, model: "stand-in-large", effort: "high" } })) as Answer
    const builder = startedBy(started)
    if (builder === null) throw new Error(`tendies.start did not start a builder on its route: ${JSON.stringify(started)}`)
    const rowsNow = async (): Promise<readonly TranscriptRow[]> => ((await rpc("tendies.transcript", { tendy: builder, at: null })) as TranscriptPage).rows.map((one) => one.row)
    const until = async <T>(what: string, look: () => Promise<T>, met: (now: T) => boolean): Promise<T> => {
      for (let read = 0; read < READS; read += 1) {
        const now = await look()
        if (met(now)) return now
        await Bun.sleep(25)
      }
      throw new Error(`${what}: ${JSON.stringify(await look())}`)
    }
    const answeredTo = (words: string) => (rows: readonly TranscriptRow[]): boolean => rows.at(-1)?.kind === "agent" && rows.some((row) => row.kind === "person" && row.words === words)
    await rpc("tendies.say", { tendy: builder, words: "hello", id: "say-78", goes: "now", files: [] })
    await until("claude-code did not answer hello", rowsNow, answeredTo("hello"))
    const firstHosting = (await rpc("tendies.hosting", { tendy: builder })) as TendyHosting
    const both = (picks: Pickable): boolean => picks.entries.length === 2 && picks.entries.every((one) => one.models?.listed != null)
    const picks = await until("the read did not list both programs with their models", async () => (await rpc("tendies.picks", { kind: "tendy", tendy: builder })) as Pickable, both)
    const startPicks = (await rpc("tendies.picks", { kind: "start", parent: home.id, role: "builder", machine: "local" })) as Pickable
    const pinned = (await rpc("tendies.pin", { tendy: builder, on: { kind: "route", route: { program: "pi", credential: { kind: "own" }, model: "stand-in/thinker", effort: null } } })) as Answer
    await until("the builder was not moved to pi at the pick", rowsNow, (rows) => rows.some((row) => row.kind === "note" && row.words === MOVED))
    await rpc("tendies.say", { tendy: builder, words: "again", id: "say-86", goes: "now", files: [] })
    const rows = await until("pi did not answer again", rowsNow, answeredTo("again"))
    const moved = (await rpc("tendies.hosting", { tendy: builder })) as TendyHosting
    const launched = (await readFile(`${root}/launched`, "utf8")).trim().split("\n").filter((line) => line.includes(builder))
    return { started, picks, startPicks, first: firstHosting, pinned, moved, rows, launched }
  } finally {
    daemon.kill("SIGTERM")
    await daemon.exited
  }
}

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-picks-`)
  seen = await ran()
}, 60_000)

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

const spoken = (row: TranscriptRow): string => {
  if (row.kind === "note") return row.words
  if (row.kind === "switched") return row.caveats.join(" ")
  return row.kind
}

describe("a route picked from what the programs offer, on one real daemon with both stand-ins listed and no ladder", () => {
  test("a start that names a route runs on it, pinned there, with the model and effort it names", () => {
    const { started, first, launched } = seen!
    expect([started.kind, first.pinned, first.runsOn]).toEqual(["done", { kind: "route", route: { program: "claude-code", credential: { kind: "own" }, model: "stand-in-large", effort: "high" } } as never, { program: "claude-code" as never, model: "stand-in-large", effort: "high" }])
    expect(launched[0]?.split(" ").slice(0, 3)).toEqual(["claude-code", "stand-in-large", "high"])
  })

  test("the read lists both entries with the models each said it offers, the same for the Tendy and for a start in its garden", () => {
    const { picks, startPicks } = seen!
    expect(picks.entries.map((one) => [one.name, one.kind, one.on, one.models?.listed?.models.map((model) => String(model.id))])).toEqual([
      ["claude-code", "claude-code", true, ["default", "stand-in-large", "stand-in-small"]],
      ["pi", "pi", true, ["stand-in/plain", "stand-in/thinker", "stand-in/deep"]],
    ])
    expect([picks.ladders, startPicks]).toEqual([[], picks])
  })

  test("a pick onto the other stand-in moves the Tendy there at once, the hand-off note shows, and its next words are answered by pi", () => {
    const { pinned, moved, rows, launched } = seen!
    expect([pinned.kind, moved.pinned, moved.runsOn]).toEqual(["done", { kind: "route", route: { program: "pi", credential: { kind: "own" }, model: "stand-in/thinker", effort: null } } as never, { program: "pi" as never, model: "stand-in/thinker", effort: null }])
    expect(rows.filter((row) => row.kind !== "tool" && row.kind !== "thinking").map(spoken)).toEqual(["person", "agent", MOVED, "Tend moved this conversation from claude-code on its own sign-in (stand-in-large) to pi on its own sign-in (stand-in/thinker): its pin changed.", "person", "agent"])
    expect(launched.map((line) => line.split(" ").slice(0, 2))).toEqual([["claude-code", "stand-in-large"], ["pi", "stand-in/thinker"]])
  })
})
