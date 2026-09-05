/**
 * The pin `wire-vocabulary.ts` promises: `TEND_BUILD_ID` is the application
 * version, and the three places that state a version cannot drift. The 0.1.10
 * install shipped a daemon stamping "0.1.9" because the bump ritual touched
 * the manifests and missed the constant — this is the test that was named
 * there but never written.
 */

import { describe, expect, test } from "bun:test"

import tauriConfiguration from "../../../native/tend-shell/tauri.conf.json"
import { TEND_BUILD_ID } from "./wire-vocabulary"

describe("the build identity", () => {
  test("TEND_BUILD_ID is the application version", () => {
    expect(TEND_BUILD_ID).toBe(tauriConfiguration.version)
  })
})
