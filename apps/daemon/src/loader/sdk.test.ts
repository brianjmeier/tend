import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { Files } from "../../../../packages/world/src/index"
import { sdkDigest } from "../../../pack/src/index"
import { pointsAt, POINTER_TEXT, type HeldSdk } from "./sdk"

const CODE = "/Applications/Tend.app/Contents/Resources/code"

const MINE = "/Users/someone/tend-own"

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const textAt = async (files: Files, path: string): Promise<string | null> => ((await files.kind(path)).kind === "file" ? new TextDecoder().decode(await files.read(path)) : null)

const benched = async (): Promise<Files> => {
  const { files } = fakeWorld(FAKE_START)
  await files.writeAtomic(`${CODE}/tsconfig.json`, encoded("{}\n"))
  await files.writeAtomic(`${CODE}/packages/tend/src/index.ts`, encoded("export const one = 1\n"))
  await files.writeAtomic(`${MINE}/toolkits/lamp.ts`, encoded("export default 1\n"))
  return files
}

const carried = async (files: Files): Promise<HeldSdk> => ({ kind: "carried", root: CODE, digest: await sdkDigest(files, CODE) })

const writesOf = (files: Files): { readonly files: Files; readonly written: string[] } => {
  const written: string[] = []
  return { written, files: { ...files, writeAtomic: async (path, bytes) => { written.push(path); await files.writeAtomic(path, bytes) } } }
}

describe("your folder is pointed at the SDK the daemon runs", () => {
  test("a folder with no tsconfig.json is given one that names no machine: it extends ./.tend/sdk/tsconfig.json and holds toolkits and roles", async () => {
    const files = await benched()
    const pointed = await pointsAt(files, await carried(files))(MINE)
    const written = await textAt(files, `${MINE}/tsconfig.json`)
    expect([pointed, written, JSON.parse(written ?? "null")]).toEqual([{ kind: "ready" }, POINTER_TEXT, { extends: "./.tend/sdk/tsconfig.json", include: ["toolkits", "roles"] }])
  })

  test("this machine's part is .tend: sdk links to the SDK this daemon holds, and .tend/.gitignore keeps all of it out of git", async () => {
    const files = await benched()
    await pointsAt(files, await carried(files))(MINE)
    expect([await files.kind(`${MINE}/.tend/sdk`), await textAt(files, `${MINE}/.tend/.gitignore`)]).toEqual([{ kind: "symlink", to: CODE }, "*\n"])
  })

  test("a tsconfig.json already there, Tend's or yours, is never written, and a link already right is not set again", async () => {
    const files = await benched()
    const yours = `{ "compilerOptions": { "strict": true } }\n`
    await files.writeAtomic(`${MINE}/tsconfig.json`, encoded(yours))
    const held = await carried(files)
    await pointsAt(files, held)(MINE)
    const watched = writesOf(files)
    const linked: string[] = []
    const point = pointsAt({ ...watched.files, symlink: async (original, link) => { linked.push(link); await files.symlink(original, link) } }, held)
    expect([await point(MINE), await textAt(files, `${MINE}/tsconfig.json`), watched.written, linked]).toEqual([{ kind: "ready" }, yours, [], []])
  })

  test("a tsconfig.json made in the instant Tend makes its own is the one kept: Tend's is placed only where there is none", async () => {
    const files = await benched()
    const yours = `{ "extends": "./.tend/sdk/tsconfig.json" }\n`
    const racing: Files = {
      ...files,
      placeNew: async (from, to) => {
        await files.writeAtomic(to, encoded(yours))
        return files.placeNew(from, to)
      },
    }
    expect([await pointsAt(racing, await carried(files))(MINE), await textAt(files, `${MINE}/tsconfig.json`), (await files.list(`${MINE}/.tend`)).sort()]).toEqual([{ kind: "ready" }, yours, [`${MINE}/.tend/.gitignore`, `${MINE}/.tend/sdk`]])
  })

  test("a link that names another daemon's SDK is set to this one's", async () => {
    const files = await benched()
    await files.symlink("/Applications/Older Tend.app/Contents/Resources/code", `${MINE}/.tend/sdk`)
    await pointsAt(files, await carried(files))(MINE)
    expect(await files.kind(`${MINE}/.tend/sdk`)).toEqual({ kind: "symlink", to: CODE })
  })

  test("a daemon run from its source links the checkout it runs from, and a folder inside that checkout is left alone: the checkout's own tsconfig already answers tend there", async () => {
    const files = await benched()
    const point = pointsAt(files, { kind: "tree", root: "/checkout" })
    expect([await point(MINE), await point("/checkout/tests/own")]).toEqual([{ kind: "ready" }, { kind: "ready" }])
    expect([await files.kind(`${MINE}/.tend/sdk`), await files.kind("/checkout/tests/own/.tend")]).toEqual([{ kind: "symlink", to: "/checkout" }, { kind: "missing" }])
  })

  test("an SDK carried beside the daemon that is not the one it was built with refuses your folder in words, and nothing is written into it", async () => {
    const files = await benched()
    const held = await carried(files)
    await files.writeAtomic(`${CODE}/packages/tend/src/index.ts`, encoded("export const one = 2\n"))
    expect([await pointsAt(files, held)(MINE), await files.kind(`${MINE}/tsconfig.json`), await files.kind(`${MINE}/.tend`)]).toEqual([
      { kind: "refused", why: `the SDK carried in ${CODE} is not the one this daemon was built with, so your folder is not loaded: a test in it would run against another SDK than the one that loads it` },
      { kind: "missing" },
      { kind: "missing" },
    ])
  })
})
