import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import type { MachineId } from "../../world/src/index"
import { realWorld } from "../../world/src/real"
import { pipeContract, shellContract } from "./contract"
import { farEnds } from "./far"
import type { FarEnds, Pipe } from "./index"
import { sshPipe } from "./ssh"

const MAIN = resolve(import.meta.dir, "../../../apps/helper/src/main.ts")
const INSTALLED_SSH = Bun.which("ssh")

const here = "here" as MachineId
const signedOut = "signed-out" as MachineId
const stranger = "stranger" as MachineId
const options = "options" as MachineId

const HOSTS: Readonly<Record<string, string>> = { here: "tend-here", "signed-out": "tend-signed-out", stranger: "tend-stranger", options: "tend-options" }

const STAND_IN = `#!/bin/sh
for word; do
  shift
  [ "$word" = "--" ] && break
  set -- "$@" "$word"
done
host="$1"
command="$2"
shift 2
case "$host" in
  tend-here) exec /bin/sh -c "$command" ;;
  tend-signed-out) printf 'ERROR: (gcloud.compute.start-iap-tunnel) There was a problem refreshing your current auth tokens: Reauthentication failed.\\n' >&2; exit 255 ;;
  tend-stranger) printf 'Welcome to the machine\\n'; exec cat ;;
  tend-options) exec ${JSON.stringify(INSTALLED_SSH ?? "ssh")} -F /dev/null "$@" -G tend-made-up.invalid ;;
  *) printf 'ssh: Could not resolve hostname %s\\n' "$host" >&2; exit 255 ;;
esac
`

const world = realWorld()
let folder = ""
let pipe: Pipe | null = null
let close: () => Promise<void> = async () => {}

const echoing = async (ends: FarEnds): Promise<void> => {
  for await (const end of ends) {
    void (async () => {
      for await (const chunk of end.channel.incoming) await end.channel.outgoing.send(chunk)
      await end.channel.outgoing.close()
    })()
  }
}

const lingering = (): string[] => {
  const listed = Bun.spawnSync(["/bin/ps", "-ax", "-o", "command="]).stdout.toString()
  return listed.split("\n").filter((line) => folder !== "" && line.includes(folder))
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "tend-ssh-"))
  const ssh = join(folder, "ssh")
  await writeFile(ssh, STAND_IN)
  await chmod(ssh, 0o755)
  const socket = join(folder, "far", "tend.sock")
  const served = await farEnds(world, socket)
  if (served.kind !== "serving") throw new Error(served.why)
  void echoing(served.ends)
  close = served.close
  pipe = sshPipe(world, { ssh, host: (machine) => HOSTS[machine] ?? null, remote: [process.execPath, MAIN, "lane", "--socket", socket] })
})

afterAll(async () => {
  await close()
  expect(lingering()).toEqual([])
  await rm(folder, { recursive: true, force: true })
})

const piped = (): Pipe => {
  if (pipe === null) throw new Error("the pipe was not made")
  return pipe
}

pipeContract("ssh, through a stand-in ssh and the helper's lane job on this machine,", async () => ({ pipe: piped(), echo: here, clock: world.clock, pass: async () => {} }))
shellContract("ssh, through a stand-in ssh on this machine,", async () => ({ pipe: piped(), sh: here, clock: world.clock }))

describe("the real ssh pipe, beyond the shared contract", () => {
  test("an ssh that ends before the ready line saying gcloud is signed out is signed out, for a lane and a script alike", async () => {
    expect([await piped().open(signedOut, "control", null), await piped().run(signedOut, new TextEncoder().encode("true\n"), null)]).toEqual([{ kind: "signed-out" }, { kind: "signed-out" }])
  })

  test("a far end that is not Tend is refused, and its ssh does not linger", async () => {
    const answer = await piped().open(stranger, "control", null)
    expect(answer.kind).toBe("refused")
    expect(lingering().filter((line) => line.includes("cat"))).toEqual([])
  })

  test.skipIf(INSTALLED_SSH === null)("the installed OpenSSH knows every option the pipe passes, read with -G, which connects to nothing", async () => {
    const shown = await piped().run(options, new Uint8Array(), null)
    if (shown.kind !== "ran") throw new Error(`ssh -G failed: ${JSON.stringify(shown)}`)
    const lines = new TextDecoder().decode(shown.output.stdout).split("\n")
    expect(shown.output.exit).toEqual({ kind: "code", code: 0 })
    expect(["batchmode yes", "controlmaster false", "requesttty false", "serveraliveinterval 5", "serveralivecountmax 4", "connecttimeout 30"].filter((line) => !lines.includes(line))).toEqual([])
    expect(lines.filter((line) => line.startsWith("controlpath "))).toEqual([])
  })
})
