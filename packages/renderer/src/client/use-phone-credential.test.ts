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
import { act, cleanup, renderHook, waitFor } from "../../test-support/render"

afterEach(cleanup)

import { createFakeTendClient } from "../../../protocol/src/client"
import { sameVersion } from "../../../protocol/src/build-version"
import {
  createDeviceCredentialPort,
  createMemoryKeyVault,
  createSessionPort,
  type DeviceCredentialPort,
  type DeviceStore,
  type KeyVault,
  type StoredDevice,
} from "../shell/device-credential"
import { UNREACHABLE_SENTENCE, type FetchLike } from "../shell/pairing"
import { manualTimers } from "../shell/manual-timers.test-support"
import { createPageTendClient, OUTDATED_SENTENCE } from "./page-client"
import { UNPAIRED_SENTENCE, usePhoneCredential } from "./use-phone-credential"
import { boardSnapshot } from "../../../protocol/test-support/board-snapshots"

const store = (initial: StoredDevice | null = null): DeviceStore & { held: () => StoredDevice | null } => {
  let held = initial
  return { held: () => held, read: () => held, write: (device) => { held = device } }
}
const rememberedVault = createMemoryKeyVault()
const remembered: StoredDevice = await (await createDeviceCredentialPort({
  subtle: crypto.subtle,
  vault: rememberedVault,
  store: { read: () => null, write: () => {} },
  now: () => 0,
}).enrol()).remember("dev-1", { fingerprint: "a".repeat(32) })
const credentialOn = (held: DeviceStore) =>
  createDeviceCredentialPort({ subtle: crypto.subtle, vault: rememberedVault, store: held, now: () => 0 })
const forgetTrustOf = (credential: DeviceCredentialPort): (() => Promise<void>) =>
  async () => { await credential.forget() }

