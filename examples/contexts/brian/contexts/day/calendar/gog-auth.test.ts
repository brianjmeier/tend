import { expect, test } from "bun:test"

import type { ManagedCommandRunner, ManagedCommandOptions } from "../lib/managed-command"
import { createGogCalendarAuthorization } from "./gog-auth"

const account = "brian@example.com"
const redirect = "http://localhost:1/?state=once-123&code=4%2Fsecret-code"
const authUrl = "https://accounts.google.com/o/oauth2/v2/auth?client_id=client-id&redirect_uri=http%3A%2F%2Flocalhost%3A1&response_type=code&state=once-123&code_challenge=challenge"

test("read-only remote calendar authorization pins account, client, home, service and both steps", async () => {
  const calls: { argv: readonly string[]; options?: ManagedCommandOptions }[] = []
  const runner: ManagedCommandRunner = { run: async (argv, options) => {
    calls.push({ argv, options })
    return { exitCode: 0, stdout: calls.length === 1 ? JSON.stringify({ auth_url: authUrl, state_reused: false }) : JSON.stringify({ stored: true, email: account, services: ["calendar"], client: "day" }), stderr: "" }
  } }
  const settings = { runner, account, client: "day", home: "/private/day-gog", executable: "fake-gog" }
  const first = createGogCalendarAuthorization(settings)
  expect(await first.begin()).toEqual({ url: authUrl })
  // The daemon may restart after step 1. gog's PKCE state remains in GOG_HOME.
  const afterRestart = createGogCalendarAuthorization(settings)
  expect(await afterRestart.complete(redirect)).toEqual({ connected: true })
  expect(calls.map(({ argv }) => argv)).toEqual([
    ["fake-gog", "--client", "day", "--readonly", "--no-input", "--json", "auth", "add", account, "--services", "calendar", "--remote", "--step", "1"],
    ["fake-gog", "--client", "day", "--readonly", "--no-input", "--json", "auth", "add", account, "--services", "calendar", "--remote", "--step", "2", "--auth-url", redirect],
  ])
  expect(calls.map(({ options }) => options?.env)).toEqual([{ GOG_HOME: "/private/day-gog" }, { GOG_HOME: "/private/day-gog" }])
  expect(calls.map(({ options }) => options?.source)).toEqual(["day-calendar-auth-begin", "day-calendar-auth-complete"])
})

test("authorization refuses malformed redirects before gog and sanitizes every gog failure", async () => {
  const calls: string[][] = []
  const runner: ManagedCommandRunner = { run: async (argv) => {
    calls.push([...argv])
    if (argv.includes("1")) return { exitCode: 1, stdout: authUrl, stderr: `failed ${authUrl}` }
    return { exitCode: 1, stdout: `token secret ${redirect}`, stderr: `bad ${redirect}` }
  } }
  const auth = createGogCalendarAuthorization({ runner, account })
  for (const value of ["4/secret-code", "https://attacker.test/?state=x&code=y", "http://localhost:1/?code=y", "http://localhost:1/?state=x&code=y&code=z", "http://localhost:1/?state=x&error=denied"]) {
    await expect(auth.complete(value)).rejects.toThrow("Paste the complete browser redirect URL from Google.")
  }
  expect(calls).toHaveLength(0)
  await expect(auth.begin()).rejects.toThrow("gog could not begin Google Calendar authorization.")
  await expect(auth.complete(redirect)).rejects.toThrow("gog could not complete Google Calendar authorization. Begin again if the redirect expired.")
  expect(calls).toHaveLength(2)
})

test("a replayed redirect is refused by gog without leaking it or claiming success", async () => {
  let completions = 0
  const auth = createGogCalendarAuthorization({ account, runner: { run: async () => {
    completions += 1
    return completions === 1
      ? { exitCode: 0, stdout: JSON.stringify({ stored: true, email: account, services: ["calendar"], client: "default" }), stderr: "" }
      : { exitCode: 1, stdout: "", stderr: `state not found: ${redirect}` }
  } } })
  expect(await auth.complete(redirect)).toEqual({ connected: true })
  await expect(auth.complete(redirect)).rejects.toThrow("gog could not complete Google Calendar authorization. Begin again if the redirect expired.")
})

test("authorization accepts only the exact gog JSON success fields and a Google consent URL", async () => {
  const outputs = [
    { auth_url: "https://attacker.test/authorize?state=once" },
    { auth_url: "https://accounts.google.com/o/oauth2/v2/auth?state=once" },
    { stored: true, email: "someone-else@example.com", services: ["calendar"], client: "default" },
    { stored: true, email: account, services: ["drive"], client: "default" },
  ]
  const auth = createGogCalendarAuthorization({ account, runner: { run: async () => ({ exitCode: 0, stdout: JSON.stringify(outputs.shift()), stderr: "" }) } })
  await expect(auth.begin()).rejects.toThrow("gog returned an invalid authorization URL.")
  await expect(auth.begin()).rejects.toThrow("gog returned an invalid authorization URL.")
  await expect(auth.complete(redirect)).rejects.toThrow("gog did not confirm the selected Google Calendar account.")
  await expect(auth.complete(redirect)).rejects.toThrow("gog did not confirm the selected Google Calendar account.")
})

test("an exception carrying a code or malformed JSON never reaches Day", async () => {
  const auth = createGogCalendarAuthorization({ account, runner: { run: async () => { throw new Error(`private: ${redirect}`) } } })
  await expect(auth.complete(redirect)).rejects.toThrow("gog could not complete Google Calendar authorization. Begin again if the redirect expired.")
  const malformed = createGogCalendarAuthorization({ account, runner: { run: async () => ({ exitCode: 0, stdout: `{broken ${redirect}`, stderr: "" }) } })
  await expect(malformed.complete(redirect)).rejects.toThrow("gog returned an invalid authorization response.")
})
