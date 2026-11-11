import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const daemonSource = resolve(import.meta.dir, "../../apps/daemon/src")
const peer = "brian@dev.internal"
const terminal = 'const terminal={id:"fake",spawn:()=>({result:Promise.resolve("one"),retire:async()=>{}}),alive:async()=>true,kill:async()=>{},attach:()=>({argv:["fake"]})};'

const carrierSource = (setup: string) => `import {defineStation,ssh} from "tend";
import {lstat,readdir,readFile} from "node:fs/promises"; import {join} from "node:path"; import {createHash} from "node:crypto";
${terminal}
const manifestOf=async directory=>{const files=[];const walk=async prefix=>{for(const entry of await readdir(join(directory,prefix),{withFileTypes:true})){const path=prefix?prefix+"/"+entry.name:entry.name;if(entry.isDirectory())await walk(path);else if(entry.isFile()){const bytes=await readFile(join(directory,path));files.push({path,byteLength:bytes.byteLength,sha256:createHash("sha256").update(bytes).digest("hex"),executable:((await lstat(join(directory,path))).mode&0o111)!==0})}}};await walk("");return {version:1,files}};
export default defineStation({ starterBoard: "blank", childRoles: [], id:"carrier",title:"Carrier",machine:ssh({host:"dev-brian",terminal}),carries:[{from:${JSON.stringify(setup)},slot:"setup",requestsTo:"workers"}],
actions:{carryBack:{description:"Propose the slot's pi/agent subtree back to the owner",input:{requestId:{type:"string"},directory:{type:"string"},expectedSourceDigest:{type:"string"}},async run(tend,input){
return tend.stations.load({requestId:input.requestId,source:{machine:${JSON.stringify(peer)},directory:input.directory,expectedManifest:await manifestOf(input.directory)},destinationName:"carrier",
operation:{kind:"replace",expectedStationId:"carrier",expectedSourceDigest:input.expectedSourceDigest,carried:{slot:"setup",path:"pi/agent"}},change:{subject:"Keep the lessons the devbox learned",body:"Acceptance: a machine-side edit travels back."}})
}}}})`

