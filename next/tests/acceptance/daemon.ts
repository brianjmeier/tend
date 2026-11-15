import { compose, NO_MODEL_SETTINGS } from "../../apps/daemon/src/compose"
import { TOKEN_VARIABLE } from "../../apps/daemon/src/runs/index"
import { createDaemonRuntime } from "../../apps/daemon/src/scope/daemon-runtime"
import { fakeSecretStore } from "../../apps/daemon/src/settings/fake"
import { HOME_MACHINE, type Hand, type TendyId } from "../../packages/protocol/src/index"
import type { FakeProgram } from "../../packages/programs/src/fake"
import type { Data } from "../../packages/view/src/index"
import type { Serve, World } from "../../packages/world/src/index"
import { filesBuild } from "./build"
import type { Daemon, Harness } from "./harness"

const HELPER = { command: "/acceptance/helper", args: [] }
const HOLDER = { pid: 1, words: "the acceptance run" }
const HOME_FOLDER = "/home/person"
const DATA_STREAM = "/v1/data/stream"

type Kept = { serve: Serve | null }

const keepingServe = (world: World, socket: string, kept: Kept): World => ({
  ...world,
  sockets: {
    ...world.sockets,
    listen: (at, serve) => {
      if (at === socket) kept.serve = serve
      return world.sockets.listen(at, serve)
    },
  },
})

const bearer = (credential: string): readonly [string, string] => ["authorization", `Bearer ${credential}`]

const tokenOf = (program: FakeProgram, under: string, tendy: TendyId): string | null =>
  program.launches().filter((plan) => plan.cwd.endsWith(`${under}/work/${tendy}`)).at(-1)?.mcp.env[TOKEN_VARIABLE] ?? null

const errorWords = (text: string): string => {
  try {
    const read = JSON.parse(text) as { readonly error?: { readonly why?: string } }
    return read.error?.why ?? text
  } catch {
    return text
  }
}

export const composedHarness: Harness = {
  compose: async (world, install, fakes, code) => {
    if (fakes.machine !== HOME_MACHINE || fakes.reaches.length > 0)
      throw new Error(`the acceptance harness composes only Home's daemon on ${HOME_MACHINE}: a second machine waits on a far Tendy's call reaching it through Home`)
    const under = install.dataDir
    const kept: Kept = { serve: null }
    const runtime = createDaemonRuntime()
    const composed = await compose({
      world: keepingServe(world, `${under}/tend.sock`, kept),
      runtime,
      program: fakes.program,
      helper: HELPER,
      build: filesBuild(world.files),
      report: () => {},
      repo: fakes.repo,
      worktrees: install.worktrees,
      holder: HOLDER,
      machine: { kind: "home", far: { kind: "not-told" } },
      under,
      code: code.folder,
      home: HOME_FOLDER,
      system: "macos",
      models: NO_MODEL_SETTINGS,
      secrets: fakeSecretStore(),
    })
    if (composed.kind === "refused") {
      await runtime.dispose()
      throw new Error(`the daemon did not start: ${composed.why}`)
    }
    const app = new TextDecoder().decode(await world.files.read(composed.credential))

    const credentialOf = (as: Hand): string => {
      if (as.kind === "person") return app
      if (as.kind === "tendy") {
        const token = tokenOf(fakes.program, under, as.tendy)
        if (token === null) throw new Error(`the Tendy ${as.tendy} has no run, so it holds no credential to call with`)
        return token
      }
      throw new Error(`nothing serves the ${as.kind} hand: the daemon's callers are the person and its Tendies`)
    }

    const daemon: Daemon = {
      call: async (name, input, as) => {
        const answer = await world.http.send(
          { method: "POST", url: `http://tend/v1/rpc/${name}`, socket: composed.socket, headers: [bearer(credentialOf(as)), ["content-type", "application/json"]], body: new TextEncoder().encode(JSON.stringify(input)) },
          null,
        )
        if (answer.kind !== "response") throw new Error(`${name} was not answered: ${answer.why}`)
        const text = new TextDecoder().decode(answer.body)
        if (answer.status === 401 && as.kind === "tendy") throw new Error(`${name}: the Tendy ${as.tendy} has no live run, so its last run's credential is not held (${errorWords(text)})`)
        if (answer.status !== 200) throw new Error(`${name} answered ${answer.status}: ${errorWords(text)}`)
        return JSON.parse(text)
      },
      data: async () => {
        if (kept.serve === null) throw new Error("the daemon never listened on its socket")
        const served = await kept.serve({ method: "GET", path: DATA_STREAM, headers: [bearer(app)], body: new Uint8Array(), signal: new AbortController().signal })
        if (served.kind !== "lines") throw new Error(`the data stream answered ${served.status}: ${errorWords(new TextDecoder().decode(served.body))}`)
        const lines = served.lines[Symbol.asyncIterator]()
        const first = await lines.next()
        await lines.return?.()
        if (first.done === true) throw new Error("the data stream ended before its first line")
        return (JSON.parse(new TextDecoder().decode(first.value)) as { readonly data: Data }).data
      },
      stop: () => runtime.dispose(),
    }
    return daemon
  },
}
