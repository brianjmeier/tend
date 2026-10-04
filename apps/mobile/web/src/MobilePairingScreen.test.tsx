import "../../../../packages/renderer/test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../../../packages/renderer/test-support/render"
import { MobilePairingScreen } from "./MobilePairingScreen"
import { nativePairingScanner } from "./native-pairing"
import { installPairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"

afterEach(() => { cleanup(); installPairingScanner(); Reflect.deleteProperty(globalThis, "__TAURI__"); window.sessionStorage.clear() })
const props = { pending: false, refusal: null, onPair: () => {} }

test("an unpaired native device offers only the QR camera and never sends a manual pair", async () => {
  const calls: unknown[] = []
  let localPairs = 0
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async (...args: unknown[]) => { calls.push(args) } } })
  installPairingScanner(nativePairingScanner())
  const previous = document.documentElement.dataset.appearance
  document.documentElement.dataset.appearance = "light"
  try {
    const view = render(<MobilePairingScreen {...props} onPair={() => { localPairs++ }} />)
    expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()
    expect(view.queryByRole("button", { name: "Pair" })).toBeNull()
    fireEvent.click(view.getByRole("button", { name: "Scan QR code" }))
    await waitFor(() => expect(calls).toEqual([["plugin:pairing|open_scanner", { initialCode: "", appearance: "light" }]]))
    expect(localPairs).toBe(0)
    expect(view.getByText("Settings › Connections on your Mac")).toBeDefined()
  } finally {
    if (previous === undefined) delete document.documentElement.dataset.appearance
    else document.documentElement.dataset.appearance = previous
  }
})

test("a failed native camera handoff leaves QR retry available without a code fallback", async () => {
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async () => { throw new Error("unavailable") } } })
  installPairingScanner(nativePairingScanner())
  const view = render(<MobilePairingScreen {...props} />)
  fireEvent.click(view.getByRole("button", { name: "Scan QR code" }))
  await waitFor(() => expect(view.getByRole("alert").textContent).toContain("camera could not open"))
  expect(view.queryByRole("textbox")).toBeNull()
  expect((view.getByRole("button", { name: "Scan QR code" }) as HTMLButtonElement).disabled).toBe(false)
  expect(view.getByRole("alert").textContent).not.toContain("type")
})

test("pending camera handoff cannot open twice", async () => {
  let resolve!: () => void
  let calls = 0
  installPairingScanner(async () => { calls++; await new Promise<void>(release => { resolve = release }) })
  const view = render(<MobilePairingScreen {...props} />)
  const scan = view.getByRole("button", { name: "Scan QR code" })
  fireEvent.click(scan)
  fireEvent.click(scan)
  expect(calls).toBe(1)
  expect((scan as HTMLButtonElement).disabled).toBe(true)
  resolve()
  await waitFor(() => expect((scan as HTMLButtonElement).disabled).toBe(false))
})

test("a direct browser retains its separate local pairing form without a native camera", () => {
  const paired: string[] = []
  const view = render(<MobilePairingScreen {...props} onPair={code => paired.push(code)} />)
  expect(view.queryByRole("button", { name: "Scan QR code" })).toBeNull()
  const field = view.getByRole("textbox", { name: "Pairing code" })
  fireEvent.input(field, { target: { value: "ABCD-EFGH" } })
  expect(paired).toEqual(["ABCD-EFGH"])
})
