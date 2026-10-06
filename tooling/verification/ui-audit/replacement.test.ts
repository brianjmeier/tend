import { expect, test } from "bun:test"
import { mkdtemp, readFile, realpath } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { until } from "../../../tests/acceptance/world"

test("an owned harness replacement keeps its private root, source, request and origin", async () => {
  const evidence = await realpath(await mkdtemp(join(tmpdir(), "tend-ui-audit-replace-proof-")))
  const nextEvidence = await realpath(await mkdtemp(join(tmpdir(), "tend-ui-audit-replace-next-")))
  const environment = { PATH: "/opt/homebrew/bin:/usr/bin:/bin:/usr/sbin:/sbin", TMPDIR: tmpdir() }
  const spawn = (args: string[], directory: string) => Bun.spawn([process.execPath, join(import.meta.dir, "serve.ts"), ...args], { env: { ...environment, VERIFY_TEND_EVIDENCE: directory }, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const old = spawn(["serve"], evidence)
  const logs = [Promise.all([new Response(old.stdout).text(), new Response(old.stderr).text()])]
  let next: ReturnType<typeof spawn> | undefined
  try {
    const oldManifest = await until("first fixture manifest", () => readFile(join(evidence, "launch.json"), "utf8").then(text => JSON.parse(text), () => undefined))
    const request = await fetch(new URL("/v1/rpc/requests.open", oldManifest.url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ to: "backlog", kind: "fixture", input: { goal: "Retain the private request" }, id: "qa-retained-request" }) })
    expect(request.status).toBe(200)
    const oldAction = await fetch(new URL("/v1/rpc/actions.tunnels.list", oldManifest.url), { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
    expect(oldAction.status).toBe(200)
    const prepare = Bun.spawn([process.execPath, join(import.meta.dir, "prepare-restart.ts"), join(evidence, "launch.json")], { env: environment, stdout: "pipe", stderr: "pipe" })
    const preparation = await Promise.all([prepare.exited, new Response(prepare.stdout).text(), new Response(prepare.stderr).text()])
    expect(preparation[0]).toBe(0)
    old.kill("SIGKILL")
    await old.exited
    next = spawn(["serve", "--adopt", join(evidence, "launch.json")], nextEvidence)
    logs.push(Promise.all([new Response(next.stdout).text(), new Response(next.stderr).text()]))
    const replacement = await until("replacement fixture manifest", () => readFile(join(nextEvidence, "launch.json"), "utf8").then(text => JSON.parse(text), () => undefined))
    expect(replacement.scratch).toBe(oldManifest.scratch)
    expect(replacement.url).toBe(oldManifest.url)
    expect(replacement.daemonInstanceId).not.toBe(oldManifest.daemonInstanceId)
    const restored = await fetch(new URL("/v1/rpc/requests.list", replacement.url), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: "qa-retained-request" }) })
    expect((await restored.json()).requests[0].input.goal).toBe("Retain the private request")
    const freshAction = await fetch(new URL("/v1/rpc/actions.tunnels.list", replacement.url), { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
    expect(await freshAction.text()).not.toContain("Invocation id must be fresh")
    expect(freshAction.status).toBe(200)
    next.kill("SIGTERM")
    expect(await next.exited).toBe(0)
    expect(JSON.parse(await readFile(join(nextEvidence, "cleanup.json"), "utf8"))).toEqual({ scratchRemoved: true, socketRemoved: true, errors: [] })
  } finally {
    if (old.exitCode === null) old.kill("SIGKILL")
    if (next && next.exitCode === null) next.kill("SIGKILL")
    await Promise.all([old.exited, next?.exited])
    await Promise.all(logs)
  }
}, 60000)
