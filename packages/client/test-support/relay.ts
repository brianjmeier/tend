import { createRelayCore, type RelayClock, type RouteSocket } from "../../../apps/relay/src/core"
import { parseRoutePath } from "../../protocol/src/relay"
import type { FakeLines, FarEnd, FarHeard } from "../../world/src/fake"
import type { Cryptography, Random } from "../../world/src/index"

export type Door = "endpoint" | "pipe"

export type Carried = { readonly door: Door; readonly way: "heard" | "sent"; readonly frame: string | Uint8Array }

export type RecordingRelay = {
  carried(): readonly Carried[]
  stop(): void
}

const NOT_A_ROUTE_CODE = 4404

const unheard: FarHeard = { text: () => {}, bytes: () => {}, closed: () => {} }

const kept = (frame: string | Uint8Array): string | Uint8Array => (typeof frame === "string" ? frame : frame.slice())

export const recordingRelay = (lines: FakeLines, address: string, world: { readonly clock: RelayClock; readonly random: Random; readonly crypto: Cryptography }): RecordingRelay => {
  const carried: Carried[] = []
  const core = createRelayCore({ clock: world.clock, random: world.random, crypto: world.crypto, remember: () => {}, report: () => {} })
  const http = new URL(address)
  const dialed = `${http.protocol === "https:" ? "wss:" : "ws:"}//${http.host}`

  const socketOf = (door: Door, far: FarEnd, heard: () => void): RouteSocket => {
    let open = true
    return {
      send: (data) => {
        if (!open) return
        carried.push({ door, way: "sent", frame: kept(data) })
        far.send(data)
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

  const hearing = (door: Door, heard: FarHeard): FarHeard => ({
    text: (message) => {
      carried.push({ door, way: "heard", frame: message })
      heard.text(message)
    },
    bytes: (message) => {
      carried.push({ door, way: "heard", frame: message.slice() })
      heard.bytes(message)
    },
    closed: (code, reason) => heard.closed(code, reason),
  })

  lines.answer(dialed, (url, far) => {
    const place = parseRoutePath(new URL(url).pathname)
    if (place?.door === "endpoint") {
      let heard = (): void => {}
      const session = core.endpointOpened(socketOf("endpoint", far, () => heard()), place.route, { origin: http.origin, host: http.host })
      heard = () => session.heard()
      return hearing("endpoint", { text: (message) => void session.text(message), bytes: (message) => session.bytes(message), closed: () => session.closed() })
    }
    if (place?.door === "pipe") {
      const pipe = core.pipeOpened(socketOf("pipe", far, () => {}), place.route)
      if ("refused" in pipe) {
        far.close(pipe.refused, pipe.reason)
        return unheard
      }
      return hearing("pipe", { text: (message) => pipe.text(message), bytes: (message) => pipe.bytes(message), closed: () => pipe.closed() })
    }
    far.close(NOT_A_ROUTE_CODE, "not a route")
    return unheard
  })

  return {
    carried: () => [...carried],
    stop: () => {
      lines.stopAnswering(dialed)
      core.stop()
    },
  }
}
