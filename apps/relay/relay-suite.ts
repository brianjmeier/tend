/**
 * The relay's behaviour, whichever runtime holds it: a fake home on the
 * hosts door, a fake phone on the https door, and the bytes between them.
 * `relay.test.ts` runs it against the Bun relay in process; `worker.test.ts`
 * against the Cloudflare Worker under `wrangler dev`. Same expectations,
 * byte for byte — a phone or a home must never tell the two apart.
 */
import { afterEach, describe, expect, test } from "bun:test"

import { decodeChunk, encodeChunk, parseControl, sha256Hex, type RelayControl } from "../../packages/protocol/src/frames"

/** A running relay as the suite sees it. */
export type RelayUnderTest = {
  /** `http://host:port` — phones fetch here. */
  readonly url: string
  /** `ws://host:port` — homes dial here. */
  readonly wsUrl: string
  /** The public origin the relay greets homes with. */
  readonly publicUrl: string
  homes(): Promise<readonly string[]>
}

export const HOME_A = "abcdefghijklmnopqrstuvwxyz"
export const HOME_B = "zyxwvutsrqponmlkjihgfedcba"
export const INSTALLATION_A = "bcdefghijklmnopqrstuvwxyza"
export const MACHINE_A = "cdefghijklmnopqrstuvwxyzab"
export const MACHINE_B = "defghijklmnopqrstuvwxyzabc"

type Answer = (request: { method: string; path: string; headers: Record<string, string>; body?: string }) => {
  status: number
  headers?: Record<string, string>
  chunks?: string[]
  /** Leave the answer open (never send end), ticking a keepalive chunk
   *  every 100 ms the way a real daemon's stream does — a relay learns a
   *  phone is gone on the next write, never from silence. */
  hang?: boolean
}

