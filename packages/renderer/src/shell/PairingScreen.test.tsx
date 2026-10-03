/**
 * The phone's boot and its first screen: what a remembered credential, a
 * QR fragment, a typed code and a refusal each become. The hook is driven
 * through a small host so the state is read off the DOM, never off React.
 */

import "../../test-support/test-dom"

import { afterEach, describe, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../test-support/render"

import {
  type DeviceCredentialPort,
  type DeviceStore,
  type StoredDevice,
  createDeviceCredentialPort,
  createMemoryKeyVault,
} from "./device-credential"
import { PairingScreen } from "./PairingScreen"
import { type FetchLike } from "./pairing"
import { createFakeTendClient } from "../../../protocol/src/client"
import { usePhoneCredential } from "../client/use-phone-credential"

afterEach(cleanup)

const memoryStore = (
  initial: StoredDevice | null = null,
): DeviceStore & { readonly held: () => StoredDevice | null } => {
  let held = initial
  return {
    held: () => held,
    read: () => held,
    write: (device) => {
      held = device
    },
  }
}

/** The plain-http credential: no `subtle`, so a secret is what pairing keeps. */
const credentialOn = (store: DeviceStore): DeviceCredentialPort =>
  createDeviceCredentialPort({ subtle: undefined, vault: createMemoryKeyVault(), store, now: () => 0 })

const pairsWith = (
  answer: { readonly token: string; readonly deviceId: string },
): { fetch: FetchLike; bodies: unknown[] } => {
  const bodies: unknown[] = []
  return {
    bodies,
    fetch: async (_path, init) => {
      bodies.push(JSON.parse(init?.body as string))
      return Response.json(answer)
    },
  }
}

const refuses: FetchLike = async () =>
  Response.json({ error: { code: "pair-refused", message: "no" } }, { status: 403 })

function Host({
  store,
  fetch,
  hash = "",
  onReplaceHash = () => {},
}: {
  readonly store: DeviceStore
  readonly fetch: FetchLike
  readonly hash?: string
  readonly onReplaceHash?: () => void
}) {
  const pairing = usePhoneCredential({
    credential: credentialOn(store),
    fetch,
    hash,
    replaceHash: onReplaceHash,
    userAgent: "Mozilla/5.0 (Linux; Android 14)",
    openClient: () => createFakeTendClient({ status: "connecting" }),
  })
  switch (pairing.state.phase) {
    case "checking":
      return <p>checking</p>
    case "unpaired":
      return (
        <PairingScreen
          pending={pairing.state.pending}
          refusal={pairing.state.refusal}
          onPair={pairing.pair}
        />
      )
    case "paired":
      return <p>paired as {pairing.state.device.deviceId}</p>
  }
}

const answer = { token: "t".repeat(48), deviceId: "dev-1" }
const credential: StoredDevice = {
  deviceId: "dev-1",
  credential: { kind: "secret", token: "t".repeat(48) },
}

describe("boot", () => {
  test("a remembered credential goes straight to the app", async () => {
    const view = render(<Host store={memoryStore(credential)} fetch={refuses} />)
    await view.findByText("paired as dev-1")
  })

  test("nothing remembered is the pairing screen, with no sentence yet", async () => {
    const view = render(<Host store={memoryStore()} fetch={refuses} />)
    await view.findByRole("textbox", { name: "Pairing code" })
    expect(view.queryByRole("alert")).toBeNull()
    expect(view.queryByRole("button", { name: "Pair" })).toBeNull()
  })

  test("a #pair= fragment is exchanged once, stripped, and remembered", async () => {
    const store = memoryStore()
    const exchange = pairsWith(answer)
    let stripped = 0
    const view = render(
      <Host
        store={store}
        fetch={exchange.fetch}
        hash="#pair=7kq4m2xd"
        onReplaceHash={() => {
          stripped += 1
        }}
      />,
    )
    await view.findByText("paired as dev-1")
    expect(stripped).toBe(1)
    expect(exchange.bodies).toEqual([{ code: "7KQ4-M2XD", name: "Android device" }])
    expect(store.held()).toEqual(credential)
  })

  test("a refused fragment lands on the screen with the sentence", async () => {
    const view = render(
      <Host store={memoryStore()} fetch={refuses} hash="#pair=7KQ4-M2XD" />,
    )
    await view.findByRole("alert")
    expect(view.getByRole("alert").textContent).toBe("That code was refused.")
  })
})

describe("the screen", () => {
  test("formats a partial code without sending it, then submits the complete code", async () => {
    const exchange = pairsWith(answer)
    const view = render(<Host store={memoryStore()} fetch={exchange.fetch} />)
    const field = await view.findByRole("textbox", { name: "Pairing code" }) as HTMLInputElement
    fireEvent.input(field, { target: { value: "7kq4m2" } })
    expect(field.value).toBe("7KQ4-M2")
    expect(exchange.bodies).toEqual([])
    fireEvent.input(field, { target: { value: "7kq4m2xd" } })
    await view.findByText("paired as dev-1")
    expect(exchange.bodies).toEqual([{ code: "7KQ4-M2XD", name: "Android device" }])
  })

  test("a pasted code connects without another button press", async () => {
    const store = memoryStore()
    const exchange = pairsWith(answer)
    const view = render(<Host store={store} fetch={exchange.fetch} />)
    const field = await view.findByRole("textbox", { name: "Pairing code" })
    fireEvent.input(field, { target: { value: "7KQ4-M2XD" } })
    await view.findByText("paired as dev-1")
    expect(exchange.bodies).toEqual([{ code: "7KQ4-M2XD", name: "Android device" }])
    expect(store.held()).toEqual(credential)
  })

  test("a refusal is one sentence and the field stays", async () => {
    const view = render(<Host store={memoryStore()} fetch={refuses} />)
    const field = await view.findByRole("textbox", { name: "Pairing code" })
    fireEvent.input(field, { target: { value: "7KQ4-M2XD" } })
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toBe("That code was refused."),
    )
    expect((view.getByRole("textbox", { name: "Pairing code" }) as HTMLInputElement).disabled).toBe(false)
    fireEvent.submit(field.closest("form")!)
    await waitFor(() => expect(view.getByRole("alert").textContent).toBe("That code was refused."))
  })
})
