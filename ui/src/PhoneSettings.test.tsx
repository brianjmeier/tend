/**
 * Settings → Phone under a fake gateway port: the section is a redraw of
 * whatever status the daemon last answered, and each press speaks exactly
 * one procedure. The link line and the QR follow the home link's state —
 * nothing is configured here.
 */

import "./test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react"

import type { TendGatewayPort, TendGatewayStatus } from "./client"
import { heldFor, LinkLine, PHONE_STATUS_REFRESH_MS, PhoneSettings } from "./PhoneSettings"

afterEach(cleanup)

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
      current = { ...on, code: { ...on.code!, code: "AAAA-BBBB" } }
      return current
    },
    revoke: async (id) => {
      spoken.push(`revoke:${id}`)
      current = { ...current, devices: current.devices.filter((d) => d.id !== id) }
      return current
    },
  }
}

describe("Settings → Phone", () => {
  test("draws the status it was answered: the switch off, the link off, no code, no address", async () => {
    const gateway = fakeGateway(off)
    const view = render(<PhoneSettings gateway={gateway} />)
    const toggle = await view.findByRole("switch", { name: "Phone" })
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false))
    expect(toggle.getAttribute("aria-checked")).toBe("false")
    expect(view.container.querySelector("[data-link-state]")?.getAttribute("data-link-state")).toBe("off")
    expect(view.queryByText("192.168.0.217:7420")).toBeNull()
    expect(view.queryByRole("img", { name: "Pairing QR" })).toBeNull()
    expect(gateway.spoken).toEqual(["status"])
  })

  test("flipping the switch speaks configure and redraws with the link, the code, the QR and the door", async () => {
    const gateway = fakeGateway(off)
    const view = render(<PhoneSettings gateway={gateway} />)
    const toggle = await view.findByRole("switch", { name: "Phone" })
    await waitFor(() => expect((toggle as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(toggle)
    await waitFor(() =>
      expect(view.getByRole("switch", { name: "Phone" }).getAttribute("aria-checked")).toBe("true"),
    )
    expect(gateway.spoken).toEqual(["status", "configure:true"])
    expect(view.container.querySelector("[data-link-state]")?.getAttribute("data-link-state")).toBe("connected")
    expect(view.getByText("7KQ4-M2XD")).toBeDefined()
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

  test("while the link is still coming up the code stands without a QR", async () => {
    const gateway = fakeGateway(connecting)
    const view = render(<PhoneSettings gateway={gateway} />)
    await view.findByText("7KQ4-M2XD")
    expect(view.queryByRole("img", { name: "Pairing QR" })).toBeNull()
    expect(view.container.querySelector("[data-link-state]")?.getAttribute("data-link-state")).toBe("connecting")
  })

  test("New code speaks pair and shows the new code", async () => {
    const gateway = fakeGateway(on)
    const view = render(<PhoneSettings gateway={gateway} />)
    fireEvent.click(await view.findByRole("button", { name: "New code" }))
    await view.findByText("AAAA-BBBB")
    expect(gateway.spoken).toEqual(["status", "pair"])
  })

  test("a slow status poll cannot restore the code replaced by a mutation", async () => {
    let tick: (() => void) | undefined
    let answerPoll: ((status: TendGatewayStatus) => void) | undefined
    let reads = 0
    const fresh = { ...on, code: { ...on.code!, code: "FRESH-CODE" } }
    const spent = { ...on, code: { ...on.code!, code: "SPENT-CODE" } }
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
      const button = await view.findByRole("button", { name: "New code" })
      await waitFor(() => expect(tick).toBeDefined())
      act(() => tick?.())
      await waitFor(() => expect(answerPoll).toBeDefined())

      fireEvent.click(button)
      await view.findByText("FRESH-CODE")
      await act(async () => {
        answerPoll?.(spent)
        await Promise.resolve()
      })

      expect(view.getByText("FRESH-CODE")).toBeDefined()
      expect(view.queryByText("SPENT-CODE")).toBeNull()
      view.unmount()
    } finally {
      globalThis.setInterval = realSetInterval
      globalThis.clearInterval = realClearInterval
    }
  })

  test("Revoke speaks revoke for that device and the row leaves", async () => {
    const gateway = fakeGateway(on)
    const view = render(<PhoneSettings gateway={gateway} />)
    fireEvent.click(await view.findByRole("button", { name: "Revoke Android phone" }))
    /* h8: revoking a device confirms first. */
    fireEvent.click(await view.findByRole("button", { name: "Revoke" }))
    await waitFor(() =>
      expect(view.queryByText("Android phone · paired 28 Aug · away")).toBeNull(),
    )
    expect(gateway.spoken).toEqual(["status", "revoke:dev-1"])
  })

  test("a daemon that refuses the read leaves the switch inert and says why", async () => {
    const gateway: TendGatewayPort = {
      status: () => Promise.reject(new Error("There is no daemon behind this board.")),
      configure: () => Promise.reject(new Error("no")),
      pair: () => Promise.reject(new Error("no")),
      revoke: () => Promise.reject(new Error("no")),
    }
    const view = render(<PhoneSettings gateway={gateway} />)
    await view.findByRole("alert")
    expect(view.getByRole("alert").textContent).toBe(
      "There is no daemon behind this board.",
    )
    expect((view.getByRole("switch", { name: "Phone" }) as HTMLButtonElement).disabled).toBe(true)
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
