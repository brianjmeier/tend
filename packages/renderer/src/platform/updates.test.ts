import { afterEach, expect, test } from "bun:test"
import { crashLineOf, getUpdatesPort, installUpdatesPort, updateLineOf, type UpdateLine, type UpdatePress, type UpdateSnapshot, type UpdatesPort } from "./updates"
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

const news = (words: string, press: UpdatePress | null): UpdateLine => ({ kind: "news", words, press })

test("each update state is one line of words and at most one press with a glyph", () => {
  const refresh = { label: "Refresh to install", icon: "refresh", act: "install", token: "t" } as const
  const switchNow = { label: "Switch now", icon: "bolt", act: "switchNow" } as const
  const retry = { label: "Retry", icon: "refresh", act: "retry" } as const
  expect(updateLineOf(staged)).toEqual(news("alpha.86 ready", refresh))
  expect(updateLineOf({ ...staged, staged: { buildId: "0.0.1-alpha.86+cccccccccccc", untested: true } })).toEqual(news("alpha.86 ready, untested", refresh))
  expect(updateLineOf({ ...staged, message: "The hosting daemon postponed the update." })).toEqual(news("alpha.86 ready: The hosting daemon postponed the update.", refresh))
  const waiting: UpdateSnapshot = { ...staged, phase: "waiting", waiting: { conversations: 1, remote: 0, deploy: "dev-brian" } }
  expect(updateLineOf(waiting)).toEqual(news("alpha.86 waits: 1 conversation, dev-brian syncing", switchNow))
  expect(updateLineOf({ ...waiting, waiting: { conversations: 2, remote: 3, deploy: null } }).words).toBe("alpha.86 waits: 2 conversations, 3 remote operations")
  expect(updateLineOf({ ...waiting, waiting: { conversations: 0, remote: 1, deploy: null } }).words).toBe("alpha.86 waits: 1 remote operation")
  const { waiting: _, ...pressed } = waiting
  expect(updateLineOf(pressed)).toEqual(news("alpha.86 waits", null))
  expect(updateLineOf({ ...idle, phase: "installing", version: "0.0.1-alpha.86" })).toEqual(news("Switching to alpha.86", null))
  const refused: UpdateSnapshot = { ...idle, phase: "ready", version: "0.0.1-alpha.86", token: "t", message: "Could not prepare alpha.86: The state document is from a newer build." }
  expect(updateLineOf(refused)).toEqual(news("Could not prepare alpha.86: The state document is from a newer build.", retry))
  expect(updateLineOf({ ...idle, phase: "failed", message: "Could not prepare alpha.86: The prepared download changed on disk." }))
    .toEqual(news("Could not prepare alpha.86: The prepared download changed on disk.", retry))
  expect(updateLineOf({ ...idle, phase: "incomplete", message: "Installation may be incomplete." })).toEqual(news("Installation may be incomplete.", null))
  for (const phase of ["idle", "checking", "downloading", "staging", "unavailable"] as const) {
    expect(updateLineOf({ ...idle, phase, version: "0.0.1-alpha.86", token: "t" })).toEqual({ kind: "running", words: "alpha.85 is running" })
  }
  expect(updateLineOf({ ...idle, currentVersion: "1.2.3" })).toEqual({ kind: "running", words: "1.2.3 is running" })
})

test("a crashed daemon on a fresh build names the kept build and how to return to it", () => {
  const fresh: UpdateSnapshot = { ...idle, currentVersion: "0.0.1-alpha.86", kept: "0.0.1-alpha.85" }
  expect(crashLineOf(fresh)).toEqual(news("alpha.85 is kept: tend rollback", null))
  expect(updateLineOf(fresh)).toEqual({ kind: "running", words: "alpha.86 is running" })
  expect(crashLineOf({ ...idle, currentVersion: "0.0.1-alpha.86" })).toBeNull()
})