describe("the phone's credential at boot", () => {
  test("a relay page fragment alone cannot create a phone key or replace a remembered device", async () => {
    const held = store(remembered)
    let exchanges = 0
    const credential = credentialOn(held)
    const { result } = renderHook(() => usePhoneCredential({
      credential, forgetTrust: forgetTrustOf(credential),
      fetch: async () => { exchanges += 1; return Response.json({}) },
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
      return Response.json({ deviceId: "dev-2" })
    }
    const held = store(remembered)
    const credential = credentialOn(held)
    const { result } = renderHook(() =>
      usePhoneCredential({
        credential, forgetTrust: forgetTrustOf(credential),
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

  test("a failed QR exchange on a paired phone keeps the working pairing and says why; only a phone with no pairing goes back to the QR", async () => {
    let forgets = 0
    const held = store(remembered)
    const credential = credentialOn(held)
    const clients: string[] = []
    const { result } = renderHook(() => usePhoneCredential({
      credential, forgetTrust: async () => { forgets += 1 },
      fetch: async () => { throw new Error("offline") },
      hash: "#pair=ABCD-EFGH", replaceHash: () => {},
      takePairingInvitation: async () => ({ code: "ABCD-EFGH", fingerprint: "a".repeat(32) }),
      userAgent: "Android",
      openClient: (device) => { clients.push(device.deviceId); return createFakeTendClient({ status: "connecting" }) },
    }))
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))
    const state = result.current.state
    if (state.phase !== "paired") throw new Error("the phone left its pairing")
    expect(state.device.deviceId).toBe("dev-1")
    expect(state.refusal).toBe(UNREACHABLE_SENTENCE)
    expect(clients).toEqual(["dev-1"])
    expect(held.held()?.deviceId).toBe("dev-1")
    expect(forgets).toBe(0)

    const fresh = credentialOn(store())
    const unpaired = renderHook(() => usePhoneCredential({
      credential: fresh, forgetTrust: async () => {},
      fetch: async () => { throw new Error("offline") },
      hash: "#pair=ABCD-EFGH", replaceHash: () => {},
      takePairingInvitation: async () => ({ code: "ABCD-EFGH", fingerprint: "a".repeat(32) }),
      userAgent: "Android",
      openClient: () => createFakeTendClient({ status: "connecting" }),
    }))
    await waitFor(() => expect(unpaired.result.current.state.phase).toBe("unpaired"))
  })

  test("a remembered device opens the client at once; nothing remembered is the pairing screen", async () => {
    const clients: string[] = []
    const credential = credentialOn(store(remembered))
    const { result } = renderHook(() =>
      usePhoneCredential({
        credential, forgetTrust: forgetTrustOf(credential),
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
    const emptyCredential = credentialOn(store())
    const empty = renderHook(() =>
      usePhoneCredential({
        credential: emptyCredential, forgetTrust: forgetTrustOf(emptyCredential),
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
      sign: async () => new ArrayBuffer(64),
    } as unknown as SubtleCrypto
    const vault: KeyVault = {
      save: async () => {
        throw new Error("IndexedDB refused the key")
      },
      load: async () => null,
      forget: async () => {},
    }
    const credential = createDeviceCredentialPort({ subtle, vault, store: store(), now: () => 0 })
    const { result } = renderHook(() =>
      usePhoneCredential({
        credential, forgetTrust: forgetTrustOf(credential),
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

  test("a connectivity outage keeps the remembered device; only HOME's unpaired or refused verdict forgets it", async () => {
    const held = store(remembered)
    let forgets = 0
    const credential = credentialOn(held)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential,
        forgetTrust: async () => { forgets += 1; await credential.forget() },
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
    expect(forgets).toBe(0)

    act(() => {
      client.publish({
        status: "unavailable",
        issue: { code: "device-unpaired", message: "gone" },
      })
      rerender()
    })
    await waitFor(() => expect(result.current.state.phase).toBe("unpaired"))
    expect(held.held()).toBeNull()
    expect(forgets).toBe(1)
  })

  test("a failed scan beside a stale remembered device keeps the scan's own reason once the old device is found unpaired", async () => {
    const held = store(remembered)
    const credential = credentialOn(held)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() => usePhoneCredential({
      credential, forgetTrust: forgetTrustOf(credential),
      fetch: async () => { throw new Error("offline") },
      hash: "#pair=ABCD-EFGH", replaceHash: () => {},
      takePairingInvitation: async () => ({ code: "ABCD-EFGH", fingerprint: "a".repeat(32) }),
      userAgent: "iPhone",
      openClient: () => client,
    }))
    await waitFor(() => expect(result.current.state).toMatchObject({ phase: "paired", refusal: UNREACHABLE_SENTENCE }))
    act(() => {
      client.publish({ status: "unavailable", issue: { code: "device-unpaired", message: "gone" } })
      rerender()
    })
    await waitFor(() => expect(result.current.state).toMatchObject({ phase: "unpaired", refusal: UNREACHABLE_SENTENCE }))
    expect(held.held()).toBeNull()
  })

  test("a refused session forgets every saved store and shows the QR without minting a key", async () => {
    const clock = manualTimers({ startsAt: 0 })
    const vault = createMemoryKeyVault()
    let held: StoredDevice | null = null
    const credential = createDeviceCredentialPort({
      subtle: crypto.subtle, vault, store: { read: () => held, write: device => { held = device } }, now: clock.now,
    })
    const fingerprint = "a".repeat(32)
    const device = await (await credential.enrol()).remember("dev-refused", { fingerprint })
    let enrols = 0, forgets = 0
    const counting: DeviceCredentialPort = {
      ...credential,
      enrol: async () => { enrols += 1; return credential.enrol() },
    }
    const fetch: FetchLike = async path => path === "/v1/session/nonce"
      ? Response.json({ nonce: "n-1" }, { headers: { "tend-line-audience": `home.${fingerprint}` } })
      : Response.json({ error: { code: "session-refused" } }, { status: 403 })
    const client = createPageTendClient({
      buildRule: sameVersion, isolatedViews: null, fetch,
      timers: clock.timers, now: clock.now, leaseId: () => "lease",
      session: createSessionPort({ fetch, credential: counting, device }),
    })
    const { result } = renderHook(() => usePhoneCredential({
      credential: counting,
      forgetTrust: async () => { forgets += 1; await credential.forget() },
      fetch,
      hash: "",
      replaceHash: () => {},
      userAgent: "iPhone",
      openClient: () => client,
    }))
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))
    await act(async () => { await client.start() })
    await waitFor(() => expect(result.current.state.phase).toBe("unpaired"))
    expect(forgets).toBe(1)
    expect(enrols).toBe(0)
    expect(held).toBeNull()
    expect(await vault.load("dev-refused")).toBeNull()
    await client.stop()
  })

  test("a ready phone world with no stations and no machines is still paired: an empty home is not a lost credential", async () => {
    const held = store(remembered)
    const credential = credentialOn(held)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential,
        forgetTrust: forgetTrustOf(credential),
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
        status: "ready",
        settings: { appearance: "dark", stationsDirectory: "/stations" },
        snapshot: boardSnapshot({ revision: 1, stations: [], machinePins: [] }),
      })
      rerender()
    })
    await act(async () => {
      await new Promise<void>((resolve) => setImmediate(resolve))
    })
    expect(result.current.state.phase).toBe("paired")
    expect(held.held()).toEqual(remembered)

    act(() => {
      client.publish({
        status: "ready",
        settings: { appearance: "dark", stationsDirectory: "/stations" },
        snapshot: boardSnapshot({ revision: 2, stations: [], machinePins: [] }),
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
    const credential = credentialOn(held)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential,
        forgetTrust: forgetTrustOf(credential),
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
    expect(result.current.state).toEqual({ phase: "outdated", device: remembered, sentence: OUTDATED_SENTENCE })
    expect(held.held()).toEqual(remembered)
    act(() => {
      client.publish({ status: "unavailable", issue: { code: "device-unpaired", message: "gone" } })
      rerender()
    })
    expect(result.current.state.phase).toBe("outdated")
    expect(held.held()).toEqual(remembered)
  })

  test("a build skew the reload did not heal stands on the outdated screen with its sentence", async () => {
    const held = store(remembered)
    const reloads: string[] = []
    const skewStore = new Map<string, string>([[SKEW_RELOAD_KEY, "This app runs Tend 0.1.59; the Tend it reached runs 0.1.60. Update this app, then open it again."]])
    const credential = credentialOn(held)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential,
        forgetTrust: forgetTrustOf(credential),
        fetch: async () => Response.json({}, { status: 500 }),
        hash: "",
        replaceHash: () => {},
        userAgent: "Android",
        openClient: () => client,
        reload: () => reloads.push("reload"),
        skewStore: {
          getItem: (key) => skewStore.get(key) ?? null,
          setItem: (key, value) => { skewStore.set(key, value) },
        },
      }),
    )
    await waitFor(() => expect(result.current.state.phase).toBe("paired"))
    act(() => {
      client.publish({ status: "unavailable", issue: { code: "daemon-build-skew",
        message: "This app runs Tend 0.1.59; the Tend it reached runs 0.1.60. Update this app, then open it again." } })
      rerender()
    })
    await waitFor(() => expect(result.current.state.phase).toBe("outdated"))
    expect(result.current.state).toEqual({ phase: "outdated", device: remembered,
      sentence: "This app runs Tend 0.1.59; the Tend it reached runs 0.1.60. Update this app, then open it again." })
    expect(reloads).toEqual([])
    expect(held.held()).toEqual(remembered)
  })

  test("a daemon that no longer knows the device forgets it; a build skew reloads once", async () => {
    const held = store(remembered)
    const reloads: string[] = []
    const skewStore = new Map<string, string>()
    const credential = credentialOn(held)
    const client = createFakeTendClient({ status: "connecting" })
    const { result, rerender } = renderHook(() =>
      usePhoneCredential({
        credential,
        forgetTrust: forgetTrustOf(credential),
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
      client.publish({ status: "unavailable", issue: { code: "device-unpaired", message: "gone" } })
      rerender()
    })
    await waitFor(() => expect(result.current.state.phase).toBe("unpaired"))
    expect(result.current.state.phase === "unpaired" && result.current.state.refusal).toBe(UNPAIRED_SENTENCE)
    expect(held.held()).toBeNull()
  })
})
