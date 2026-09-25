import { afterEach, describe, expect, test } from "bun:test"

import { SKEW_RELOAD_KEY, shouldReloadForSkew } from "./use-phone-credential"

const memoryStore = () => {
  const held = new Map<string, string>()
  return {
    held,
    getItem: (key: string) => held.get(key) ?? null,
    setItem: (key: string, value: string) => {
      held.set(key, value)
    },
  }
}

describe("shouldReloadForSkew", () => {
  test("a skew seen for the first time reloads once and is remembered", () => {
    const store = memoryStore()
    expect(shouldReloadForSkew(store, "built from 0.1.57")).toBe(true)
    expect(store.held.get(SKEW_RELOAD_KEY)).toBe("built from 0.1.57")
  })

  test("the same skew after the reload falls through to the error", () => {
    const store = memoryStore()
    shouldReloadForSkew(store, "built from 0.1.57")
    expect(shouldReloadForSkew(store, "built from 0.1.57")).toBe(false)
  })

  test("a different skew reloads once more", () => {
    const store = memoryStore()
    shouldReloadForSkew(store, "built from 0.1.57")
    expect(shouldReloadForSkew(store, "built from 0.1.58")).toBe(true)
    expect(shouldReloadForSkew(store, "built from 0.1.58")).toBe(false)
  })

  test("a store that refuses never reloads", () => {
    const refusing = {
      getItem: () => {
        throw new Error("storage is off")
      },
      setItem: () => {
        throw new Error("storage is off")
      },
    }
    expect(shouldReloadForSkew(refusing, "built from 0.1.57")).toBe(false)
  })
})

import "../../test-support/test-dom"
import { act, cleanup, renderHook, waitFor } from "@testing-library/react"

/* No hook outlives its test. */
afterEach(cleanup)

import { createFakeTendClient } from "../../../protocol/src/client"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  type DeviceStore,
  type KeyVault,
  type StoredDevice,
} from "../shell/device-credential"
import type { FetchLike } from "../shell/pairing"
import { UNPAIRED_SENTENCE, usePhoneCredential } from "./use-phone-credential"

const store = (initial: StoredDevice | null = null): DeviceStore & { held: () => StoredDevice | null } => {
  let held = initial
  return { held: () => held, read: () => held, write: (device) => { held = device } }
}
const credentialOn = (held: DeviceStore) =>
  createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store: held })
const remembered: StoredDevice = { deviceId: "dev-1", credential: { kind: "secret", token: "t".repeat(48) } }

