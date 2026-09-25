/**
 * Settings → Phone under a fake gateway port: the section is a redraw of
 * whatever status the daemon last answered, and each press speaks exactly
 * one procedure. The link line and the QR follow the home link's state —
 * nothing is configured here.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import type { TendGatewayPort, TendGatewayStatus } from "../../../protocol/src/client"
import { installPairingScanner } from "../platform/pairing-scanner"
import { heldFor, LinkLine, NEW_KEY_SENTENCE, PHONE_STATUS_REFRESH_MS, PhoneSettings, relayFactsSentence } from "./PhoneSettings"

afterEach(() => { cleanup(); installPairingScanner() })

const off: TendGatewayStatus = {
  enabled: false,
  listening: false,
  port: 7420,
  address: "192.168.0.217",
  url: "http://192.168.0.217:7420",
  addresses: [{ kind: "lan", address: "192.168.0.217" }],
  away: null,
  devices: [],
  code: null,
  fingerprint: null,
  lines: [],
  relayUrl: null,
}

const AWAY = "https://tend-relay.fly.dev/h/abcdefghijklmnopqrstuvwxyz"

const on: TendGatewayStatus = {
  ...off,
  enabled: true,
  listening: true,
  away: { state: "connected", since: "2026-08-30T09:00:00Z", url: AWAY, relay: "wss://tend-relay.fly.dev/hosts" },
  code: {
    code: "7KQ4-M2XD",
    url: `${AWAY}/#pair=7KQ4-M2XD`,
    expiresAt: "2026-08-29T10:10:00Z",
  },
  devices: [
    { id: "dev-1", name: "Android phone", pairedAt: "2026-08-28T12:00:00Z", lastSeenVia: "away", connected: true },
  ],
}

/** On, but the link has not come up: a code without a QR. */
const connecting: TendGatewayStatus = {
  ...on,
  away: { state: "connecting", url: null, relay: "wss://tend-relay.fly.dev/hosts" },
  code: { ...on.code!, url: null },
}

const fakeGateway = (
  initial: TendGatewayStatus,
): TendGatewayPort & { readonly spoken: string[] } => {
  const spoken: string[] = []
  let current = initial
  return {
    spoken,
    status: async () => {
      spoken.push("status")
      return current
    },
    configure: async (enabled) => {
      spoken.push(`configure:${enabled}`)
      current = enabled ? on : off
      return current
    },
    pair: async () => {
      spoken.push("pair")
      current = { ...on, code: { ...on.code!, code: "AAAA-BBBB", url: `${AWAY}/#pair=AAAA-BBBB` } }
      return current
    },
    revoke: async (id) => {
      spoken.push(`revoke:${id}`)
      current = { ...current, devices: current.devices.filter((d) => d.id !== id) }
      return current
    },
    relay: async (url) => {
      spoken.push(`relay:${url}`)
      current = {
        ...current,
        relayUrl: url,
        away: current.away === null ? null : { ...current.away, relay: url ?? "wss://tend-relay.fly.dev/hosts" },
      }
      return current
    },
    rekey: async () => {
      spoken.push("rekey")
      current = { ...current, devices: [], fingerprint: "newkeynewkeynewkeynewkeynewkey22", code: { ...on.code!, code: "NEWK-EYCD", url: `${AWAY}/#pair=NEWK-EYCD` } }
      return current
    },
  }
}

