import { expect, test } from "bun:test"

import type { TendBoardSession } from "./client"
import { listedStations, listedSessions } from "./listed-sessions"

const station = (sessions: { id: string; unlisted?: true }[]) => ({ sessions: sessions as TendBoardSession[] })

test("a list draws every session but the unlisted, and the stations are handed back untouched when none is unlisted", () => {
  const plain = [station([{ id: "a" }]), station([{ id: "b" }])]
  expect(listedStations(plain)).toBe(plain)
  const drafted = [station([{ id: "a" }, { id: "draft", unlisted: true }])]
  expect(listedStations(drafted)[0]!.sessions.map((session) => session.id)).toEqual(["a"])
  expect(listedSessions([{ id: "draft", unlisted: true }, { id: "b" }] as TendBoardSession[]).map((session) => session.id)).toEqual(["b"])
})
