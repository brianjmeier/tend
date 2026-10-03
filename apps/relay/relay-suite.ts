import { afterAll, afterEach, describe, expect, test } from "bun:test"
import {
  decodeChunk,
  encodeChunk,
  parseControl,
  sha256Hex,
  type RelayControl,
} from "../../packages/protocol/src/frames"
import { RELAY_DOORS, RELAY_MACHINE_ENROLL_PATH, type RelayDoor } from "./relay-core"

export type RelayUnderTest = {
  readonly url: string
  readonly wsUrl: string
  readonly publicUrl: string
  homes(): Promise<readonly string[]>
  readonly now?: () => number
  readonly clock?: {
    advance(ms: number): Promise<void>
    pending(): number[]
  }
}
const nowOf = (relay: RelayUnderTest): number => (relay.now ?? Date.now)()
export const WALL_CLOCK_SUITE_AUTH_GRACE_MS = 1_000
export const HOME_A = "abcdefghijklmnopqrstuvwxyz"
export const HOME_B = "zyxwvutsrqponmlkjihgfedcba"
export const INSTALLATION_A = "bcdefghijklmnopqrstuvwxyza"
export const MACHINE_A = "cdefghijklmnopqrstuvwxyzab"
export const MACHINE_B = "defghijklmnopqrstuvwxyzabc"

type SilentSocket = {
  readonly socket: WebSocket
  readonly connecting: number
  readonly closed: Promise<{ code: number; reason: string; at: number }>
}

