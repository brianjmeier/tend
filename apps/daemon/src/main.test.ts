import { describe, expect, test } from "bun:test"

import { BUILD_FLAG, type Itself } from "./itself"
import { flagsOf } from "./main"
import { CREDENTIAL_FLAG, IF_FREE_FLAG, MACHINE_FLAG } from "./machines/start"

const FROM_SOURCE: Itself = { kind: "source", runtime: "/opt/bun", entry: "/tend/apps/daemon/src/tend-daemon.ts" }

const TOLD = ["--under", "/home/far/.tend", "--code", "/home/far/code", BUILD_FLAG, "shed.1"]

const hereOf = (args: readonly string[]): unknown => {
  const flags = flagsOf(args, FROM_SOURCE)
  return typeof flags === "string" ? flags : flags.here
}

describe("the flags a daemon is started with", () => {
  test("a daemon told to start only if no daemon holds its folder looks, and one told nothing takes the folder over", () => {
    expect(hereOf([...TOLD, MACHINE_FLAG, "shed", CREDENTIAL_FLAG, IF_FREE_FLAG])).toEqual({ kind: "linked", machine: "shed", own: null, takes: "if-free" })
    expect(hereOf([...TOLD, MACHINE_FLAG, "shed", CREDENTIAL_FLAG])).toEqual({ kind: "linked", machine: "shed", own: null, takes: "over" })
  })

  test("only a daemon started for a linked machine is told to look", () => {
    expect(typeof hereOf([...TOLD, IF_FREE_FLAG])).toBe("string")
  })
})