const ownerDaemonSource = (paths: { state: string; stations: string; socket: string; remoteSocket: string; setup: string }) => {
  const module = (path: string) => JSON.stringify(join(daemonSource, path))
  return `import {readFile} from "node:fs/promises";
import {createDaemonRuntime} from ${module("runtime/daemon-runtime.ts")};
import {openStateWriter} from ${module("state/state-writer.ts")};
import {createSessionHost} from ${module("sessions/session-host.ts")};
import {launchEnvironmentOf} from ${module("runtime/launch-environment.ts")};
import {startStationHosting} from ${module("stations/station-hosting.ts")};
import {ALL_ACCOUNTS_HERE} from ${module("test-support/accounts.ts")};
import {createStationChangeLog} from ${module("stations/station-change-log.ts")};
import {MAXIMUM_RECENT_STATION_VIEWS} from ${JSON.stringify(resolve(import.meta.dir, "../../packages/protocol/src/station-view-surface.ts"))};
import {NO_MODEL_DISCOVERY} from ${module("test-support/test-daemon.ts")};
import {createStationLoadService} from ${module("stations/station-load.ts")};
import {collectStationTransferSnapshot} from ${module("stations/station-discovery.ts")};
import {createRemoteStationCoordinator} from ${module("machines/remote-stations.ts")};
import {openSourcePublicationAuthority,createSourcePublicationRelay} from ${module("machines/remote-source-publication-relay.ts")};
import {createSnapshotMerger} from ${JSON.stringify(resolve(import.meta.dir, "../../packages/protocol/src/snapshot-merge.ts"))};
import {createStateSnapshotSource} from ${JSON.stringify(resolve(import.meta.dir, "../../apps/daemon/src/state/daemon-snapshot-projections.ts"))};
import {createDaemonChannelClient} from ${module("transport/daemon-channel-client.ts")};
import {startDaemonServer} from ${module("transport/daemon-server.ts")};
import {realClock,realTimers} from ${module("runtime/timers.ts")};
import {buildProcedures,makeActionProcedureResolver} from ${module("transport/procedures.ts")};
import {reconcileDaemonBeforeServing} from ${module("bootstrap/daemon-boot.ts")};
const paths=${JSON.stringify(paths)},runtime=createDaemonRuntime();
const writer=await openStateWriter({now:()=>Date.now(),scope:runtime.scope("writer"),stateDirectory:paths.state});
const sessions=createSessionHost({launchEnvironment:launchEnvironmentOf(process.env),randomId:()=>crypto.randomUUID(),clock:realClock,scope:runtime.scope("sessions"),writer,socketPath:paths.socket});
const changes=createStationChangeLog({scope:runtime.scope("services"),stateDirectory:paths.state,clock:realClock});
const merger=createSnapshotMerger({local:createStateSnapshotSource(writer)});runtime.own(()=>merger.stop(),"merger");
const authority=await openSourcePublicationAuthority({runtime,stateDirectory:paths.state,machineId:"local"});
const client=createDaemonChannelClient({timers:realTimers,now:realClock.now,socketPath:paths.remoteSocket,machineId:${JSON.stringify(peer)},requestTimeoutMs:5000});
const remote=createRemoteStationCoordinator({clock:realClock,log:{info:()=>{}},randomId:()=>crypto.randomUUID(),runtime,carries:{readFile:path=>readFile(path),requests:sessions.requests},stateDirectory:paths.state,merger,issuePublication:authority.issue,
collectSnapshot:directory=>collectStationTransferSnapshot(directory,runtime),
gateway:{resolve:async()=>({id:${JSON.stringify(peer)},label:"DevBox",deployDaemon:async()=>client,wrapAttach:command=>command}),stop:async()=>{}}});
let loads;
const hosting=startStationHosting({accounts:ALL_ACCOUNTS_HERE,timers:realTimers,recentViews:MAXIMUM_RECENT_STATION_VIEWS,randomId:()=>crypto.randomUUID(),runtime,modelDiscovery:NO_MODEL_DISCOVERY,leaseOpen:()=>false,writer,stateDirectory:paths.state,stationsRoot:paths.stations,carryRoots:[paths.setup],sessions,remoteStations:remote,changes,pollIntervalMs:0,
loadStation:(stationId,input,lease)=>loads.load({kind:"station",stationId},input,lease)});
runtime.own(()=>hosting.stop());sessions.wireHosting(hosting);
loads=createStationLoadService({timers:realTimers,runtime,stateDirectory:paths.state,stationsRoot:paths.stations,hosting,remoteExecution:true,verifyPublication:authority.verify,changes});
const relay=createSourcePublicationRelay({idleIntervalMs: 15_000, runtime,authority,machines:remote,loads,pollIntervalMs:50});
await reconcileDaemonBeforeServing({sourcePublications:loads,hosting,remoteHosting:undefined,sessions});await hosting.tick();
const procedures={...buildProcedures({sessions,loadStation:input=>loads.load({kind:"user"},input),drawStation:hosting.drawStation,actionTools:hosting.actionTools,reloadStation:hosting.reload,releaseMachinePin:hosting.releaseMachinePin,restartStation:hosting.restart}),
"test.tick":async()=>{await hosting.tick();return {}},
"test.carry":async()=>({history:await changes.history("carrier"),requests:(await sessions.requests.list({},{kind:"station",stationId:"carrier"})).requests})};
const server=await startDaemonServer({attachmentBackend:()=>{throw new Error("This daemon offers no terminal attachments.")},randomId:()=>crypto.randomUUID(),clock:{now:()=>performance.now(),...realTimers},scope:runtime.scope("services"),socketPath:paths.socket,writer,snapshots:merger,procedures,resolveProcedure:makeActionProcedureResolver(hosting.invokeAction)});runtime.own(()=>server.stop());
relay.start();console.log("ready");
let stopping;process.on("SIGTERM",()=>{stopping??=runtime.dispose().then(()=>process.exit(0),error=>{console.error(error);process.exit(1)})});
`
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex")
const subtreeDigest = (files: Record<string, string>) =>
  sha256(JSON.stringify({ files: Object.keys(files).sort().map(path => [path, sha256(files[path]!), false]) }))

test("a machine-side edit to a carried file travels back through stations.load into the owner's from, leaves History, and the next carry finds it equal; a concurrent owner edit is refused and the re-proposal lands", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "tend-carry-back-"))
  const ownerState = join(root, "mac-state"), ownerStations = join(root, "mac-stations"), remoteState = join(root, "dev-state"), remoteStations = join(root, "dev-stations")
  const ownerSocket = join(root, "mac.sock"), remoteSocket = join(root, "dev.sock"), setup = join(root, "setup"), script = join(root, "owner-daemon.ts")
  for (const path of [ownerState, ownerStations, remoteState, remoteStations, join(ownerStations, "carrier"), join(ownerStations, "workers"), join(setup, "pi", "agent")]) await mkdir(path, { recursive: true, mode: 0o700 })
  await writeFile(join(setup, ".tend-carry"), "pi/\n")
  await writeFile(join(setup, "pi", "agent", "lessons.md"), "lessons from the Mac")
  await writeFile(join(setup, "pi", "agent", "AGENTS.md"), "agents")
  await writeFile(join(ownerStations, "carrier", "tend.station.ts"), carrierSource(setup))
  await writeFile(join(ownerStations, "workers", "tend.station.ts"), `import {defineStation,local} from "tend"; ${terminal} export default defineStation({ starterBoard: "blank", childRoles: [], id:"workers",title:"Workers",machine:local({terminal})})`)
  await writeFile(script, ownerDaemonSource({ state: ownerState, stations: ownerStations, socket: ownerSocket, remoteSocket, setup }))
  const manifest = join(root, "artifact-manifest"); await writeFile(manifest, `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`, { mode: 0o600 })
  const children: { child: ReturnType<typeof Bun.spawn>; errors: Promise<string> }[] = []
  const start = async (argv: string[], socket: string) => {
    const child = Bun.spawn([process.execPath, ...argv], { stdout: "ignore", stderr: "pipe", stdin: "ignore" })
    const owned = { child, errors: new Response(child.stderr).text() }
    children.push(owned)
    const readyBy = Date.now() + 60_000
    while (Date.now() < readyBy) {
      const response = await fetch("http://tend.local/v1/health", { unix: socket }).catch(() => undefined)
      await response?.arrayBuffer()
      if (response?.ok) return
      if (child.exitCode !== null) throw new Error(`daemon exited ${child.exitCode}: ${(await owned.errors).slice(-2000)}`)
      await Bun.sleep(25)
    }
    throw new Error(`${argv[0]} did not become ready:\n${(await owned.errors).slice(-2000)}`)
  }
  const rpc = async (name: string, input: unknown, socket: string) => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, { unix: socket, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })
    const text = await response.text()
    return { status: response.status, text, value: text ? JSON.parse(text) : undefined }
  }
  const until = async <T>(what: string, probe: () => Promise<T | undefined>): Promise<T> => {
    const deadline = Date.now() + 90_000
    for (;;) {
      await rpc("test.tick", {}, ownerSocket)
      const found = await probe()
      if (found !== undefined) return found
      for (const { child, errors } of children) if (child.exitCode !== null) throw new Error(`a daemon exited ${child.exitCode} while waiting for ${what}:\n${(await errors).slice(-2000)}`)
      if (Date.now() > deadline) throw new Error(`${what} did not happen within 90 s`)
      await Bun.sleep(50)
    }
  }
  const slot = join(remoteState, "carried", "carrier", "setup")
  const slotText = (path: string) => readFile(join(slot, path), "utf8").catch(() => undefined)
  const ledgerSha = async (path: string) => {
    const ledger = await readFile(join(remoteState, "carried", "carrier", "setup.ledger.json"), "utf8").catch(() => undefined)
    return ledger === undefined ? undefined : (JSON.parse(ledger) as { files: { path: string; sha256: string }[] }).files.find(file => file.path === path)?.sha256
  }
  const propose = async (requestId: string, expectedSourceDigest: string) => {
    for (let attempt = 0; ; attempt++) {
      const answer = await rpc("actions.carrier.carryBack", { requestId, directory: join(slot, "pi", "agent"), expectedSourceDigest, invocationId: `${requestId}-${attempt}` }, remoteSocket)
      if (answer.status !== 500 || !/pending|busy/.test(answer.text)) return answer
      if (attempt > 1_000) throw new Error(`${requestId} stayed pending: ${answer.text}`)
      await Bun.sleep(50)
    }
  }
  try {
    await start([join(daemonSource, "bootstrap/daemon-sidecar.ts"), "--socket-path", remoteSocket, "--state-directory", remoteState,
      "--stations-directory", remoteStations, "--machine-id", peer, "--artifact-manifest-path", manifest], remoteSocket)
    await start([script], ownerSocket)
    await until("the first carry", async () => (await slotText("pi/agent/lessons.md")) === "lessons from the Mac" ? true : undefined)

    await writeFile(join(slot, "pi", "agent", "lessons.md"), "lessons the devbox learned")
    await writeFile(join(setup, "pi", "agent", "AGENTS.md"), "agents, revised on the Mac")
    const conflict = await until("the carry-conflict request", async () => {
      const { value } = await rpc("test.carry", {}, ownerSocket)
      return (value.requests as { kind: string; to: string; input: { files: { path: string }[] } }[]).find(request => request.kind === "carry-conflict")
    })
    expect(conflict.to).toBe("workers")
    expect(conflict.input.files.map(file => file.path)).toEqual(["pi/agent/lessons.md"])
    expect(await slotText("pi/agent/AGENTS.md")).toBe("agents, revised on the Mac")

    const macDigest = subtreeDigest({ "AGENTS.md": "agents, revised on the Mac", "lessons.md": "lessons from the Mac" })
    const landed = await propose("carry-back", macDigest)
    expect(landed.status, landed.text).toBe(200)
    expect(landed.value).toMatchObject({ stationId: "carrier", carried: { slot: "setup", path: "pi/agent", from: setup, files: 2 } })
    expect(await readFile(join(setup, "pi", "agent", "lessons.md"), "utf8")).toBe("lessons the devbox learned")
    const { value: afterLanding } = await rpc("test.carry", {}, ownerSocket)
    expect(afterLanding.history[0]).toMatchObject({ subject: "Keep the lessons the devbox learned", carried: { slot: "setup", path: "pi/agent", from: setup },
      files: { added: [], changed: ["pi/agent/lessons.md"], removed: [] }, author: { kind: "user" } })
    await until("the next carry finds the machine's file equal", async () =>
      (await ledgerSha("pi/agent/lessons.md")) === sha256("lessons the devbox learned") ? true : undefined)

    await writeFile(join(setup, "pi", "agent", "lessons.md"), "lessons the Mac rewrote")
    await writeFile(join(slot, "pi", "agent", "lessons.md"), "a second devbox lesson")
    const stale = await propose("stale", subtreeDigest({ "AGENTS.md": "agents, revised on the Mac", "lessons.md": "lessons the devbox learned" }))
    expect(stale.status).not.toBe(200)
    expect(stale.text).toContain("expected-source")
    expect(await readFile(join(setup, "pi", "agent", "lessons.md"), "utf8")).toBe("lessons the Mac rewrote")
    const reproposed = await propose("re-proposed", subtreeDigest({ "AGENTS.md": "agents, revised on the Mac", "lessons.md": "lessons the Mac rewrote" }))
    expect(reproposed.status, reproposed.text).toBe(200)
    expect(await readFile(join(setup, "pi", "agent", "lessons.md"), "utf8")).toBe("a second devbox lesson")
  } finally {
    for (const { child } of children.reverse()) {
      child.kill("SIGTERM")
      await Promise.race([child.exited, Bun.sleep(8_000).then(() => { child.kill("SIGKILL") })])
    }
    await rm(root, { recursive: true, force: true })
  }
}, 240_000)
