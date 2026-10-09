import { afterEach, expect, test } from "bun:test"
import { getUpdatesPort, installUpdatesPort, updateLineOf, updateStatusOf, type UpdateSnapshot, type UpdatesPort } from "./updates"
afterEach(() => installUpdatesPort())
test("updates are absent until a desktop installs its port", () => {
  expect(getUpdatesPort()).toBeUndefined()
  const port = {} as UpdatesPort
  installUpdatesPort(port)
  expect(getUpdatesPort()).toBe(port)
  installUpdatesPort()
  expect(getUpdatesPort()).toBeUndefined()
})

const idle: UpdateSnapshot = { revision: 1, phase: "idle", currentVersion: "0.0.1-alpha.85" }
const staged: UpdateSnapshot = { ...idle, phase: "staged", version: "0.0.1-alpha.86", token: "t", staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: false } }

test("each update state is one line of words and at most one press with a glyph", () => {
  const refresh = { label: "Refresh to install", icon: "refresh", act: "install" } as const
  const switchNow = { label: "Switch now", icon: "bolt", act: "switchNow" } as const
  const retry = { label: "Retry", icon: "refresh", act: "retry" } as const
  expect(updateStatusOf(staged, "running")).toEqual({ words: "alpha.86 ready", press: refresh })
  expect(updateStatusOf({ ...staged, staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: true } }, "running")).toEqual({ words: "alpha.86 ready, untested", press: refresh })
  expect(updateStatusOf({ ...staged, message: "The hosting daemon postponed the update." }, "running")).toEqual({ words: "alpha.86 ready: The hosting daemon postponed the update.", press: refresh })
  const waiting: UpdateSnapshot = { ...staged, phase: "waiting", waiting: { conversations: 1, remote: 0, deploy: "dev-brian" } }
  expect(updateStatusOf(waiting, "running")).toEqual({ words: "alpha.86 waits: 1 conversation, dev-brian syncing", press: switchNow })
  expect(updateStatusOf({ ...waiting, waiting: { conversations: 2, remote: 3, deploy: null } }, "running")?.words).toBe("alpha.86 waits: 2 conversations, 3 remote operations")
  expect(updateStatusOf({ ...waiting, waiting: { conversations: 0, remote: 1, deploy: null } }, "running")?.words).toBe("alpha.86 waits: 1 remote operation")
  const { waiting: _, ...pressed } = waiting
  expect(updateStatusOf(pressed, "running")).toEqual({ words: "alpha.86 waits", press: null })
  expect(updateStatusOf({ ...idle, phase: "installing", version: "0.0.1-alpha.86" }, "running")).toEqual({ words: "Switching to alpha.86", press: null })
  const refused: UpdateSnapshot = { ...idle, phase: "ready", version: "0.0.1-alpha.86", token: "t", message: "Could not prepare alpha.86: The state document is from a newer build." }
  expect(updateStatusOf(refused, "running")).toEqual({ words: "Could not prepare alpha.86: The state document is from a newer build.", press: retry })
  expect(updateStatusOf({ ...idle, phase: "failed", message: "Could not prepare alpha.86: The prepared download changed on disk." }, "running"))
    .toEqual({ words: "Could not prepare alpha.86: The prepared download changed on disk.", press: retry })
  expect(updateStatusOf({ ...idle, phase: "incomplete", message: "Installation may be incomplete." }, "running")).toEqual({ words: "Installation may be incomplete.", press: null })
  for (const phase of ["idle", "checking", "downloading", "staging", "unavailable"] as const) {
    expect(updateStatusOf({ ...idle, phase, version: "0.0.1-alpha.86", token: "t" }, "running")).toBeNull()
  }
})

test("a crashed daemon on a fresh build names the kept build and how to return to it", () => {
  const fresh: UpdateSnapshot = { ...idle, currentVersion: "0.0.1-alpha.86", kept: "0.0.1-alpha.85" }
  expect(updateStatusOf(fresh, "crashed")).toEqual({ words: "alpha.85 is kept: tend rollback", press: null })
  expect(updateStatusOf(fresh, "running")).toBeNull()
  expect(updateStatusOf({ ...idle, currentVersion: "0.0.1-alpha.86" }, "crashed")).toBeNull()
})

test("the line a shell prints is the slot's words, or the running build when the slot is empty", () => {
  expect(updateLineOf(staged)).toBe("alpha.86 ready")
  expect(updateLineOf(idle)).toBe("alpha.85 is running")
  expect(updateLineOf({ ...idle, currentVersion: "1.2.3" })).toBe("1.2.3 is running")
})
