import { describe, expect, test } from "bun:test"

import { defineRole, done, type Answer, type Json, type Tend } from "tend"
import { garden, type FakeWorld } from "tend/testing"

import tunnels from "./index"

const role = (id: string, tools: readonly string[]) =>
  defineRole({ id, tools, listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [] })

const CALLS = ["tunnels.tunnel", "tunnels.closeTunnel", "tunnels.list"]

const planted = (remote: { readonly host: string; readonly user: string } | null) => {
  const g = garden({ tools: [tunnels], roles: [role("builder", CALLS)] })
  if (remote !== null) {
    g.choose("tunnels.host", remote.host)
    g.choose("tunnels.user", remote.user)
  }
  const builder = g.wear("builder")
  return { g, builder, processes: processesOf(builder) }
}

const withRemote = () => planted({ host: "work.example", user: "builder" })

const processesOf = (tend: Tend): FakeWorld["processes"] => tend.world.processes as FakeWorld["processes"]

const bytes = (words: string): Uint8Array => new TextEncoder().encode(words)

const ends = (code: number, stdout: string, stderr: string) => ({ kind: "ends", output: { exit: { kind: "code", code }, stdout: bytes(stdout), stderr: bytes(stderr) } }) as const

const kindOf = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind)

const why = (answer: Answer): string => (answer.kind === "refused" ? answer.refusal.why : "")

const tunnelsOf = (answer: Answer): Json => (answer.kind === "done" ? answer.done.tunnels ?? null : null)

describe("tunnels.tunnel", () => {
  test("a tunnel that comes up answers its local address, handing the script the port, host and user", async () => {
    const { builder, processes } = withRemote()
    processes.script("tunnel", ends(0, "Tunnel :3000 up (PID 4242)\n", ""))
    expect(await builder.call("tunnels.tunnel", { port: 3000 })).toEqual(done("url", "http://localhost:3000"))
    const ran = processes.ran()
    expect(ran.map((one) => [one.program, one.args])).toEqual([["tunnel", ["3000"]]])
    expect(ran[0]?.env).toEqual([["WORK_HOST", "work.example"], ["WORK_USER", "builder"]])
  })

  test("a tunnel that does not come up is refused unreachable with what the script said", async () => {
    const { builder, processes } = withRemote()
    processes.script("tunnel", ends(0, "", "ERROR: (gcloud.compute.start-iap-tunnel) Reauthentication required"))
    const reauth = await builder.call("tunnels.tunnel", { port: 3000 })
    expect(kindOf(reauth)).toBe("unreachable")
    expect(why(reauth)).toContain(":3000 did not come up")
    expect(why(reauth)).toContain("Reauthentication required")
    processes.script("tunnel", ends(1, "", "bind: address already in use\n"))
    expect(why(await builder.call("tunnels.tunnel", { port: 5432 }))).toContain("address already in use")
  })

  test("a tunnel script that is not there is refused with the reason it did not start", async () => {
    const { builder } = withRemote()
    const answer = await builder.call("tunnels.tunnel", { port: 3000 })
    expect(kindOf(answer)).toBe("unreachable")
    expect(why(answer)).toContain("no program at tunnel")
  })

  test("a port outside 1024 to 65535, or not a whole number, is refused before anything runs", async () => {
    const { builder, processes } = withRemote()
    processes.script("tunnel", ends(0, "up (PID 42)\n", ""))
    const ports: readonly Json[] = [80, 1023, 65536, 70000, 3000.5, "3000"]
    for (const port of ports) {
      expect(kindOf(await builder.call("tunnels.tunnel", { port }))).toBe("invalid")
      expect(kindOf(await builder.call("tunnels.closeTunnel", { port }))).toBe("invalid")
    }
    expect(processes.ran()).toEqual([])
  })

  test("without the remote host or user set nothing runs and the refusal names the settings", async () => {
    for (const remote of [null, { host: "", user: "builder" }, { host: "work.example", user: "" }]) {
      const { builder, processes } = planted(remote)
      const answer = await builder.call("tunnels.tunnel", { port: 3000 })
      expect(kindOf(answer)).toBe("invalid")
      expect(why(answer)).toContain("tunnels.host")
      expect(why(answer)).toContain("tunnels.user")
      expect(processes.ran()).toEqual([])
    }
  })

  test("an agent's tunnel runs the script at once and leaves no file for a later drain", async () => {
    const { builder, processes } = withRemote()
    processes.script("tunnel", ends(0, "Tunnel :3000 up (PID 4242)\n", ""))
    expect(kindOf(await builder.call("tunnels.tunnel", { port: 3000 }))).toBe("done")
    expect(processes.ran().map((one) => one.program)).toEqual(["tunnel"])
    expect(await builder.world.files.list("/")).toEqual([])
  })
})

