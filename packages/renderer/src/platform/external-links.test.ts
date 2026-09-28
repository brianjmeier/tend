import { expect, test } from "bun:test"
import { installExternalLinkPort, openExternalHref } from "./external-links"

test("an external opener failure does not log the URL or an error carrying it", async () => {
  const href = "https://accounts.example.test/authorize?code=private-code"
  const failure = new Error(`Could not open ${href}`)
  const logged: unknown[][] = []
  const original = console.error
  console.error = (...args: unknown[]) => { logged.push(args) }
  try {
    installExternalLinkPort({ open: async (received) => {
      expect(received).toBe(href)
      throw failure
    } })
    expect(openExternalHref(href)).toBe(true)
    await Promise.resolve()
    await Promise.resolve()
    expect(logged).toHaveLength(1)
    expect(JSON.stringify(logged)).not.toContain(href)
    expect(JSON.stringify(logged)).not.toContain("private-code")
  } finally {
    installExternalLinkPort()
    console.error = original
  }
})

test("a synchronous opener refusal also keeps the URL private", () => {
  const href = "https://accounts.example.test/authorize?code=private-code"
  const logged: unknown[][] = []
  const original = console.error
  console.error = (...args: unknown[]) => { logged.push(args) }
  try {
    installExternalLinkPort({ open: () => { throw new Error(`Could not open ${href}`) } })
    expect(openExternalHref(href)).toBe(true)
    expect(logged).toHaveLength(1)
    expect(JSON.stringify(logged)).not.toContain(href)
  } finally {
    installExternalLinkPort()
    console.error = original
  }
})
