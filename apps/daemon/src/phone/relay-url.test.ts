import { afterEach, expect, test } from "bun:test"
import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { DEFAULT_RELAY_URL, relayOriginOf, relayUrlForStateDirectory } from "./relay-url"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const directories: string[] = []
const world = async () => {
  const directory = await temporary.create("tend-relay-choice-")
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

test("a plain WebSocket relay is refused unless it is loopback", () => {
  const refusal = "A relay is a WebSocket origin — wss://host, or ws:// on this computer."
  expect(() => relayOriginOf("ws://relay.example")).toThrow(refusal)
  expect(relayOriginOf("ws://127.0.0.1:7430")).toBe("ws://127.0.0.1:7430")
  expect(relayOriginOf("ws://localhost:7430")).toBe("ws://localhost:7430")
  expect(relayOriginOf("ws://[::1]:7430")).toBe("ws://[::1]:7430")
  expect(relayOriginOf("wss://relay.example")).toBe("wss://relay.example")
})

test("a saved relay naming the retired Worker reads as unset", async () => {
  const directory = await world()
  await writeFile(join(directory, "relay.url"), "wss://tend-relay.tend-relay.workers.dev/hosts\n")
  expect(await relayUrlForStateDirectory(directory, {})).toBe(DEFAULT_RELAY_URL)
  expect(await relayUrlForStateDirectory(directory, {
    TEND_RELAY_URL: "wss://tend-relay.tend-relay.workers.dev/hosts",
  })).toBe(DEFAULT_RELAY_URL)
})

test("a relay with another path, a query, credentials or a non-WebSocket scheme is refused", () => {
  for (const refused of ["wss://h/other", "wss://h/?x=1", "wss://u:p@h", "https://h"]) {
    expect(() => relayOriginOf(refused)).toThrow("A relay is a WebSocket origin — wss://host, or ws:// on this computer.")
  }
})

test("a malformed relay environment is passed over like a malformed stored choice", async () => {
  const directory = await world()
  expect(await relayUrlForStateDirectory(directory, { TEND_RELAY_URL: "not a relay" })).toBe(DEFAULT_RELAY_URL)
  await writeFile(join(directory, "relay.url"), "wss://stored.example\n")
  expect(await relayUrlForStateDirectory(directory, { TEND_RELAY_URL: "https://relay.example/x?y" })).toBe("wss://stored.example")
})