describe("the phone's credential at boot", () => {
  test("a relay page fragment alone cannot create a phone key or replace a remembered device", async () => {
    const held = store(remembered)
    let exchanges = 0
    const { result } = renderHook(() => usePhoneCredential({
      credential: credentialOn(held), fetch: async () => { exchanges += 1; return Response.json({}) },
      hash: "#pair=ABCD-EFGH", replaceHash: () => {}, userAgent: "iPhone",
      openClient: () => createFakeTendClient({ status: "connecting" }),
    }))
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))
    expect(held.held()?.deviceId).toBe("dev-1")
    expect(exchanges).toBe(0)
  })
  test("a native scanned invitation wins over a remembered device, and the fragment is stripped before the exchange", async () => {
    const order: string[] = []
    const fetch: FetchLike = async () => {
      order.push("exchange")
      return Response.json({ token: "u".repeat(48), deviceId: "dev-2" })
    }
    const held = store(remembered)
    const { result } = renderHook(() =>
      usePhoneCredential({
        credential: credentialOn(held),
        fetch,
        hash: "#pair=ABCD-EFGH",
        replaceHash: () => order.push("strip"),
        takePairingInvitation: async () => ({ code: "ABCD-EFGH", fingerprint: "a".repeat(32) }),
        userAgent: "Android",
        openClient: () => createFakeTendClient({ status: "connecting" }),
      }),
    )
    expect(result.current.state.phase).toBe("checking")
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))
    expect(order).toEqual(["strip", "exchange"])
    expect(held.held()?.deviceId).toBe("dev-2")
  })

  test("a remembered device opens the client at once; nothing remembered is the pairing screen", async () => {
    const clients: string[] = []
    const { result } = renderHook(() =>
      usePhoneCredential({
        credential: credentialOn(store(remembered)),
        fetch: async () => Response.json({}, { status: 500 }),
        hash: "",
        replaceHash: () => {},
        userAgent: "Android",
        openClient: (device) => {
          clients.push(device.deviceId)
          return createFakeTendClient({ status: "connecting" })
        },
      }),
    )
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))
    expect(clients).toEqual(["dev-1"])
    const empty = renderHook(() =>
      usePhoneCredential({
        credential: credentialOn(store()),
        fetch: async () => Response.json({}, { status: 500 }),
        hash: "",
        replaceHash: () => {},
        userAgent: "Android",
        openClient: () => createFakeTendClient({ status: "connecting" }),
      }),
    )
    await waitFor(() => expect(empty.result.current.state.phase).toBe("unpaired"))
  })

  test("a key vault that refuses the paired key returns to the pairing screen with its refusal", async () => {
    const privateKey = { type: "private" } as CryptoKey
    const publicKey = { type: "public" } as CryptoKey
    const subtle = {
      generateKey: async () => ({ privateKey, publicKey }),
      exportKey: async () => ({ kty: "EC", crv: "P-256", x: "X", y: "Y", ext: true }),
    } as unknown as SubtleCrypto
    const vault: KeyVault = {
      save: async () => {
        throw new Error("IndexedDB refused the key")
      },
      load: async () => null,
      forget: async () => {},
    }
    const credential = createDeviceCredentialPort({ subtle, vault, store: store() })
    const { result } = renderHook(() =>
      usePhoneCredential({
        credential,
        fetch: async () => Response.json({ deviceId: "dev-2" }),
        hash: "#pair=ABCD-EFGH",
        replaceHash: () => {},
        takePairingInvitation: async () => ({ code: "ABCD-EFGH", fingerprint: "a".repeat(32) }),
        userAgent: "Android",
        openClient: () => createFakeTendClient({ status: "connecting" }),
      }),
    )

    await waitFor(() => expect(result.current.state.phase).toBe("unpaired"))
    expect(result.current.state).toEqual({
      phase: "unpaired",
      refusal: "IndexedDB refused the key",
      pending: false,
    })
  })

  test("a connectivity outage keeps the remembered device; only device-unpaired forgets it", async () => {
    const held = store(remembered)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential: credentialOn(held),
        fetch: async () => Response.json({}, { status: 500 }),
        hash: "",
        replaceHash: () => {},
        userAgent: "Android",
        openClient: () => client,
      }),
    )
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))

    act(() => {
      client.publish({
        status: "unavailable",
        issue: {
          code: "daemon-unavailable",
          message: "Tend could not be reached. Reconnecting…",
        },
      })
      rerender()
    })
    expect(result.current.state.phase).toBe("paired")
    expect(held.held()).toEqual(remembered)

    act(() => {
      client.publish({
        status: "unavailable",
        issue: { code: "device-unpaired", message: "gone" },
      })
      rerender()
    })
    await waitFor(() => expect(result.current.state.phase).toBe("unpaired"))
    expect(held.held()).toBeNull()
  })

  test("a ready phone world with no contexts and no machines is still paired: an empty home is not a lost credential", async () => {
    const held = store(remembered)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential: credentialOn(held),
        fetch: async () => Response.json({}, { status: 500 }),
        hash: "",
        replaceHash: () => {},
        userAgent: "Android",
        openClient: () => client,
      }),
    )
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))

    /* The daemon authenticated this device and streamed a ready, empty world:
       only the daemon's own refusal (device-unpaired) may forget it. */
    act(() => {
      client.publish({
        status: "ready",
        settings: { appearance: "dark", contextsDirectory: "/contexts" },
        snapshot: { revision: 1, contexts: [], machinePins: [] },
      })
      rerender()
    })
    /* The pairing settles through promises alone: one turn of the loop. */
    await act(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve))
    })
    expect(result.current.state.phase).toBe("paired")
    expect(held.held()).toEqual(remembered)

    /* The last context leaving keeps the pairing too. */
    act(() => {
      client.publish({
        status: "ready",
        settings: { appearance: "dark", contextsDirectory: "/contexts" },
        snapshot: { revision: 2, contexts: [], machinePins: [] },
      })
      rerender()
    })
    expect(result.current.state.phase).toBe("paired")

    act(() => {
      client.publish({ status: "unavailable", issue: { code: "device-unpaired", message: "gone" } })
      rerender()
    })
    await waitFor(() => expect(result.current.state.phase).toBe("unpaired"))
    expect(held.held()).toBeNull()
  })

  test("an app too old for the daemon's proof keeps the device: the outdated screen, and no later refusal forgets it", async () => {
    const held = store(remembered)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential: credentialOn(held),
        fetch: async () => Response.json({}, { status: 500 }),
        hash: "",
        replaceHash: () => {},
        userAgent: "iPhone",
        openClient: () => client,
      }),
    )
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))
    act(() => {
      client.publish({
        status: "unavailable",
        issue: { code: "session-proof-outdated", message: "This phone's Tend app is out of date." },
      })
      rerender()
    })
    await waitFor(() => expect(result.current.state.phase).toBe("outdated"))
    expect(result.current.state).toEqual({ phase: "outdated", device: remembered })
    expect(held.held()).toEqual(remembered)
    act(() => {
      client.publish({ status: "unavailable", issue: { code: "device-unpaired", message: "gone" } })
      rerender()
    })
    expect(result.current.state.phase).toBe("outdated")
    expect(held.held()).toEqual(remembered)
  })

  test("a daemon that no longer knows the device forgets it; a build skew reloads once", async () => {
    const held = store(remembered)
    const reloads: string[] = []
    const skewStore = new Map<string, string>()
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential: credentialOn(held),
        fetch: async () => Response.json({}, { status: 500 }),
        hash: "",
        replaceHash: () => {},
        userAgent: "Android",
        openClient: () => client,
        reload: () => reloads.push("reload"),
        skewStore: {
          getItem: (key) => skewStore.get(key) ?? null,
          setItem: (key, value) => {
            skewStore.set(key, value)
          },
        },
      }),
    )
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))
    act(() => {
      client.publish({
        status: "unavailable",
        issue: {
          code: "daemon-build-skew",
          message: "the daemon was built from 0.1.60",
        },
      })
      rerender()
    })
    await waitFor(() => expect(reloads).toEqual(["reload"]))
    act(() => {
      client.publish({
        status: "unavailable",
        issue: {
          code: "daemon-build-skew",
          message: "the daemon was built from 0.1.60",
        },
      })
      rerender()
    })
    expect(reloads).toEqual(["reload"])
    act(() => {
      client.publish({ status: "unavailable", issue: { code: "device-unpaired", message: "gone" } })
      rerender()
    })
    await waitFor(() => expect(result.current.state.phase).toBe("unpaired"))
    expect(result.current.state.phase === "unpaired" && result.current.state.refusal).toBe(UNPAIRED_SENTENCE)
    expect(held.held()).toBeNull()
  })
})
