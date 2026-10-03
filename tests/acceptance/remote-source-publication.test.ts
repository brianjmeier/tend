/** Two owned daemon processes and their real Unix transport; no installed app or SSH host. */
import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import type { StationLoadReceipt } from "../../packages/tend/src/index"
import { STATE_DOCUMENT_FILENAME } from "../../apps/daemon/src/state/state-writer"

const daemonSource = resolve(import.meta.dir, "../../apps/daemon/src")
/* The mac authority's grant limit for the round trip: the fewest grants
   that leave room for the published child, the live generation and the
   next one, so the generations run the authority at its limit. */
const DEFAULT_TEST_GRANTS = 4
/* The round trip's hang bound. Publication waits finish on a terminal
   response or daemon exit, while this test timeout catches a live daemon
   that never progresses. The default six-generation run has taken 163 s
   alone, so loaded five-shard CI gets a six-minute bound. The full-size
   opt-in run (TEND_TEST_PUBLICATION_GENERATIONS=260) keeps fifteen minutes. */
const publicationRoundTripBudgetMs = process.env.TEND_TEST_PUBLICATION_GENERATIONS === undefined ? 360_000 : 900_000
const peer = "brian@dev.internal"
const terminal = 'const terminal={id:"fake",spawn:()=>({result:Promise.resolve("one"),retire:async()=>{}}),alive:async()=>true,kill:async()=>{},attach:()=>({argv:["fake"]})};'
const childSource = `import {defineStation,ssh} from "tend"; ${terminal} let calls=0;
export default defineStation({id:"published-child",title:"Published Child",machine:ssh({host:"dev-brian",terminal}),actions:{version:{description:"Read active generation",input:{},async run(){return {version:"captured-before-offline",calls:++calls}}}}})`
const authorSource = (directory: string) => `import {defineStation,ssh} from "tend";
import {mkdir,writeFile} from "node:fs/promises"; import {join} from "node:path"; import {createHash} from "node:crypto";
${terminal}
const directory=${JSON.stringify(directory)}, originalSource=${JSON.stringify(childSource)};
export default defineStation({id:"author",title:"Author",machine:ssh({host:"dev-brian",terminal}),actions:{publish:{description:"Publish authored source",input:{requestId:{type:"string"},write:{type:"boolean"},destinationName:{type:"string"},version:{type:"string",optional:true},local:{type:"boolean",optional:true},replacement:{type:"object",optional:true,properties:{expectedStationId:{type:"string"},expectedSourceDigest:{type:"string"}}}},async run(tend,input){
let source=originalSource.replace("captured-before-offline",input.version??"captured-before-offline");
if(input.local)source=source.replace("defineStation,ssh","defineStation,local").replace('ssh({host:"dev-brian",terminal})','local({terminal})');
const expectedManifest={version:1,files:[{path:"tend.station.ts",byteLength:Buffer.byteLength(source),sha256:createHash("sha256").update(source).digest("hex")}]};
if(input.write){await mkdir(directory,{recursive:true});await writeFile(join(directory,"tend.station.ts"),source)}
return tend.stations.load({requestId:input.requestId,source:{machine:${JSON.stringify(peer)},directory,expectedManifest},destinationName:input.destinationName,operation:input.replacement?{kind:"replace",...input.replacement}:{kind:"create"},...(input.replacement?{change:{subject:"Replace the published child in place",body:"Acceptance: the authored replacement carries its change message."}}:{})})
}}}})`

