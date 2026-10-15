
import { afterEach, describe, expect, test } from "bun:test"

import type { TendBoardMachinePin } from "../../../protocol/src/client"
import {
  fileLinkHostOf,
  installMachineFileLinkPort,
  openMachineFileLink,
} from "./machine-file-links"

const pin = (pinned: string, declared: string | null): TendBoardMachinePin => ({
  stationId: "workers",
  machineId: pinned,
  isThisMachine: pinned === "local",
  pinned,
  declared,
})

afterEach(() => {
  installMachineFileLinkPort()
})

const settled = () => new Promise((resolve) => setTimeout(resolve, 0))

describe("the machine a station's file links open on", () => {
  test("mid-migration the holder wins over the declaration", () => {
    expect(
      fileLinkHostOf(pin("dev-brian", "local")),
    ).toBe("dev-brian")
  })

  test("a station two machines claim declares nothing and still routes", () => {
    expect(
      fileLinkHostOf(pin("dev-brian", null)),
    ).toBe("dev-brian")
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
