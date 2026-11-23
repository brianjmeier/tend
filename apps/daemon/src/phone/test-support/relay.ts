import { createRelayCore, type RelayClock, type RelayCore, type RouteSocket } from "../../../../relay/src/core"
import { parseRoutePath } from "../../../../../packages/protocol/src/relay"
import type { FakeLines, FarEnd, FarHeard } from "../../../../../packages/world/src/fake"
import type { Cryptography, Random } from "../../../../../packages/world/src/index"

export type InProcessRelay = {
  readonly core: RelayCore
  readonly address: string
  readonly reports: readonly string[]
  stop(): void
}

const NOT_A_ROUTE_CODE = 4404

const unheard: FarHeard = { text: () => {}, bytes: () => {}, closed: () => {} }

const socketOf = (far: FarEnd, heard: () => void): RouteSocket => {
  let open = true
  return {
    send: (data) => {
      if (open) far.send(data)
    },
    close: (code, reason) => {
      open = false
      far.close(code, reason)
    },
    ping: () => {
      if (open) void Promise.resolve().then(heard)
    },
  }
}

export const relayInProcess = (lines: FakeLines, address: string, world: { readonly clock: RelayClock; readonly random: Random; readonly crypto: Cryptography }): InProcessRelay => {
  const reports: string[] = []
  const core = createRelayCore({ clock: world.clock, random: world.random, crypto: world.crypto, remember: () => {}, report: (line) => reports.push(line) })
  const http = new URL(address)
  const dialed = `${http.protocol === "https:" ? "wss:" : "ws:"}//${http.host}`
  lines.answer(dialed, (url, far) => {
    const place = parseRoutePath(new URL(url).pathname)
    if (place?.door === "endpoint") {
      let heard = (): void => {}
      const session = core.endpointOpened(socketOf(far, () => heard()), place.route, { origin: http.origin, host: http.host })
      heard = () => session.heard()
      return {
        text: (message) => {
          void session.text(message)
        },
        bytes: (message) => session.bytes(message),
        closed: () => session.closed(),
      }
    }
    if (place?.door === "pipe") {
      const pipe = core.pipeOpened(socketOf(far, () => {}), place.route)
      if ("refused" in pipe) {
        far.close(pipe.refused, pipe.reason)
        return unheard
      }
      return { text: (message) => pipe.text(message), bytes: (message) => pipe.bytes(message), closed: () => pipe.closed() }
    }
    far.close(NOT_A_ROUTE_CODE, "not a route")
    return unheard
  })
  return {
    core,
    address,
    reports,
    stop: () => {
      lines.stopAnswering(dialed)
      core.stop()
    },
  }
}