const configurationDaemonSource = (paths: { state: string; stations: string; socket: string; remoteSocket: string; loseAck: string; lostAck: string; interruptRetirement: string; retired: string; holdRelay: string; relayHeld: string }) => {
  const module = (path: string) => JSON.stringify(join(daemonSource, path))
  return `import {existsSync} from "node:fs"; import {mkdir,writeFile,unlink} from "node:fs/promises"; import {join} from "node:path";
import {createDaemonRuntime} from ${module("runtime/daemon-runtime.ts")};
import {openStateWriter} from ${module("state/state-writer.ts")};
import {createSessionHost} from ${module("sessions/session-host.ts")};
import {startStationHosting} from ${module("stations/station-hosting.ts")};
import {NO_MODEL_DISCOVERY} from ${module("test-support/test-daemon.ts")};
import {createStationLoadService} from ${module("stations/station-load.ts")};
import {collectStationTransferSnapshot} from ${module("stations/station-discovery.ts")};
import {createRemoteStationCoordinator} from ${module("machines/remote-stations.ts")};
import {openSourcePublicationAuthority,createSourcePublicationRelay} from ${module("machines/remote-source-publication-relay.ts")};
import {createSnapshotMerger} from ${module("state/snapshot-merge.ts")};
import {createDaemonChannelClient} from ${module("transport/daemon-channel-client.ts")};
import {isMachineUnavailable} from ${module("machines/machine-failures.ts")};
import {startDaemonServer} from ${module("transport/daemon-server.ts")};
import {realTimers} from ${module("runtime/timers.ts")};
import {buildProcedures,makeActionProcedureResolver} from ${module("transport/procedures.ts")};
import {reconcileDaemonBeforeServing} from ${module("bootstrap/daemon-boot.ts")};
const paths=${JSON.stringify(paths)},runtime=createDaemonRuntime();
const writer=await openStateWriter({ scope: runtime.scope("writer"),stateDirectory:paths.state});
const sessions=createSessionHost({randomId:()=>crypto.randomUUID(),clock:{now:()=>Date.now(),timers:realTimers},scope:runtime.scope("sessions"),writer,socketPath:paths.socket});
const merger=createSnapshotMerger({local:writer});runtime.own(()=>merger.stop(),"merger");
const authority=await openSourcePublicationAuthority({runtime,stateDirectory:paths.state,machineId:"local",limits:{grants:Number(process.env.TEND_TEST_PUBLICATION_GRANTS??${DEFAULT_TEST_GRANTS})}});
const client=createDaemonChannelClient({socketPath:paths.remoteSocket,machineId:${JSON.stringify(peer)},requestTimeoutMs:5000,fetch:async(url,init)=>{
const response=await fetch(url,init);
if(String(url).endsWith("/source-publications.settle")&&existsSync(paths.loseAck)){await response.arrayBuffer();await unlink(paths.loseAck);await writeFile(paths.lostAck,"settled");throw new Error("injected lost settlement acknowledgement")}
return response}});
let generationSnapshot;const remote=createRemoteStationCoordinator({runtime,stateDirectory:paths.state,merger,issuePublication:authority.issue,collectSnapshot:directory=>generationSnapshot?.directory===directory?generationSnapshot.snapshot:collectStationTransferSnapshot(directory,runtime),
gateway:{resolve:async()=>({id:${JSON.stringify(peer)},label:"DevBox",deployDaemon:async()=>client,wrapAttach:command=>command}),stop:async()=>{}}});
const retirePublication=remote.retirePublication;
remote.retirePublication=async stationId=>{await retirePublication(stationId);if(existsSync(paths.interruptRetirement)){await unlink(paths.interruptRetirement);await writeFile(paths.retired,"retired-before-exchange");throw new Error("injected failure after remote retirement before source exchange")}};
let loads;
const hosting=startStationHosting({runtime,modelDiscovery:NO_MODEL_DISCOVERY,writer,stateDirectory:paths.state,stationsRoot:paths.stations,sessions,remoteStations:remote,pollIntervalMs:0,
loadStation:(stationId,input,lease)=>loads.load({kind:"station",stationId},input,lease)});
runtime.own(()=>hosting.stop());sessions.wireHosting(hosting);
loads=createStationLoadService({runtime,stateDirectory:paths.state,stationsRoot:paths.stations,hosting,remoteExecution:true,verifyPublication:authority.verify});
const pauseFor=(ms,signal)=>new Promise((resolve,reject)=>{if(signal.aborted)return reject(signal.reason);const abort=()=>{clearTimeout(timer);reject(signal.reason)},timer=setTimeout(()=>{signal.removeEventListener("abort",abort);resolve()},ms);signal.addEventListener("abort",abort,{once:true})});
const relayWait=async(ms,signal)=>{await pauseFor(ms,signal);if(!existsSync(paths.holdRelay))return;await writeFile(paths.relayHeld,"between-passes");try{while(existsSync(paths.holdRelay))await pauseFor(5,signal)}finally{await unlink(paths.relayHeld).catch(()=>{})}};
const relay=createSourcePublicationRelay({runtime,authority,machines:remote,loads,pollIntervalMs:50,wait:relayWait});
await reconcileDaemonBeforeServing({sourcePublications:loads,hosting,remoteHosting:undefined,sessions});await hosting.tick();
const procedures={...buildProcedures({sessions,loadStation:input=>loads.load({kind:"user"},input),drawStation:hosting.drawStation,actionTools:hosting.actionTools,reloadStation:hosting.reload,releaseMachinePin:hosting.releaseMachinePin}),
"test.publication-generations":async input=>{const count=input.count,startOrdinal=input.startOrdinal,directory=join(paths.state,"generation-source"),started=Date.now();await mkdir(directory,{recursive:true});
for(let ordinal=startOrdinal;ordinal<startOrdinal+count;ordinal++){const source=${JSON.stringify(childSource.replace("published-child", "generation-cycle"))}.replace("captured-before-offline","generation-"+ordinal);await writeFile(join(directory,"tend.station.ts"),source);await Bun.sleep(2);
/* A channel deadline can leave a committed activation with its answer retained.
   Repeat the same invocation ID; sync may itself return after a channel loss,
   in which case publicationReceipt reports that no update is ready yet. */
const snapshot=await collectStationTransferSnapshot(directory,runtime);generationSnapshot={directory,snapshot};const transient=error=>error instanceof Error&&(error.message.startsWith("Publication permissions are full")||error.message.includes("Publication authority reconciliation is busy")||error.message==='The station "generation-cycle" has no update ready to reload.'||isMachineUnavailable(error,${JSON.stringify(peer)}));
await writeFile(join(paths.state,"generation-progress"),JSON.stringify({ordinal,stage:"started"}));let activated;while(!activated){try{await remote.syncStation({directoryName:"generation-cycle",directory,stationId:"generation-cycle",title:"Generation cycle",host:"dev-brian",terminalId:"fake",fingerprint:snapshot.fingerprint.whole});activated=await remote.publicationReceipt("generation-cycle",snapshot.fingerprint.whole,"generation-"+ordinal)}catch(error){if(!transient(error))throw new Error('generation '+ordinal+' activation: '+(error instanceof Error?error.message:String(error)));await writeFile(join(paths.state,"generation-progress"),JSON.stringify({ordinal,stage:"retrying",reason:error.message,connectionReason:error.reason}));await Bun.sleep(20)}}
if(activated.fingerprint!==snapshot.fingerprint.whole)throw new Error('generation '+ordinal+' activated another fingerprint');await writeFile(join(paths.state,"generation-progress"),JSON.stringify({ordinal,stage:"activated",elapsedMs:Date.now()-started}));}
return {...authority.inspect(),activations:count,elapsedMs:Date.now()-started}}};
await relay.pollOnce().catch(()=>{});
const server=await startDaemonServer({ randomId:()=>crypto.randomUUID(),clock:{now:()=>performance.now(),timers:realTimers},scope:runtime.scope("services"),socketPath:paths.socket,writer,snapshots:merger,procedures,resolveProcedure:makeActionProcedureResolver(hosting.invokeAction)});runtime.own(()=>server.stop());
relay.start();console.log("ready");
let stopping;process.on("SIGTERM",()=>{stopping??=runtime.dispose().then(()=>process.exit(0),error=>{console.error(error);process.exit(1)})});
`
}

