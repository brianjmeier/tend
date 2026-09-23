/** Runtime-neutral acceptance for the relay's retained sealed doors. */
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
  /** The relay's own clock, for the stamps it compares against its time
   *  (a pairing code's expiry); the wall clock unless the relay under test
   *  runs on an injected one. */
  readonly now?: () => number
  /** The relay's own clock, when it runs on an injected one: its
   *  unauthenticated-socket grace then elapses only when the suite
   *  advances it. Absent where no clock can be handed in (workerd). */
  readonly clock?: {
    advance(ms: number): Promise<void>
    /** Each armed deadline as a delay from the clock's instant. */
    pending(): number[]
  }
}
/** The instant on the relay's own clock. */
const nowOf = (relay: RelayUnderTest): number => (relay.now ?? Date.now)()
/** The unauthenticated-socket grace a host under this suite is started
 *  with when its grace runs on the wall clock — the workerd hosts, which
 *  take no injected clock. A host on an injected clock (the Bun relay)
 *  never races its grace: it elapses only when the suite advances it.
 *  On the wall clock it is a fifth of the production five seconds, and
 *  long enough that every other test's own authentication — sent on the
 *  client's "open", while the host's grace already runs from its accept —
 *  is never a race against it: at 100 ms a loaded machine lost that race
 *  in half its runs, the client's auth landing after the grace and a
 *  plain connect refused "auth first". The silent socket that watches
 *  it is opened by the first case to reach the host and its close is
 *  awaited by the last, so the grace runs under the cases between and
 *  the last case waits only what remains of it: the grace less the
 *  running time of those cases, about 0.55 s of the 1 s on a four-core
 *  machine where they take about 0.45 s. */
export const WALL_CLOCK_SUITE_AUTH_GRACE_MS = 1_000
export const HOME_A = "abcdefghijklmnopqrstuvwxyz"
export const HOME_B = "zyxwvutsrqponmlkjihgfedcba"
export const INSTALLATION_A = "bcdefghijklmnopqrstuvwxyza"
export const MACHINE_A = "cdefghijklmnopqrstuvwxyzab"
export const MACHINE_B = "defghijklmnopqrstuvwxyzabc"

/** A wall-clock host's silent socket: when it was opened, and its close. */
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
    /** The build this host was deployed as — what its hello must say. The
     *  host test stamps it and writes the same literal here, so the hello is
     *  checked against what was configured, never against the constant it
     *  was derived from. */
    build: string
    /** The doors this host's hello must name, as literals; the suite opens
     *  each and knocks on every door not named. */
    doors: readonly RelayDoor[]
    /** The unauthenticated-socket grace this host was configured with; the
     *  suite waits for it and no longer. */
    authGraceMs: number
  },
) => {
  const sockets: WebSocket[] = []
  afterEach(() => {
    for (const socket of sockets.splice(0)) socket.close()
  })
  /* On a host whose grace runs on the wall clock, the socket that never
     authenticates is opened by the first case to reach the host, so the
     grace runs under the cases that follow and the last case, which
     awaits the close, waits only what remains of it: the grace less the
     running time of the cases between. Run alone, that case opens it
     itself and waits the whole grace. A host on an injected clock opens
     its own inside the case and advances the clock to the grace. */
  let silent: SilentSocket | undefined
  const openSilent = (relay: RelayUnderTest): SilentSocket => {
    /* Measured from before the connection exists: the relay's grace
       starts when it accepts, which is after this instant however late
       the client's own "open" event is delivered — so a busy machine
       cannot make the relay look early. */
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
      /* The hosts door: this home came in through it and was greeted. */
      const answered: Record<RelayDoor, () => Promise<boolean>> = {
        hosts: async () => it.greeted.t === "hello",
        /* The pipe door: a phone's pipe to that home reaches it. */
        pipe: async () => {
          await pipe(relay, `/h/${HOME_A}/pipe`)
          await until(() => it.controls.some((control) => control.t === "pipe-open"))
          return it.controls.some((control) => control.t === "pipe-open")
        },
        /* The machine door: enrollment reads the request (415, it speaks
           JSON) instead of answering that there is no registry (503). */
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
          const socket = new WebSocket(`${relay.wsUrl}/hosts`)
          sockets.push(socket)
          const closed = new Promise<{ code: number; reason: string }>((resolve) => {
            socket.addEventListener("close", (event) => {
              resolve({ code: event.code, reason: event.reason })
            })
          })
          await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
          /* On the relay's own clock: the grace is armed at accept, still
             armed one millisecond before it, and the close comes at it. */
          expect(relay.clock.pending()).toContain(facts.authGraceMs)
          await relay.clock.advance(facts.authGraceMs - 1)
          expect(relay.clock.pending()).toContain(1)
          await relay.clock.advance(1)
          expect(await closed).toEqual({ code: 4401, reason: "auth first" })
          return
        }
        /* The socket the first case opened, or this one's own when it runs
           alone. The grace runs on the host's wall clock from its accept;
           what the cases before this one left of it is waited here. */
        const watched = silent as SilentSocket
        const { code, reason, at } = await watched.closed
        expect({ code, reason }).toEqual({ code: 4401, reason: "auth first" })
        /* At the grace, not at once: the relay waited for the auth. */
        expect(at - watched.connecting).toBeGreaterThanOrEqual(facts.authGraceMs / 2)
      },
    )
  })
}
