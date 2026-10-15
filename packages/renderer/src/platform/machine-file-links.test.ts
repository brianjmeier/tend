
import { afterEach, describe, expect, test } from "bun:test"

import type { TendBoardMachinePin } from "../../../protocol/src/client"
import {
  fileLinkHostOf,
  installMachineFileLinkPort,
  openMachineFileLink,
} from "./machine-file-links"

const pin = (machineId: string, pinned: string, declared: string | null): TendBoardMachinePin => ({
  stationId: "workers",
  machineId,
  isThisMachine: machineId === "local",
  pinned,
  declared,
})

afterEach(() => {
  installMachineFileLinkPort()
})

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("the machine a station's file links open on", () => {
  test("is the machine's own ssh target, never its label, so two machines labelled alike open on their own hosts", () => {
    expect(fileLinkHostOf(pin("root@dev-a.internal", "dev", "dev"))).toBe("root@dev-a.internal")
    expect(fileLinkHostOf(pin("brian@dev-b.internal", "dev", null))).toBe("brian@dev-b.internal")
  })

  test("a peer labelled local still opens over ssh on its own host", () => {
    expect(fileLinkHostOf(pin("brian@local.internal", "local", "local"))).toBe("brian@local.internal")
  })

  test("this machine's files open here, with no ssh host", () => {
    expect(fileLinkHostOf(pin("local", "local", "local"))).toBeUndefined()
  })

  test("no pin, no host", () => {
    expect(fileLinkHostOf(undefined)).toBeUndefined()
  })
})

describe("a refused open", () => {
  test("the shell's own words reach the caller's notice", async () => {
    const said: string[] = []
    const errors = console.error
    console.error = () => {}
    installMachineFileLinkPort({
      open: () =>
        Promise.reject({
          code: "machine-file-link-unavailable",
          message: "Tend could not open this file link.",
        }),
    })

    expect(
      openMachineFileLink({ machine: "local", path: "/home/brian/a.ts" }, (words) =>
        said.push(words),
      ),
    ).toBe(true)
    await settled()
    console.error = errors

    expect(said).toEqual(["Tend could not open this file link."])
  })

  test("a rejection with no words of its own names the path", async () => {
    const said: string[] = []
    const errors = console.error
    console.error = () => {}
    installMachineFileLinkPort({ open: () => Promise.reject(new Error("")) })

    openMachineFileLink({ machine: "local", path: "/home/brian/a.ts" }, (words) =>
      said.push(words),
    )
    await settled()
    console.error = errors

    expect(said).toEqual(["Tend could not open /home/brian/a.ts"])
  })

  test("without a port there is nothing to refuse — the caller is told so", () => {
    installMachineFileLinkPort()
    expect(openMachineFileLink({ machine: "local", path: "/home/brian/a.ts" })).toBe(false)
  })
})
