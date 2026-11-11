import { mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

import { startRelay } from "../../../apps/relay/relay"
import { realClock } from "../../../packages/protocol/src/timers"
import type { MachineLine } from "../../../packages/protocol/src/phone-gateway-wire"
import { mustRun, run, waitFor } from "./command"
import { buildDevboxImage, DEVBOX_HOST_ALIAS, DEVBOX_USER, openDockerHost, removeDevboxImage, startDevbox, type Devbox, type DockerHost } from "./devbox"
import { pairScriptedPhone, type ScriptedPhone } from "./phone"

const projectRoot = resolve(import.meta.dir, "../../..")
const binaries = join(projectRoot, "native/tend-shell/binaries")
const STATION_ID = "rehearsal-devbox"
const RELEVANT = /machine|phone|probe|provision|activation|relay|refused|ssh|error|warn/i

class StageFailure extends Error {
  constructor(readonly stage: string, readonly cause: unknown) {
    super(`${stage}: ${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

const say = (line: string) => console.log(`[rehearsal] ${line}`)

const stage = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
  say(`${name} ...`)
  const started = performance.now()
  try {
    const value = await work()
    say(`${name}: ok (${((performance.now() - started) / 1000).toFixed(1)} s)`)
    return value
  } catch (error) { throw new StageFailure(name, error) }
}

const lastLines = (text: string, count: number, pattern: RegExp): string =>
  text.split("\n").filter(line => pattern.test(line)).slice(-count).join("\n")

const USAGE = "Usage: bun tooling/verification/devbox-rehearsal/rehearse.ts --docker-host <ssh alias> [--skip-build] [--keep] [--pending-phone]"
const words = Bun.argv.slice(2)
const hostAt = words.indexOf("--docker-host")
const dockerHostAlias = hostAt === -1 ? undefined : words[hostAt + 1]
if (dockerHostAlias === undefined || dockerHostAlias.startsWith("-")) throw new Error(USAGE)
const options = new Set(words.filter((_, index) => index !== hostAt && index !== hostAt + 1))
for (const option of options) {
  if (!["--skip-build", "--keep", "--pending-phone"].includes(option)) throw new Error(USAGE)
}
const runName = `tend-rehearsal-${Buffer.from(crypto.getRandomValues(new Uint8Array(4))).toString("hex")}`
const image = `${runName}:dev`

const root = await realpath(await mkdtemp("/tmp/tend-rehearsal-"))
const state = join(root, "state"), stations = join(root, "stations"), home = join(root, "home"), temporary = join(root, "tmp")
for (const directory of [state, stations, home, temporary]) await mkdir(directory, { recursive: true, mode: 0o700 })
const daemonLogPath = join(state, "daemon.log")
say(`evidence: ${root}`)
say(`run: ${runName} on ${dockerHostAlias}`)

type Cleanup = { readonly work: () => Promise<void>; readonly kept: "under --keep" | "never" }
const cleanups: Cleanup[] = []
const always = (work: () => Promise<void>): void => { cleanups.push({ work, kept: "never" }) }
const unlessKept = (work: () => Promise<void>): void => { cleanups.push({ work, kept: "under --keep" }) }
let dockerHost: DockerHost | undefined
let devbox: Devbox | undefined
let phone: ScriptedPhone | undefined
let failure: StageFailure | undefined

const rpc = async (name: string, body: Record<string, unknown>): Promise<unknown> => {
  const answer = await fetch(`http://tend.local/v1/rpc/${name}`, {
    unix: join(state, "tend.sock"), method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  } as RequestInit & { unix: string })
  if (answer.status !== 200) throw new Error(`${name} answered ${answer.status}: ${(await answer.text()).slice(0, 400)}`)
  return answer.json()
}

const remoteLog = async (): Promise<string> => {
  if (devbox === undefined || dockerHost === undefined) return ""
  const result = await dockerHost.docker(["exec", devbox.name, "sh", "-c",
    `tail -n 40 /home/${DEVBOX_USER}/.local/share/dev.michiadas.tend/state/daemon.log /tmp/tend-daemon-*/daemon.log 2>/dev/null`], { timeoutMs: 30_000 })
  return result.stdout
}

const PROGRESS = /Deployed the Tend daemon|Reconnected the Tend daemon|deploy to .* stopped|deploying the daemon to .* failed|Synced station|phone access for|device grants for|pending phone activation on|re-armed \(phone door\)|did not become ready|The relay link is up/
let progressShown = 0

const narrateProgress = async (): Promise<string | undefined> => {
  const lines = (await readFile(daemonLogPath, "utf8").catch(() => "")).split("\n")
  const progress = lines.filter(line => PROGRESS.test(line))
  for (const line of progress.slice(progressShown)) say(`  mac log: ${line.trim().slice(0, 600)}`)
  progressShown = progress.length
  const stuck = lines.findIndex((line, index) => /phone-only probe was refused/.test(line) ||
    (/deploying the daemon to .* failed:/.test(line) && !/The managed machine client is fenced\./.test(lines[index + 1] ?? "")))
  return stuck === -1 ? undefined : lines.slice(stuck, stuck + 30).filter(line => !/^\s+at /.test(line)).join("\n")
}

try {
  await stage("build the Linux artifacts from this checkout", async () => {
    if (!options.has("--skip-build")) await mustRun([process.execPath, "run", "tooling/build/build-sidecar.ts"], { cwd: projectRoot, timeoutMs: 600_000 })
    for (const name of ["tend-bun-linux-x64.gz", "tend-daemon-linux-x64.mjs", "tend-phone-probe-linux-x64.mjs", "tend-linux-x64.artifact.json"]) {
      if (!(await Bun.file(join(binaries, name)).exists())) throw new Error(`${name} is missing from ${binaries}; run without --skip-build.`)
    }
  })

  const host = await stage(`reach Docker on ${dockerHostAlias}`, async () => {
    const opened = await openDockerHost({ alias: dockerHostAlias, root })
    always(() => opened.close())
    dockerHost = opened
    return opened
  })

  await stage(`build the stand-in devbox image ${image}`, async () => {
    unlessKept(() => removeDevboxImage(host, image))
    await buildDevboxImage(host, image)
  })

  const relay = await stage("start a local relay", async () => {
    const started = startRelay({ hostname: "127.0.0.1", port: 0, clock: realClock, random: (count) => crypto.getRandomValues(new Uint8Array(count)),
      subtle: crypto.subtle, build: "rehearsal", publicUrl: null, wait: Bun.sleep, report: () => {} })
    always(() => started.stop())
    say(`relay: ws://127.0.0.1:${started.port}`)
    return started
  })

  const box = await stage("start the stand-in devbox (systemd, lingering user, sshd, relay reverse forward)", async () => {
    const started = await startDevbox({ host, image, root, name: runName, relayPort: relay.port })
    unlessKept(() => started.remove())
    always(async () => started.stopRelayForward())
    say(`devbox: ${started.name}, ssh ${DEVBOX_USER}@127.0.0.1:${started.sshPort} on ${dockerHostAlias}, uid ${started.uid}`)
    return started
  })
  devbox = box
  const sshBin = box.sshBinDirectory

  await stage("declare a station hosted on the devbox", async () => {
    const directory = join(stations, STATION_ID)
    await mkdir(directory, { recursive: true })
    await writeFile(join(directory, "tend.station.ts"), [
      `import { defineStation, ssh } from "tend"`,
      `import { tmux } from "tend/terminals"`,
      `export default defineStation({ starterBoard: "blank", childRoles: [], id: ${JSON.stringify(STATION_ID)}, title: "Rehearsal devbox", machine: ssh({ host: ${JSON.stringify(DEVBOX_HOST_ALIAS)}, terminal: tmux() }) })`,
      "",
    ].join("\n"))
  })

  const startMacDaemon = (phase: string) => stage(`start the Mac daemon from source (${phase})`, async () => {
    const child = Bun.spawn([process.execPath, join(projectRoot, "apps/daemon/src/bootstrap/daemon-sidecar.ts"),
      "--supervising-pid", String(process.pid),
      "--socket-path", join(state, "tend.sock"), "--stations-directory", stations,
      "--linux-runtime-path", join(binaries, "tend-bun-linux-x64.gz"),
      "--linux-daemon-bundle-path", join(binaries, "tend-daemon-linux-x64.mjs"),
      "--linux-artifact-descriptor-path", join(binaries, "tend-linux-x64.artifact.json")], {
      cwd: root, stdin: "ignore", stdout: Bun.file(join(root, `daemon.${phase}.stdout.log`)), stderr: Bun.file(join(root, `daemon.${phase}.stderr.log`)),
      env: { PATH: `${sshBin}:/usr/bin:/bin:/usr/sbin:/sbin`, HOME: home, TMPDIR: temporary, TEND_GATEWAY_BIND: "127.0.0.1",
        TEND_RELAY_URL: `ws://127.0.0.1:${relay.port}/hosts`, CLOUDSDK_CONFIG: join(home, "gcloud") },
    })
    const stop = async (): Promise<void> => {
      if (child.exitCode !== null) return
      child.kill("SIGTERM")
      const exited = await Promise.race([child.exited.then(() => true), Bun.sleep(15_000).then(() => false)])
      if (!exited) child.kill("SIGKILL")
      await child.exited
    }
    always(stop)
    await waitFor("the Mac daemon's health", 60_000, async () => {
      if (child.exitCode !== null) throw new Error(`The daemon exited ${child.exitCode}.`)
      const answer = await fetch("http://tend.local/v1/health", { unix: join(state, "tend.sock") } as RequestInit & { unix: string })
      return answer.status === 200 ? true : undefined
    })
    return { stop }
  })

  const openPhoneDoor = () => stage("open the home's phone door on the local relay", async () => {
    await rpc("gateway.configure", { enabled: true })
    return waitFor("the home link to the relay", 60_000, async () => {
      const status = await rpc("gateway.status", {}) as { fingerprint?: string; away?: { state?: string }; lines?: ReadonlyArray<{ kind: string; url: string }> }
      const relayLine = status.lines?.find(line => line.kind === "relay")
      return status.away?.state === "connected" && status.fingerprint !== undefined && relayLine !== undefined
        ? { fingerprint: status.fingerprint, relayPipeUrl: relayLine.url } : undefined
    })
  })

  if (options.has("--pending-phone")) {
    const pendingBox = box
    const stateRoot = `/home/${DEVBOX_USER}/.local/share/dev.michiadas.tend`
    const frozenFlag = `/run/${runName}-frozen`
    await stage("cut the devbox's way to the relay, so its phone-only probe fails", async () => { pendingBox.stopRelayForward() })
    const first = await startMacDaemon("phase-1")
    await openPhoneDoor()
    await stage("freeze the devbox daemon the moment a failed activation's recovery restarts it inert, before it clears its marker", async () => {
      await dockerHost!.docker(["exec", "--detach", pendingBox.name, "sh", "-c", [
        `marker=${stateRoot}/managed-phone-activation-v1.intent; key=${stateRoot}/state/machine-endpoint-v2.json`,
        `while :; do`,
        `  if [ -f "$marker" ] && [ ! -e "$key" ] && pid=$(pgrep -o -u ${DEVBOX_USER} -f "${stateRoot}/active/daemon.mjs"); then`,
        `    kill -STOP $pid; echo $pid > ${frozenFlag}; exit 0`,
        `  fi`,
        `  sleep 0.05`,
        `done`].join("\n")], { timeoutMs: 30_000 })
      const frozen = await waitFor("a failed phone activation's inert restart on the devbox", 900_000, async () => {
        await narrateProgress()
        const flag = await dockerHost!.docker(["exec", pendingBox.name, "cat", frozenFlag], { timeoutMs: 30_000 })
        return flag.exitCode === 0 && /^[0-9]+$/.test(flag.stdout.trim()) ? flag.stdout.trim() : undefined
      })
      say(`froze devbox daemon pid ${frozen}`)
      await first.stop()
      await pendingBox.exec(["kill", "-CONT", frozen], "root")
    })
    await stage("prove the devbox kept a pending marker with its endpoint key already retired", async () => {
      const standing = await pendingBox.exec(["sh", "-c",
        `[ -f ${stateRoot}/managed-phone-activation-v1.intent ] && [ ! -e ${stateRoot}/state/machine-endpoint-v2.json ] && echo pending-without-key`], "root")
      if (standing.trim() !== "pending-without-key") throw new Error(`The devbox is not in the pending state: ${standing.trim()}`)
      await Bun.write(join(root, "daemon.phase-1.log"), Bun.file(daemonLogPath))
      await writeFile(daemonLogPath, "")
      progressShown = 0
    })
    await stage("restore the devbox's way to the relay", () => pendingBox.startRelayForward())
    await startMacDaemon("phase-2")
  } else {
    await startMacDaemon("single phase")
  }

  const gateway = await openPhoneDoor()

  phone = await stage("pair the scripted phone through the relay", async () => {
    const minted = await rpc("devices.pair", {}) as { code?: { code?: string } }
    const code = minted.code?.code
    if (code === undefined) throw new Error("devices.pair minted no code.")
    return pairScriptedPhone({ relayPipeUrl: gateway.relayPipeUrl, fingerprint: gateway.fingerprint, code })
  })

  const machine = await stage("wait for the devbox's machine line in the home's catalog", async () => {
    const scripted = phone!
    const seen = await waitFor<{ readonly refusal: string } | { readonly line: MachineLine }>("the devbox to appear in the home's /v1/lines", 600_000, async () => {
      const refusal = await narrateProgress()
      if (refusal !== undefined) return { refusal }
      const lines = await scripted.homeLines()
      const line = lines.machines?.find(entry => entry.machineId.startsWith(`${DEVBOX_USER}@`))
      return line === undefined ? undefined : { line }
    })
    if ("refusal" in seen) throw new Error(`The Mac daemon logged a refusal:\n${seen.refusal.trim()}`)
    return seen.line
  })
  say(`machine line: ${machine.machineId} route ${machine.routeId}`)

  await stage("read the devbox's board through its own route", async () => {
    const board = await phone!.machineBoard(machine)
    const ids = board.stations.map(station => station.id)
    say(`stations on the devbox's board: ${JSON.stringify(ids)}`)
    if (!ids.includes(STATION_ID)) throw new Error(`The devbox's board does not carry ${STATION_ID}.`)
  })
  say("PASS: the scripted phone sees the devbox's stations")
} catch (error) {
  failure = error instanceof StageFailure ? error : new StageFailure("rehearsal", error)
} finally {
  if (failure !== undefined) {
    console.error(`\n[rehearsal] FAILED at stage: ${failure.stage}\n${failure.cause instanceof Error ? failure.cause.message : String(failure.cause)}`)
    const log = await readFile(daemonLogPath, "utf8").catch(() => "")
    console.error(`\n[rehearsal] Mac daemon log (${daemonLogPath}), last relevant lines:\n${lastLines(log, 40, RELEVANT)}`)
    const remote = await remoteLog().catch(() => "")
    if (remote.trim()) console.error(`\n[rehearsal] devbox daemon log, last lines:\n${remote}`)
    if (devbox !== undefined) {
      const unit = await dockerHost?.docker(["exec", "--user", DEVBOX_USER, "--env", `XDG_RUNTIME_DIR=/run/user/${devbox.uid}`, devbox.name,
        "systemctl", "--user", "status", "dev.michiadas.tend.daemon.service", "--no-pager", "-n", "0"], { timeoutMs: 30_000 }).catch(() => undefined)
      const steps = (unit?.stdout ?? "").split("\n").filter(line => /^\s*(Active:|Process:)|code=exited/.test(line)).map(line => line.trim().slice(0, 300))
      if (steps.length > 0) console.error(`\n[rehearsal] devbox unit dev.michiadas.tend.daemon.service:\n${steps.join("\n")}`)
      const journal = await devbox.userJournal(30).catch(() => "")
      if (journal.trim()) console.error(`\n[rehearsal] devbox user journal, last lines:\n${journal}`)
    }
  }
  phone?.close()
  if (options.has("--keep")) say(`kept ${runName} and ${image} on ${dockerHostAlias}; remove them with: ssh ${dockerHostAlias} docker rm -f ${runName} && ssh ${dockerHostAlias} docker image rm ${image}`)
  const owed = cleanups.filter(cleanup => cleanup.kept === "never" || !options.has("--keep"))
  for (const cleanup of owed.reverse()) await cleanup.work().catch(error => console.error(`[rehearsal] cleanup: ${error}`))
  say(`evidence kept at ${root}`)
}
process.exit(failure === undefined ? 0 : 1)
