import { expect, test } from "bun:test"
import { Window } from "happy-dom"

import { rememberHomeMachineLines } from "./machine-destinations"

const home = "a".repeat(26), machine = "b".repeat(26)
const homeLine = `wss://relay.example/h/${home}/pipe`
const machineLine = `wss://relay.example/i/${home}/m/${machine}/pipe`

test("a paired home page remembers its route and machine links without another code", async () => {
  const window = new Window()
  try {
    const answer = { fingerprint: "c".repeat(32), lines: [{ kind: "relay", url: homeLine }], machines: [{ machineId: "brian@devbox", routeId: machine, fingerprint: "d".repeat(32), line: machineLine }] }
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(answer) })).toBe(true)
    expect(JSON.parse(window.localStorage.getItem("tend.home-line")!)).toEqual({ kind: "sealed", lines: [homeLine], fingerprint: answer.fingerprint })
    expect(JSON.parse(window.localStorage.getItem("tend.machine-lines")!)).toEqual([{ kind: "sealed", lines: [machineLine], fingerprint: "d".repeat(32) }])
  } finally { await window.happyDOM.close() }
})

test("a machine's own line answer or a foreign installation cannot rewrite the home catalog", async () => {
  const window = new Window()
  try {
    const base = { fingerprint: "c".repeat(32), lines: [{ kind: "relay", url: homeLine }] }
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(base) })).toBe(false)
    expect(window.localStorage.getItem("tend.home-line")).toBeNull()
    const foreign = { ...base, machines: [{ machineId: "elsewhere", routeId: machine, fingerprint: "d".repeat(32), line: `wss://relay.example/i/${"e".repeat(26)}/m/${machine}/pipe` }] }
    expect(await rememberHomeMachineLines({ storage: window.localStorage, fetch: async () => Response.json(foreign) })).toBe(false)
    expect(window.localStorage.getItem("tend.machine-lines")).toBeNull()
  } finally { await window.happyDOM.close() }
})