describe("tunnels.closeTunnel", () => {
  test("stops the tunnel on a port, and a port with no tunnel is already closed", async () => {
    const { builder, processes } = withRemote()
    processes.script("tunnel", ends(0, "", ""))
    expect(await builder.call("tunnels.closeTunnel", { port: 3000 })).toEqual(done("closed", 3000))
    expect(processes.ran().map((one) => one.args)).toEqual([["stop", "3000"]])
    processes.script("tunnel", ends(1, "No tunnel on :3000\n", ""))
    expect(await builder.call("tunnels.closeTunnel", { port: 3000 })).toEqual(done("closed", 3000))
  })

  test("a tunnel the script could not stop is refused with what it said", async () => {
    const { builder, processes } = withRemote()
    processes.script("tunnel", ends(1, "", "kill: permission denied"))
    const answer = await builder.call("tunnels.closeTunnel", { port: 3000 })
    expect(kindOf(answer)).toBe("unreachable")
    expect(why(answer)).toContain("permission denied")
  })
})

describe("tunnels.list", () => {
  test("names every tunnel that is up, by port", async () => {
    const { builder, processes } = withRemote()
    processes.script("tunnel", ends(0, "  :5173 PID 9\nTunnels:\n  :3000 PID 12\n", ""))
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      { port: 3000, pid: 12, url: "http://localhost:3000", by: null },
      { port: 5173, pid: 9, url: "http://localhost:5173", by: null },
    ])
    expect(processes.ran().map((one) => one.args)).toEqual([["ls"]])
  })

  test("names the Tendy that opened each tunnel until it is closed", async () => {
    const { builder, processes } = withRemote()
    processes.scriptArgs("tunnel", ["3000"], ends(0, "Tunnel :3000 up (PID 4242)\n", ""))
    processes.scriptArgs("tunnel", ["stop"], ends(0, "", ""))
    processes.scriptArgs("tunnel", ["ls"], ends(0, ":3000 PID 4242\n:4000 PID 4343\n", ""))
    const opener = builder.caller.who.kind === "tendy" ? builder.caller.who.tendy : null
    await builder.call("tunnels.tunnel", { port: 3000 })
    expect(tunnelsOf(await builder.call("tunnels.list", {}))).toEqual([
      { port: 3000, pid: 4242, url: "http://localhost:3000", by: opener },
      { port: 4000, pid: 4343, url: "http://localhost:4000", by: null },
    ])
    await builder.call("tunnels.closeTunnel", { port: 3000 })
    const after = tunnelsOf(await builder.call("tunnels.list", {})) as readonly { readonly by: Json }[]
    expect(after[0]?.by).toBeNull()
  })

  test("without the remote host set no tunnel can be up, so it answers none and runs nothing", async () => {
    const { builder, processes } = planted(null)
    expect(await builder.call("tunnels.list", {})).toEqual(done("tunnels", []))
    expect(processes.ran()).toEqual([])
  })

  test("a list the script cannot give is refused with what it said", async () => {
    const { builder, processes } = withRemote()
    processes.script("tunnel", ends(2, "", "ssh: connect to host work.example: Connection refused"))
    const answer = await builder.call("tunnels.list", {})
    expect(kindOf(answer)).toBe("unreachable")
    expect(why(answer)).toContain("Connection refused")
  })
})
