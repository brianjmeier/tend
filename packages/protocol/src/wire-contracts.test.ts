
import { describe, expect, test } from "bun:test"

import tauriConfiguration from "../../../native/tend-shell/tauri.conf.json"
import { TEND_BUILD_ID } from "./wire-vocabulary"

describe("the build identity", () => {
  test("TEND_BUILD_ID is the application version", () => {
    expect(TEND_BUILD_ID).toBe(tauriConfiguration.version)
  })
})
