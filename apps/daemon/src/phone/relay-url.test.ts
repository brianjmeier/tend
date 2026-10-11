import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DEFAULT_RELAY_URL } from "./home-link"
import { relayOriginOf, relayUrlForStateDirectory } from "./relay-url"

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
    .toBe("wss://chosen.example")
})

test("an absent or blank environment inherits the stored relay", async () => {
  const directory = await world()
  await writeFile(join(directory, "relay.url"), "  wss://stored.example/hosts\n")
  expect(await relayUrlForStateDirectory(directory, {})).toBe("wss://stored.example")
  expect(await relayUrlForStateDirectory(directory, { TEND_RELAY_URL: "  " })).toBe("wss://stored.example")
})

test("no stored relay or a blank stored choice retains Tend's relay", async () => {
  const directory = await world()
  expect(await relayUrlForStateDirectory(directory, {})).toBe(DEFAULT_RELAY_URL)
  await writeFile(join(directory, "relay.url"), " \n")
  expect(await relayUrlForStateDirectory(directory, {})).toBe(DEFAULT_RELAY_URL)
})

test("a pre-cutover stored relay with /hosts reads as its origin", async () => {
  const directory = await world()
  await writeFile(join(directory, "relay.url"), "wss://stored.example/hosts\n")
  expect(await relayUrlForStateDirectory(directory, {})).toBe("wss://stored.example")
})

test("a relay with another path, a query, credentials or a non-WebSocket scheme is refused", () => {
  for (const refused of ["wss://h/other", "wss://h/?x=1", "wss://u:p@h", "https://h"]) {
    expect(() => relayOriginOf(refused)).toThrow("A relay is a WebSocket origin — wss://host.")
  }
})
