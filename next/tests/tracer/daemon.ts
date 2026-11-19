import { resolve } from "node:path"

export const MAIN = resolve(import.meta.dir, "../../apps/daemon/src/tend-daemon.ts")
export const CODE = resolve(import.meta.dir, "../acceptance/code")
export const STAND_IN = resolve(import.meta.dir, "stand-in.ts")
export const ORIGIN = "http://tend.local"
export const DAEMON_ENV: Readonly<Record<string, string | undefined>> = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== "SHELL"))

export const PROGRAM = `#!/bin/sh
printf '%s' "$TEND_TENDY_TOKEN" > token.writing
mv token.writing token
printf '%s' "$$" > pid
printf '%s\\n' "$@" > args
exec "${process.execPath}" "${STAND_IN}" "$@"
`

export type Sent = { readonly status: number; readonly body: unknown }

export const sender =
  (socket: string) =>
  async (method: "GET" | "POST", path: string, credential: string | null, body: unknown): Promise<Sent> => {
    const response = await fetch(`${ORIGIN}${path}`, {
      unix: socket,
      method,
      headers: { ...(credential === null ? {} : { authorization: `Bearer ${credential}` }), ...(method === "POST" ? { "content-type": "application/json" } : {}) },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    })
    const text = await response.text()
    return { status: response.status, body: text === "" ? null : JSON.parse(text) }
  }

type Placed = { readonly name: string; readonly machine: string; readonly executable: string }

export type Listing =
  | ({ readonly kind: "claude-code" } & Placed)
  | ({ readonly kind: "pi"; readonly passes: readonly string[] } & Placed)
  | ({ readonly kind: "codex"; readonly passes: readonly string[] } & Placed)
  | ({ readonly kind: "opencode"; readonly passes: readonly string[] } & Placed)

export type Ladder = { readonly name: string; readonly programs: readonly string[]; readonly serves: readonly string[] }

export type Chosen = { readonly programs: readonly Listing[]; readonly ladders: readonly Ladder[] }

const ownRung = (program: string) => ({ program, credential: { kind: "own" }, model: null, effort: null })

type Line = { readonly id: string; readonly parent: string | null }

export const homeStarted = async (socket: string, app: string, machine: string): Promise<Line> => {
  const send = sender(socket)
  const kept = ((await send("POST", "/v1/rpc/tendies.list", app, {})).body as readonly Line[]).find((one) => one.parent === null)
  if (kept !== undefined) return kept
  const started = await send("POST", "/v1/rpc/tendies.startHome", app, { machine })
  if ((started.body as { readonly kind: string }).kind !== "done") throw new Error(`Home was not started on ${machine}: ${JSON.stringify(started.body)}`)
  const home = ((await send("POST", "/v1/rpc/tendies.list", app, {})).body as readonly Line[]).find((one) => one.parent === null)
  if (home === undefined) throw new Error(`Home was started on ${machine}, and tendies.list shows no Tendy in Home`)
  return home
}

export const programmed = async (socket: string, app: string, chosen: Chosen): Promise<void> => {
  const send = sender(socket)
  const home = await homeStarted(socket, app, "local")
  const programs = chosen.programs.map((listing) => ({ ...listing, on: true }))
  const ladders = chosen.ladders.map((ladder) => ({ name: ladder.name, rungs: ladder.programs.map(ownRung), onWarning: "stay", returnOnReset: true, onRefusal: null, serves: ladder.serves }))
  for (const [id, value] of [["programs", programs], ["models.ladders", ladders]] as const) {
    const written = await send("POST", "/v1/rpc/settings.write", app, { tendy: home.id, id, path: [], value })
    if ((written.body as { readonly kind: string }).kind !== "done") throw new Error(`${id} was not written: ${JSON.stringify(written.body)}`)
  }
}

export const standingIn = (executable: string, machines: readonly string[]): Chosen => {
  const programs = machines.map((machine): Listing => ({ name: machine === "local" ? "claude-code" : `claude-code-${machine}`, kind: "claude-code", machine, executable }))
  return { programs, ladders: [{ name: "tracer", programs: programs.map((one) => one.name), serves: ["rest"] }] }
}
