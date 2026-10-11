import { expect, test } from "bun:test"
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { managedPhoneFilesCommand, endpointKeyCommand, routeFromEndpointKeyAnswer } from "./managed-phone-files"
import { mintSealKey } from "../phone/seal"
const sourceLauncher = new URL("../../../../tooling/build/linux-runtime-launcher.ts", import.meta.url).pathname

const run = async (root: string, action: "prepare" | "restore", gateway: string, relay: string, credential: string) => {
  const { argv, stdin } = managedPhoneFilesCommand({
    runtimePath: process.execPath,
    stateDirectory: root,
    ownerUid: String(process.getuid!()),
    action,
    gateway,
    relay,
    credential,
  })
  const child = Bun.spawn([process.execPath, sourceLauncher, ...argv.slice(1)], { stdin: new Blob([stdin]), stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
  ])
  return { exitCode, stdout, stderr }
}

test("later activation admits only an inert persistent state and restore removes exact publications", async () => {
  const root = await mkdtemp("/tmp/tend-managed-phone-files-")
  await chmod(root, 0o700)
  const gateway = JSON.stringify({ enabled: true, port: 7420, devices: [], grantRevision: 0 }) + "\n"
  const relay = "wss://relay.example/hosts\n"
  const credential = "private credential\n"
  try {
    expect((await run(root, "prepare", gateway, relay, credential)).exitCode).toBe(0)
    await writeFile(join(root, "gateway.json"), gateway, { mode: 0o600 })
    await writeFile(join(root, "relay.url"), relay, { mode: 0o600 })
    await writeFile(join(root, "machine-endpoint-v1.json"), credential, { mode: 0o600 })
    expect((await run(root, "restore", gateway, relay, credential)).exitCode).toBe(0)
    expect((await run(root, "prepare", gateway, relay, credential)).exitCode).toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("restart with an interrupted or foreign publication refuses without deleting it", async () => {
  const root = await mkdtemp("/tmp/tend-managed-phone-foreign-")
  await chmod(root, 0o700)
  const gateway = JSON.stringify({ enabled: true, port: 7420, devices: [], grantRevision: 0 }) + "\n"
  const relay = "wss://relay.example/hosts\n"
  const credential = "private credential\n"
  try {
    await writeFile(join(root, "gateway.json"), gateway, { mode: 0o600 })
    expect((await run(root, "prepare", gateway, relay, credential)).exitCode).not.toBe(0)
    await writeFile(join(root, "machine-endpoint-v1.json"), "foreign\n", { mode: 0o600 })
    expect((await run(root, "restore", gateway, relay, credential)).exitCode).not.toBe(0)
    expect(await readFile(join(root, "machine-endpoint-v1.json"), "utf8")).toBe("foreign\n")
    expect(await readFile(join(root, "gateway.json"), "utf8")).toBe(gateway)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("rollback accepts only the machine's valid added seal and refuses unsafe file ownership", async () => {
  const root = await mkdtemp("/tmp/tend-managed-phone-seal-")
  await chmod(root, 0o700)
  const projection = { enabled: true, port: 7420, devices: [], grantRevision: 0 }
  const gateway = JSON.stringify(projection) + "\n"
  const relay = "wss://relay.example/hosts\n"
  const credential = "private credential\n"
  try {
    const seal = await mintSealKey(crypto.subtle)
    await writeFile(join(root, "gateway.json"), JSON.stringify({ ...projection, seal }) + "\n", { mode: 0o600 })
    expect((await run(root, "restore", gateway, relay, credential)).exitCode).toBe(0)
    await writeFile(join(root, "gateway.json"), JSON.stringify({ ...projection, seal: { corrupt: true } }) + "\n", { mode: 0o600 })
    expect((await run(root, "restore", gateway, relay, credential)).exitCode).not.toBe(0)
    expect(await readFile(join(root, "gateway.json"), "utf8")).toContain("corrupt")
    await rm(join(root, "gateway.json"))
    await writeFile(join(root, "relay.url"), relay, { mode: 0o644 })
    expect((await run(root, "prepare", gateway, relay, credential)).exitCode).not.toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("the endpoint key command builds the exact launcher argv and refuses unsafe input", () => {
  const input = {
    runtimePath: "/runtime/tend",
    stateDirectory: "/home/me/state",
    ownerUid: "1000",
    machineId: "brian@dev.internal",
    installationId: "a".repeat(26),
    action: "mint" as const,
  }
  expect(endpointKeyCommand(input)).toEqual([
    "/runtime/tend", "--managed-phone-maintenance-v1", "endpoint-key",
    "/home/me/state", "1000", "brian@dev.internal", "a".repeat(26), "mint",
  ])
  const refused = [
    { ...input, stateDirectory: "relative/state" },
    { ...input, ownerUid: "01" },
    { ...input, ownerUid: "-1" },
    { ...input, machineId: "local" },
    { ...input, installationId: "short" },
  ]
  for (const candidate of refused) expect(() => endpointKeyCommand(candidate)).toThrow()
})

test("an endpoint key answer parses only the exact reported line", () => {
  const route = "a".repeat(26)
  expect(routeFromEndpointKeyAnswer(`endpoint-key-v1 ${route}\n`)).toBe(route)
  expect(routeFromEndpointKeyAnswer(`endpoint-key-v1 ${route}`)).toBeUndefined()
  expect(routeFromEndpointKeyAnswer(`endpoint-key-v1 ${route}\nextra`)).toBeUndefined()
  expect(routeFromEndpointKeyAnswer(`endpoint-key-v1 ${route} extra\n`)).toBeUndefined()
  expect(routeFromEndpointKeyAnswer(`endpoint-key-v1 ${route.slice(0, 25)}\n`)).toBeUndefined()
  expect(routeFromEndpointKeyAnswer(`endpoint-key-v1 ${route.toUpperCase()}\n`)).toBeUndefined()
  expect(routeFromEndpointKeyAnswer("endpoint-key-v1\n")).toBeUndefined()
})