test("offline authored publication survives two daemon restarts and a lost acknowledgement with actual remote activation", async () => {
  /* Leave enough of the test's existing timeout for owned-daemon cleanup and
     diagnostics, without giving any individual publication phase a new limit. */
  const diagnosticDeadline = Date.now() + publicationRoundTripBudgetMs - 20_000
  const root = await mkdtemp(join(await realpath(tmpdir()), "tend-round-trip-"))
  const macState = join(root, "mac-state"), macStations = join(root, "mac-stations"), remoteState = join(root, "dev-state"), remoteStations = join(root, "dev-stations")
  const macSocket = join(root, "mac.sock"), remoteSocket = join(root, "dev.sock"), authoring = join(root, "dev-authoring")
  const loseAck = join(root, "lose-ack"), lostAck = join(root, "lost-ack"), worker = join(root, "configuration-daemon.ts")
  const interruptRetirement = join(root, "interrupt-retirement"), retired = join(root, "retired")
  const holdRelay = join(root, "hold-relay"), relayHeld = join(root, "relay-held")
  for (const path of [macState, macStations, remoteState, remoteStations, join(macStations, "author"), join(macStations, "session-holder")]) await mkdir(path, { mode: 0o700 })
  await writeFile(join(macStations, "author", "tend.station.ts"), authorSource(authoring))
  await writeFile(join(macStations, "session-holder", "tend.station.ts"), `import {defineStation,local} from "tend"; ${terminal} export default defineStation({id:"session-holder",title:"Session Holder",machine:local({terminal})})`)
  await writeFile(worker, configurationDaemonSource({ state: macState, stations: macStations, socket: macSocket, remoteSocket, loseAck, lostAck, interruptRetirement, retired, holdRelay, relayHeld }))
  const manifest = join(root, "artifact-manifest"); await writeFile(manifest, `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`, { mode: 0o600 })
  type Owned = { name: string; child: ReturnType<typeof Bun.spawn>; output: Promise<string>; errors: Promise<string>; stop(): Promise<void> }
  const owned = new Set<Owned>()
  const start = async (argv: string[], socket: string): Promise<Owned> => {
    const child = Bun.spawn([process.execPath, ...argv], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
    const output = new Response(child.stdout).text(), errors = new Response(child.stderr).text()
    const processOwner: Owned = { name: socket === macSocket ? "mac" : "devbox", child, output, errors, stop: async () => {
      if (!owned.has(processOwner)) return
      child.kill("SIGTERM")
      const exited = await Promise.race([child.exited, Bun.sleep(8000).then(() => undefined)])
      if (exited === undefined) { child.kill("SIGKILL"); await child.exited }
      owned.delete(processOwner); await output; const stderr = await errors
      if (exited !== 0) throw new Error(`${argv[0]!.split("/").at(-1)} exited ${String(exited)} (${child.signalCode ?? "no signal"}) on stop:\n${stderr.slice(-4000)}`)
    } }
    owned.add(processOwner)
    /* The mac fixture reconciles and polls the devbox once before it serves,
       and that poll is bounded by the channel client's request timeout, so
       readiness waits well past one timed-out round trip. */
    const readyBy = Date.now() + 60_000
    while (Date.now() < readyBy) {
      const response = await fetch("http://tend.local/v1/health", { unix: socket }).catch(() => undefined)
      if (response?.ok) { await response.arrayBuffer(); await Bun.sleep(25); return processOwner }
      await response?.arrayBuffer()
      if (child.exitCode !== null) throw new Error(`daemon exited ${child.exitCode}: ${await errors}`)
      await Bun.sleep(25)
    }
    child.kill("SIGKILL"); await child.exited; owned.delete(processOwner)
    throw new Error(`${argv[0]!.split("/").at(-1)} did not become ready within 60 s:\n${(await errors).slice(-2000)}`)
  }
  const startRemote = () => start([join(daemonSource, "bootstrap/daemon-sidecar.ts"), "--socket-path", remoteSocket, "--state-directory", remoteState,
    "--stations-directory", remoteStations, "--machine-id", peer, "--artifact-manifest-path", manifest], remoteSocket)
  const startMac = () => start([worker], macSocket)
  /* A daemon that never answers is a failure with a name, not a 15-minute
     wait: every call is bounded well above the slowest honest answer (a
     generation batch takes about a second). Bun's unix fetch ignores an
     abort signal, so the bound is a race. */
  const rpc = async (name: string, input: unknown, headers: Record<string, string> = {}, socket = remoteSocket) => {
    const where = `rpc ${name} on ${socket === macSocket ? "mac" : "devbox"}`
    const answer = fetch(`http://tend.local/v1/rpc/${name}`, { unix: socket, method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(input) })
      .catch(error => { throw new Error(`${where} failed: ${error instanceof Error ? error.message : String(error)}`, { cause: error }) })
    const response = await Promise.race([answer, Bun.sleep(60_000).then(() => { throw new Error(`${where} did not answer within 60 s`) })])
    const text = await response.text()
    return { status: response.status, text, value: text ? JSON.parse(text) : undefined }
  }
  class ConvergenceTimeout extends Error {}
  const safeDetail = (value: string) => value
    .replace(/\b(?:[a-f0-9]{32,}|[A-Za-z0-9_-]{48,})\b/gi, "[redacted]")
    .replace(/(credential|authorization|token|secret)(["']?\s*[:=]\s*["']?)[^\s,"'}]+/gi, "$1$2[redacted]")
    .slice(0, 600)
  const authoritySummary = async (directory: string) => {
    const read = async (name: string) => {
      try { return JSON.parse(await readFile(join(directory, name), "utf8")) as Record<string, unknown> }
      catch { return undefined }
    }
    const authority = await read("source-publication-authority.json")
    const pending = await read("source-publication-authority.pending.json")
    return { present: authority !== undefined, nextOrdinal: typeof authority?.nextOrdinal === "number" ? authority.nextOrdinal : undefined,
      issued: Array.isArray(authority?.issued) ? authority.issued.length : undefined,
      received: Array.isArray(authority?.received) ? authority.received.length : undefined,
      pending: pending === undefined ? "absent" : { kind: typeof pending.kind === "string" && /^[a-z-]{1,32}$/.test(pending.kind) ? pending.kind : "unknown",
        forPeer: pending.machineId === peer } }
  }
  const convergenceTimeout = async (phase: string, last?: { status: number; text: string }, attempts?: number) =>
    new ConvergenceTimeout(`${phase} did not converge; attempts=${attempts ?? 0}; last=${last ? `${last.status} ${safeDetail(last.text)}` : "none"}; authority=${JSON.stringify({ mac: await authoritySummary(macState), devbox: await authoritySummary(remoteState) })}`)
  const publication = { requestId: "offline-request", write: true, destinationName: "not-known-at-deployment" }
  try {
    let devbox = await startRemote(), mac = await startMac()
    const whileDaemonsAlive = async <T>(work: Promise<T>): Promise<T> => {
      const currentMac = mac, currentDevbox = devbox
      const exited = (owner: Owned, name: string) => owner.child.exited.then(code => {
        throw new Error(`${name} daemon exited ${code} while waiting for publication`)
      })
      return Promise.race([work, exited(currentMac, "mac"), exited(currentDevbox, "devbox")])
    }
    /* A 500 means custody is still progressing on the relay. Keep the last
       answer so a stalled relay names the request and its durable authority
       state before the whole-test timeout loses the fixture. */
    const awaitPublication = async (input: Record<string, unknown>, invocationId: (attempt: number) => string, intervalMs: number) => {
      let last: Awaited<ReturnType<typeof rpc>> | undefined
      for (let attempt = 0;; attempt++) {
        if (Date.now() >= diagnosticDeadline) throw await convergenceTimeout(`publication ${String(input.requestId)}`, last, attempt)
        last = await whileDaemonsAlive(rpc("actions.author.publish", { ...input, invocationId: invocationId(attempt) }))
        if (last.status !== 500) return last
        await whileDaemonsAlive(Bun.sleep(intervalMs))
      }
    }
    /* The mac's relay polls the devbox's custody every 50 ms, and a publish
       that lands inside a pass is told "Publication custody is busy" (500).
       A lone publish whose answer is the finding is made between passes:
       the relay is held in its pause (the fixture writes `relayHeld` once
       its pass has ended), the one call is made with its own invocation
       id, and the relay is released. */
    const answered = async (input: Record<string, unknown>, invocationId: string) => {
      const untilMarker = async (present: boolean, last?: Awaited<ReturnType<typeof rpc>>) => {
        while ((await Bun.file(relayHeld).exists()) !== present) {
          if (mac.child.exitCode !== null) throw new Error(`the mac daemon exited ${mac.child.exitCode} while its relay was held:\n${(await mac.errors).slice(-2000)}`)
          if (Date.now() >= diagnosticDeadline) throw await convergenceTimeout(`relay ${present ? "hold" : "release"} marker for ${invocationId}`, last)
          await Bun.sleep(5)
        }
      }
      await writeFile(holdRelay, "held")
      let answer: Awaited<ReturnType<typeof rpc>> | undefined
      try {
        await untilMarker(true)
        answer = await rpc("actions.author.publish", { ...input, invocationId })
        return answer
      } finally {
        await rm(holdRelay, { force: true })
        await untilMarker(false, answer)
      }
    }
    await mac.stop()
    const pending = await rpc("actions.author.publish", { ...publication, invocationId: "first-attempt" })
    expect(pending.status, pending.text).toBe(500)
    expect(JSON.parse(await readFile(join(remoteState, STATE_DOCUMENT_FILENAME), "utf8")).invocations['["user","first-attempt"]']).toBeUndefined()
    const custody = (await readdir(join(remoteState, "source-publications"))).filter(name => name.startsWith("request-"))
    expect(custody).toHaveLength(1)
    await rm(authoring, { recursive: true })
    await devbox.stop(); devbox = await startRemote()
    expect((await rpc("actions.author.publish", { ...publication, write: false, invocationId: "still-offline" })).status).toBe(500)
    const claimed = await rpc("source-publications.list", { ownerId: "claimed", peerMachineId: peer })
    expect(claimed.status).toBe(400)
    await writeFile(loseAck, "armed")
    mac = await startMac()
    const completed = await awaitPublication({ ...publication, write: false }, attempt => `receipt-${attempt}`, 50)
    expect(completed.status, completed.text).toBe(200)
    const receipt = completed.value as StationLoadReceipt
    expect(receipt).toMatchObject({ requestId: publication.requestId, stationId: "published-child", destinationName: publication.destinationName,
      activation: { machine: peer }, viewStatus: "absent" })
    expect(await readFile(join(macStations, publication.destinationName, "tend.station.ts"), "utf8")).toBe(childSource)
    const activated = JSON.parse(await readFile(join(remoteStations, "published-child", ".tend-host.json"), "utf8"))
    expect(receipt.activation).toEqual({ machine: peer, fingerprint: activated.fingerprint, revision: activated.activatedRevision })
    expect(await readFile(lostAck, "utf8")).toBe("settled")
    expect((await rpc("actions.published-child.version", {})).value).toEqual({ version: "captured-before-offline", calls: 1 })
    const replayWithoutActivation = await answered({ ...publication, write: false }, "replay-without-activation")
    expect(replayWithoutActivation.status, replayWithoutActivation.text).toBe(200)
    expect(replayWithoutActivation.value).toEqual(receipt)
    expect((await rpc("actions.published-child.version", {})).value).toEqual({ version: "captured-before-offline", calls: 2 })
    await mac.stop(); await devbox.stop(); devbox = await startRemote(); mac = await startMac()
    const bothRestarted = await awaitPublication({ ...publication, write: false }, attempt => attempt === 0 ? "both-restarted" : `both-restarted-${attempt - 1}`, 25)
    expect(bothRestarted.status, bothRestarted.text).toBe(200)
    expect(bothRestarted.value).toEqual(receipt)
    const changed = await answered({ ...publication, write: false, destinationName: "different" }, "changed-input")
    expect(changed.status, changed.text).toBe(400); expect(changed.text).toContain("different input")
    await mkdir(authoring); await writeFile(join(authoring, "tend.station.ts"), childSource.replace("captured-before-offline", "changed-after-intent"))
    const changedBytes = await answered({ ...publication, requestId: "new-changed-source", write: false }, "changed-source")
    expect(changedBytes.status, changedBytes.text).toBe(400); expect(changedBytes.text).toContain("expected")
    expect((await readdir(join(remoteState, "source-publications"))).filter(name => name.startsWith("request-"))).toHaveLength(1)
    const replace = async (previous: StationLoadReceipt, requestId: string, version: string, local = false) => {
      const replacement = { ...publication, requestId, version, local, replacement: { expectedStationId: previous.stationId, expectedSourceDigest: previous.sourceDigest } }
      if (local) await writeFile(interruptRetirement, "armed")
      let answer = await whileDaemonsAlive(rpc("actions.author.publish", { ...replacement, invocationId: `${requestId}-start` }))
      if (local) {
        /* The mac's relay takes the request up on its own poll and retires
           the remote activation before the exchange it was told to fail.
           That is background work on a real daemon; wait for its marker and
           stop at once if the daemon dies instead. */
        while (!(await Bun.file(retired).exists())) {
          if (mac.child.exitCode !== null) throw new Error(`the mac daemon exited ${mac.child.exitCode} before retiring the remote activation:\n${(await mac.errors).slice(-2000)}`)
          if (Date.now() >= diagnosticDeadline) throw await convergenceTimeout(`remote retirement marker for ${requestId}`, answer)
          await Bun.sleep(25)
        }
        expect(await readFile(retired, "utf8")).toBe("retired-before-exchange")
        expect((await rpc("actions.published-child.version", {})).status).toBe(400)
        await mac.stop(); mac = await startMac()
      }
      if (answer.status === 500) answer = await awaitPublication({ ...replacement, write: false }, attempt => `${requestId}-${attempt}`, 50)
      if (answer.status !== 200) {
        throw new Error(`replacement ${requestId} returned status ${answer.status}`)
      }
      return { input: replacement, receipt: answer.value as StationLoadReceipt }
    }
    const remoteReplacement = await replace(receipt, "remote-replace", "remote-replacement")
    expect(remoteReplacement.receipt.activation.machine).toBe(peer)
    expect((await rpc("actions.published-child.version", {})).value).toEqual({ version: "remote-replacement", calls: 1 })
    const identicalRemote = await replace(remoteReplacement.receipt, "identical-remote", "remote-replacement")
    expect(identicalRemote.receipt.activation).toEqual(remoteReplacement.receipt.activation)
    expect((await rpc("actions.published-child.version", {})).value).toEqual({ version: "remote-replacement", calls: 2 })
    const localReplacement = await replace(remoteReplacement.receipt, "local-replace", "local-replacement", true)
    expect(localReplacement.receipt.activation.machine).toBe("local")
    expect((await rpc("actions.published-child.version", {}, {}, macSocket)).value).toEqual({ version: "local-replacement", calls: 1 })
    expect((await rpc("actions.published-child.version", {})).status).toBe(400)
    const returnedRemote = await replace(localReplacement.receipt, "return-remote", "returned-remote")
    expect(returnedRemote.receipt.activation.machine).toBe(peer)
    expect((await rpc("actions.published-child.version", {})).value).toEqual({ version: "returned-remote", calls: 1 })
    expect((await rpc("actions.published-child.version", {}, {}, macSocket)).status).toBe(400)
    const stale = { ...returnedRemote.input, requestId: "stale-expectation", write: false,
      replacement: { expectedStationId: receipt.stationId, expectedSourceDigest: receipt.sourceDigest } }
    const refusal = await awaitPublication(stale, attempt => attempt === 0 ? "stale-start" : `stale-${attempt - 1}`, 25)
    expect(refusal.status).toBe(400); expect(refusal.text).toContain("expected-source")
    await mac.stop(); await devbox.stop(); devbox = await startRemote(); mac = await startMac()
    for (const completed of [remoteReplacement, identicalRemote, localReplacement, returnedRemote]) {
      const historical = await awaitPublication({ ...completed.input, write: false }, attempt => attempt === 0 ? `historical-${completed.input.requestId}` : `historical-${completed.input.requestId}-${attempt - 1}`, 25)
      expect(historical.status, historical.text).toBe(200)
      expect(historical.value).toEqual(completed.receipt)
    }
    const historicalRefusal = await awaitPublication(stale, attempt => attempt === 0 ? "historical-refusal" : `historical-refusal-${attempt - 1}`, 25)
    expect(historicalRefusal.status, historicalRefusal.text).toBe(400)
    expect(historicalRefusal.value).toEqual(refusal.value)
    /* Every generation is a real activation on the sidecar — a station build —
       so the round trip crosses the authority's grant limit at a small limit
       by default (4 grants, 6 generations): more grants are issued over the
       run than the limit holds at once, so each generation's grant comes
       from a retired one. The 256-grant inventory itself is proven in
       remote-source-publication-authority.test.ts; the full-size proof is
       TEND_TEST_PUBLICATION_GRANTS=256 TEND_TEST_PUBLICATION_GENERATIONS=260
       and takes about eleven minutes. */
    const grantLimit = Number(process.env.TEND_TEST_PUBLICATION_GRANTS ?? DEFAULT_TEST_GRANTS)
    const generationCount = Number(process.env.TEND_TEST_PUBLICATION_GENERATIONS ?? 6)
    let liveSession: Awaited<ReturnType<typeof rpc>> | undefined, archivedSession: Awaited<ReturnType<typeof rpc>> | undefined
    let activations = 0, generations: Awaited<ReturnType<typeof rpc>> | undefined
    /* At least two batches, so the sessions spawned after the first live
       through the rest; at most ten generations per call. */
    const batchSize = Math.min(10, Math.ceil(generationCount / 2))
    for (let startOrdinal = 1; startOrdinal <= generationCount; startOrdinal += batchSize) {
      const batchCount = Math.min(batchSize, generationCount - startOrdinal + 1)
      try {
        generations = await Promise.race([
          rpc("test.publication-generations", { count: batchCount, startOrdinal }, {}, macSocket),
          devbox.child.exited.then(async code => { throw new Error(`devbox exited ${code} during generation batch:\n${await devbox.errors}`) }),
          mac.child.exited.then(async code => { throw new Error(`mac exited ${code} during generation batch:\n${await mac.errors}`) }),
        ])
      } catch (error) {
        const progress = await readFile(join(macState, "generation-progress"), "utf8").catch(() => "no generation started")
        throw new Error(`generation batch ${startOrdinal} stopped at ${progress}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
      }
      expect(generations.status, `generation batch ${startOrdinal}: ${generations.text}`).toBe(200)
      expect(JSON.parse(await readFile(join(macState, "generation-progress"), "utf8"))).toMatchObject({ ordinal: startOrdinal + batchCount - 1, stage: "activated" })
      activations += generations.value.activations
      if (startOrdinal === 1) {
        liveSession = await rpc("sessions.spawn", { stationId: "session-holder", displayName: "Live through generations", launch: { executable: "/bin/true", args: [] } }, {}, macSocket)
        expect(liveSession.status, liveSession.text).toBe(200)
        archivedSession = await rpc("sessions.spawn", { stationId: "session-holder", displayName: "Archived through generations", launch: { executable: "/bin/true", args: [] } }, {}, macSocket)
        expect(archivedSession.status, archivedSession.text).toBe(200)
        expect((await rpc("sessions.archive", { id: archivedSession.value.id }, {}, macSocket)).status).toBe(200)
        expect((await rpc("sessions.attach", { id: liveSession.value.id }, {}, macSocket)).status).toBe(200)
      }
    }
    if (generationCount > 256) expect(generations!.value.nextOrdinal).toBeGreaterThan(256)
    expect(activations).toBe(generationCount)
    /* The limit was crossed: more grants issued than it holds, never more held. */
    expect(generations!.value.nextOrdinal - 1).toBeGreaterThan(grantLimit)
    expect(generations!.value.issued).toBeLessThanOrEqual(grantLimit)
    expect(generations!.value.issued).toBeLessThanOrEqual(256)
    const remoteAuthority = JSON.parse(await readFile(join(remoteState, "source-publication-authority.json"), "utf8"))
    expect(remoteAuthority.received.length).toBeLessThanOrEqual(256)
    expect((await rpc("actions.generation-cycle.version", {}, {}, remoteSocket)).value).toEqual({ version: `generation-${generationCount}`, calls: 1 })
    expect((await rpc("sessions.attach", { id: liveSession!.value.id }, {}, macSocket)).status).toBe(200)
    expect((await rpc("sessions.archived", {}, {}, macSocket)).value.sessions.some((session: { id: string }) => session.id === archivedSession!.value.id)).toBe(true)
    await mac.stop(); await devbox.stop(); devbox = await startRemote(); mac = await startMac()
    const recoveredGeneration = await rpc("test.publication-generations", { count: 1, startOrdinal: generationCount }, {}, macSocket)
    expect(recoveredGeneration.status, recoveredGeneration.text).toBe(200)
    const restartedGeneration = await rpc("actions.generation-cycle.version", {}, {}, remoteSocket)
    expect(restartedGeneration.status, restartedGeneration.text).toBe(200)
    expect(restartedGeneration.value).toEqual({ version: `generation-${generationCount}`, calls: 1 })
    expect((await rpc("sessions.attach", { id: liveSession!.value.id }, {}, macSocket)).status).toBe(200)
    expect((await rpc("sessions.archived", {}, {}, macSocket)).value.sessions.some((session: { id: string }) => session.id === archivedSession!.value.id)).toBe(true)
    expect((await answered({ ...returnedRemote.input, write: false }, "post-generations-replay")).value).toEqual(returnedRemote.receipt)
  } catch (error) {
    /* The body's failure is the finding; a daemon that also refused to stop
       is reported beside it, never instead of it. */
    const survivors = [...owned]
    const results = await Promise.allSettled(survivors.map(process => process.stop()))
    const cleanup = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
    const finding = error instanceof ConvergenceTimeout
      ? new ConvergenceTimeout(`${error.message}; daemon stderr=${JSON.stringify(await Promise.all(survivors.map(async process => ({
          name: process.name,
          lines: (await process.errors).split("\n").filter(line => /source publication|relay pass failed|station load|error:/i.test(line)).slice(-8).map(safeDetail),
        }))))}`)
      : error
    throw cleanup.length ? new AggregateError([finding, ...cleanup], "The round trip failed and a daemon did not stop cleanly.") : finding
  } finally {
    const results = await Promise.allSettled([...owned].map(process => process.stop()))
    await rm(root, { recursive: true })
    const errors = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
    if (errors.length) throw new AggregateError(errors, "Owned daemon cleanup failed.")
  }
}, publicationRoundTripBudgetMs)

test("two authority-owner processes stress 300 storage transitions", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "tend-authority-generations-"))
  const localState = join(root, "local"), remoteState = join(root, "remote"), worker = join(root, "authority-worker.ts")
  await mkdir(localState, { mode: 0o700 }); await mkdir(remoteState, { mode: 0o700 })
  const authorityModule = JSON.stringify(join(daemonSource, "machines/remote-source-publication-authority.ts"))
  const runtimeModule = JSON.stringify(join(daemonSource, "runtime/daemon-runtime.ts"))
  await writeFile(worker, `import {createInterface} from "node:readline";
import {createDaemonRuntime} from ${runtimeModule};import {openSourcePublicationAuthority} from ${authorityModule};
const runtime=createDaemonRuntime(),authority=await openSourcePublicationAuthority({runtime,stateDirectory:process.argv[2],machineId:process.argv[3]});
for await(const line of createInterface({input:process.stdin})){const message=JSON.parse(line);try{let result;
if(message.method==="owner")result=authority.owner();else if(message.method==="register")result=await authority.registerOwner(message.input);
else if(message.method==="issue")result=await authority.issue(message.peer,message.stationId,message.generation);
else if(message.method==="accept")result=await authority.accept(message.input,message.expected);
else if(message.method==="prepare")result=await authority.prepare(message.peer,message.protectedIds);
else if(message.method==="prove")result=await authority.prove(message.input,message.protectedIds,message.authenticated,message.credential);
else if(message.method==="commit")result=await authority.commit(message.input);else if(message.method==="inspect")result=authority.inspect();
console.log(JSON.stringify({id:message.id,result}));}catch(error){console.log(JSON.stringify({id:message.id,error:error instanceof Error?error.message:String(error)}));}}
await runtime.dispose();`)
  const spawn = (state: string, machine: string) => {
    const child = Bun.spawn([process.execPath, worker, state, machine], { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
    const writer = child.stdin, reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader()
    let buffered = "", nextId = 0
    const call = async (method: string, fields: Record<string, unknown> = {}) => {
      const id = ++nextId
      writer.write(`${JSON.stringify({ id, method, ...fields })}\n`); await writer.flush()
      for (;;) {
        const newline = buffered.indexOf("\n")
        if (newline >= 0) {
          const answer = JSON.parse(buffered.slice(0, newline)); buffered = buffered.slice(newline + 1)
          if (answer.id !== id) throw new Error("authority worker response order changed")
          if (answer.error) throw new Error(answer.error)
          return answer.result
        }
        const chunk = await reader.read(); if (chunk.done) throw new Error("authority worker exited early")
        buffered += chunk.value
      }
    }
    const stop = async () => { writer.end(); await child.exited; const errors = await new Response(child.stderr).text(); expect(child.exitCode, errors).toBe(0) }
    return { call, stop }
  }
  const local = spawn(localState, "local"), remote = spawn(remoteState, peer)
  try {
    const owner = await local.call("owner") as { ownerId: string; credential: string }
    await remote.call("register", { input: { version: 1, ownerId: owner.ownerId, machineId: peer, credential: owner.credential } })
    for (let ordinal = 1; ordinal <= 300; ordinal++) {
      const generation = ordinal.toString(16).padStart(64, "0")
      const provision = await local.call("issue", { peer, stationId: "author", generation })
      await remote.call("accept", { input: provision, expected: { machineId: peer, stationId: "author", fingerprint: generation } })
      const request = await local.call("prepare", { peer, protectedIds: [] })
      const proof = await remote.call("prove", { input: request, protectedIds: [], authenticated: { ownerId: owner.ownerId, peerMachineId: peer }, credential: owner.credential })
      await local.call("commit", { input: proof })
    }
    const inspected = await local.call("inspect") as { issued: number; nextOrdinal: number }
    expect(inspected).toMatchObject({ issued: 0, nextOrdinal: 301 })
  } finally {
    const stopped = await Promise.allSettled([local.stop(), remote.stop()]); await rm(root, { recursive: true })
    const failures = stopped.flatMap(result => result.status === "rejected" ? [result.reason] : [])
    if (failures.length) throw new AggregateError(failures, "Authority worker cleanup failed.")
  }
}, 60_000)
