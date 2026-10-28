import "../../../../packages/renderer/test-support/test-dom"
import { afterEach, expect, test } from "bun:test"
import { cleanup, fireEvent, render, waitFor } from "../../../../packages/renderer/test-support/render"
import { MobilePairingScreen } from "./MobilePairingScreen"
import { nativePairingScanner } from "./native-pairing"
import { installPairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"

afterEach(() => { cleanup(); installPairingScanner(); Reflect.deleteProperty(globalThis, "__TAURI__") })
const props = { pending: false, refusal: null }

test("the native screen opens the QR camera without code entry", async () => {
  const invoked = Promise.withResolvers<unknown[]>()
  Reflect.set(globalThis, "__TAURI__", { core: { invoke: async (...args: unknown[]) => { invoked.resolve(args) } } })
  installPairingScanner(nativePairingScanner())
  const view = render(<MobilePairingScreen {...props} />)
  expect(view.queryByRole("textbox")).toBeNull()
  fireEvent.click(view.getByRole("button", { name: "Scan" }))
  expect(await invoked.promise).toEqual(["plugin:pairing|open_scanner", { initialCode: "", appearance: "light" }])
})

test("a failed native camera handoff reports the error and allows another scan", async () => {
  let calls = 0
  installPairingScanner(async () => { calls++; throw new Error("camera failed") })
  const view = render(<MobilePairingScreen {...props} />)
  fireEvent.click(view.getByRole("button", { name: "Scan" }))
  await waitFor(() => expect(view.getByRole("alert").textContent).toContain("camera could not open"))
  expect((view.getByRole("button", { name: "Scan" }) as HTMLButtonElement).disabled).toBe(false)
  fireEvent.click(view.getByRole("button", { name: "Scan" }))
  await waitFor(() => expect(calls).toBe(2))
})

test("a browser has neither camera handoff nor typed-code fallback", () => {
  installPairingScanner(nativePairingScanner())
  const view = render(<MobilePairingScreen {...props} />)
  expect(view.queryByRole("button", { name: "Scan" })).toBeNull()
  expect(view.queryByRole("textbox")).toBeNull()
  expect(view.getByText("Scan the pairing QR shown by Tend on your computer.")).toBeDefined()
})

test("a pending exchange disables another camera handoff", () => {
  let calls = 0
  installPairingScanner(async () => { calls++ })
  const view = render(<MobilePairingScreen {...props} pending />)
  fireEvent.click(view.getByRole("button", { name: "Scan" }))
  expect(calls).toBe(0)
})
