import { expect, test } from "bun:test"
import { admittedDevice } from "./mobile-peer"

test("a fresh authenticated board stream from the same paired device is required after installation", () => {
  expect(admittedDevice(["device-A"], null)).toBe("device-A")
  expect(admittedDevice(["device-A"], "device-A")).toBe("device-A")
  for (const next of [[], ["device-B"], ["device-A", "device-B"]]) expect(() => admittedDevice(next, "device-A")).toThrow()
})