describe("Settings → Phone", () => {
  test("draws the status it was answered: the switch off, the link off, no code, no address", async () => {
    const gateway = fakeGateway(off)
    const view = render(<PhoneSettings gateway={gateway} />)
    const toggle = await view.findByRole("switch", { name: "Allow connections" })
    await waitFor(() => expect(toggle.getAttribute("aria-disabled")).toBeNull())
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    expect(view.container.querySelector("[data-link-state]")?.getAttribute("data-link-state")).toBe("off")
    expect(view.queryByText("192.168.0.217:7420")).toBeNull()
    expect(view.queryByRole("img", { name: "Pairing QR" })).toBeNull()
    expect(gateway.spoken).toEqual(["status"])
  })

  test("flipping the switch speaks configure and redraws with the link, the code, the QR and the door", async () => {
    const gateway = fakeGateway(off)
    const view = render(<PhoneSettings gateway={gateway} />)
    const toggle = await view.findByRole("switch", { name: "Allow connections" })
    await waitFor(() => expect(toggle.getAttribute("aria-disabled")).toBeNull())
    fireEvent.click(toggle)
    await waitFor(() =>
      expect(view.getByRole("switch", { name: "Allow connections" }).getAttribute("aria-checked")).toBe("true"),
    )
    expect(gateway.spoken).toEqual(["status", "configure:true"])
    expect(view.container.querySelector("[data-link-state]")?.getAttribute("data-link-state")).toBe("connected")
    expect(view.queryByText("7KQ4-M2XD")).toBeNull()
    expect(view.getByRole("img", { name: "Pairing QR" })).toBeDefined()
    expect(view.getByText("Android phone · paired 28 Aug · away")).toBeDefined()
    expect(view.container.querySelector("[data-device-connection=\"connected\"]")).not.toBeNull()
  })

  test("a paired phone whose heartbeat expired reads offline", async () => {
    const gateway = fakeGateway({
      ...on,
      devices: on.devices.map((device) => ({ ...device, connected: false })),
    })
    const view = render(<PhoneSettings gateway={gateway} />)

    await waitFor(() => expect(view.container.querySelector("[data-device-connection=\"offline\"]")).not.toBeNull())
  })

  test("while the link is still coming up there is no scannable QR or visible code", async () => {
    const gateway = fakeGateway(connecting)
    const view = render(<PhoneSettings gateway={gateway} />)
    await view.findByText("The away link must connect before a pairing QR can be scanned.")
    expect(view.queryByText("7KQ4-M2XD")).toBeNull()
    expect(view.queryByRole("img", { name: "Pairing QR" })).toBeNull()
    expect(view.container.querySelector("[data-link-state]")?.getAttribute("data-link-state")).toBe("connecting")
  })

  test("New QR speaks pair and redraws the QR without displaying its code", async () => {
    const gateway = fakeGateway(on)
    const view = render(<PhoneSettings gateway={gateway} />)
    const oldPath = view.container.querySelector('svg[aria-label="Pairing QR"] path')?.getAttribute("d")
    fireEvent.click(await view.findByRole("button", { name: "New QR" }))
    await waitFor(() => expect(view.container.querySelector('svg[aria-label="Pairing QR"] path')?.getAttribute("d")).not.toBe(oldPath))
    expect(view.queryByText("AAAA-BBBB")).toBeNull()
    expect(gateway.spoken).toEqual(["status", "pair"])
  })

  test("a slow status poll cannot restore the code replaced by a mutation", async () => {
    let tick: (() => void) | undefined
    let answerPoll: ((status: TendGatewayStatus) => void) | undefined
    let reads = 0
    const fresh = { ...on, code: { ...on.code!, code: "FRESH-CODE", url: `${AWAY}/#pair=FRESH-CODE` } }
    const spent = { ...on, code: { ...on.code!, code: "SPENT-CODE", url: `${AWAY}/#pair=SPENT-CODE` } }
    const gateway: TendGatewayPort = {
      status: () => {
        reads += 1
        if (reads === 1) return Promise.resolve(on)
        return new Promise((resolve) => {
          answerPoll = resolve
        })
      },
      configure: async () => on,
      pair: async () => fresh,
      revoke: async () => on,
      relay: async () => on,
      rekey: async () => on,
    }
    const realSetInterval = globalThis.setInterval
    const realClearInterval = globalThis.clearInterval
    const phoneTimer = { kind: "phone-status" } as unknown as ReturnType<typeof setInterval>
    globalThis.setInterval = ((callback: TimerHandler, ms?: number, ...args: unknown[]) => {
      if (ms === PHONE_STATUS_REFRESH_MS && typeof callback === "function") {
        tick = () => callback(...args)
        return phoneTimer
      }
      return realSetInterval(callback, ms, ...args)
    }) as typeof setInterval
    globalThis.clearInterval = ((handle: ReturnType<typeof setInterval>) => {
      if (handle !== phoneTimer) realClearInterval(handle)
    }) as typeof clearInterval
    try {
      const view = render(<PhoneSettings gateway={gateway} />)
      const button = await view.findByRole("button", { name: "New QR" })
      await waitFor(() => expect(tick).toBeDefined())
      act(() => tick?.())
      await waitFor(() => expect(answerPoll).toBeDefined())

      const oldPath = view.container.querySelector('svg[aria-label="Pairing QR"] path')?.getAttribute("d")
      fireEvent.click(button)
      await waitFor(() => expect(view.container.querySelector('svg[aria-label="Pairing QR"] path')?.getAttribute("d")).not.toBe(oldPath))
      const freshPath = view.container.querySelector('svg[aria-label="Pairing QR"] path')?.getAttribute("d")
      await act(async () => {
        answerPoll?.(spent)
        await Promise.resolve()
      })

      expect(view.container.querySelector('svg[aria-label="Pairing QR"] path')?.getAttribute("d")).toBe(freshPath)
      expect(view.queryByText("SPENT-CODE")).toBeNull()
      view.unmount()
    } finally {
      globalThis.setInterval = realSetInterval
      globalThis.clearInterval = realClearInterval
    }
  })

  test("the relay is one field: typed and left, it speaks relay; cleared, it speaks null", async () => {
    const gateway = fakeGateway(on)
    const view = render(<PhoneSettings gateway={gateway} />)
    const field = (await view.findByRole("textbox", { name: "Relay" })) as HTMLInputElement
    expect(field.value).toBe("wss://tend-relay.fly.dev/hosts")
    expect(view.getByText("app's own")).toBeDefined()
    fireEvent.input(field, { target: { value: "wss://mine.example/hosts" } })
    fireEvent.blur(field)
    await waitFor(() => expect(gateway.spoken).toEqual(["status", "relay:wss://mine.example/hosts"]))
    await waitFor(() => expect(view.getByText("yours")).toBeDefined())
    /* Leaving it as it is speaks nothing. */
    fireEvent.input(field, { target: { value: "wss://mine.example/hosts" } })
    fireEvent.keyDown(field, { key: "Enter" })
    expect(gateway.spoken).toHaveLength(2)
    fireEvent.input(field, { target: { value: "" } })
    fireEvent.blur(field)
    await waitFor(() => expect(gateway.spoken.at(-1)).toBe("relay:null"))
  })

  test("the connected relay's build and doors stand in the link line, never under the address", async () => {
    const told = fakeGateway({
      ...on,
      away: { ...on.away!, relayBuild: "0.0.1-alpha.31", relayDoors: ["hosts", "pipe", "machine"] },
    })
    const view = render(<PhoneSettings gateway={told} />)
    await view.findByRole("textbox", { name: "Relay" })
    const line = view.container.querySelector("[data-link-state]")!
    expect(line.textContent).toContain("connected")
    expect(line.textContent).toContain("relay build 0.0.1-alpha.31")
    expect(line.textContent).toContain("doors hosts, pipe, machine")
    /* The address field expresses configuration: its label, and no connected facts. */
    const address = view.container.querySelector("[data-relay-facts]")!
    expect(address.textContent).toBe("app's own")
    expect(address.textContent).not.toContain("relay build")
    view.unmount()

    /* An older relay that said neither: the state word stands alone. */
    const quiet = render(<PhoneSettings gateway={fakeGateway(on)} />)
    await quiet.findByRole("textbox", { name: "Relay" })
    const plain = quiet.container.querySelector("[data-link-state]")!
    expect(plain.textContent).toContain("connected")
    expect(plain.textContent).not.toContain("relay build")
    expect(plain.textContent).not.toContain("doors")
    expect(quiet.container.querySelector("[data-relay-facts]")?.textContent).toBe("app's own")
    quiet.unmount()

    /* Down: what it said last time is not what it is now. */
    expect(relayFactsSentence({ state: "failed", url: null, relay: "wss://x", relayBuild: "0.0.1-alpha.31" })).toBeNull()
    /* A list naming no door is not a list: the daemon is inside one as it reads it. */
    expect(relayFactsSentence({ state: "connected", url: "https://x/h/a", relay: "wss://x", relayDoors: [] })).toBeNull()
    expect(relayFactsSentence({ state: "connected", url: "https://x/h/a", relay: "wss://x", relayBuild: "0.0.1-alpha.31+1a2b3c4", relayDoors: [] })).toBe("relay build 0.0.1-alpha.31+1a2b3c4")
  })

  test("a link that is down or off keeps its last-connected facts out of the line", async () => {
    const down = render(
      <PhoneSettings
        gateway={fakeGateway({
          ...on,
          away: {
            state: "failed",
            url: null,
            relay: "wss://relay.test/hosts",
            detail: "closed",
            relayBuild: "0.0.1-alpha.31",
            relayDoors: ["hosts", "pipe"],
          },
        })}
      />,
    )
    await down.findByRole("textbox", { name: "Relay" })
    const line = down.container.querySelector("[data-link-state]")!
    expect(line.getAttribute("data-link-state")).toBe("failed")
    expect(line.textContent).toBe("away link unavailable")
    expect(down.container.textContent).not.toContain("relay build")
    down.unmount()

    /* Off: a connected relay's metadata is not metadata for "off". */
    const disabled = render(
      <LinkLine
        link={{ ...on.away!, relayBuild: "0.0.1-alpha.31", relayDoors: ["hosts", "pipe"] }}
        enabled={false}
      />,
    )
    expect(disabled.container.textContent).toBe("off")
    expect(disabled.container.textContent).not.toContain("relay build")
    disabled.unmount()
  })

  test("New key asks first; the answer speaks rekey and the phones leave", async () => {
    const gateway = fakeGateway({ ...on, fingerprint: "abcdefghijklmnopqrstuvwxyz234567" })
    const view = render(<PhoneSettings gateway={gateway} />)
    fireEvent.click(await view.findByRole("button", { name: "New key…" }))
    expect(view.getByText(NEW_KEY_SENTENCE)).toBeDefined()
    expect(gateway.spoken).toEqual(["status"])
    fireEvent.click(view.getByRole("button", { name: "Keep it" }))
    expect(view.queryByText(NEW_KEY_SENTENCE)).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "New key…" }))
    fireEvent.click(view.getByRole("button", { name: "New key" }))
    await view.findByRole("img", { name: "Pairing QR" })
    expect(view.queryByText("NEWK-EYCD")).toBeNull()
    expect(gateway.spoken).toEqual(["status", "rekey"])
    expect(view.queryByText("Android phone · paired 28 Aug · away")).toBeNull()
    expect(view.container.querySelector("[data-fingerprint]")?.textContent).toBe("key newkeyne…")
  })

  test("Revoke speaks revoke for that device and the row leaves", async () => {
    const gateway = fakeGateway(on)
    const view = render(<PhoneSettings gateway={gateway} />)
    fireEvent.click(await view.findByRole("button", { name: "Revoke Android phone" }))
    /* h8: revoking a device confirms first. */
    fireEvent.click(await view.findByRole("button", { name: "Revoke" }))
    await waitFor(() => expect(gateway.spoken).toEqual(["status", "revoke:dev-1"]))
    await waitFor(() =>
      expect(view.queryByText("Android phone · paired 28 Aug · away")).toBeNull(),
    )
  })

  test("revoke reports each pending machine until an exact grant confirmation arrives", async () => {
    const pending: TendGatewayStatus = { ...on, grantConvergence: { revision: 2, machines: [
      { machineId: "dev@linux", state: "pending" }, { machineId: "desk@linux", state: "confirmed" },
    ] } }
    let current = on
    const gateway: TendGatewayPort = {
      ...fakeGateway(on),
      status: async () => current,
      revoke: async () => { current = { ...pending, devices: [] }; return current },
    }
    const view = render(<PhoneSettings gateway={gateway} />)
    fireEvent.click(await view.findByRole("button", { name: "Revoke Android phone" }))
    expect(view.getByText(/An offline machine may retain its old grant/)).toBeDefined()
    fireEvent.click(view.getByRole("button", { name: "Revoke" }))
    await waitFor(() => expect(view.container.querySelector("[data-grant-convergence=pending]")).not.toBeNull())
    expect(view.getByText("dev@linux · pending")).toBeDefined()
    expect(view.getByText("desk@linux · confirmed")).toBeDefined()
    current = { ...current, grantConvergence: { revision: 2, machines: [
      { machineId: "dev@linux", state: "confirmed" }, { machineId: "desk@linux", state: "confirmed" },
    ] } }
    // A fresh server status (including after restart) clears the visible pending result.
    view.unmount()
    const reopened = render(<PhoneSettings gateway={gateway} />)
    await reopened.findByText("Phone grants are confirmed on all enrolled machines.")
  })

  test("pending offline revoke keeps polling even when phone access is off", async () => {
    let tick: (() => void) | undefined
    const realSetInterval = globalThis.setInterval
    const realClearInterval = globalThis.clearInterval
    const phoneTimer = { kind: "phone-grant-status" } as unknown as ReturnType<typeof setInterval>
    globalThis.setInterval = ((callback: TimerHandler, ms?: number, ...args: unknown[]) => {
      if (ms === PHONE_STATUS_REFRESH_MS && typeof callback === "function") {
        tick = () => callback(...args)
        return phoneTimer
      }
      return realSetInterval(callback, ms, ...args)
    }) as typeof setInterval
    globalThis.clearInterval = ((handle: ReturnType<typeof setInterval>) => {
      if (handle !== phoneTimer) realClearInterval(handle)
    }) as typeof clearInterval
    const pending = { revision: 2, machines: [{ machineId: "dev@linux", state: "pending" as const }] }
    let current: TendGatewayStatus = { ...off, grantConvergence: pending }
    const gateway: TendGatewayPort = { ...fakeGateway(off), status: async () => current }
    try {
      const view = render(<PhoneSettings gateway={gateway} />)
      await view.findByText(/Phone grants are pending on some machines/)
      await waitFor(() => expect(tick).toBeDefined())
      current = { ...current, grantConvergence: { revision: 2, machines: [{ machineId: "dev@linux", state: "confirmed" }] } }
      await act(async () => { tick?.(); await Promise.resolve() })
      await view.findByText("Phone grants are confirmed on all enrolled machines.")
    } finally {
      globalThis.setInterval = realSetInterval
      globalThis.clearInterval = realClearInterval
    }
  })

  test("a daemon that refuses the read leaves the switch inert and says why", async () => {
    const gateway: TendGatewayPort = {
      status: () => Promise.reject(new Error("There is no daemon behind this board.")),
      configure: () => Promise.reject(new Error("no")),
      pair: () => Promise.reject(new Error("no")),
      revoke: () => Promise.reject(new Error("no")),
      relay: () => Promise.reject(new Error("no")),
      rekey: () => Promise.reject(new Error("no")),
    }
    const view = render(<PhoneSettings gateway={gateway} />)
    await view.findByRole("alert")
    expect(view.getByRole("alert").textContent).toBe(
      "There is no daemon behind this board.",
    )
    expect(view.getByRole("switch", { name: "Allow connections" }).getAttribute("aria-disabled")).toBe("true")
  })

  test("the link line: one dot, one fact, the time it has held", () => {
    const now = Date.parse("2026-08-30T12:30:00Z")
    expect(heldFor("2026-08-30T12:29:30Z", now)).toBe("just now")
    expect(heldFor("2026-08-30T12:00:00Z", now)).toBe("30m")
    expect(heldFor("2026-08-30T09:00:00Z", now)).toBe("3h")
    expect(heldFor("2026-08-27T09:00:00Z", now)).toBe("3d")
    const connected = render(<LinkLine link={on.away} enabled now={now} />)
    expect(connected.container.textContent).toBe("connected · 3h")
    cleanup()
    const failed = render(
      <LinkLine link={{ state: "failed", url: null, relay: "wss://x", detail: "closed" }} enabled now={now} />,
    )
    expect(failed.container.textContent).toBe("away link unavailable")
    cleanup()
    const disabled = render(<LinkLine link={on.away} enabled={false} now={now} />)
    expect(disabled.container.textContent).toBe("off")
  })
})


