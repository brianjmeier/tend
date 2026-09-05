import "../../../../packages/renderer/test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react"
import { MobilePairingScreen } from "./MobilePairingScreen"
import { nativePairingScanner } from "./native-pairing-scanner"
import { installPairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"

afterEach(() => { cleanup(); installPairingScanner(); Reflect.deleteProperty(globalThis, "__TAURI__") })
const props = { pending: false, refusal: null, onPair: () => {} }

test("an unpaired native device can return to the bundled QR camera", async () => {
  const calls: string[] = []
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async (command: string) => { calls.push(command) } } })
  installPairingScanner(nativePairingScanner())
  const view = render(<MobilePairingScreen {...props} />)
  expect(view.getByRole("button", { name: "Pair" })).toBeDefined()
  expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()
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
  fireEvent.click(view.getByRole("button", { name: "Pair" }))
  expect((view.getByRole("textbox", { name: "Pairing code" }) as HTMLInputElement).disabled).toBe(false)
})


test("Scan and Pair are peer choices; typed pairing can return to the scan choice", () => {
  installPairingScanner(async () => {})
  const paired: string[] = []
  const view = render(<MobilePairingScreen {...props} onPair={code => { paired.push(code) }} />)
  expect(view.getByRole("button", { name: "Scan" })).toBeDefined()
  fireEvent.click(view.getByRole("button", { name: "Pair" }))
  fireEvent.input(view.getByRole("textbox", { name: "Pairing code" }), { target: { value: "7KQ4-M2XD" } })
  fireEvent.click(view.getByRole("button", { name: "Pair" }))
  expect(paired).toEqual(["7KQ4-M2XD"])
  fireEvent.click(view.getByRole("button", { name: "Back" }))
  expect(view.getByRole("button", { name: "Scan" })).toBeDefined()
  expect(view.queryByRole("textbox", { name: "Pairing code" })).toBeNull()
})
