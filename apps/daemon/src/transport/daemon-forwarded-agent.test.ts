import { expect, test } from "bun:test"

import { decodeForwardedAgent, encodeForwardedAgent } from "./daemon-forwarded-agent"

const FROM = { sessionId: "sess-origin", stationId: "planner" }

test("an agent called by one word, by two, or by an old word pair crosses to another machine under its name", () => {
  for (const callsign of ["Clover", "Moss Tayberry", "Moss Tayberry 2", "far-otter"]) {
    expect(decodeForwardedAgent(encodeForwardedAgent({ ...FROM, callsign }))).toEqual({ ...FROM, callsign })
  }
})

test("a name that is blank, padded, broken over lines, or a sentence is not forwarded", () => {
  for (const callsign of ["", " Clover", "Clover ", "Moss  Tayberry", "Moss\nTayberry", "not a callsign"]) {
    expect(() => encodeForwardedAgent({ ...FROM, callsign })).toThrow("The forwarded agent identity is invalid.")
  }
})