export const runRelaySuite = (
  name: string,
  relayOn: () => Promise<RelayUnderTest> | RelayUnderTest,
  facts: {
    /** Whether this runtime, as tested, tells the relay when a phone
     *  disconnects. Under `wrangler dev` the local proxy swallows it; in
     *  production the Worker hears it through `enable_request_signal`. */
    hangUpObservable: boolean
    /** This configured runtime retains an owner's credential after its live
     *  socket departs. Restart/hibernation durability is a later suite. */
    departedHomeFence?: boolean
    /** This runtime is intentionally unfenced: after the live owner departs,
     *  another generation-less A may reclaim the same stable phone URL. */
    departedHomeCanBeReclaimed?: boolean
    /** This runtime has two pre-enrolled machine routes under one
     *  installation, fenced to `machine-a-secret-long-enough` and
     *  `machine-b-secret-long-enough` respectively. */
    machineRoutes?: boolean
  } = { hangUpObservable: true },
) => {
  const sockets: WebSocket[] = []
  const tickers: ReturnType<typeof setInterval>[] = []
  afterEach(() => {
    for (const ticker of tickers.splice(0)) clearInterval(ticker)
    for (const socket of sockets.splice(0)) socket.close()
  })

  type EndpointAuth = Extract<RelayControl, { t: "auth" | "machine-auth" }>

  /** A fake connected endpoint: answers every relayed request from a handler. */
  const endpoint = async (
    relay: RelayUnderTest,
    auth: EndpointAuth,
    answer: Answer,
  ) => {
    const socket = new WebSocket(`${relay.wsUrl}/hosts`)
    socket.binaryType = "arraybuffer"
    const controls: RelayControl[] = []
    const aborted: number[] = []
    let closeOut!: (closed: { code: number; reason: string }) => void
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      closeOut = resolve
    })
    const hello = new Promise<RelayControl>((resolve, reject) => {
      socket.addEventListener("message", (event) => {
        if (typeof event.data !== "string") return
        const control = parseControl(event.data)
        if (control === undefined) return
        controls.push(control)
        if (control.t === "hello") resolve(control)
        if (control.t === "refused") reject(new Error(control.reason))
        if (control.t === "abort") aborted.push(control.id)
        if (control.t === "req") {
          const answered = answer(control)
          socket.send(
            JSON.stringify({ t: "res", id: control.id, status: answered.status, headers: answered.headers ?? {} }),
          )
          for (const chunk of answered.chunks ?? []) {
            socket.send(encodeChunk(control.id, new TextEncoder().encode(chunk)))
          }
          if (answered.hang !== true) {
            socket.send(JSON.stringify({ t: "end", id: control.id }))
          } else {
            const ticker = setInterval(() => {
              if (socket.readyState !== WebSocket.OPEN || aborted.includes(control.id)) {
                clearInterval(ticker)
                return
              }
              socket.send(encodeChunk(control.id, new TextEncoder().encode("")))
            }, 100)
            tickers.push(ticker)
          }
        }
      })
      socket.addEventListener("close", (event) => {
        closeOut({ code: event.code, reason: event.reason })
        reject(new Error(`closed ${event.code} ${event.reason}`))
      })
    })
    await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
    socket.send(JSON.stringify(auth))
    const greeted = await hello
    sockets.push(socket)
    return { socket, greeted, controls, aborted, closed }
  }

  /** A fake legacy home. */
  const home = (
    relay: RelayUnderTest,
    hostId: string,
    secret: string,
    answer: Answer,
  ) => endpoint(relay, { t: "auth", hostId, secret }, answer)

  const machine = async (
    relay: RelayUnderTest,
    machineRouteId: string,
    secret: string,
    answer: Answer,
    generation = 0,
  ) => {
    return endpoint(relay, {
      t: "machine-auth",
      installationId: INSTALLATION_A,
      machineRouteId,
      generation,
      secret,
    }, answer)
  }

  const refusedMachine = async (
    relay: RelayUnderTest,
    machineRouteId: string,
    secret: string,
    generation = 0,
  ) => {
    const socket = new WebSocket(`${relay.wsUrl}/hosts`)
    const controls: RelayControl[] = []
    const closed = new Promise<{ code: number; reason: string }>((resolve) => {
      socket.addEventListener("message", (event) => {
        if (typeof event.data !== "string") return
        const control = parseControl(event.data)
        if (control !== undefined) controls.push(control)
      })
      socket.addEventListener("close", (event) => {
        resolve({ code: event.code, reason: event.reason })
      })
    })
    await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
    socket.send(JSON.stringify({
      t: "machine-auth",
      installationId: INSTALLATION_A,
      machineRouteId,
      generation,
      secret,
    }))
    const closure = await closed
    sockets.push(socket)
    return { controls, closure }
  }

  const until = async (condition: () => Promise<boolean> | boolean, ms = 3_000) => {
    const deadline = Date.now() + ms
    while (!(await condition()) && Date.now() < deadline) await Bun.sleep(25)
  }

  describe(`the relay (${name})`, () => {
    test("an empty session heartbeat stays a 204 and releases its upstream answer", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough", () => ({ status: 204, hang: true }))
      const response = await fetch(`${relay.url}/h/${HOME_A}/v1/session/heartbeat`, {
        method: "POST",
        headers: { "sec-fetch-site": "same-origin" },
      })
      expect(response.status).toBe(204)
      expect(await response.text()).toBe("")
      await until(() => it.aborted.length > 0)
      expect(it.aborted).toEqual([1])
    })

    test("a home dials in, is greeted with its public origin, and answers a phone", async () => {
      const relay = await relayOn()
      const seen: Array<{ method: string; path: string; headers: Record<string, string>; body?: string }> = []
      const it = await home(relay, HOME_A, "a-secret-long-enough", (request) => {
        seen.push(request)
        return { status: 200, headers: { "content-type": "application/json" }, chunks: ['{"ok":true}'] }
      })
      expect(it.greeted).toEqual({ t: "hello", origin: `${relay.publicUrl}/h/${HOME_A}`, base: `/h/${HOME_A}` })
      expect(await relay.homes()).toEqual([HOME_A])
      const response = await fetch(`${relay.url}/h/${HOME_A}/v1/health?x=1`, {
        headers: { cookie: "tend_session=abc", origin: relay.publicUrl, "sec-fetch-site": "same-origin" },
      })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ ok: true })
      expect(seen[0]?.method).toBe("GET")
      expect(seen[0]?.path).toBe("/v1/health?x=1")
      expect(seen[0]?.headers["x-tend-base"]).toBe(`/h/${HOME_A}`)
      expect(seen[0]?.headers["x-forwarded-proto"]).toBe("https")
      expect(seen[0]?.headers["x-forwarded-host"]).toBe(new URL(relay.publicUrl).host)
      expect(seen[0]?.headers.cookie).toBe("tend_session=abc")
      expect(seen[0]?.headers.host).toBeUndefined()
    })

    test("a POST body rides base64 down the socket; a streamed answer arrives chunk by chunk", async () => {
      const relay = await relayOn()
      let body: string | undefined
      await home(relay, HOME_A, "a-secret-long-enough", (request) => {
        body = request.body
        return {
          status: 200,
          headers: { "content-type": "application/x-ndjson" },
          chunks: ['{"n":1}\n', '{"n":2}\n', '{"n":3}\n'],
        }
      })
      const response = await fetch(`${relay.url}/h/${HOME_A}/v1/rpc/tools`, {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: JSON.stringify({ a: 1 }),
      })
      expect(atob(body ?? "")).toBe('{"a":1}')
      expect(response.headers.get("content-type")).toBe("application/x-ndjson")
      expect(await response.text()).toBe('{"n":1}\n{"n":2}\n{"n":3}\n')
    })

    test("no home behind the id: 502 home-away; a malformed id: 404", async () => {
      const relay = await relayOn()
      const away = await fetch(`${relay.url}/h/${HOME_B}/v1/health`)
      expect(away.status).toBe(502)
      expect(((await away.json()) as { error: { code: string } }).error.code).toBe("home-away")
      expect((await fetch(`${relay.url}/h/not-an-id/v1/health`)).status).toBe(404)
    })

    test("an HTML navigation to an absent home gets an inert same-address retry document", async () => {
      const relay = await relayOn()
      const url = `${relay.url}/h/${HOME_B}/`
      const away = await fetch(url, {
        headers: { accept: "text/html" },
      })
      expect(away.status).toBe(503)
      expect(away.headers.get("content-type")).toBe(
        "text/html; charset=utf-8",
      )
      expect(away.headers.get("cache-control")).toBe("no-store")
      expect(away.headers.get("content-security-policy")).toBe(
        "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; style-src 'unsafe-inline'",
      )
      const page = await away.text()
      expect(page).toContain("Tend is reconnecting")
      expect(page).toContain('<meta http-equiv="refresh" content="5">')
      expect(page).not.toMatch(/<(script|form|input|button|iframe|object)\b/i)
      expect(page).not.toMatch(/\b(src|href|action)\s*=/i)
      expect(page).not.toContain(HOME_B)

      await home(relay, HOME_B, "b-secret-long-enough", () => ({
        status: 200,
        chunks: ["Tend is back"],
      }))
      expect(
        await (
          await fetch(url, { headers: { accept: "text/html" } })
        ).text(),
      ).toBe("Tend is back")
    })

    test("two homes are two doors; a second home cannot take a connected id", async () => {
      const relay = await relayOn()
      await home(relay, HOME_A, "a-secret-long-enough", () => ({ status: 200, chunks: ["A"] }))
      await home(relay, HOME_B, "b-secret-long-enough", () => ({ status: 200, chunks: ["B"] }))
      expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("A")
      expect(await (await fetch(`${relay.url}/h/${HOME_B}/`)).text()).toBe("B")
      await expect(home(relay, HOME_A, "another-secret-entirely", () => ({ status: 200 }))).rejects.toThrow(
        /another home holds that id/,
      )
      expect([...(await relay.homes())].sort()).toEqual([HOME_A, HOME_B].sort())
    })

    test.if(facts.machineRoutes === true)(
      "machine credentials are scoped to one pre-enrolled route while peers remain independent",
      async () => {
        const relay = await relayOn()
        const seen: Array<{
          owner: "A" | "B"
          path: string
          base: string | undefined
        }> = []
        const path = (machineRouteId: string) =>
          `${relay.url}/i/${INSTALLATION_A}/m/${machineRouteId}/v1/health?source=phone`
        const fetchMachine = (machineRouteId: string) => fetch(
          path(machineRouteId),
          { headers: { "sec-fetch-site": "same-origin" } },
        )

        const machineA = await machine(
          relay,
          MACHINE_A,
          "machine-a-secret-long-enough",
          (request) => {
            seen.push({
              owner: "A",
              path: request.path,
              base: request.headers["x-tend-base"],
            })
            return { status: 200, chunks: ["machine A"] }
          },
        )
        expect(machineA.greeted).toEqual({
          t: "hello",
          origin: `${relay.publicUrl}/i/${INSTALLATION_A}/m/${MACHINE_A}`,
          base: `/i/${INSTALLATION_A}/m/${MACHINE_A}`,
        })

        const attack = await refusedMachine(
          relay,
          MACHINE_B,
          "machine-a-secret-long-enough",
        )
        expect(attack.closure.code).toBe(4403)
        expect(attack.controls.some((control) => control.t === "refused")).toBe(true)
        expect(attack.controls.some((control) => control.t === "hello")).toBe(false)
        expect(await (await fetchMachine(MACHINE_A)).text()).toBe("machine A")
        expect((await fetchMachine(MACHINE_B)).status).toBe(502)

        const machineB = await machine(
          relay,
          MACHINE_B,
          "machine-b-secret-long-enough",
          (request) => {
            seen.push({
              owner: "B",
              path: request.path,
              base: request.headers["x-tend-base"],
            })
            return { status: 200, chunks: ["machine B"] }
          },
        )
        expect(machineB.greeted).toEqual({
          t: "hello",
          origin: `${relay.publicUrl}/i/${INSTALLATION_A}/m/${MACHINE_B}`,
          base: `/i/${INSTALLATION_A}/m/${MACHINE_B}`,
        })
        /* Both authenticated sockets must outlive the runtime's short test
         * auth deadline; expiry applies only while authentication is pending. */
        await Bun.sleep(125)
        expect(await (await fetchMachine(MACHINE_A)).text()).toBe("machine A")
        expect(await (await fetchMachine(MACHINE_B)).text()).toBe("machine B")
        expect(seen).toEqual([
          {
            owner: "A",
            path: "/v1/health?source=phone",
            base: `/i/${INSTALLATION_A}/m/${MACHINE_A}`,
          },
          {
            owner: "A",
            path: "/v1/health?source=phone",
            base: `/i/${INSTALLATION_A}/m/${MACHINE_A}`,
          },
          {
            owner: "B",
            path: "/v1/health?source=phone",
            base: `/i/${INSTALLATION_A}/m/${MACHINE_B}`,
          },
        ])
      },
    )

    test.if(facts.machineRoutes === true)(
      "a machine route carries its phone app and sessions but cannot acquire pairing authority",
      async () => {
        const relay = await relayOn()
        const base = `${relay.url}/i/${INSTALLATION_A}/m/${MACHINE_A}`
        const seen: string[] = []
        const connected = await machine(
          relay,
          MACHINE_A,
          "machine-a-secret-long-enough",
          (request) => {
            seen.push(request.path)
            return { status: 200, chunks: ["machine API"] }
          },
        )
        const fromOwnShell = { "sec-fetch-site": "same-origin" }

        for (const request of [
          new Request(`${base}/`),
          new Request(`${base}/app.js`),
          new Request(`${base}/v1/session`, { method: "POST", headers: fromOwnShell }),
          new Request(`${base}/v1/session/nonce`, { headers: fromOwnShell }),
        ]) {
          expect(await (await fetch(request)).text()).toBe("machine API")
        }
        expect((await fetch(`${base}/v1/pair`, {
          method: "POST",
          headers: fromOwnShell,
        })).status).toBe(404)
        expect(await (
          await fetch(`${base}/v1/health`, { headers: fromOwnShell })
        ).text()).toBe("machine API")
        expect(await (
          await fetch(`${base}/v1/sessions/session-1/conversation/stream`, {
            headers: fromOwnShell,
          })
        ).text()).toBe("machine API")
        expect(seen).toEqual([
          "/",
          "/app.js",
          "/v1/session",
          "/v1/session/nonce",
          "/v1/health",
          "/v1/sessions/session-1/conversation/stream",
        ])

        const code = "ABCD2345"
        connected.socket.send(JSON.stringify({
          t: "code",
          digest: await sha256Hex(code),
        } satisfies RelayControl))
        const closure = await Promise.race([
          connected.closed,
          Bun.sleep(500).then(() => {
            throw new Error("machine pairing authority remained connected")
          }),
        ])
        expect(closure.code).toBe(4403)
        const lookup = await fetch(`${relay.url}/pair-lookup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code }),
        })
        expect(lookup.status).toBe(404)
        expect((await fetch(`${base}/v1/health`)).status).toBe(502)
      },
    )

    test.if(facts.machineRoutes === true)(
      "legacy and machine routes with the same raw id remain separate owners",
      async () => {
        const relay = await relayOn()
        const seen: Array<{ owner: "legacy" | "machine"; base: string | undefined }> = []
        await home(
          relay,
          HOME_A,
          "a-secret-long-enough",
          (request) => {
            seen.push({ owner: "legacy", base: request.headers["x-tend-base"] })
            return { status: 200, chunks: ["legacy owner"] }
          },
        )
        await machine(
          relay,
          HOME_A,
          "machine-c-secret-long-enough",
          (request) => {
            seen.push({ owner: "machine", base: request.headers["x-tend-base"] })
            return { status: 200, chunks: ["machine owner"] }
          },
        )
        const headers = { "sec-fetch-site": "same-origin" }
        expect(await (
          await fetch(`${relay.url}/h/${HOME_A}/v1/health`, { headers })
        ).text()).toBe("legacy owner")
        expect(await (
          await fetch(
            `${relay.url}/i/${INSTALLATION_A}/m/${HOME_A}/v1/health`,
            { headers },
          )
        ).text()).toBe("machine owner")
        expect(seen).toEqual([
          { owner: "legacy", base: `/h/${HOME_A}` },
          {
            owner: "machine",
            base: `/i/${INSTALLATION_A}/m/${HOME_A}`,
          },
        ])
      },
    )

    test.if(facts.machineRoutes === true)(
      "machine rotation advances only its tuple and retires the predecessor",
      async () => {
        const relay = await relayOn()
        const successorSecret = "machine-a-successor-long-enough"
        const first = await machine(
          relay,
          MACHINE_A,
          "machine-a-secret-long-enough",
          () => ({ status: 200, chunks: ["predecessor"] }),
        )
        first.socket.send(JSON.stringify({
          t: "rotate",
          generation: 1,
          secret: successorSecret,
        } satisfies RelayControl))
        await until(() => first.controls.some((control) => control.t === "rotated"))
        expect(first.controls).toContainEqual({ t: "rotated", generation: 1 })
        expect(await first.closed).toEqual({ code: 4001, reason: "rotated" })

        const stale = await refusedMachine(
          relay,
          MACHINE_A,
          "machine-a-secret-long-enough",
        )
        expect(stale.closure.code).toBe(4403)
        const peerAttack = await refusedMachine(
          relay,
          MACHINE_B,
          successorSecret,
          1,
        )
        expect(peerAttack.closure.code).toBe(4403)

        await machine(
          relay,
          MACHINE_A,
          successorSecret,
          () => ({ status: 200, chunks: ["successor A"] }),
          1,
        )
        await machine(
          relay,
          MACHINE_B,
          "machine-b-secret-long-enough",
          () => ({ status: 200, chunks: ["standing B"] }),
        )
        const headers = { "sec-fetch-site": "same-origin" }
        expect(await (
          await fetch(
            `${relay.url}/i/${INSTALLATION_A}/m/${MACHINE_A}/v1/health`,
            { headers },
          )
        ).text()).toBe("successor A")
        expect(await (
          await fetch(
            `${relay.url}/i/${INSTALLATION_A}/m/${MACHINE_B}/v1/health`,
            { headers },
          )
        ).text()).toBe("standing B")
      },
    )

    test.if(facts.departedHomeFence === true)(
      "a departed home remains fenced to its registered owner",
      async () => {
        const relay = await relayOn()
        const first = await home(relay, HOME_A, "a-secret-long-enough", () => ({
          status: 200,
          chunks: ["first owner"],
        }))
        expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("first owner")

        first.socket.close()
        await until(async () => (await relay.homes()).length === 0)
        expect(await relay.homes()).toEqual([])

        await expect(
          home(relay, HOME_A, "another-secret-entirely", () => ({
            status: 200,
            chunks: ["impostor"],
          })),
        ).rejects.toThrow(/another home holds that id/)
        expect(await relay.homes()).toEqual([])

        await home(relay, HOME_A, "a-secret-long-enough", () => ({
          status: 200,
          chunks: ["same owner returned"],
        }))
        expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("same owner returned")
      },
    )

    test.if(facts.departedHomeCanBeReclaimed === true)(
      "an unfenced departed home remains reclaimable by generation-less A",
      async () => {
        const relay = await relayOn()
        const first = await home(relay, HOME_A, "a-secret-long-enough", () => ({
          status: 200,
          chunks: ["first live owner"],
        }))
        expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("first live owner")

        first.socket.close()
        await until(async () => (await relay.homes()).length === 0)
        expect(await relay.homes()).toEqual([])

        const replacement = await home(relay, HOME_A, "another-secret-entirely", () => ({
          status: 200,
          chunks: ["replacement live owner"],
        }))
        expect(replacement.greeted).toEqual(first.greeted)
        expect(await (await fetch(`${relay.url}/h/${HOME_A}/`)).text()).toBe("replacement live owner")
      },
    )

    test.if(facts.hangUpObservable)("a phone that hangs up aborts the home's answer", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough", () => ({
        status: 200,
        headers: { "content-type": "application/x-ndjson" },
        chunks: ["first\n"],
        hang: true,
      }))
      const controller = new AbortController()
      const response = await fetch(`${relay.url}/h/${HOME_A}/v1/board/stream`, {
        headers: { "sec-fetch-site": "same-origin" },
        signal: controller.signal,
      })
      const reader = response.body!.getReader()
      expect(new TextDecoder().decode((await reader.read()).value)).toBe("first\n")
      controller.abort()
      await reader.cancel().catch(() => {})
      await until(() => it.aborted.length > 0)
      expect(it.aborted).toEqual([1])
    })

    test("a home that leaves mid-answer ends the phone's stream; a fresh request says home-away", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough", () => ({
        status: 200,
        headers: { "content-type": "application/x-ndjson" },
        chunks: ["first\n"],
        hang: true,
      }))
      const response = await fetch(`${relay.url}/h/${HOME_A}/v1/board/stream`, {
        headers: { "sec-fetch-site": "same-origin" },
      })
      const reader = response.body!.getReader()
      await reader.read()
      it.socket.close()
      /* The phone's stream ends — as a rejection or a clean end, whichever
         the runtime turns a server-side error into; nothing more comes. */
      const next = await reader.read().catch(() => ({ done: true as const, value: undefined }))
      expect(next.done).toBe(true)
      await until(async () => (await relay.homes()).length === 0)
      expect((await fetch(`${relay.url}/h/${HOME_A}/v1/health`)).status).toBe(502)
    })

    test("in path mode /v1 requires proof from this home's page; pairing is rate-limited per address", async () => {
      const relay = await relayOn()
      await home(relay, HOME_A, "a-secret-long-enough", () => ({ status: 200, chunks: ["ok"] }))
      const unproved = await fetch(`${relay.url}/h/${HOME_A}/v1/rpc/tools`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      })
      expect(unproved.status).toBe(403)
      expect(((await unproved.json()) as { error: { code: string } }).error.code).toBe("origin-refused")

      const fetchMetadata = await fetch(`${relay.url}/h/${HOME_A}/v1/rpc/tools`, {
        method: "POST",
        headers: { "content-type": "application/json", "sec-fetch-site": "same-origin" },
        body: "{}",
      })
      expect(fetchMetadata.status).toBe(200)

      const own = await fetch(`${relay.url}/h/${HOME_A}/v1/rpc/tools`, {
        method: "POST",
        headers: { "content-type": "application/json", referer: `${relay.publicUrl}/h/${HOME_A}/` },
        body: "{}",
      })
      expect(own.status).toBe(200)

      const foreign = await fetch(`${relay.url}/h/${HOME_A}/v1/rpc/tools`, {
        method: "POST",
        headers: { "content-type": "application/json", referer: `${relay.publicUrl}/h/${HOME_B}/` },
        body: "{}",
      })
      expect(foreign.status).toBe(403)
      let last = 200
      for (let attempt = 0; attempt < 12; attempt += 1) {
        last = (
          await fetch(`${relay.url}/h/${HOME_A}/v1/pair`, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              "sec-fetch-site": "same-origin",
              "x-forwarded-for": "203.0.113.9",
            },
            body: "{}",
          })
        ).status
      }
      expect(last).toBe(429)
    })

    test("a typed code finds its home — and only while a live digest stands", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough", () => ({ status: 200 }))
      const lookup = (code: string) =>
        fetch(`${relay.url}/pair-lookup`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ code }),
        })
      /* The home tells the relay its live code as a digest, never the code. */
      it.socket.send(
        JSON.stringify({
          t: "code",
          digest: await sha256Hex("AAAA2222"),
          expiresAt: Date.now() + 600_000,
        } satisfies RelayControl),
      )
      await until(async () => (await lookup("aaaa-2222")).status === 200)
      const found = await lookup(" aaaa 2222 ")
      expect(found.status).toBe(200)
      expect(found.headers.get("access-control-allow-origin")).toBe("*")
      expect(await found.json()).toEqual({ home: HOME_A })
      /* The preflight a cross-origin launcher sends first. */
      const preflight = await fetch(`${relay.url}/pair-lookup`, { method: "OPTIONS" })
      expect(preflight.status).toBe(204)
      expect(preflight.headers.get("access-control-allow-origin")).toBe("*")
      /* A code nobody is showing. */
      expect((await lookup("bbbb-3333")).status).toBe(404)
      /* An expired digest is nobody's. */
      it.socket.send(
        JSON.stringify({ t: "code", digest: await sha256Hex("AAAA2222"), expiresAt: Date.now() - 1 } satisfies RelayControl),
      )
      await until(async () => (await lookup("aaaa-2222")).status === 404)
      /* A cleared digest too — and the sixth try inside ten minutes is refused. */
      it.socket.send(JSON.stringify({ t: "code", digest: null } satisfies RelayControl))
      const last = await lookup("aaaa-2222")
      expect([404, 429]).toContain(last.status)
      let refused = last.status
      for (let attempt = 0; attempt < 6 && refused !== 429; attempt += 1) {
        refused = (await lookup("aaaa-2222")).status
      }
      expect(refused).toBe(429)
    })

    /** A phone's pipe: opened, every frame heard as bytes, closed. */
    const pipe = async (relay: RelayUnderTest, hostId: string) => {
      const socket = new WebSocket(`${relay.wsUrl}/h/${hostId}/pipe`)
      socket.binaryType = "arraybuffer"
      const heard: Uint8Array[] = []
      const closed = new Promise<{ code: number; reason: string }>((resolve) =>
        socket.addEventListener("close", (event) => resolve({ code: event.code, reason: event.reason })),
      )
      socket.addEventListener("message", (event) => {
        if (typeof event.data !== "string") heard.push(new Uint8Array(event.data as ArrayBuffer))
      })
      await new Promise<void>((resolve, reject) => {
        socket.addEventListener("open", () => resolve())
        socket.addEventListener("error", () => reject(new Error("the pipe did not open")))
        void closed.then(() => resolve())
      })
      sockets.push(socket)
      return { socket, heard, closed }
    }

    test("a pipe is carried to the home frame for frame, unread, and closes from either end", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough", () => ({ status: 200 }))
      /* The home hears the phone's frames as chunks under the pipe's id. */
      const fromPhone: Array<{ id: number; data: Uint8Array }> = []
      it.socket.addEventListener("message", (event) => {
        if (typeof event.data !== "string") {
          const chunk = decodeChunk(new Uint8Array(event.data as ArrayBuffer))
          if (chunk !== undefined) fromPhone.push({ id: chunk.id, data: new Uint8Array(chunk.data) })
        }
      })
      const phone = await pipe(relay, HOME_A)
      await until(() => it.controls.some((control) => control.t === "pipe-open"))
      const opened = it.controls.find((control) => control.t === "pipe-open") as { t: "pipe-open"; id: number }
      /* Bytes that look like nothing the relay knows — sealed, in practice. */
      const sealed = new Uint8Array([0x9f, 0x00, 0x7b, 0x22, 0x74, 0x22, 0xff])
      phone.socket.send(sealed)
      await until(() => fromPhone.length === 1)
      expect(fromPhone[0]?.id).toBe(opened.id)
      expect(fromPhone[0]?.data).toEqual(sealed)
      /* And the home's frames under that id reach the phone as bytes. */
      it.socket.send(encodeChunk(opened.id, new Uint8Array([1, 2, 3])))
      it.socket.send(encodeChunk(opened.id, new Uint8Array([4])))
      await until(() => phone.heard.length === 2)
      expect(phone.heard).toEqual([new Uint8Array([1, 2, 3]), new Uint8Array([4])])
      /* A text frame is not a pipe's. */
      phone.socket.send("hello?")
      expect((await phone.closed).code).toBe(4400)
      await until(() => it.controls.some((control) => control.t === "pipe-close"))
      expect(it.controls.filter((control) => control.t === "pipe-close")).toEqual([{ t: "pipe-close", id: opened.id }])
      /* A second pipe, closed by the home. */
      const again = await pipe(relay, HOME_A)
      await until(() => it.controls.filter((control) => control.t === "pipe-open").length === 2)
      const second = it.controls.filter((control) => control.t === "pipe-open").at(-1) as { id: number }
      expect(second.id).not.toBe(opened.id)
      it.socket.send(JSON.stringify({ t: "pipe-close", id: second.id, code: 4403, reason: "not you" } satisfies RelayControl))
      expect(await again.closed).toEqual({ code: 4403, reason: "not you" })
      /* A page request still works beside the pipes: the ids never collide. */
      expect((await fetch(`${relay.url}/h/${HOME_A}/`)).status).toBe(200)
    })

    test("a pipe to an absent home closes as home-away; when the home leaves, its pipes close the same way", async () => {
      const relay = await relayOn()
      const absent = await pipe(relay, HOME_B)
      expect(await absent.closed).toEqual({ code: 4502, reason: "home-away" })
      const it = await home(relay, HOME_A, "a-secret-long-enough", () => ({ status: 200 }))
      const phone = await pipe(relay, HOME_A)
      await until(() => it.controls.some((control) => control.t === "pipe-open"))
      it.socket.close()
      expect((await phone.closed).code).toBe(4502)
    })

    test("a home's ping is answered with a pong — its own heartbeat, on either runtime", async () => {
      const relay = await relayOn()
      const it = await home(relay, HOME_A, "a-secret-long-enough", () => ({ status: 200 }))
      it.socket.send(JSON.stringify({ t: "ping", nonce: 7 } satisfies RelayControl))
      await until(() => it.controls.some((control) => control.t === "pong"))
      expect(it.controls.filter((control) => control.t === "pong")).toEqual([{ t: "pong", nonce: 7 }])
    })

    test("the first frame must be auth", async () => {
      const relay = await relayOn()
      const socket = new WebSocket(`${relay.wsUrl}/hosts`)
      await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
      const closed = new Promise<number>((resolve) =>
        socket.addEventListener("close", (event) => resolve(event.code)),
      )
      socket.send(JSON.stringify({ t: "res", id: 1, status: 200, headers: {} }))
      expect(await closed).toBe(4401)
    })
  })
}
