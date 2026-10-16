import { createContext, useContext } from "react"

import { Banner, type BannerAction } from "../../../kit/src/index"
import type { TendClientPort } from "../../../protocol/src/client"
import type { GoogleCloudAuthenticationPort } from "../platform/google-cloud-authentication"
import type { MachineAway } from "./machine-reach"

export type MachineRecovery = {
  readonly signIn: (() => Promise<void>) | null
  readonly retry: (() => Promise<void>) | null
}

export const NO_MACHINE_RECOVERY: MachineRecovery = { signIn: null, retry: null }

export const createMachineRecovery = (
  client: Pick<TendClientPort, "redialMachines" | "retry">,
  authentication: GoogleCloudAuthenticationPort | undefined,
): MachineRecovery => {
  const redial = client.redialMachines
  if (redial === null) return NO_MACHINE_RECOVERY
  return {
    signIn: authentication === undefined ? null : async () => {
      await authentication.login()
      await redial()
    },
    retry: async () => {
      await Promise.all([redial(), client.retry()])
    },
  }
}

const MachineRecoveryContext = createContext<MachineRecovery>(NO_MACHINE_RECOVERY)

export const MachineRecoveryProvider = MachineRecoveryContext.Provider

export const useMachineRecovery = (): MachineRecovery => useContext(MachineRecoveryContext)

export const machineRecoveryAction = (
  away: Exclude<MachineAway, "reconnecting">,
  recovery: MachineRecovery,
  onFailure: (error: unknown) => void,
): BannerAction | null => {
  const { signIn, retry } = recovery
  if (away === "sign-in" && signIn !== null) {
    return { label: "Sign in", icon: "key", onPress: () => void signIn().catch(onFailure) }
  }
  return retry === null ? null : { label: "Retry", icon: "refresh", onPress: () => void retry().catch(onFailure) }
}

const awaySentence = (away: MachineAway, machine: string): string => {
  switch (away) {
    case "reconnecting": return `Reconnecting to ${machine}. This chat may be behind.`
    case "unreachable": return `${machine} is unreachable. This chat stopped updating.`
    case "sign-in": return `${machine} needs you to sign in. This chat stopped updating.`
  }
}

export function MachineAwayBanner({
  away,
  machine,
  onFailure,
}: {
  readonly away: MachineAway
  readonly machine: string
  readonly onFailure: (error: unknown) => void
}) {
  const recovery = useMachineRecovery()
  const action = away === "reconnecting" ? null : machineRecoveryAction(away, recovery, onFailure)
  return (
    <Banner tone={away === "reconnecting" ? "warn" : "lost"} busy={away === "reconnecting"} {...(action === null ? {} : { action })}>
      {awaySentence(away, machine)}
    </Banner>
  )
}
