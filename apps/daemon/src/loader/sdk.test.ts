import { describe, expect, test } from "bun:test"

import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { Files } from "../../../../packages/world/src/index"
import { sdkDigest } from "../../../pack/src/index"
import { pointsAt, pointerText, TEND_WROTE, type HeldSdk } from "./sdk"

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

describe("your folder is pointed at the SDK the daemon runs", () => {
  test("a folder with no tsconfig.json is given Tend's: it says Tend wrote it, extends the SDK's own, and holds toolkits and roles", async () => {
    const files = await benched()
    const pointed = await pointsAt(files, await carried(files))(MINE)
    const written = await textAt(files, `${MINE}/tsconfig.json`)
    expect([pointed, written?.split("\n")[0], JSON.parse(written?.slice(TEND_WROTE.length) ?? "null")]).toEqual([{ kind: "ready" }, TEND_WROTE, { extends: `${CODE}/tsconfig.json`, include: ["toolkits", "roles"] }])
  })

  test("Tend's file naming another SDK is written again for this one", async () => {
    const files = await benched()
    await files.writeAtomic(`${MINE}/tsconfig.json`, encoded(pointerText("/Applications/Older Tend.app/Contents/Resources/code")))
    expect([await pointsAt(files, await carried(files))(MINE), await textAt(files, `${MINE}/tsconfig.json`)]).toEqual([{ kind: "ready" }, pointerText(CODE)])
  })

  test("a tsconfig.json of your own, without Tend's first line, is never written over: it is left byte for byte, and your folder still loads", async () => {
    const files = await benched()
    const yours = `{ "compilerOptions": { "strict": true } }\n`
    await files.writeAtomic(`${MINE}/tsconfig.json`, encoded(yours))
    expect([await pointsAt(files, await carried(files))(MINE), await textAt(files, `${MINE}/tsconfig.json`)]).toEqual([{ kind: "ready" }, yours])
  })

  test("a daemon run from its source points at the checkout it runs from, and a folder inside that checkout is left alone: the checkout's own tsconfig already answers tend there", async () => {
    const files = await benched()
    const tree: HeldSdk = { kind: "tree", root: "/checkout" }
    const point = pointsAt(files, tree)
    expect([await point(MINE), await point("/checkout/tests/own")]).toEqual([{ kind: "ready" }, { kind: "ready" }])
    expect([await textAt(files, `${MINE}/tsconfig.json`), await textAt(files, "/checkout/tests/own/tsconfig.json")]).toEqual([pointerText("/checkout"), null])
  })

  test("an SDK carried beside the daemon that is not the one it was built with refuses your folder in words, and nothing is written into it", async () => {
    const files = await benched()
    const held = await carried(files)
    await files.writeAtomic(`${CODE}/packages/tend/src/index.ts`, encoded("export const one = 2\n"))
    expect([await pointsAt(files, held)(MINE), await textAt(files, `${MINE}/tsconfig.json`)]).toEqual([
      { kind: "refused", why: `the SDK carried in ${CODE} is not the one this daemon was built with, so your folder is not loaded: a test in it would run against another SDK than the one that loads it` },
      null,
    ])
  })
})
