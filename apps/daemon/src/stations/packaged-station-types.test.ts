import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import {
  installPackagedStationTypes,
  nodeStationTypesFs,
} from "./packaged-station-types"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()
const BUILD = "0.0.1-alpha.200+0123456789ab"

const packagedBundle = (build: string): string => {
  const packaged = temporary.createSync("tend-packaged-types-")
  mkdirSync(join(packaged, "types", "modules"), { recursive: true })
  mkdirSync(join(packaged, "types", "vendor", "bun"), { recursive: true })
  writeFileSync(join(packaged, "types", "modules", "tend.d.ts"), "export declare const fresh: true\n")
  writeFileSync(join(packaged, "types", "vendor", "bun", "index.d.ts"), "declare const Bun: unknown\n")
  writeFileSync(join(packaged, "types", ".installed-by"), build)
  writeFileSync(join(packaged, "tsconfig.json"), "{\"from\":\"the bundle\"}\n")
  return packaged
}

const configWithStamp = (stamp: string): string => {
  const configDirectory = temporary.createSync("tend-config-")
  mkdirSync(join(configDirectory, "types", "modules"), { recursive: true })
  writeFileSync(join(configDirectory, "types", "modules", "stale.d.ts"), "export declare const stale: true\n")
  writeFileSync(join(configDirectory, "types", ".installed-by"), stamp)
  writeFileSync(join(configDirectory, "tsconfig.json"), "{\"from\":\"an older build\"}\n")
  return configDirectory
}

describe("installing the station types the app bundle carries", () => {
  test("a config whose stamp is an older build gets the bundle's types, stamped with this build", () => {
    const packaged = packagedBundle(BUILD)
    const configDirectory = configWithStamp("0.0.1-alpha.129")

    const said = installPackagedStationTypes({ fs: nodeStationTypesFs, packaged, configDirectory, build: BUILD })

    expect(said).toBe(`Station types installed at ${join(configDirectory, "types")} for ${BUILD}.`)
    expect(readFileSync(join(configDirectory, "types", ".installed-by"), "utf8")).toBe(BUILD)
    expect(readFileSync(join(configDirectory, "types", "modules", "tend.d.ts"), "utf8")).toContain("fresh")
    expect(existsSync(join(configDirectory, "types", "vendor", "bun", "index.d.ts"))).toBe(true)
    expect(existsSync(join(configDirectory, "types", "modules", "stale.d.ts"))).toBe(false)
    expect(readFileSync(join(configDirectory, "tsconfig.json"), "utf8")).toContain("the bundle")
  })

  test("a config with no types yet gets them", () => {
    const packaged = packagedBundle(BUILD)
    const configDirectory = temporary.createSync("tend-config-empty-")

    expect(installPackagedStationTypes({ fs: nodeStationTypesFs, packaged, configDirectory, build: BUILD }))
      .toBe(`Station types installed at ${join(configDirectory, "types")} for ${BUILD}.`)
    expect(readFileSync(join(configDirectory, "types", ".installed-by"), "utf8")).toBe(BUILD)
  })

  test("a stamp equal to this build leaves the types untouched", () => {
    const packaged = packagedBundle(BUILD)
    const configDirectory = configWithStamp(BUILD)

    expect(installPackagedStationTypes({ fs: nodeStationTypesFs, packaged, configDirectory, build: BUILD }))
      .toBe(`Station types are already current at ${join(configDirectory, "types")}.`)
    expect(existsSync(join(configDirectory, "types", "modules", "stale.d.ts"))).toBe(true)
    expect(readFileSync(join(configDirectory, "tsconfig.json"), "utf8")).toContain("an older build")
  })

  test("a bundle carrying another build's types is refused by both names, and the config is left alone", () => {
    const packaged = packagedBundle("0.0.1-alpha.199+ffffffffffff")
    const configDirectory = configWithStamp("0.0.1-alpha.129")

    expect(installPackagedStationTypes({ fs: nodeStationTypesFs, packaged, configDirectory, build: BUILD }))
      .toBe(`Station types were not installed: the app bundle carries them for 0.0.1-alpha.199+ffffffffffff, not ${BUILD}.`)
    expect(readFileSync(join(configDirectory, "types", ".installed-by"), "utf8")).toBe("0.0.1-alpha.129")
    expect(existsSync(join(configDirectory, "types", "modules", "stale.d.ts"))).toBe(true)
  })
})