test("a paired native device can scan another connection without revoking its pairing", async () => {
  const scanned: boolean[] = []
  installPairingScanner(async () => { scanned.push(true) })
  const gateway = fakeGateway(on)
  const view = render(<PhoneSettings gateway={gateway} />)
  fireEvent.click(await view.findByRole("button", { name: "Scan pairing code" }))
  await waitFor(() => expect(scanned).toEqual([true]))
  expect(gateway.spoken.every(verb => verb === "status")).toBe(true)
})

describe("Settings → Phone, the Connections block (TDA-19)", () => {
  /** The sentence the section is described by: the one under the switch. */
  const sentence = (view: ReturnType<typeof render>): string => {
    const section = view.container.querySelector("section[aria-label=\"Connections\"]")!
    return document.getElementById(section.getAttribute("aria-describedby")!)?.textContent ?? ""
  }
  const linkState = (view: ReturnType<typeof render>): string | null =>
    view.container.querySelector("[data-link-state]")?.getAttribute("data-link-state") ?? null
  const cardState = (view: ReturnType<typeof render>): string | null =>
    view.container.querySelector("[data-pairing-card]")?.getAttribute("data-pairing-card") ?? null

  test("before the daemon answers the switch waits, and says so rather than off", async () => {
    let answer: ((status: TendGatewayStatus) => void) | undefined
    const gateway: TendGatewayPort = {
      status: () =>
        new Promise((resolve) => {
          answer = resolve
        }),
      configure: async () => on,
      pair: async () => on,
      revoke: async () => on,
      relay: async () => on,
      rekey: async () => on,
    }
    const view = render(<PhoneSettings gateway={gateway} />)
    const toggle = view.getByRole("switch", { name: "Allow connections" })
    expect(toggle.getAttribute("aria-disabled")).toBe("true")
    expect(toggle.getAttribute("aria-busy")).toBe("true")
    expect(linkState(view)).toBeNull()
    expect(view.getByText("reading…")).toBeDefined()
    expect(sentence(view)).toBe("Reading whether connections are allowed…")
    expect(cardState(view)).toBeNull()

    await waitFor(() => expect(answer).toBeDefined())
    await act(async () => {
      answer?.(off)
      await Promise.resolve()
    })
    await waitFor(() =>
      expect(view.getByRole("switch", { name: "Allow connections" }).getAttribute("aria-disabled")).toBeNull(),
    )
    expect(view.getByRole("switch", { name: "Allow connections" }).getAttribute("aria-busy")).toBe("false")
    expect(linkState(view)).toBe("off")
    expect(view.queryByText("reading…")).toBeNull()
    expect(sentence(view)).toBe("Turn on to let paired phones reach this computer and to make a pairing QR.")
  })

  test("a refused read says unknown, never off", async () => {
    const gateway: TendGatewayPort = {
      status: () => Promise.reject(new Error("There is no daemon behind this board.")),
      configure: () => Promise.reject(new Error("no")),
      pair: () => Promise.reject(new Error("no")),
      revoke: () => Promise.reject(new Error("no")),
      relay: () => Promise.reject(new Error("no")),
      rekey: () => Promise.reject(new Error("no")),
    }
    const view = render(<PhoneSettings gateway={gateway} />)
    await view.findByRole("alert")
    const toggle = view.getByRole("switch", { name: "Allow connections" })
    expect(toggle.getAttribute("aria-disabled")).toBe("true")
    expect(toggle.getAttribute("aria-busy")).toBe("false")
    expect(linkState(view)).toBeNull()
    expect(view.getByText("unknown")).toBeDefined()
    expect(sentence(view)).toBe("Connection status is unavailable.")
    expect(cardState(view)).toBeNull()
  })

  test("the sentence says the listener and the away link apart, from the fields alone", async () => {
    const both = render(<PhoneSettings gateway={fakeGateway(on)} />)
    await waitFor(() =>
      expect(sentence(both)).toBe("Connections are allowed; the local listener is running and the away link is connected."),
    )
    expect(linkState(both)).toBe("connected")
    cleanup()

    const relayOnly = render(<PhoneSettings gateway={fakeGateway({ ...on, listening: false })} />)
    await waitFor(() =>
      expect(sentence(relayOnly)).toBe(
        "Connections are allowed; the local listener is not running and the away link is connected.",
      ),
    )
    cleanup()

    const noLink = render(
      <PhoneSettings gateway={fakeGateway({ ...on, away: null, code: { ...on.code!, url: null } })} />,
    )
    await waitFor(() =>
      expect(sentence(noLink)).toBe("Connections are allowed; the local listener is running and there is no away link."),
    )
    expect(noLink.getByText("no away link")).toBeDefined()
    expect(noLink.getByRole("switch", { name: "Allow connections" }).getAttribute("aria-checked")).toBe("true")
    cleanup()

    const coming = render(<PhoneSettings gateway={fakeGateway(connecting)} />)
    await waitFor(() =>
      expect(sentence(coming)).toBe(
        "Connections are allowed; the local listener is running and the away link is still connecting.",
      ),
    )
    expect(linkState(coming)).toBe("connecting")
    cleanup()

    const neither = render(
      <PhoneSettings
        gateway={fakeGateway({
          ...connecting,
          listening: false,
          away: { state: "failed", url: null, relay: "wss://tend-relay.fly.dev/hosts", detail: "closed" },
        })}
      />,
    )
    await waitFor(() =>
      expect(sentence(neither)).toBe(
        "Connections are allowed; the local listener is not running and the away link is unavailable.",
      ),
    )
    expect(linkState(neither)).toBe("failed")
  })

  test("a listener on the loopback address alone reads as running, never as reachable on the local network", async () => {
    /* The daemon binds its preferred address or 127.0.0.1 and reports
       `listening` either way; the sentence must not read a listener as a
       reachable Mac. */
    const loopback = render(
      <PhoneSettings
        gateway={fakeGateway({ ...on, address: "127.0.0.1", url: "http://127.0.0.1:7420", addresses: [] })}
      />,
    )
    await waitFor(() =>
      expect(sentence(loopback)).toBe(
        "Connections are allowed; the local listener is running and the away link is connected.",
      ),
    )
    expect(sentence(loopback)).not.toContain("reach")
    expect(sentence(loopback)).not.toContain("local network")
    expect(linkState(loopback)).toBe("connected")
  })

  test("the card stands only while on and shows a scannable QR without the code", async () => {
    const gateway = fakeGateway(off)
    const view = render(<PhoneSettings gateway={gateway} />)
    const toggle = await view.findByRole("switch", { name: "Allow connections" })
    await waitFor(() => expect(toggle.getAttribute("aria-disabled")).toBeNull())
    expect(cardState(view)).toBeNull()
    expect(view.queryByText("Pairing QR")).toBeNull()

    fireEvent.click(toggle)
    await waitFor(() => expect(cardState(view)).toBe("qr"))
    expect(view.getByText("Pairing QR")).toBeDefined()
    expect(view.getByRole("img", { name: "Pairing QR" })).toBeDefined()
    expect(view.queryByText("7KQ4-M2XD")).toBeNull()
    expect(view.getByText("Scan this QR with the Tend app on your phone.")).toBeDefined()

    await waitFor(() => expect(toggle.getAttribute("aria-disabled")).toBeNull())
    fireEvent.click(toggle)
    await waitFor(() => expect(cardState(view)).toBeNull())
    expect(gateway.spoken).toEqual(["status", "configure:true", "configure:false"])
    expect(sentence(view)).toBe("Turn on to let paired phones reach this computer and to make a pairing QR.")
  })

  test("on without a QR: the card says there is none, offers New QR, and never calls it expired", async () => {
    const gateway = fakeGateway({ ...on, code: null })
    const view = render(<PhoneSettings gateway={gateway} />)
    const newCode = await view.findByRole("button", { name: "New QR" })
    expect(cardState(view)).toBe("absent")
    expect(view.getByText("There is no pairing QR right now.")).toBeDefined()
    expect(view.container.querySelector("[data-pairing-code]")).toBeNull()
    expect(view.queryByRole("img", { name: "Pairing QR" })).toBeNull()
    expect(view.container.textContent?.toLowerCase()).not.toContain("expired")
    expect(linkState(view)).toBe("connected")

    fireEvent.click(newCode)
    await view.findByRole("img", { name: "Pairing QR" })
    expect(view.queryByText("AAAA-BBBB")).toBeNull()
    expect(cardState(view)).toBe("qr")
    expect(view.getByRole("img", { name: "Pairing QR" })).toBeDefined()
    expect(gateway.spoken).toEqual(["status", "pair"])
  })

  test("a code without a reachable QR is hidden until the away link connects", async () => {
    const gateway = fakeGateway(connecting)
    const view = render(<PhoneSettings gateway={gateway} />)
    await view.findByText("The away link must connect before a pairing QR can be scanned.")
    expect(cardState(view)).toBe("absent")
    expect(view.queryByText("7KQ4-M2XD")).toBeNull()
    expect(view.queryByRole("img", { name: "Pairing QR" })).toBeNull()
    expect(view.queryByRole("button", { name: "New QR" })).toBeNull()
    expect(gateway.spoken).toEqual(["status"])
  })

  test("while New QR is pending the presses hold but the switch stays free; a refusal leaves the old QR", async () => {
    let refuse: ((reason: Error) => void) | undefined
    const gateway: TendGatewayPort = {
      status: async () => on,
      configure: async () => on,
      pair: () =>
        new Promise((_, reject) => {
          refuse = reject
        }),
      revoke: async () => on,
      relay: async () => on,
      rekey: async () => on,
    }
    const view = render(<PhoneSettings gateway={gateway} />)
    const newCode = (await view.findByRole("button", { name: "New QR" })) as HTMLButtonElement
    fireEvent.click(newCode)
    await waitFor(() => expect(newCode.disabled).toBe(true))
    /* Busy "other" holds only the presses; the switch wears its loader for
       its own flip alone, so it stays free here. */
    expect(view.getByRole("switch", { name: "Allow connections" }).getAttribute("aria-disabled")).toBeNull()
    expect(view.queryByRole("alert")).toBeNull()

    await act(async () => {
      refuse?.(new Error("The daemon refused a new code."))
      await Promise.resolve()
    })
    await view.findByRole("alert")
    expect(view.getByRole("alert").textContent).toBe("The daemon refused a new code.")
    await waitFor(() => expect(newCode.disabled).toBe(false))
    expect(view.getByRole("switch", { name: "Allow connections" }).getAttribute("aria-disabled")).toBeNull()
    expect(view.getByRole("img", { name: "Pairing QR" })).toBeDefined()
    expect(view.queryByText("7KQ4-M2XD")).toBeNull()
    expect(cardState(view)).toBe("qr")
  })
})
