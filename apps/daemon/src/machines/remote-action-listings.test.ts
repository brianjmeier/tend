import { describe, expect, test } from "bun:test"

import { decodeStationActions, listingsFromMachine, remoteAgentActionTools } from "./remote-action-listings"

const listing = (station: string, extra: Record<string, unknown> = {}) =>
  ({ station, stationTitle: station, action: "fix", operation: `actions.${station}.fix`, description: "Fix it.", access: "all", delegable: false, runsOn: "here", ...extra })

describe("a machine's station actions, read across the link", () => {
  test("a hosting daemon's own listings decode, optional fields and all", () => {
    const answer = { actions: [listing("workers", { title: "Fix", confirm: "confirmed", effect: "deletes", grantResource: "workerId" })] }
    expect(decodeStationActions(answer)).toEqual(answer.actions as never)
  })

  test("anything else is refused whole: an unknown field, an operation that is not its own, a listing already placed elsewhere", () => {
    for (const actions of [[listing("workers", { extra: 1 })], [listing("workers", { operation: "actions.prs.fix" })], [listing("workers", { runsOn: { host: "x" } })], [listing("workers", { access: "anyone" })]]) {
      expect(() => decodeStationActions({ actions })).toThrow("The remote stations.actions response was refused.")
    }
    expect(() => decodeStationActions({ actions: [], more: true })).toThrow("refused")
  })

  test("the reading daemon keeps only the stations its ownership places on that machine, each naming the declared host", () => {
    const decoded = decodeStationActions({ actions: [listing("workers"), listing("stray")] })
    expect(listingsFromMachine(decoded, new Map([["workers", "dev-brian"]]))).toEqual([{ ...listing("workers"), runsOn: { host: "dev-brian" } }] as never)
  })

  test("remote discovery pairs canonical schemas with agent-callable action metadata", () => {
    const input = { type: "object" as const, additionalProperties: false, properties: {
      workerId: { type: "string" as const, enum: ["worker-a", "worker-b"] },
      confirmed: { type: "boolean" as const },
    }, required: ["workerId"] }
    const actions = decodeStationActions({ actions: [
      listing("workers", { access: "station", delegable: true, grantResource: "workerId", confirm: "confirmed" }),
      listing("public"),
      listing("private", { access: "user" }),
      listing("missing"),
    ] })
    const tools = ["workers", "public", "private", "unlisted"].map(station => ({
      name: `actions.${station}.fix`, description: "Canonical action description.", input,
    }))
    expect(remoteAgentActionTools({ tools }, actions)).toEqual([
      { ...tools[0], grantFor: "user", grantResource: "workerId" },
      { ...tools[1], grantFor: "session" },
    ])
    expect(input.properties.workerId.enum).toEqual(["worker-a", "worker-b"])
  })

  test("malformed or duplicate remote tool declarations are refused instead of guessed", () => {
    const tool = { name: "actions.workers.fix", description: "Fix.", input: { type: "object", properties: {}, required: [] } }
    for (const value of [{ tools: [tool, tool] }, { tools: [{ ...tool, input: null }] }, { tools: [{ ...tool, extra: true }] }, { tools: {}, extra: true }]) {
      expect(() => remoteAgentActionTools(value, [listing("workers")] as never)).toThrow("remote tools response was refused")
    }
    expect(() => remoteAgentActionTools({ tools: [tool] }, [listing("workers"), listing("workers")] as never)).toThrow("remote action metadata was refused")
  })
})
