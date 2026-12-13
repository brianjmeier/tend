import { expect, test } from "bun:test"

import { base64UrlOf } from "../../../../packages/protocol/src/keys"
import { DEVICE_NAME_WORDS, type DeviceKey } from "../../../../packages/protocol/src/phone"
import { FAKE_START, fakeWorld, type FakeWorld } from "../../../../packages/world/src/fake"
import type { Files, World } from "../../../../packages/world/src/index"
import { devices, PAIRING_MS, PAIRING_TRIES, SEEN_EVERY_MS } from "./devices"
import { turn } from "./test-support/waits"

const FOLDER = "/daemon/phone"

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
  return base64UrlOf(minted.public)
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

const pairedAs = async (store: Awaited<ReturnType<typeof devices>>, key: DeviceKey, name: string): Promise<string> => {
  const { code } = store.start()
  const paired = await store.pair(code, key, name)
  return paired.kind === "paired" ? paired.device.name : `refused: ${paired.why}`
}

test("a phone whose name another phone has is kept with a number after it, and the same phone pairing again keeps its name", async () => {
  const fake = fakeWorld(FAKE_START)
  const store = await devices(fake.world, FOLDER)
  const first = await keyOf(fake)
  const names = [await pairedAs(store, first, "iPhone"), await pairedAs(store, await keyOf(fake), "iPhone"), await pairedAs(store, await keyOf(fake), "iPhone"), await pairedAs(store, first, "iPhone")]
  expect([names, store.list().map((one) => one.name)]).toEqual([["iPhone", "iPhone 2", "iPhone 3", "iPhone"], ["iPhone 2", "iPhone 3", "iPhone"]])
})

test("a name with control or direction characters is refused in words, and the code is not spent by it", async () => {
  const fake = fakeWorld(FAKE_START)
  const store = await devices(fake.world, FOLDER)
  const { code } = store.start()
  const key = await keyOf(fake)
  const refused = await Promise.all(["iPhone‮enod", "iPhone\nAdmin", "iPhone​"].map((name) => store.pair(code, key, name)))
  const after = await store.pair(code, key, "iPhone")
  expect([refused.map((one) => (one.kind === "refused" ? one.why : one.kind)), after.kind]).toEqual([[DEVICE_NAME_WORDS, DEVICE_NAME_WORDS, DEVICE_NAME_WORDS], "paired"])
})

test("the last code keeps how it ended: used by a named phone, spent by wrong tries, or out of time, until a new code is made", async () => {
  const fake = fakeWorld(FAKE_START)
  const store = await devices(fake.world, FOLDER)
  const key = await keyOf(fake)
  const before = store.ended()
  const { code } = store.start()
  const live = store.ended()
  await store.pair(code, key, "iPhone")
  const used = store.ended()
  store.start()
  for (let at = 0; at < PAIRING_TRIES; at += 1) await store.pair("AAAAAAAA", key, "iPhone")
  const spent = store.ended()
  store.start()
  fake.clock.advance(PAIRING_MS)
  const expired = store.ended()
  store.start()
  expect([before, live, used, spent, expired, store.ended()]).toEqual([null, null, { kind: "used", device: "iPhone" }, { kind: "spent", tries: PAIRING_TRIES }, { kind: "expired" }, null])
})

test("the endpoint follows the pairing, survives restart and is removed on rotation, revoke or re-pair", async () => {
  const fake = fakeWorld(FAKE_START)
  const first = await keyOf(fake)
  const store = await devices(fake.world, FOLDER)
  await pairedAs(store, first, "phone")
  const id = store.list()[0]!.id
  const push = { kind: "fcm", key: "A".repeat(43), token: "fcm-token" } as const
  await store.subscribe(id, push)
  const next = await devices(fake.world, FOLDER)
  expect(next.list()[0]!.push).toEqual(push)
  await pairedAs(next, await keyOf(fake), "second")
  const second = next.list()[1]!.id
  await next.subscribe(second, push)
  expect(next.list().map((d) => d.push)).toEqual([{ kind: "off" }, push])
  await next.revoke(second)
  expect(await next.subscribe(second, push)).toBe(false)
  await next.subscribe(id, push)
  await pairedAs(next, first, "same")
  expect((await devices(fake.world, FOLDER)).list().map((d) => d.push)).toEqual([{ kind: "off" }])
})
