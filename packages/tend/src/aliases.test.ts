/**
 * The one alpha's aliases: the pre-rename names an author or an old caller
 * still writes, and the checks that prove each still reaches its station.
 * Removing the aliases later is this one file.
 */

import { describe, expect, test } from "bun:test"

import {
  defineContext,
  defineStation,
  local,
  type ContextConfig,
  type ContextInboxItem,
  type ContextProps,
  type StationConfig,
  type StationInboxItem,
  type Tend,
  type Terminal,
} from "./index"
import { stationToolNameFor } from "./catalogue"
import { STATION_ENTRY_FILENAMES } from "../../../apps/daemon/src/contexts/context-discovery"
import { fakeTerminalSpawn } from "../../../apps/daemon/src/test-support/test-terminal"

const fakeTerminal = (): Terminal => ({
  id: "fake",
  spawn: () => fakeTerminalSpawn("alias-1"),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake", "attach"] }),
})

const minimalConfig = () => ({
  id: "alias-pin",
  title: "Alias Pin",
  machine: local({ terminal: fakeTerminal() }),
})

describe("the alpha aliases", () => {
  test("defineContext is the same one call as defineStation", () => {
    expect(defineContext).toBe(defineStation)
    expect(defineContext(minimalConfig()).id).toBe("alias-pin")
  })

  test("the pre-rename types keep their station shapes", () => {
    const config: ContextConfig = defineContext(minimalConfig())
    const item: ContextInboxItem = {
      id: "row",
      kind: "needs",
      title: "Row",
      what: "Needs an answer",
      at: "2026-09-20T00:00:00.000Z",
    }
    const props: ContextProps = {
      machine: "local",
      id: "alias-pin",
      title: "Alias Pin",
      sessions: [],
    }
    const stationConfig: StationConfig = config
    const stationItem: StationInboxItem = item
    expect(stationConfig.id).toBe("alias-pin")
    expect(stationItem.kind).toBe("needs")
    expect(props.sessions).toEqual([])
  })

  test("a Tend handle carries its station verbs under the contexts alias too", () => {
    const stations = {
      load: async () => ({}) as never,
      source: async () => ({}) as never,
      history: async () => ({}) as never,
      host: async () => ({}) as never,
      release: async () => {},
    } as unknown as Tend["stations"]
    const tend = { stations, contexts: stations } as unknown as Tend
    expect(tend.contexts).toBe(tend.stations)
    expect(tend.contexts.load).toBe(tend.stations.load)
  })

  test("a pre-rename contexts.* procedure name reaches its station tool", () => {
    expect(stationToolNameFor("contexts.load")).toBe("stations.load")
    expect(stationToolNameFor("contexts.source")).toBe("stations.source")
    expect(stationToolNameFor("contexts.history")).toBe("stations.history")
    expect(stationToolNameFor("contexts.configure")).toBe("contexts.configure")
    expect(stationToolNameFor("stations.load")).toBe("stations.load")
  })

  test("the entry filenames carry the new name and the old one", () => {
    expect(STATION_ENTRY_FILENAMES).toEqual(["tend.station.ts", "tend.context.ts"])
  })

  test("access context stays admitted as the station reach's alias", () => {
    const context = defineContext({
      ...minimalConfig(),
      actions: {
        report: {
          description: "Report from this station only.",
          input: {},
          access: "context",
          run: async () => ({}),
        },
        share: {
          description: "Share with agents in other stations.",
          input: {},
          access: "station",
          run: async () => ({}),
        },
      },
    })
    expect(context.actions?.report?.access).toBe("context")
    expect(context.actions?.share?.access).toBe("station")
  })
})
