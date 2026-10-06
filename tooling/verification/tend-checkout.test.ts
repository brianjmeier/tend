import { afterEach, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { isTendCheckout } from "./tend-checkout"

const roots: string[] = []
const temporary = () => {
  const root = mkdtempSync(join(tmpdir(), "tend-checkout-"))
  roots.push(root)
  return root
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

test("native harnesses recognize Tend source without historical documentation", () => {
  const root = temporary()
  writeFileSync(join(root, "package.json"), '{"name":"tend"}')
  mkdirSync(join(root, "apps/daemon/src/bootstrap"), { recursive: true })
  writeFileSync(join(root, "apps/daemon/src/bootstrap/sidecar-entry.ts"), "export {}\n")
  expect(isTendCheckout(root)).toBe(true)
})

test("native harnesses refuse unrelated, incomplete and documentation-only directories", () => {
  const root = temporary()
  expect(isTendCheckout(join(root, "missing"))).toBe(false)
  expect(isTendCheckout(root)).toBe(false)
  mkdirSync(join(root, "docs"))
  writeFileSync(join(root, "docs/history.md"), "Historical documentation\n")
  expect(isTendCheckout(root)).toBe(false)
  writeFileSync(join(root, "package.json"), '{"name":"other-app"}')
  expect(isTendCheckout(root)).toBe(false)
  rmSync(join(root, "package.json"))
  mkdirSync(join(root, "apps/daemon/src/bootstrap"), { recursive: true })
  writeFileSync(join(root, "apps/daemon/src/bootstrap/sidecar-entry.ts"), "export {}\n")
  expect(isTendCheckout(root)).toBe(false)
})
