import { describe, expect, test } from "bun:test"

import { devPhoneShell } from "./dev-shell"
import { shellSurface } from "./surface"

const surfaceFor = (search: string) => {
  const shell = devPhoneShell(search, true)
  if (shell === null) throw new Error("expected the dev phone shell")
  return shellSurface(shell)
}

describe("the phone shell for trying the page in a browser", () => {
  test("finds two computers that pass the same checks as a real phone's", async () => {
    const nearby = await surfaceFor("?phone").nearby()
    expect(nearby?.kind === "searching" ? nearby.computers.map((one) => [one.name, one.code]) : nearby).toEqual([
      ["Studio desk", true],
      ["Kitchen laptop", false],
    ])
  })

  test("finds none, or is kept off the local network, when the address asks for it", async () => {
    expect([await surfaceFor("?phone&nearby=none").nearby(), await surfaceFor("?phone&nearby=denied").nearby()]).toEqual([{ kind: "searching", computers: [] }, { kind: "denied" }])
  })

  test("stops the search like a phone does", async () => {
    expect(await surfaceFor("?phone").ask({ kind: "stopNearby" })).toEqual({ kind: "done" })
  })
})
