import { expect, test } from "bun:test"

import { everyModule, waitsOn, type ModuleId } from "./modules"

test("every module is named once, under the cluster that owns it", () => {
  const modules = everyModule()
  expect(new Set(modules).size).toBe(modules.length)
  expect(modules).toContain("contracts/sdk")
  expect(modules).toContain("conversations/asks")
  expect(modules).toContain("app/asks")
  expect(modules).toContain("roles/builder")
})

test("a scenario waits on the modules it needs that are not wired yet, in the order it names them", () => {
  const needs: ModuleId[] = ["runtime/runtime", "sessions/sessions", "conversations/turns"]
  expect(waitsOn(needs, [])).toEqual(needs)
  expect(waitsOn(needs, ["sessions/sessions"])).toEqual(["runtime/runtime", "conversations/turns"])
  expect(waitsOn(needs, ["conversations/turns", "runtime/runtime", "sessions/sessions", "state/state"])).toEqual([])
})
