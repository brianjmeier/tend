import { expect, test } from "bun:test"

import type { DeviceKey } from "../../../../packages/protocol/src/phone"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import type { Files, World } from "../../../../packages/world/src/index"
import { devices, SEEN_EVERY_MS } from "./devices"

const FOLDER = "/daemon/phone"

const turn = (): Promise<void> => new Promise<void>((resolve) => setTimeout(resolve, 0))

type Held = { holding: boolean; release: (() => void) | null }

const heldFiles = (files: Files, held: Held): Files => ({
  ...files,
  writePrivate: async (path, bytes) => {
    if (held.holding) {
      held.holding = false
      await new Promise<void>((resolve) => {
        held.release = resolve
      })
    }
    await files.writePrivate(path, bytes)
  },
})

const worldOf = (fake: FakeWorld, files: Files): Pick<World, "clock" | "crypto" | "files" | "random"> => ({ clock: fake.world.clock, crypto: fake.world.crypto, random: fake.world.random, files })

const keyOf = async (fake: FakeWorld): Promise<DeviceKey> => {
  const minted = await fake.world.crypto.mint("sign")
  return { kty: "EC", crv: "P-256", x: minted.publicJwk.x!, y: minted.publicJwk.y! }
}

test("a revoke written while a phone's last seen is still being written stays revoked when the daemon reads its phones again", async () => {
  const fake = fakeWorld(FAKE_START)
  const held: Held = { holding: false, release: null }
  const files = heldFiles(fake.files, held)
  const store = await devices(worldOf(fake, files), FOLDER)
  const { code } = store.start()
  const paired = await store.pair(code, await keyOf(fake), "Brian's phone")
  if (paired.kind !== "paired") throw new Error(paired.why)
  fake.clock.advance(SEEN_EVERY_MS)
  held.holding = true
  const seeing = store.seen(paired.device.id)
  for (let at = 0; at < 200 && held.release === null; at += 1) await turn()
  const revoking = store.revoke(paired.device.id)
  await turn()
  held.release?.()
  await Promise.all([seeing, revoking])
  const restarted = await devices(worldOf(fake, fake.files), FOLDER)
  expect([await revoking, store.list(), restarted.list()]).toEqual([true, [], []])
})
