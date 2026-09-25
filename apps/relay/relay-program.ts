/**
 * Lifecycle owner for the Bun relay program. Keeping environment parsing and
 * durable-registry ownership here lets tests restart the same program the
 * container runs without importing signal handlers or exiting the process.
 */

import { openSqliteMachineFenceRegistry } from "./machine-fence-sqlite"
import { openSqliteHomeFenceStore } from "./home-fence-sqlite"
import { startRelay, type Relay } from "./relay"
import { relayBuildOf } from "./relay-core"

export type RelayProgramEnvironment = Readonly<{
  [name: string]: string | undefined
}>

export const startRelayProgram = (
  environment: RelayProgramEnvironment,
): Relay => {
  const port = Number(environment.PORT ?? "7430")
  const allowedHomes = (environment.ALLOWED_HOMES ?? "")
    .split(",")
    .map((hostId) => hostId.trim())
    .filter((hostId) => hostId.length > 0)
  const machineFencePath = environment.TEND_RELAY_MACHINE_FENCE_PATH?.trim()
  const homeFencePath = environment.TEND_RELAY_HOME_FENCE_PATH?.trim()
  const homeFences =
    homeFencePath === undefined || homeFencePath.length === 0
      ? undefined
      : openSqliteHomeFenceStore(homeFencePath)
  let machineFences: ReturnType<typeof openSqliteMachineFenceRegistry> | undefined
  let relay: Relay
  try {
    machineFences = machineFencePath === undefined || machineFencePath.length === 0
      ? undefined
      : openSqliteMachineFenceRegistry(machineFencePath)
    relay = startRelay({
      hostname: environment.TEND_RELAY_BIND ?? "0.0.0.0",
      port: Number.isInteger(port) ? port : 7430,
      allowedHomes,
      /* The deploy's stamp (the Dockerfile's build argument), said in
         every hello so a daemon can tell which relay answered. */
      build: relayBuildOf(environment.TEND_RELAY_BUILD),
      ...(environment.TEND_RELAY_PUBLIC_URL === undefined
        ? {}
        : { publicUrl: environment.TEND_RELAY_PUBLIC_URL }),
      ...(environment.TEND_RELAY_DOMAIN === undefined
        ? {}
        : { domain: environment.TEND_RELAY_DOMAIN }),
      ...(machineFences === undefined
        ? {}
        : {
            machineFences,
            machineEnrollment: machineFences,
          }),
      ...(homeFences === undefined ? {} : { homeFences }),
    })
  } catch (error) {
    machineFences?.close()
    homeFences?.close()
    throw error
  }

  let stopping: Promise<void> | undefined
  return {
    url: relay.url,
    port: relay.port,
    connectedHomes: relay.connectedHomes,
    stop: () => {
      stopping ??= relay.stop().finally(() => {
        machineFences?.close()
        homeFences?.close()
      })
      return stopping
    },
  }
}
