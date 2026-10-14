import { useMemo, useSyncExternalStore } from "react"

import type { TendBoardFrame, TendBoardMachinePin, TendBoardStation } from "../../../protocol/src/client"
import type { Clock } from "../../../protocol/src/clock"
import { isSustainedAway, UNREACHABLE_AFTER_MS } from "../../../protocol/src/connection-state"

export const reconnectingSentence = (machine: string | null): string =>
  machine === null ? "Reconnecting." : `Reconnecting to ${machine}.`

export type MachineOf = (stationId: string) => string | null

export type MachineReach = {
  readonly resolve: (stations: readonly TendBoardStation[], machineOf: MachineOf) => readonly TendBoardStation[]
  readonly subscribe: (listener: () => void) => () => void
  readonly version: () => number
}

const UNPINNED = ""

const isCalmed = (frame: TendBoardFrame | null): frame is TendBoardFrame =>
  frame?.kind === "reconnecting" && frame.reason !== "auth-required"

const reachedFrame = (frame: TendBoardFrame, awayForMs: number, machine: string | null): TendBoardFrame =>
  isSustainedAway(awayForMs)
    ? { kind: "machine-unreachable", detail: frame.detail }
    : { ...frame, detail: reconnectingSentence(machine) }

export const isMachineAway = (station: Pick<TendBoardStation, "frame">): boolean =>
  station.frame?.kind === "reconnecting" || station.frame?.kind === "machine-unreachable"

export const machineOfPins = (pins: readonly TendBoardMachinePin[] | undefined): MachineOf =>
  (stationId) => pins?.find(pin => pin.stationId === stationId)?.pinned ?? null

export const createMachineReach = (clock: Clock): MachineReach => {
  let awaySince = new Map<string, number>()
  let version = 0
  let crossing: unknown
  const listeners = new Set<() => void>()
  const disarm = (): void => {
    if (crossing === undefined) return
    clock.clearTimeout(crossing)
    crossing = undefined
  }
  const arm = (now: number): void => {
    disarm()
    if (listeners.size === 0) return
    const pending = [...awaySince.values()].map(since => since + UNREACHABLE_AFTER_MS - now).filter(left => left > 0)
    if (pending.length === 0) return
    crossing = clock.setTimeout(() => {
      crossing = undefined
      version += 1
      for (const listener of [...listeners]) listener()
    }, Math.min(...pending))
  }
  return {
    resolve: (stations, machineOf) => {
      const now = clock.now()
      const keyOf = (stationId: string): string => machineOf(stationId) ?? UNPINNED
      const away = new Set(stations.filter(station => isCalmed(station.frame)).map(station => keyOf(station.id)))
      awaySince = new Map([...away].map(machine => [machine, awaySince.get(machine) ?? now]))
      const known = [...awaySince].filter(([machine]) => machine !== UNPINNED).map(([, since]) => since)
      if (awaySince.has(UNPINNED) && known.length > 0) awaySince.set(UNPINNED, Math.min(awaySince.get(UNPINNED)!, ...known))
      arm(now)
      return stations.map(station => isCalmed(station.frame)
        ? { ...station, frame: reachedFrame(station.frame, now - awaySince.get(keyOf(station.id))!, machineOf(station.id)) }
        : station)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      arm(clock.now())
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) disarm()
      }
    },
    version: () => version,
  }
}

export const useReachedStations = (
  reach: MachineReach,
  stations: readonly TendBoardStation[] | undefined,
  machineOf: MachineOf,
): readonly TendBoardStation[] | undefined => {
  const crossed = useSyncExternalStore(reach.subscribe, reach.version, reach.version)
  return useMemo(
    () => stations === undefined ? undefined : reach.resolve(stations, machineOf),
    [reach, stations, machineOf, crossed],
  )
}
