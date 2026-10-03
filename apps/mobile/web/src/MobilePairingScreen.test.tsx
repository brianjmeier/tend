import "../../../../packages/renderer/test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../../../packages/renderer/test-support/render"
import { MobilePairingScreen } from "./MobilePairingScreen"
import { nativePairingScanner } from "./native-pairing"
import { installPairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"

afterEach(() => { cleanup(); installPairingScanner(); Reflect.deleteProperty(globalThis, "__TAURI__"); window.sessionStorage.clear() })
const props = { pending: false, refusal: null, onPair: () => {} }

test("native code entry returns to launcher lookup instead of pairing against a saved machine route", async () => {
  const calls: unknown[] = []
  let localPairs = 0
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async (...args: unknown[]) => { calls.push(args) } } })
  const view = render(<MobilePairingScreen {...props} onPair={() => { localPairs++ }} />)
  fireEvent.input(view.getByRole("textbox", { name: "Pairing code" }), { target: { value: "ABCD-EFGH" } })
  await waitFor(() => expect(calls).toEqual([["plugin:pairing|open_code", { initialCode: "ABCD-EFGH" }]]))
  expect(localPairs).toBe(0)
});

test("a failed native code handoff releases the form and never sends the code to the old route", async () => {
  let localPairs = 0
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async () => { throw new Error("handoff failed") } } })
  const view = render(<MobilePairingScreen {...props} onPair={() => { localPairs++ }} />)
  fireEvent.input(view.getByRole("textbox", { name: "Pairing code" }), { target: { value: "ABCD-EFGH" } })
  await waitFor(() => expect(view.getByRole("alert").textContent).toContain("connection could not open"))
  expect((view.getByRole("textbox", { name: "Pairing code" }) as HTMLInputElement).disabled).toBe(false)
  expect(localPairs).toBe(0)
});

test("an unpaired native device can return to the bundled QR camera", async () => {
  const calls: string[] = []
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async (command: string) => { calls.push(command) } } })
  installPairingScanner(nativePairingScanner())
  const view = render(<MobilePairingScreen {...props} />)
  expect(view.queryByRole("button", { name: "Pair" })).toBeNull()
  expect(view.getByRole("textbox", { name: "Pairing code" })).toBeDefined()
  fireEvent.click(view.getByRole("button", { name: "Scan" }))
  await waitFor(() => expect(calls).toEqual(["plugin:pairing|open_scanner"]))
  expect(view.getByText("Settings › Connections on your Mac")).toBeDefined()
})

test("a browser keeps manual pairing without advertising an unavailable camera", () => {
  installPairingScanner(nativePairingScanner())
  const view = render(<MobilePairingScreen {...props} />)
  expect(view.queryByRole("button", { name: "Scan" })).toBeNull()
  expect(view.getByRole("textbox", { name: "Pairing code" })).toBeDefined()
})

test("a refused native handoff leaves code entry usable and reports the failure", async () => {
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async () => { throw new Error("unavailable") } } })
  installPairingScanner(nativePairingScanner())
  const view = render(<MobilePairingScreen {...props} />)
  fireEvent.click(view.getByRole("button", { name: "Scan" }))
  await waitFor(() => expect(view.getByRole("alert").textContent).toContain("camera could not open"))
  expect((view.getByRole("textbox", { name: "Pairing code" }) as HTMLInputElement).disabled).toBe(false)
})


test("code entry and Scan stay together; a complete code connects immediately", () => {
  installPairingScanner(async () => {})
  const paired: string[] = []
  const view = render(<MobilePairingScreen {...props} onPair={code => { paired.push(code) }} />)
  expect(view.getByRole("button", { name: "Scan" })).toBeDefined()
  const field = view.getByRole("textbox", { name: "Pairing code" })
  fireEvent.input(field, { target: { value: "7KQ4-M2" } })
  expect(paired).toEqual([])
  fireEvent.input(field, { target: { value: "7KQ4-M2XD" } })
  expect(paired).toEqual(["7KQ4-M2XD"])
  expect(view.queryByRole("button", { name: "Pair" })).toBeNull()
  expect(view.queryByRole("button", { name: "Back" })).toBeNull()
  expect(view.getByRole("button", { name: "Scan" })).toBeDefined()
})

test("the camera borrows the same draft and appearance, and reload restores the draft", async () => {
  const calls: unknown[] = []
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async (...args: unknown[]) => { calls.push(args) } } })
  installPairingScanner(nativePairingScanner())
  const previous = document.documentElement.dataset.appearance
  document.documentElement.dataset.appearance = "light"
  try {
    const view = render(<MobilePairingScreen {...props} />)
    fireEvent.input(view.getByRole("textbox", { name: "Pairing code" }), { target: { value: "7KQ4-M" } })
    fireEvent.click(view.getByRole("button", { name: "Scan" }))
    await waitFor(() => expect(calls).toEqual([["plugin:pairing|open_scanner", { initialCode: "7KQ4-M", appearance: "light" }]]))
    view.unmount()
    const returned = render(<MobilePairingScreen {...props} />)
    expect((returned.getByRole("textbox", { name: "Pairing code" }) as HTMLInputElement).value).toBe("7KQ4-M")
  } finally {
    if (previous === undefined) delete document.documentElement.dataset.appearance
    else document.documentElement.dataset.appearance = previous
  }
})
