import { createContext, useContext } from "react"

import { Banner, type BannerAction } from "../../../kit/src/index"
import type { TendClientPort } from "../../../protocol/src/client"
import type { GoogleCloudAuthenticationPort } from "../platform/google-cloud-authentication"
import type { MachineAway } from "./machine-reach"

export type MachineRecovery = {
  readonly signIn: (() => Promise<void>) | null
  readonly retry: () => Promise<void>
}

export const createMachineRecovery = (
  client: Pick<TendClientPort, "redialMachines" | "retry">,
  authentication: GoogleCloudAuthenticationPort | undefined,
): MachineRecovery => ({
  signIn: authentication === undefined ? null : async () => {
    await authentication.login()
    await Promise.allSettled([client.redialMachines()])
  },
  retry: async () => {
    await Promise.allSettled([client.redialMachines(), client.retry()])
  },
})

const MachineRecoveryContext = createContext<MachineRecovery>({ signIn: null, retry: async () => {} })

export const MachineRecoveryProvider = MachineRecoveryContext.Provider

export const useMachineRecovery = (): MachineRecovery => useContext(MachineRecoveryContext)

export const machineRecoveryAction = (
  away: Exclude<MachineAway, "reconnecting">,
  recovery: MachineRecovery,
  onFailure: (error: unknown) => void,
): BannerAction => {
  const signIn = recovery.signIn
  if (away === "sign-in" && signIn !== null) {
    return { label: "Sign in", icon: "external", onPress: () => void signIn().catch(onFailure) }
  }
  return { label: "Retry", icon: "refresh", onPress: () => void recovery.retry().catch(onFailure) }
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
  return (
    <Banner
      tone={away === "reconnecting" ? "warn" : "lost"}
      busy={away === "reconnecting"}
      {...(away === "reconnecting" ? {} : { action: machineRecoveryAction(away, recovery, onFailure) })}
    >
      {awaySentence(away, machine)}
    </Banner>
  )
}
