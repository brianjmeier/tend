import { realClock } from "../../packages/protocol/src/timers"
import { startRelay, type Relay } from "./relay"
import { relayBuildOf } from "./route-relay-core"

export type RelayProgramEnvironment = Readonly<{
  [name: string]: string | undefined
}>

export const startRelayProgram = (environment: RelayProgramEnvironment): Relay => {
  const port = Number(environment.PORT ?? "7430")
  return startRelay({
    hostname: environment.TEND_RELAY_BIND ?? "0.0.0.0",
    port: Number.isInteger(port) ? port : 7430,
    clock: realClock,
    random: (count) => crypto.getRandomValues(new Uint8Array(count)),
    subtle: crypto.subtle,
    build: relayBuildOf(environment.TEND_RELAY_BUILD),
    publicUrl: environment.TEND_RELAY_PUBLIC_URL ?? null,
    wait: Bun.sleep,
    report: (line) => {
      console.error(`[tend relay] ${line}`)
    },
  })
}
