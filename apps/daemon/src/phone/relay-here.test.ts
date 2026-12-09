import { expect, test } from "bun:test"

import { FAKE_PROGRAM, FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import { localRelayOf, relayChoiceOf, relayCommand, relayRunner, type RelayRunner } from "./relay-here"
import { eventually } from "./test-support/waits"

const CODE = "/opt/tend/it's code"
const PORT = 8080
const encoded = (text: string): Uint8Array => new TextEncoder().encode(text)

const running = (): { readonly fake: ReturnType<typeof fakeWorld>; readonly runner: RelayRunner; readonly told: () => number } => {
  const fake = fakeWorld(FAKE_START)
  fake.processes.script(FAKE_PROGRAM, { kind: "runs" })
  let told = 0
  const runner = relayRunner({ processes: fake.world.processes, program: FAKE_PROGRAM, code: CODE, port: PORT, changed: () => (told += 1), report: () => {} })
  return { fake, runner, told: () => told }
}

test("the relay is this daemon's own program in Bun's mode running the relay its code folder carries, on its port, told its public address when it has one", () => {
  expect([relayCommand(FAKE_PROGRAM, CODE, PORT, null), relayCommand(FAKE_PROGRAM, CODE, 9090, "https://relay.example.com")]).toEqual([
    { program: FAKE_PROGRAM, args: [`${CODE}/apps/relay/src/main.ts`, "--port", "8080"], cwd: CODE, env: [["BUN_BE_BUN", "1"]], stdin: new Uint8Array() },
    { program: FAKE_PROGRAM, args: [`${CODE}/apps/relay/src/main.ts`, "--port", "9090", "--public-url", "https://relay.example.com"], cwd: CODE, env: [["BUN_BE_BUN", "1"]], stdin: new Uint8Array() },
  ])
})

test("off, the daemon dials what is written; on, an empty address dials the relay here, and a written one is both what it dials and what the relay answers to", () => {
  expect([
    relayChoiceOf("off", "", PORT),
    relayChoiceOf("off", "https://relay.example.com", PORT),
    relayChoiceOf("on", "", PORT),
    relayChoiceOf("on", "https://box.tailnet.ts.net", PORT),
    relayChoiceOf("on", "https://relay.example/path", PORT),
    relayChoiceOf(null, null, PORT),
  ]).toEqual([
    { wanted: { on: false }, dialled: "" },
    { wanted: { on: false }, dialled: "https://relay.example.com" },
    { wanted: { on: true, publicUrl: null }, dialled: localRelayOf(PORT) },
    { wanted: { on: true, publicUrl: "https://box.tailnet.ts.net" }, dialled: "https://box.tailnet.ts.net" },
    { wanted: { on: true, publicUrl: null }, dialled: "https://relay.example/path" },
    { wanted: { on: false }, dialled: "" },
  ])
})

test("turned on, it starts the relay, says it is starting, then where it listens once the relay says so, and turned off it stops it", async () => {
  const { fake, runner, told } = running()
  const off = runner.shown()
  await runner.turn({ on: true, publicUrl: null })
  const starting = runner.shown()
  const piped = await fake.processes.piped()
  await piped.says.write(encoded(`tend relay: listening on ${localRelayOf(PORT)}\n`))
  await eventually(() => runner.shown(), { kind: "listening", url: localRelayOf(PORT) })
  await runner.turn({ on: false })
  expect([off, starting, runner.shown(), fake.processes.live(), told() >= 3, fake.processes.ran().map((one) => one.args)]).toEqual([
    { kind: "off" },
    { kind: "starting" },
    { kind: "off" },
    [],
    true,
    [[`${CODE}/apps/relay/src/main.ts`, "--port", "8080"]],
  ])
})

test("a relay that ends on its own says why in the relay's last words, and stays stopped through the same choice until it is turned off and on", async () => {
  const { fake, runner } = running()
  await runner.turn({ on: true, publicUrl: null })
  const piped = await fake.processes.piped()
  await piped.errors.write(encoded("tend relay: a route socket was already gone\ntend relay: could not listen on 127.0.0.1:8080: Failed to start server. Is port 8080 in use?\n"))
  fake.processes.end(piped.group, { kind: "code", code: 1 })
  await eventually(() => runner.shown(), { kind: "stopped", why: "could not listen on 127.0.0.1:8080: Failed to start server. Is port 8080 in use?" })
  await runner.turn({ on: true, publicUrl: null })
  const kept = [runner.shown().kind, fake.processes.ran().length]
  await runner.turn({ on: false })
  await runner.turn({ on: true, publicUrl: null })
  expect([kept, runner.shown().kind, fake.processes.ran().length]).toEqual([["stopped", 1], "starting", 2])
})

test("a relay that ends with nothing said says how it ended", async () => {
  const { fake, runner } = running()
  await runner.turn({ on: true, publicUrl: null })
  const piped = await fake.processes.piped()
  fake.processes.end(piped.group, { kind: "signal", signal: 9 })
  await eventually(() => runner.shown(), { kind: "stopped", why: "it ended on signal 9" })
})

test("a new public address starts the relay again answering to it, and the one before is stopped", async () => {
  const { fake, runner } = running()
  await runner.turn({ on: true, publicUrl: null })
  const first = await fake.processes.piped()
  await runner.turn({ on: true, publicUrl: "https://box.tailnet.ts.net" })
  await first.says.write(encoded(`tend relay: listening on ${localRelayOf(PORT)}\n`))
  const second = await fake.processes.piped()
  expect([fake.processes.live(), second.group, runner.shown(), fake.processes.ran().at(-1)?.args.slice(-2)]).toEqual([[second.group], second.group, { kind: "starting" }, ["--public-url", "https://box.tailnet.ts.net"]])
})

test("a program that cannot be started says so, and stopping the daemon stops a running relay", async () => {
  const fake = fakeWorld(FAKE_START)
  const missing = relayRunner({ processes: fake.world.processes, program: "/nowhere/tend-daemon", code: CODE, port: PORT, changed: () => {}, report: () => {} })
  await missing.turn({ on: true, publicUrl: null })
  const { fake: other, runner } = running()
  await runner.turn({ on: true, publicUrl: null })
  await runner.stop()
  expect([missing.shown(), other.processes.live(), runner.shown()]).toEqual([{ kind: "stopped", why: "/nowhere/tend-daemon was not found" }, [], { kind: "off" }])
})
