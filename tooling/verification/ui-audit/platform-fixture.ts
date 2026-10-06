import type { TendClientPort, TendClientState, TendInitialSources } from "../../../packages/protocol/src/client"
import { adaptAuditViewStyles, type AuditViewStylePolicy } from "./view-style-fixture"

export function adaptAuditPlatform(client: TendClientPort, metadata: { stationsDirectory: string; initialSources: TendInitialSources; viewStyles?: AuditViewStylePolicy }): TendClientPort {
  const viewClient = adaptAuditViewStyles(client, metadata.viewStyles)
  let prior: TendClientState | undefined
  let derived: TendClientState | undefined
  return { ...viewClient, getState: () => {
    const state = client.getState()
    if (prior === state && derived) return derived
    prior = state
    derived = { ...state, ...(state.settings ? { settings: { ...state.settings, stationsDirectory: metadata.stationsDirectory } } : {}), initialSources: metadata.initialSources }
    return derived
  } }
}
