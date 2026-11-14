import { describe, expect, test } from "bun:test"

import {
  ask,
  codeTendy,
  decodeGardenBoard,
  decodeWith,
  garden,
  gardenOfSession,
  HOME,
  pageBody,
  regionOf,
  roleInfo,
  thread,
  view,
  workState,
  type Asker,
  type Decoder,
  type GardenBoard,
  type GardenId,
  type SessionId,
  type WorkState,
} from "../../protocol/src/index"
import type { Tendy, Data } from "./index"

const wire = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

const gardenBoard: Decoder<GardenBoard> = { decode: decodeGardenBoard }

const expectDecodes = <T>(decoder: Decoder<T>, value: T): void => {
  expect(decodeWith(decoder, wire(value))).toEqual({ kind: "decoded", value })
}

const repeated = (ids: readonly string[]): readonly string[] => ids.filter((id, index) => ids.indexOf(id) !== index)

const askOfState = (state: WorkState): string | null => (state.kind === "waitingOnYou" ? state.ask : null)

export const dataContract = (name: string, make: () => Data): void => {
  describe(`${name}: the data the app holds`, () => {
    const data = make()
    const sessions = new Set<string>(data.tendies.map((tendy) => tendy.session))
    const tendies = new Set<string>(data.codeTendies.map((tendy) => tendy.id))
    const held = new Set<string>(data.gardens.map((each) => each.garden.id))
    const roles = new Set<string>(data.roles.map((role) => role.id))
    const standsIn = (id: GardenId): boolean => held.has(id) || data.tendies.some((tendy) => gardenOfSession(tendy.session) === id)
    const names = (by: Asker): boolean => (by.kind === "session" ? sessions.has(by.session) : tendies.has(by.tendy))
    const tendyOf = (session: SessionId): Tendy | undefined => data.tendies.find((tendy) => tendy.session === session)

    test("Home comes first and sits inside no garden", () => {
      expect(data.gardens[0]?.garden.id).toBe(HOME)
      expect(data.gardens[0]?.garden.within).toBeNull()
    })

    test("no garden, role, Tendy, ask, page or thread is held twice", () => {
      expect(repeated(data.gardens.map((each) => each.garden.id))).toEqual([])
      expect(repeated(data.roles.map((role) => role.id))).toEqual([])
      expect(repeated(data.tendies.map((tendy) => tendy.session))).toEqual([])
      expect(repeated(data.codeTendies.map((tendy) => tendy.id))).toEqual([])
      expect(repeated(data.asks.map((each) => each.id))).toEqual([])
      expect(repeated(data.pages.map((page) => `${page.session} ${page.page}`))).toEqual([])
      expect(repeated(data.threads.map((each) => each.id))).toEqual([])
    })

    test("every record is what the wire carries", () => {
      data.gardens.forEach((each) => expectDecodes(garden, each.garden))
      data.roles.forEach((role) => expectDecodes(roleInfo, role))
      data.tendies.forEach((tendy) => expectDecodes(workState, tendy.state))
      data.codeTendies.forEach((tendy) => expectDecodes(codeTendy, tendy))
      data.asks.forEach((each) => expectDecodes(ask, each))
      data.drawn.forEach((drawn) => expectDecodes(view, drawn.view))
      data.pages.forEach((page) => expectDecodes(pageBody, page.body))
      data.threads.forEach((each) => expectDecodes(thread, each))
    })

    test("every garden's board and every Tendy's board decodes as a garden board", () => {
      data.gardens.forEach((each) => expectDecodes(gardenBoard, each.board))
      data.tendies.forEach((tendy) => expectDecodes(gardenBoard, tendy.board))
    })

    test("every garden sits inside a garden held, picks roles held, and its own Tendy is one of the Tendies", () => {
      data.gardens.slice(1).forEach((each) => {
        expect(held.has(each.garden.within ?? "")).toBe(true)
        each.garden.roles.forEach((role) => expect(roles.has(role)).toBe(true))
        expect(each.tendy === null || sessions.has(each.tendy)).toBe(true)
      })
      expect(data.gardens[0]?.tendy === null || sessions.has(data.gardens[0]!.tendy)).toBe(true)
    })

    test("every Tendy wears a role held, stands in a garden held or in the garden of a Tendy, and was started by a Tendy held", () => {
      data.tendies.forEach((tendy) => {
        expect(roles.has(tendy.role)).toBe(true)
        expect(standsIn(tendy.garden)).toBe(true)
        expect(tendy.startedBy === null || sessions.has(tendy.startedBy)).toBe(true)
      })
      data.codeTendies.forEach((tendy) => {
        expect(roles.has(tendy.role)).toBe(true)
        expect(held.has(tendy.garden)).toBe(true)
      })
    })

    test("a Tendy waiting on the person waits on an ask it raised", () => {
      const waits = [
        ...data.tendies.map((tendy) => [askOfState(tendy.state), { kind: "session", session: tendy.session }] as const),
        ...data.codeTendies.map((tendy) => [tendy.state.kind === "waitingOnYou" ? tendy.state.ask : null, { kind: "tendy", tendy: tendy.id }] as const),
      ]
      waits.forEach(([id, from]) => {
        if (id !== null) expect(data.asks.find((each) => each.id === id)?.from).toEqual(from)
      })
    })

    test("every ask, drawing, page and thread names a Tendy held", () => {
      data.asks.forEach((each) => expect(names(each.from)).toBe(true))
      data.drawn.forEach((drawn) => expect(names(drawn.by)).toBe(true))
      data.pages.forEach((page) => expect(sessions.has(page.session)).toBe(true))
      data.threads.forEach((each) => expect(data.pages.some((page) => page.session === each.session && page.page === each.page)).toBe(true))
    })

    test("a Tendy draws only into a region of its own board", () => {
      data.drawn.forEach((drawn) => {
        if (drawn.by.kind === "session") expect(tendyOf(drawn.by.session)?.board.template.regions.some((region) => region.id === drawn.region)).toBe(true)
      })
    })

    test("every proposal on a board is by the person, a role held or a Tendy held, and a move or a removal names a region the board has", () => {
      const boards = [...data.gardens.map((each) => each.board), ...data.tendies.map((tendy) => tendy.board)]
      boards.forEach((board) =>
        board.proposals.forEach((proposal) => {
          const by = proposal.by
          if (by.kind === "tendy") expect(sessions.has(by.sessionId)).toBe(true)
          if (by.kind === "role") expect(roles.has(by.role)).toBe(true)
          if (proposal.edit.kind !== "add") expect(board.template.regions.map((region) => region.id)).toContain(regionOf(proposal.edit))
        }),
      )
    })
  })
}
