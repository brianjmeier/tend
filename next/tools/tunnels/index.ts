import { defineTool, done, refused, succeeded, text, type Answer, type Json, type Output, type Tend } from "tend"

const SCRIPT = "tunnels.script"
const HOST = "tunnels.host"
const USER = "tunnels.user"
const LOWEST = 1024
const HIGHEST = 65535

type Tunnel = { readonly port: number; readonly pid: number }

type Remote = { readonly host: string; readonly user: string }

type Read<T> = { readonly kind: "read"; readonly value: T } | { readonly kind: "refused"; readonly answer: Answer }

const read = <T>(value: T): Read<T> => ({ kind: "read", value })

const urlOf = (port: number): string => `http://localhost:${port}`

const openerKey = (port: number): string => `opener:${port}`

const portRefusal = (port: number): Answer | null =>
  Number.isInteger(port) && port >= LOWEST && port <= HIGHEST ? null : refused("invalid", `${port} is no port a tunnel takes: ask for a whole number from ${LOWEST} to ${HIGHEST}`)

const settingOf = (tend: Tend, id: string): Read<string> => {
  const setting = tend.setting(id, text)
  return setting.kind === "value" ? read(setting.value.trim()) : { kind: "refused", answer: { kind: "refused", refusal: setting.refusal } }
}

const remoteOf = (tend: Tend): Read<Remote | null> => {
  const host = settingOf(tend, HOST)
  if (host.kind === "refused") return host
  const user = settingOf(tend, USER)
  if (user.kind === "refused") return user
  return read(host.value === "" || user.value === "" ? null : { host: host.value, user: user.value })
}

const said = (output: Output): string => {
  const decoder = new TextDecoder()
  const words = `${decoder.decode(output.stdout)}${decoder.decode(output.stderr)}`.trim()
  return output.exit.kind === "not-started" ? `${output.exit.why} ${words}`.trim() : words
}

const runScript = async (tend: Tend, args: readonly string[]): Promise<Read<Output>> => {
  const script = settingOf(tend, SCRIPT)
  if (script.kind === "refused") return script
  const remote = remoteOf(tend)
  if (remote.kind === "refused") return remote
  if (remote.value === null) return { kind: "refused", answer: refused("invalid", `the tunnel script needs the remote host and user: set ${HOST} and ${USER} in Home's settings`) }
  const env = [["WORK_HOST", remote.value.host], ["WORK_USER", remote.value.user]] as const
  return read(await tend.world.processes.run({ program: script.value, args, cwd: "/", env, stdin: new Uint8Array() }, tend.signal))
}

const keptOrRefused = (written: { readonly kind: string }, answer: Answer): Answer =>
  written.kind === "written" ? answer : refused("gone", "the call ended before the tunnels could keep who opened what")

const keepOpener = async (tend: Tend, port: number): Promise<Answer> => {
  const who = tend.caller.who
  const written = who.kind === "tendy" ? await tend.store.put(openerKey(port), who.tendy) : await tend.store.remove(openerKey(port))
  return keptOrRefused(written, done("url", urlOf(port)))
}

const tunnelsIn = (stdout: string): Tunnel[] =>
  stdout
    .split("\n")
    .flatMap((line) => {
      const found = /^\s*:(\d+)\s+PID\s+(\d+)\s*$/.exec(line)
      return found === null ? [] : [{ port: Number(found[1]), pid: Number(found[2]) }]
    })
    .sort((left, right) => left.port - right.port)

const open = async (tend: Tend, port: number): Promise<Answer> => {
  const ran = await runScript(tend, [String(port)])
  if (ran.kind === "refused") return ran.answer
  const up = succeeded(ran.value) && /\bup \(PID \d+\)/.test(new TextDecoder().decode(ran.value.stdout))
  return up ? keepOpener(tend, port) : refused("unreachable", `The tunnel on :${port} did not come up: ${said(ran.value)}`)
}

const close = async (tend: Tend, port: number): Promise<Answer> => {
  const ran = await runScript(tend, ["stop", String(port)])
  if (ran.kind === "refused") return ran.answer
  const closed = succeeded(ran.value) || said(ran.value).startsWith("No tunnel on ")
  if (!closed) return refused("unreachable", `The tunnel on :${port} could not be stopped: ${said(ran.value)}`)
  return keptOrRefused(await tend.store.remove(openerKey(port)), done("closed", port))
}

const list = async (tend: Tend): Promise<Answer> => {
  const remote = remoteOf(tend)
  if (remote.kind === "refused") return remote.answer
  if (remote.value === null) return done("tunnels", [])
  const ran = await runScript(tend, ["ls"])
  if (ran.kind === "refused") return ran.answer
  if (!succeeded(ran.value)) return refused("unreachable", `tunnel ls failed: ${said(ran.value)}`)
  const up = tunnelsIn(new TextDecoder().decode(ran.value.stdout))
  const listed = await Promise.all(
    up.map(async (tunnel): Promise<Json> => ({ port: tunnel.port, pid: tunnel.pid, url: urlOf(tunnel.port), by: await tend.store.get(openerKey(tunnel.port)) })),
  )
  return done("tunnels", listed)
}

const portInput = { port: { type: "number", description: `The remote machine's port to forward, from ${LOWEST} to ${HIGHEST}.` } } as const

export default defineTool({
  id: "tunnels",
  settings: [
    { id: SCRIPT, label: "The tunnel script on this Mac", default: "tunnel", control: { kind: "text" } },
    { id: HOST, label: "The remote machine the tunnels reach", default: "", control: { kind: "text" } },
    { id: USER, label: "Your user on the remote machine", default: "", control: { kind: "text" } },
  ],
  secrets: [],
  actions: {
    tunnel: {
      says: "Forwards the remote machine's port to http://localhost:<port> on the person's Mac and answers that address.",
      input: portInput,
      onlyReads: false,
      call: async (tend, input) => portRefusal(input.port) ?? open(tend, input.port),
    },
    closeTunnel: {
      says: "Stops the tunnel on a port; one that is not up is already closed.",
      input: portInput,
      onlyReads: false,
      call: async (tend, input) => portRefusal(input.port) ?? close(tend, input.port),
    },
    list: {
      says: "Every tunnel that is up, by port, with the Tendy that opened it (by), if one did.",
      input: {},
      onlyReads: true,
      call: list,
    },
  },
  listens: [],
  publishes: {},
  supervises: null,
  ended: async () => {},
})
