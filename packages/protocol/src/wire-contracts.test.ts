
import { describe, expect, test } from "bun:test"
import { readFile } from "node:fs/promises"

import tauriConfiguration from "../../../native/tend-shell/tauri.conf.json"
import { sameVersion } from "./build-version"
import { buildIdOf, TEND_BUILD_ID, TEND_BUILD_VERSION } from "./wire-vocabulary"

const cargoVersion = async (): Promise<string> => {
  const manifest = await readFile(new URL("../../../native/tend-shell/Cargo.toml", import.meta.url), "utf8")
  return (Bun.TOML.parse(manifest) as { package: { version: string } }).package.version
}

describe("the build identity", () => {
  test("the version part is the application version and the crate version", async () => {
    expect(TEND_BUILD_VERSION).toBe(tauriConfiguration.version)
    expect(TEND_BUILD_VERSION).toBe(await cargoVersion())
    expect(sameVersion(TEND_BUILD_ID, tauriConfiguration.version)).toBe(true)
  })

  test("a source digest rides as metadata and keeps the ring", async () => {
    const stamped = buildIdOf(TEND_BUILD_VERSION, "0123456789ab")
    expect(stamped).toBe(`${TEND_BUILD_VERSION}+0123456789ab`)
    expect(sameVersion(stamped, tauriConfiguration.version)).toBe(true)
    expect(sameVersion(stamped, await cargoVersion())).toBe(true)
    expect(buildIdOf(TEND_BUILD_VERSION, undefined)).toBe(TEND_BUILD_VERSION)
  })
})
