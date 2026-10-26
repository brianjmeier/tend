import { describe, expect, test } from "bun:test"
import { readFile, readdir, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"

import {
  credentialsDirectoryOf,
  enterCredential,
  listCredentials,
  openCredentialFiles,
  stationCredentials,
  type CredentialBackend,
  type StationCredentialDeclarations,
} from "./station-credentials"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const SECRET = "ya29.refresh-token-that-must-never-leak"

const memoryBackend = (entries: Record<string, string> = {}): CredentialBackend & { held: Record<string, string> } => {
  const held = { ...entries }
  return {
    held,
    read: async (name) => (Object.hasOwn(held, name) ? held[name] : undefined),
    write: async (name, value) => { held[name] = value },
  }
}

const day: StationCredentialDeclarations = {
  stationId: "day",
  credentials: [
    { name: "GOOGLE_REFRESH_TOKEN", writable: true },
    { name: "LINEAR_API_KEY", writable: false },
  ],
}
const backlog: StationCredentialDeclarations = {
  stationId: "backlog",
  credentials: [
    { name: "LINEAR_API_KEY", writable: false },
    { name: "GOOGLE_REFRESH_TOKEN", writable: false },
  ],
}

const handleFor = (
  station: StationCredentialDeclarations,
  backend: CredentialBackend,
  hosted: readonly StationCredentialDeclarations[] = [day, backlog],
) => stationCredentials({ station, backend, hosted: () => hosted })

describe("the file store", () => {
  test("a credential lives in its own 0600 file under a 0700 credentials directory", async () => {
    const state = await temporary.create("tend-credentials-")
    const directory = credentialsDirectoryOf(state)
    const files = openCredentialFiles(directory)

    expect(directory).toBe(join(state, "credentials"))
    expect(await files.read("GOOGLE_REFRESH_TOKEN")).toBeUndefined()

    await files.write("GOOGLE_REFRESH_TOKEN", SECRET)

    expect(await files.read("GOOGLE_REFRESH_TOKEN")).toBe(SECRET)
    expect((await stat(directory)).mode & 0o777).toBe(0o700)
    expect((await stat(join(directory, "GOOGLE_REFRESH_TOKEN"))).mode & 0o777).toBe(0o600)
    expect(await readdir(directory)).toEqual(["GOOGLE_REFRESH_TOKEN"])
  })

  test("a write replaces the value whole", async () => {
    const files = openCredentialFiles(credentialsDirectoryOf(await temporary.create("tend-credentials-")))
    await files.write("TOKEN", "first")
    await files.write("TOKEN", "second")

    expect(await files.read("TOKEN")).toBe("second")
  })

  test("a name that is not a store key never reaches the filesystem", async () => {
    const state = await temporary.create("tend-credentials-")
    await writeFile(join(state, "outside"), "not a credential")
    const files = openCredentialFiles(credentialsDirectoryOf(state))

    await expect(files.read("../outside")).rejects.toThrow(
      'The credential name "../outside" must be letters, digits, hyphens or underscores — no dots, no spaces.',
    )
    await expect(files.write("../outside", SECRET)).rejects.toThrow(
      'The credential name "../outside" must be letters, digits, hyphens or underscores — no dots, no spaces.',
    )
    expect(await readFile(join(state, "outside"), "utf8")).toBe("not a credential")
  })
})

describe("tend.credentials.read", () => {
  test("an absent credential refuses, saying where to enter it", async () => {
    await expect(handleFor(day, memoryBackend()).read("LINEAR_API_KEY")).rejects.toThrow(
      'The credential "LINEAR_API_KEY" is not entered; enter it in Settings › Credentials.',
    )
  })

  test("an entered credential answers its value", async () => {
    expect(await handleFor(day, memoryBackend({ LINEAR_API_KEY: SECRET })).read("LINEAR_API_KEY")).toBe(SECRET)
  })

  test("a name the station does not declare is refused even when entered", async () => {
    await expect(handleFor(day, memoryBackend({ JEV_KEY: SECRET })).read("JEV_KEY")).rejects.toThrow(
      'The credential "JEV_KEY" is not one "day" declares; add it to credentials in defineStation.',
    )
  })
})

describe("tend.credentials.write", () => {
  test("the station that declares it writable stores the new value", async () => {
    const backend = memoryBackend({ GOOGLE_REFRESH_TOKEN: "old" })
    await handleFor(day, backend).write("GOOGLE_REFRESH_TOKEN", SECRET)

    expect(backend.held.GOOGLE_REFRESH_TOKEN).toBe(SECRET)
    expect(await handleFor(day, backend).read("GOOGLE_REFRESH_TOKEN")).toBe(SECRET)
  })

  test("a credential nobody declares writable is read-only", async () => {
    const backend = memoryBackend({ LINEAR_API_KEY: "entered" })
    await expect(handleFor(day, backend).write("LINEAR_API_KEY", SECRET)).rejects.toThrow(
      'The credential "LINEAR_API_KEY" is read-only; a station writes it back only when it declares { name: "LINEAR_API_KEY", writable: true }.',
    )
    expect(backend.held.LINEAR_API_KEY).toBe("entered")
  })

  test("a station that is not the one the credential names is refused", async () => {
    const backend = memoryBackend({ GOOGLE_REFRESH_TOKEN: "entered" })
    await expect(handleFor(backlog, backend).write("GOOGLE_REFRESH_TOKEN", SECRET)).rejects.toThrow(
      'The credential "GOOGLE_REFRESH_TOKEN" is written back only by "day".',
    )
    const stranger = { stationId: "stranger", credentials: [] }
    await expect(handleFor(stranger, backend).write("GOOGLE_REFRESH_TOKEN", SECRET)).rejects.toThrow(
      'The credential "GOOGLE_REFRESH_TOKEN" is written back only by "day".',
    )
    expect(backend.held.GOOGLE_REFRESH_TOKEN).toBe("entered")
  })

  test("two stations naming themselves the writer leaves neither writing", async () => {
    const rival = { stationId: "calendar", credentials: [{ name: "GOOGLE_REFRESH_TOKEN", writable: true }] }
    const backend = memoryBackend({ GOOGLE_REFRESH_TOKEN: "entered" })
    await expect(
      handleFor(day, backend, [day, rival]).write("GOOGLE_REFRESH_TOKEN", SECRET),
    ).rejects.toThrow(
      'The credential "GOOGLE_REFRESH_TOKEN" is declared writable by "calendar" and "day"; one station writes a credential back.',
    )
    expect(backend.held.GOOGLE_REFRESH_TOKEN).toBe("entered")
  })

  test("a value is a non-empty string, refused without echoing it", async () => {
    const handle = handleFor(day, memoryBackend())
    const refusal = "A credential's value must be a non-empty string of at most 65536 characters."
    await expect(handle.write("GOOGLE_REFRESH_TOKEN", "")).rejects.toThrow(refusal)
    await expect(handle.write("GOOGLE_REFRESH_TOKEN", 42 as never)).rejects.toThrow(refusal)
    const oversized = `${SECRET}${"x".repeat(65536)}`
    const error = await handle.write("GOOGLE_REFRESH_TOKEN", oversized).then(() => undefined, (caught: Error) => caught)
    expect(error?.message).toBe(refusal)
  })
})

describe("the host's credential rows", () => {
  test("one row per declared name, the stations that declare it, and whether this host holds it — never the value", async () => {
    const rows = await listCredentials(memoryBackend({ LINEAR_API_KEY: SECRET }), [day, backlog])

    expect(rows).toEqual([
      {
        name: "GOOGLE_REFRESH_TOKEN",
        entered: false,
        stations: [{ id: "backlog", writable: false }, { id: "day", writable: true }],
      },
      {
        name: "LINEAR_API_KEY",
        entered: true,
        stations: [{ id: "backlog", writable: false }, { id: "day", writable: false }],
      },
    ])
    expect(JSON.stringify(rows)).not.toContain(SECRET)
  })

  test("entering stores a declared credential on this host", async () => {
    const backend = memoryBackend()
    await enterCredential(backend, [day], { name: "LINEAR_API_KEY", value: SECRET })

    expect(backend.held.LINEAR_API_KEY).toBe(SECRET)
  })

  test("entering a name no hosted station declares is refused and stores nothing", async () => {
    const backend = memoryBackend()
    await expect(enterCredential(backend, [day], { name: "JEV_KEY", value: SECRET })).rejects.toThrow(
      'No station on this host declares the credential "JEV_KEY".',
    )
    expect(backend.held).toEqual({})
  })

  test("entering a malformed value is refused without echoing it", async () => {
    const backend = memoryBackend()
    const error = await enterCredential(backend, [day], { name: "LINEAR_API_KEY", value: ` ${"y".repeat(70000)}` })
      .then(() => undefined, (caught: Error) => caught)

    expect(error?.message).toBe("A credential's value must be a non-empty string of at most 65536 characters.")
    expect(backend.held).toEqual({})
  })
})
