import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_RELAY_URL } from "./home-link"
import { relayUrlForStateDirectory } from "./relay-url"

const directories: string[] = []
const world = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-relay-choice-"))
  directories.push(directory)
  return directory
}
afterEach(async () => {
  for (const directory of directories.splice(0)) await rm(directory, { recursive: true, force: true })
})

test("an explicit relay environment wins over the stored choice", async () => {
  const directory = await world()
  await writeFile(join(directory, "relay.url"), "wss://stored.example/hosts\n")
  expect(await relayUrlForStateDirectory(directory, { TEND_RELAY_URL: "  wss://chosen.example/hosts  " }))
    .toBe("wss://chosen.example/hosts")
})

test("an absent or blank environment inherits the stored relay", async () => {
  const directory = await world()
  await writeFile(join(directory, "relay.url"), "  wss://stored.example/hosts\n")
  expect(await relayUrlForStateDirectory(directory, {})).toBe("wss://stored.example/hosts")
  expect(await relayUrlForStateDirectory(directory, { TEND_RELAY_URL: "  " })).toBe("wss://stored.example/hosts")
})

test("no stored relay or a blank stored choice retains Tend's relay", async () => {
  const directory = await world()
  expect(await relayUrlForStateDirectory(directory, {})).toBe(DEFAULT_RELAY_URL)
  await writeFile(join(directory, "relay.url"), " \n")
  expect(await relayUrlForStateDirectory(directory, {})).toBe(DEFAULT_RELAY_URL)
})
