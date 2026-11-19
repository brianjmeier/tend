import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld } from "../../world/src/fake"
import { prepareHome } from "./home"
import { ProgramName } from "../../protocol/src/index"
import { CredentialName, type HomeKind } from "./index"

const KIND: HomeKind = { variable: "FAKE_HOME", under: ".fake", shared: { kind: "all-except", names: ["auth.json"] }, signIn: null, signedIn: { file: "auth.json", elsewhere: null } }

const FAKE = ProgramName.spelled("fake")

const work = { kind: "home", name: CredentialName.spelled("work") } as const

describe("an account home", () => {
  test("links what its program's primary home shares and keeps what the account holds of its own", async () => {
    const w = fakeWorld(FAKE_START)
    w.env.set("HOME", "/home/someone")
    await w.files.writeAtomic("/home/someone/.fake/settings.json", new Uint8Array())
    await w.files.writeAtomic("/home/someone/.fake/auth.json", new Uint8Array())
    await w.files.writeAtomic("/tend/homes/fake/work/history.json", new Uint8Array([1]))
    await w.files.writeAtomic("/home/someone/.fake/history.json", new Uint8Array([2]))

    const prepared = await prepareHome(KIND, FAKE, work, "/tend/homes", w.world)

    expect(prepared).toEqual({ kind: "home", home: { variable: "FAKE_HOME", path: "/tend/homes/fake/work", primary: "/home/someone/.fake", named: false } })
    expect(await w.files.kind("/tend/homes/fake/work/settings.json")).toEqual({ kind: "symlink", to: "/home/someone/.fake/settings.json" })
    expect(await w.files.kind("/tend/homes/fake/work/auth.json")).toEqual({ kind: "missing" })
    expect(await w.files.read("/tend/homes/fake/work/history.json")).toEqual(new Uint8Array([1]))
  })

  test("takes the primary home its variable names when that is absolute", async () => {
    const w = fakeWorld(FAKE_START)
    w.env.set("HOME", "/home/someone")
    w.env.set("FAKE_HOME", "/elsewhere/fake")

    const prepared = await prepareHome(KIND, FAKE, work, "/tend/homes", w.world)

    expect(prepared).toEqual({ kind: "home", home: { variable: "FAKE_HOME", path: "/tend/homes/fake/work", primary: "/elsewhere/fake", named: true } })
  })

  test("is none for a credential that names no home", async () => {
    const w = fakeWorld(FAKE_START)

    expect(await prepareHome(KIND, FAKE, { kind: "own" }, "/tend/homes", w.world)).toEqual({ kind: "none" })
    expect(await prepareHome(KIND, FAKE, { kind: "tag", name: CredentialName.spelled("work") }, "/tend/homes", w.world)).toEqual({ kind: "none" })
  })

  test("of one name is its own folder for each program, so two programs never share one", async () => {
    const w = fakeWorld(FAKE_START)
    w.env.set("HOME", "/home/someone")

    const one = await prepareHome(KIND, FAKE, work, "/tend/homes", w.world)
    const other = await prepareHome(KIND, ProgramName.spelled("other"), work, "/tend/homes", w.world)

    expect([one.kind === "home" && one.home.path, other.kind === "home" && other.home.path]).toEqual(["/tend/homes/fake/work", "/tend/homes/other/work"])
  })

  test("is refused when the environment names no primary home", async () => {
    const w = fakeWorld(FAKE_START)
    w.env.set("FAKE_HOME", "relative/fake")

    const prepared = await prepareHome(KIND, FAKE, work, "/tend/homes", w.world)

    expect(prepared.kind).toBe("missing")
  })
})
