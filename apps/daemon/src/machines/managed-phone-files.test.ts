import { expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { managedPhoneFilesCommand, endpointKeyCommand, routeFromEndpointKeyAnswer, retirePreCutoverPhoneFilesCommand,
  recoveryEndpointKeyCommand, recoveryEndpointKeyAgrees } from "./managed-phone-files"
import { encodeMachineEndpointKey, routeOfMachineEndpointKey } from "./machine-endpoint-key"
import { mintRelayKey } from "../../../../packages/protocol/src/route-relay-wire"
import { mintSealKey } from "../phone/seal"
const sourceLauncher = new URL("../../../../tooling/build/linux-runtime-launcher.ts", import.meta.url).pathname

const run = async (root: string, action: "prepare" | "restore", gateway: string, relay: string, route: string) => {
  const { argv, stdin } = managedPhoneFilesCommand({
    runtimePath: process.execPath,
    stateDirectory: root,
    ownerUid: String(process.getuid!()),
    action,
    gateway,
    relay,
    route,
  })
  const child = Bun.spawn([process.execPath, sourceLauncher, ...argv.slice(1)], { stdin: new Blob([stdin]), stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
  ])
  return { exitCode, stdout, stderr }
}

test("later activation admits only an inert persistent state and restore removes exact publications", async () => {
  const home = await mkdtemp("/tmp/tend-managed-phone-files-")
  const state = join(home, "state")
  await mkdir(state, { recursive: true, mode: 0o700 })
  await chmod(home, 0o700)
  const machineId = "brian@dev.internal"
  const installationId = "a".repeat(26)
  const relayKey = await mintRelayKey(crypto.subtle)
  const key = { version: 2 as const, machineId, installationId, relayKey }
  const route = await routeOfMachineEndpointKey(crypto.subtle, key)
  const gateway = JSON.stringify({ enabled: true, port: 7420, devices: [], grantRevision: 0 }) + "\n"
  const relay = "wss://relay.example/hosts\n"
  const marker = `${JSON.stringify({ machineId, installationId })}\n`
  try {
    expect((await run(state, "prepare", gateway, relay, "")).exitCode).toBe(0)
    await writeFile(join(state, "gateway.json"), gateway, { mode: 0o600 })
    await writeFile(join(state, "relay.url"), relay, { mode: 0o600 })
    await writeFile(join(state, "machine-endpoint-v2.json"), encodeMachineEndpointKey(key), { mode: 0o600 })
    await writeFile(join(home, "managed-phone-activation-v1.intent"), marker, { mode: 0o600 })
    expect((await run(state, "restore", gateway, relay, route)).exitCode).toBe(0)
    expect((await run(state, "prepare", gateway, relay, "")).exitCode).toBe(0)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("restart with an interrupted or foreign publication refuses without deleting it", async () => {
  const root = await mkdtemp("/tmp/tend-managed-phone-foreign-")
  await chmod(root, 0o700)
  const gateway = JSON.stringify({ enabled: true, port: 7420, devices: [], grantRevision: 0 }) + "\n"
  const relay = "wss://relay.example/hosts\n"
  const key = "foreign key\n"
  try {
    await writeFile(join(root, "gateway.json"), gateway, { mode: 0o600 })
    expect((await run(root, "prepare", gateway, relay, "")).exitCode).not.toBe(0)
    await writeFile(join(root, "machine-endpoint-v2.json"), key, { mode: 0o600 })
    expect((await run(root, "restore", gateway, relay, "")).exitCode).not.toBe(0)
    expect(await readFile(join(root, "machine-endpoint-v2.json"), "utf8")).toBe(key)
    expect(await readFile(join(root, "gateway.json"), "utf8")).toBe(gateway)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("rollback accepts only the machine's valid added seal and refuses unsafe file ownership", async () => {
  const root = await mkdtemp("/tmp/tend-managed-phone-seal-")
  await chmod(root, 0o700)
  const projection = { enabled: true, port: 7420, devices: [], grantRevision: 0 }
  const gateway = JSON.stringify(projection) + "\n"
  const relay = "wss://relay.example/hosts\n"
  const route = ""
  try {
    const seal = await mintSealKey(crypto.subtle)
    await writeFile(join(root, "gateway.json"), JSON.stringify({ ...projection, seal }) + "\n", { mode: 0o600 })
    expect((await run(root, "restore", gateway, relay, route)).exitCode).toBe(0)
    await writeFile(join(root, "gateway.json"), JSON.stringify({ ...projection, seal: { corrupt: true } }) + "\n", { mode: 0o600 })
    expect((await run(root, "restore", gateway, relay, route)).exitCode).not.toBe(0)
    expect(await readFile(join(root, "gateway.json"), "utf8")).toContain("corrupt")
    await rm(join(root, "gateway.json"))
    await writeFile(join(root, "relay.url"), relay, { mode: 0o644 })
    expect((await run(root, "prepare", gateway, relay, route)).exitCode).not.toBe(0)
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

test("the retire command builds the exact launcher argv and refuses unsafe input", () => {
  const input = {
    runtimePath: "/runtime/tend",
    stateDirectory: "/home/me/state",
    ownerUid: "1000",
  }
  expect(retirePreCutoverPhoneFilesCommand(input)).toEqual([
    "/runtime/tend", "--managed-phone-maintenance-v1", "retire-pre-cutover-phone-files",
    "/home/me/state", "1000",
  ])
  const refused = [
    { ...input, stateDirectory: "relative/state" },
    { ...input, ownerUid: "01" },
    { ...input, ownerUid: "-1" },
  ]
  for (const candidate of refused) expect(() => retirePreCutoverPhoneFilesCommand(candidate)).toThrow()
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

test("recovery reads a pending route's key as retired when it is gone, and through the active runtime when it stands", async () => {
  const home = await mkdtemp("/tmp/tend-recovery-endpoint-key-")
  const state = join(home, "state")
  const runtime = join(home, "runtime")
  await mkdir(state, { recursive: true, mode: 0o700 })
  await chmod(home, 0o700)
  await writeFile(runtime, `#!/bin/sh\nexec '${process.execPath}' '${sourceLauncher}' "$@"\n`, { mode: 0o700 })
  const machineId = "brian@dev.internal"
  const installationId = "a".repeat(26)
  const key = { version: 2 as const, machineId, installationId, relayKey: await mintRelayKey(crypto.subtle) }
  const route = await routeOfMachineEndpointKey(crypto.subtle, key)
  const read = async () => {
    const child = Bun.spawn([...recoveryEndpointKeyCommand({ runtimePath: runtime, stateDirectory: state, ownerUid: String(process.getuid!()), machineId, installationId })],
      { stdout: "pipe", stderr: "pipe" })
    const [exitCode, stdout] = await Promise.all([child.exited, new Response(child.stdout).text()])
    return { exitCode, stdout }
  }
  try {
    const retired = await read()
    expect(retired).toEqual({ exitCode: 0, stdout: "endpoint-key-absent-v1\n" })
    expect(recoveryEndpointKeyAgrees(retired, route)).toBe(true)
    await writeFile(join(state, "machine-endpoint-v2.json"), encodeMachineEndpointKey(key), { mode: 0o600 })
    const standing = await read()
    expect(standing).toEqual({ exitCode: 0, stdout: `endpoint-key-v1 ${route}\n` })
    expect(recoveryEndpointKeyAgrees(standing, route)).toBe(true)
    expect(recoveryEndpointKeyAgrees(standing, "b".repeat(26))).toBe(false)
    await writeFile(join(state, "machine-endpoint-v2.json"), encodeMachineEndpointKey({ ...key, installationId: "c".repeat(26) }), { mode: 0o600 })
    expect(recoveryEndpointKeyAgrees(await read(), route)).toBe(false)
    await rm(join(state, "machine-endpoint-v2.json"))
    await chmod(state, 0o755)
    expect(recoveryEndpointKeyAgrees(await read(), route)).toBe(false)
  } finally { await rm(home, { recursive: true, force: true }) }
})