export const runRelaySuite = (
  name: string,
  hostOn: () => Promise<RelayUnderTest> | RelayUnderTest,
  facts: {
    departedHomeFence?: boolean
    departedHomeCanBeReclaimed?: boolean
    machineRoutes?: boolean
    build: string
    doors: readonly RelayDoor[]
    authGraceMs: number
  },
) => {
  const sockets: WebSocket[] = []
  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.close()
  })
  let silent: SilentSocket | undefined
  const openSilent = (relay: RelayUnderTest): SilentSocket => {
    const connecting = Date.now()
    const socket = new WebSocket(`${relay.wsUrl}/hosts`)
    const closed = new Promise<{ code: number; reason: string; at: number }>((resolve) => {
      socket.addEventListener("close", (event) => {
        resolve({ code: event.code, reason: event.reason, at: Date.now() })
      })
    })
    return { socket, connecting, closed }
  }
  const relayOn = async (): Promise<RelayUnderTest> => {
    const relay = await hostOn()
    if (relay.clock === undefined && silent === undefined) silent = openSilent(relay)
    return relay
  }
  afterAll(() => {
    silent?.socket.close()
  })

  const endpoint = async (
    relay: RelayUnderTest,
    auth: Extract<RelayControl, { t: "auth" | "machine-auth" }>,
  ) => {
    const socket = new WebSocket(`${relay.wsUrl}/hosts`)
    socket.binaryType = "arraybuffer"
    const controls: RelayControl[] = []
    const chunks: Array<{ id: number; data: Uint8Array }> = []
    let helloOut!: (hello: Extract<RelayControl, { t: "hello" }>) => void
    const hello = new Promise<Extract<RelayControl, { t: "hello" }>>((resolve) => {
      helloOut = resolve
    })
    sockets.push(socket)
    socket.addEventListener("message", (event) => {
      if (typeof event.data === "string") {
        const control = parseControl(event.data)
        if (control !== undefined) {
          controls.push(control)
          if (control.t === "hello") helloOut(control)
        }
      } else {
        const chunk = decodeChunk(new Uint8Array(event.data as ArrayBuffer))
        if (chunk !== undefined) chunks.push(chunk)
      }
    })
    await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
    socket.send(JSON.stringify(auth))
    const refused = new Promise<never>((_, reject) => {
      socket.addEventListener("close", (event) => {
        reject(new Error(`closed ${event.code} ${event.reason}`))
      })
    })
    const greeted = await Promise.race([hello, refused])
    return { socket, greeted, controls, chunks }
  }
  const home = (relay: RelayUnderTest, hostId: string, secret: string) =>
    endpoint(relay, { t: "auth", hostId, secret })
  const machine = (relay: RelayUnderTest, machineRouteId: string, secret: string) =>
    endpoint(relay, {
      t: "machine-auth",
      installationId: INSTALLATION_A,
      machineRouteId,
      generation: 0,
      secret,
    })
  const pipe = async (relay: RelayUnderTest, path: string) => {
    const socket = new WebSocket(`${relay.wsUrl}${path}`)
    socket.binaryType = "arraybuffer"
    const bytes: Uint8Array[] = []
    let closeOut!: (closed: { code: number; reason: string }) => void
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      closeOut = resolve
    })
    socket.addEventListener("message", (event) => {
      if (typeof event.data !== "string") {
        bytes.push(new Uint8Array(event.data as ArrayBuffer))
      }
    })
    socket.addEventListener("close", (event) => closeOut({ code: event.code, reason: event.reason }))
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve())
      socket.addEventListener("error", () => reject(new Error("pipe did not open")))
    })
    sockets.push(socket)
    return { socket, bytes, closed }
  }
  const until = async (condition: () => Promise<boolean> | boolean, ms = 3_000) => {
    const deadline = Date.now() + ms
    while (!(await condition()) && Date.now() < deadline) await Bun.sleep(25)
  }

  describe(`the relay (${name})`, () => {
    test("the hello names the relay's build and the doors it offers", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough")
      expect(it.greeted).toEqual({
        t: "hello",
        origin: `${relay.publicUrl}/h/${HOME_A}`,
        base: `/h/${HOME_A}`,
        version: facts.build,
        doors: [...facts.doors],
      })
    })

    test("every door the hello names answers, and every door it does not name refuses", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough")
      const answered: Record<RelayDoor, () => Promise<boolean>> = {
        hosts: async () => it.greeted.t === "hello",
        pipe: async () => {
          await pipe(relay, `/h/${HOME_A}/pipe`)
          await until(() => it.controls.some((control) => control.t === "pipe-open"))
          return it.controls.some((control) => control.t === "pipe-open")
        },
        machine: async () => {
          const knocked = await fetch(`${relay.url}${RELAY_MACHINE_ENROLL_PATH}`, { method: "POST" })
          const body = (await knocked.json()) as { error: { code: string } }
          if (knocked.status === 503) {
            expect(body.error.code).toBe("enrollment-unavailable")
            return false
          }
          expect(knocked.status).toBe(415)
          return true
        },
      }
      for (const door of RELAY_DOORS) {
        expect({ door, answers: await answered[door]() }).toEqual({ door, answers: facts.doors.includes(door) })
      }
    })

    test("browser guidance replaces every page and API request is never forwarded", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough")
      const page = await fetch(`${relay.url}/h/${HOME_A}/v1/health`, {
        headers: { accept: "text/html" },
      })
      expect(page.status).toBe(200)
      expect(await page.text()).toContain("Install the Tend app")
      expect(
        (await fetch(`${relay.url}/h/${HOME_A}/anything`, { method: "HEAD" })).status,
      ).toBe(200)
      expect(
        (await fetch(`${relay.url}/h/${HOME_A}/v1/rpc/tools`, { method: "POST" })).status,
      ).toBe(404)
      await Bun.sleep(25)
      expect(it.controls.some((control) => control.t === "req")).toBe(false)
    })

    test("a home pipe carries opaque bytes both ways and closes from either end", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough")
      const phone = await pipe(relay, `/h/${HOME_A}/pipe`)
      await until(() => it.controls.some((control) => control.t === "pipe-open"))
      const opened = it.controls.find(
        (control) => control.t === "pipe-open",
      ) as Extract<RelayControl, { t: "pipe-open" }>
      const down = new Uint8Array([0x91, 0x00, 0xfe, 0x72])
      phone.socket.send(down)
      await until(() => it.chunks.length === 1)
      expect(it.chunks[0]).toEqual({ id: opened.id, data: down })
      const up = new Uint8Array([0x83, 0xa1, 0x2f])
      it.socket.send(encodeChunk(opened.id, up))
      await until(() => phone.bytes.length === 1)
      expect(phone.bytes[0]).toEqual(up)
      phone.socket.send("plaintext")
      expect((await phone.closed).code).toBe(4400)
      await until(() => it.controls.some((control) => control.t === "pipe-close"))

      const second = await pipe(relay, `/h/${HOME_A}/pipe`)
      await until(
        () => it.controls.filter((control) => control.t === "pipe-open").length === 2,
      )
      const reopened = it.controls
        .filter((control) => control.t === "pipe-open")
        .at(-1) as Extract<RelayControl, { t: "pipe-open" }>
      it.socket.send(JSON.stringify({
        t: "pipe-close",
        id: reopened.id,
        code: 4403,
        reason: "sealed refusal",
      } satisfies RelayControl))
      expect(await second.closed).toEqual({ code: 4403, reason: "sealed refusal" })
    })

    test("absent and departed endpoints close sealed pipes as home-away", async () => {
      const relay = await relayOn()
      expect(await (await pipe(relay, `/h/${HOME_B}/pipe`)).closed).toEqual({
        code: 4502,
        reason: "home-away",
      })
      const it = await home(relay, HOME_A, "a-secret-long-enough")
      const phone = await pipe(relay, `/h/${HOME_A}/pipe`)
      await until(() => it.controls.some((control) => control.t === "pipe-open"))
      it.socket.close()
      expect(await phone.closed).toEqual({ code: 4502, reason: "home-away" })
    })

    test("pairing lookup retains CORS, expiry, unknown-code, and rate bounds", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough")
      const code = "ABCD1234"
      it.socket.send(JSON.stringify({
        t: "code",
        digest: await sha256Hex(code),
        expiresAt: nowOf(relay) + 60_000,
      } satisfies RelayControl))
      await Bun.sleep(25)
      const lookup = (value: string) => fetch(`${relay.url}/pair-lookup`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code: value }),
      })
      const found = await lookup(code)
      expect(await found.json()).toEqual({ home: HOME_A })
      expect(found.headers.get("access-control-allow-origin")).toBe("*")
      const preflight = await fetch(`${relay.url}/pair-lookup`, { method: "OPTIONS" })
      expect(preflight.status).toBe(204)
      expect(preflight.headers.get("access-control-allow-origin")).toBe("*")
      expect((await lookup("BBBB3333")).status).toBe(404)
      it.socket.send(JSON.stringify({
        t: "code",
        digest: await sha256Hex(code),
        expiresAt: nowOf(relay) - 1,
      } satisfies RelayControl))
      await Bun.sleep(25)
      let status = 404
      for (let attempt = 0; attempt < 6 && status !== 429; attempt += 1) {
        status = (await lookup(code)).status
      }
      expect(status).toBe(429)
    }, 10_000)

    test("two homes keep independent sealed doors and a connected id cannot be taken", async () => {
      const relay = await relayOn()
      const first = await home(relay, HOME_A, "a-secret-long-enough")
      const second = await home(relay, HOME_B, "b-secret-long-enough")
      const firstPipe = await pipe(relay, `/h/${HOME_A}/pipe`)
      const secondPipe = await pipe(relay, `/h/${HOME_B}/pipe`)
      await until(
        () =>
          first.controls.some((control) => control.t === "pipe-open") &&
          second.controls.some((control) => control.t === "pipe-open"),
      )
      expect(firstPipe.socket.readyState).toBe(WebSocket.OPEN)
      expect(secondPipe.socket.readyState).toBe(WebSocket.OPEN)
      await expect(
        home(relay, HOME_A, "another-secret-entirely"),
      ).rejects.toThrow(/another home holds that id/)
      expect([...(await relay.homes())].sort()).toEqual([HOME_A, HOME_B].sort())
    })

    test.if(facts.departedHomeFence === true)(
      "a departed home remains fenced to its registered owner",
      async () => {
        const relay = await relayOn()
        const first = await home(relay, HOME_A, "a-secret-long-enough")
        first.socket.close()
        await until(async () => (await relay.homes()).length === 0)
        await expect(
          home(relay, HOME_A, "another-secret-entirely"),
        ).rejects.toThrow(/another home holds that id/)
        const returned = await home(relay, HOME_A, "a-secret-long-enough")
        const phone = await pipe(relay, `/h/${HOME_A}/pipe`)
        await until(() => returned.controls.some((control) => control.t === "pipe-open"))
        expect(phone.socket.readyState).toBe(WebSocket.OPEN)
      },
    )

    test.if(facts.departedHomeCanBeReclaimed === true)(
      "an unfenced departed home remains reclaimable by generation-less A",
      async () => {
        const relay = await relayOn()
        const first = await home(relay, HOME_A, "a-secret-long-enough")
        first.socket.close()
        await until(async () => (await relay.homes()).length === 0)
        const replacement = await home(relay, HOME_A, "another-secret-entirely")
        expect(replacement.greeted).toEqual(first.greeted)
        const phone = await pipe(relay, `/h/${HOME_A}/pipe`)
        await until(() => replacement.controls.some((control) => control.t === "pipe-open"))
        expect(phone.socket.readyState).toBe(WebSocket.OPEN)
      },
    )

    test("a home's application heartbeat gets its matching pong", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough")
      it.socket.send(JSON.stringify({ t: "ping", nonce: 7 } satisfies RelayControl))
      await until(() => it.controls.some((control) => control.t === "pong"))
      expect(it.controls.filter((control) => control.t === "pong")).toEqual([
        { t: "pong", nonce: 7 },
      ])
    })

    test("the first hosts frame must authenticate", async () => {
      const relay = await relayOn()
      const socket = new WebSocket(`${relay.wsUrl}/hosts`)
      const closed = new Promise<{ code: number; reason: string }>((resolve) => {
        socket.addEventListener("close", (event) => {
          resolve({ code: event.code, reason: event.reason })
        })
      })
      await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
      socket.send(JSON.stringify({ t: "pong" }))
      expect(await closed).toEqual({ code: 4401, reason: "auth first" })
    })

    test.if(facts.machineRoutes === true)("a pre-enrolled machine has its own sealed pipe", async () => {
      const relay = await relayOn()
      const it = await machine(relay, MACHINE_A, "machine-a-secret-long-enough")
      expect(it.greeted.base).toBe(`/i/${INSTALLATION_A}/m/${MACHINE_A}`)
      const phone = await pipe(relay, `/i/${INSTALLATION_A}/m/${MACHINE_A}/pipe`)
      await until(() => it.controls.some((control) => control.t === "pipe-open"))
      const opened = it.controls.find(
        (control) => control.t === "pipe-open",
      ) as Extract<RelayControl, { t: "pipe-open" }>
      phone.socket.send(new Uint8Array([1, 2, 3]))
      await until(() => it.chunks.length === 1)
      expect(it.chunks[0]).toEqual({ id: opened.id, data: new Uint8Array([1, 2, 3]) })
    })

    test.if(facts.machineRoutes === true)(
      "a machine cannot register a pairing code or appear in lookup",
      async () => {
        const relay = await relayOn()
        const it = await machine(relay, MACHINE_A, "machine-a-secret-long-enough")
        const closed = new Promise<{ code: number; reason: string }>((resolve) => {
          it.socket.addEventListener("close", (event) => {
            resolve({ code: event.code, reason: event.reason })
          })
        })
        const code = "MACH1234"
        it.socket.send(JSON.stringify({
          t: "code",
          digest: await sha256Hex(code),
          expiresAt: nowOf(relay) + 60_000,
        } satisfies RelayControl))
        expect((await closed).code).toBe(4403)

        const lookup = await fetch(`${relay.url}/pair-lookup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code }),
        })
        expect(lookup.status).toBe(404)
      },
    )

    test.if(facts.machineRoutes === true)(
      "home and machine owners with the same raw id keep separate sealed pipes",
      async () => {
        const relay = await relayOn()
        const homeEndpoint = await home(relay, HOME_A, "a-secret-long-enough")
        const machineEndpoint = await machine(
          relay,
          HOME_A,
          "machine-c-secret-long-enough",
        )
        const homePhone = await pipe(relay, `/h/${HOME_A}/pipe`)
        const machinePhone = await pipe(
          relay,
          `/i/${INSTALLATION_A}/m/${HOME_A}/pipe`,
        )
        await until(
          () =>
            homeEndpoint.controls.some((control) => control.t === "pipe-open") &&
            machineEndpoint.controls.some((control) => control.t === "pipe-open"),
        )
        const homePipe = homeEndpoint.controls.find(
          (control) => control.t === "pipe-open",
        ) as Extract<RelayControl, { t: "pipe-open" }>
        const machinePipe = machineEndpoint.controls.find(
          (control) => control.t === "pipe-open",
        ) as Extract<RelayControl, { t: "pipe-open" }>

        const homeDown = new Uint8Array([0x10, 0x11])
        const machineDown = new Uint8Array([0x20, 0x21])
        homePhone.socket.send(homeDown)
        machinePhone.socket.send(machineDown)
        await until(
          () => homeEndpoint.chunks.length === 1 && machineEndpoint.chunks.length === 1,
        )
        expect(homeEndpoint.chunks).toEqual([{ id: homePipe.id, data: homeDown }])
        expect(machineEndpoint.chunks).toEqual([{
          id: machinePipe.id,
          data: machineDown,
        }])

        const homeUp = new Uint8Array([0x12, 0x13])
        const machineUp = new Uint8Array([0x22, 0x23])
        homeEndpoint.socket.send(encodeChunk(homePipe.id, homeUp))
        machineEndpoint.socket.send(encodeChunk(machinePipe.id, machineUp))
        await until(() => homePhone.bytes.length === 1 && machinePhone.bytes.length === 1)
        expect(homePhone.bytes).toEqual([homeUp])
        expect(machinePhone.bytes).toEqual([machineUp])
      },
    )
    test(
      "a hosts socket that never authenticates is closed at the grace",
      async () => {
        const relay = await relayOn()
        if (relay.clock !== undefined) {
          const { socket, closed } = openSilent(relay)
          sockets.push(socket)
          await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
          expect(relay.clock.pending()).toContain(facts.authGraceMs)
          await relay.clock.advance(facts.authGraceMs - 1)
          expect(relay.clock.pending()).toContain(1)
          await relay.clock.advance(1)
          const { code, reason } = await closed
          expect({ code, reason }).toEqual({ code: 4401, reason: "auth first" })
          return
        }
        const watched = silent as SilentSocket
        const { code, reason, at } = await watched.closed
        expect({ code, reason }).toEqual({ code: 4401, reason: "auth first" })
        expect(at - watched.connecting).toBeGreaterThanOrEqual(facts.authGraceMs / 2)
      },
    )
  })
}
