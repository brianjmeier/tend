import { afterEach, expect, test } from "bun:test"
import { getUpdatesPort, installUpdatesPort, type UpdatesPort } from "./updates"
afterEach(() => installUpdatesPort())
test("updates are absent until a desktop installs its port", () => {
  expect(getUpdatesPort()).toBeUndefined()
  const port = {} as UpdatesPort
  installUpdatesPort(port)
  expect(getUpdatesPort()).toBe(port)
  installUpdatesPort()
  expect(getUpdatesPort()).toBeUndefined()
})
