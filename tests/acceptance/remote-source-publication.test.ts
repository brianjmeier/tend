/** Two owned daemon processes and their real Unix transport; no installed app or SSH host. */
import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import type { ContextLoadReceipt } from "../../packages/tend/src/index"
import { STATE_DOCUMENT_FILENAME } from "../../apps/daemon/src/state/state-writer"

const daemonSource = resolve(import.meta.dir, "../../apps/daemon/src")
const peer = "brian@dev.internal"
const terminal = 'const terminal={id:"fake",spawn:()=>({result:Promise.resolve("one"),retire:async()=>{}}),alive:async()=>true,kill:async()=>{},attach:()=>({argv:["fake"]})};'
const childSource = `import {defineContext,ssh} from "tend"; ${terminal} let calls=0;
export default defineContext({id:"published-child",title:"Published Child",machine:ssh({host:"dev-brian",terminal}),actions:{version:{description:"Read active generation",input:{},async run(){return {version:"captured-before-offline",calls:++calls}}}}})`
const authorSource = (directory: string) => `import {defineContext,ssh} from "tend";
import {mkdir,writeFile} from "node:fs/promises"; import {join} from "node:path"; import {createHash} from "node:crypto";
${terminal}
const directory=${JSON.stringify(directory)}, originalSource=${JSON.stringify(childSource)};
export default defineContext({id:"author",title:"Author",machine:ssh({host:"dev-brian",terminal}),actions:{publish:{description:"Publish authored source",input:{requestId:{type:"string"},write:{type:"boolean"},destinationName:{type:"string"},version:{type:"string",optional:true},local:{type:"boolean",optional:true},replacement:{type:"object",optional:true,properties:{expectedContextId:{type:"string"},expectedSourceDigest:{type:"string"}}}},async run(tend,input){
let source=originalSource.replace("captured-before-offline",input.version??"captured-before-offline");
if(input.local)source=source.replace("defineContext,ssh","defineContext,local").replace('ssh({host:"dev-brian",terminal})','local({terminal})');
const expectedManifest={version:1,files:[{path:"tend.context.ts",byteLength:Buffer.byteLength(source),sha256:createHash("sha256").update(source).digest("hex")}]};
if(input.write){await mkdir(directory,{recursive:true});await writeFile(join(directory,"tend.context.ts"),source)}
return tend.contexts.load({requestId:input.requestId,source:{machine:${JSON.stringify(peer)},directory,expectedManifest},destinationName:input.destinationName,operation:input.replacement?{kind:"replace",...input.replacement}:{kind:"create"}})
}}}})`

const configurationDaemonSource = (paths: { state: string; contexts: string; socket: string; remoteSocket: string; loseAck: string; lostAck: string; interruptRetirement: string; retired: string }) => {
  const module = (path: string) => JSON.stringify(join(daemonSource, path))
  return `import {existsSync} from "node:fs"; import {writeFile,unlink} from "node:fs/promises";
import {createDaemonRuntime} from ${module("runtime/daemon-runtime.ts")};
import {openStateWriter} from ${module("state/state-writer.ts")};
import {createSessionHost} from ${module("sessions/session-host.ts")};
import {startContextHosting} from ${module("contexts/context-hosting.ts")};
import {createContextLoadService} from ${module("contexts/context-load.ts")};
import {collectContextTransferSnapshot} from ${module("contexts/context-discovery.ts")};
import {createRemoteContextCoordinator} from ${module("machines/remote-contexts.ts")};
import {openSourcePublicationAuthority,createSourcePublicationRelay} from ${module("machines/remote-source-publication-relay.ts")};
import {createSnapshotMerger} from ${module("state/snapshot-merge.ts")};
import {createDaemonChannelClient} from ${module("transport/daemon-channel-client.ts")};
import {startDaemonServer} from ${module("transport/daemon-server.ts")};
import {buildProcedures,makeActionProcedureResolver} from ${module("transport/procedures.ts")};
import {reconcileDaemonBeforeServing} from ${module("bootstrap/daemon-boot.ts")};
const paths=${JSON.stringify(paths)},runtime=createDaemonRuntime();
const writer=await openStateWriter({stateDirectory:paths.state});runtime.own(()=>writer.close(),"writer");
const sessions=createSessionHost({scope:runtime.scope("sessions"),writer,socketPath:paths.socket});
const merger=createSnapshotMerger({local:writer});runtime.own(()=>merger.stop(),"merger");
const authority=await openSourcePublicationAuthority({runtime,stateDirectory:paths.state,machineId:"local"});
const client=createDaemonChannelClient({socketPath:paths.remoteSocket,machineId:${JSON.stringify(peer)},requestTimeoutMs:5000,fetch:async(url,init)=>{
const response=await fetch(url,init);
if(String(url).endsWith("/source-publications.settle")&&existsSync(paths.loseAck)){await response.arrayBuffer();await unlink(paths.loseAck);await writeFile(paths.lostAck,"settled");throw new Error("injected lost settlement acknowledgement")}
return response}});
const remote=createRemoteContextCoordinator({runtime,stateDirectory:paths.state,merger,issuePublication:authority.issue,collectSnapshot:directory=>collectContextTransferSnapshot(directory,runtime),
gateway:{resolve:async()=>({id:${JSON.stringify(peer)},label:"DevBox",deployDaemon:async()=>client,wrapAttach:command=>command}),stop:async()=>{}}});
const retirePublication=remote.retirePublication;
remote.retirePublication=async contextId=>{await retirePublication(contextId);if(existsSync(paths.interruptRetirement)){await unlink(paths.interruptRetirement);await writeFile(paths.retired,"retired-before-exchange");throw new Error("injected failure after remote retirement before source exchange")}};
let loads;
const hosting=startContextHosting({runtime,writer,stateDirectory:paths.state,contextsRoot:paths.contexts,sessions,remoteContexts:remote,pollIntervalMs:0,
loadContext:(contextId,input,lease)=>loads.load({kind:"context",contextId},input,lease)});
runtime.own(()=>hosting.stop());sessions.wireHosting(hosting);
loads=createContextLoadService({runtime,stateDirectory:paths.state,contextsRoot:paths.contexts,hosting,remoteExecution:true,verifyPublication:authority.verify});
const relay=createSourcePublicationRelay({runtime,authority,machines:remote,loads,pollIntervalMs:50});
await reconcileDaemonBeforeServing({sourcePublications:loads,hosting,remoteHosting:undefined,sessions});await hosting.tick();
const procedures=buildProcedures({sessions,loadContext:input=>loads.load({kind:"user"},input),drawContext:hosting.drawContext,actionTools:hosting.actionTools,reloadContext:hosting.reload,releaseMachinePin:hosting.releaseMachinePin});
const server=await startDaemonServer({scope:runtime.scope("services"),socketPath:paths.socket,writer,snapshots:merger,procedures,resolveProcedure:makeActionProcedureResolver(hosting.invokeAction)});runtime.own(()=>server.stop());
relay.start();console.log("ready");
let stopping;process.on("SIGTERM",()=>{stopping??=runtime.dispose().then(()=>process.exit(0),error=>{console.error(error);process.exit(1)})});
`
}

test("offline authored publication survives two daemon restarts and a lost acknowledgement with actual remote activation", async () => {
  const root = await mkdtemp(join(await realpath(tmpdir()), "tend-round-trip-"))
  const macState = join(root, "mac-state"), macContexts = join(root, "mac-contexts"), remoteState = join(root, "dev-state"), remoteContexts = join(root, "dev-contexts")
  const macSocket = join(root, "mac.sock"), remoteSocket = join(root, "dev.sock"), authoring = join(root, "dev-authoring")
  const loseAck = join(root, "lose-ack"), lostAck = join(root, "lost-ack"), worker = join(root, "configuration-daemon.ts")
  const interruptRetirement = join(root, "interrupt-retirement"), retired = join(root, "retired")
  for (const path of [macState, macContexts, remoteState, remoteContexts, join(macContexts, "author")]) await mkdir(path, { mode: 0o700 })
  await writeFile(join(macContexts, "author", "tend.context.ts"), authorSource(authoring))
  await writeFile(worker, configurationDaemonSource({ state: macState, contexts: macContexts, socket: macSocket, remoteSocket, loseAck, lostAck, interruptRetirement, retired }))
  const manifest = join(root, "artifact-manifest"); await writeFile(manifest, `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`, { mode: 0o600 })
  type Owned = { child: ReturnType<typeof Bun.spawn>; output: Promise<string>; errors: Promise<string>; stop(): Promise<void> }
  const owned = new Set<Owned>()
  const start = async (argv: string[], socket: string): Promise<Owned> => {
    const child = Bun.spawn([process.execPath, ...argv], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
    const output = new Response(child.stdout).text(), errors = new Response(child.stderr).text()
    const processOwner: Owned = { child, output, errors, stop: async () => {
      if (!owned.has(processOwner)) return
      child.kill("SIGTERM")
      const exited = await Promise.race([child.exited, Bun.sleep(8000).then(() => undefined)])
      if (exited === undefined) { child.kill("SIGKILL"); await child.exited }
      owned.delete(processOwner); await output; const stderr = await errors
      expect(exited, stderr).toBe(0)
    } }
    owned.add(processOwner)
    for (let attempt = 0; attempt < 300; attempt++) {
      const response = await fetch("http://tend.local/v1/health", { unix: socket }).catch(() => undefined)
      if (response?.ok) { await response.arrayBuffer(); return processOwner }
      await response?.arrayBuffer()
      if (child.exitCode !== null) throw new Error(`daemon exited ${child.exitCode}: ${await errors}`)
      await Bun.sleep(25)
    }
    throw new Error("The owned daemon did not become ready.")
  }
  const startRemote = () => start([join(daemonSource, "bootstrap/daemon-sidecar.ts"), "--socket-path", remoteSocket, "--state-directory", remoteState,
    "--contexts-directory", remoteContexts, "--machine-id", peer, "--artifact-manifest-path", manifest], remoteSocket)
  const startMac = () => start([worker], macSocket)
  const rpc = async (name: string, input: unknown, headers: Record<string, string> = {}, socket = remoteSocket) => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, { unix: socket, method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(input) })
    const text = await response.text()
    return { status: response.status, text, value: text ? JSON.parse(text) : undefined }
  }
  const publication = { requestId: "offline-request", write: true, destinationName: "not-known-at-deployment" }
  try {
    let devbox = await startRemote(), mac = await startMac()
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
    let completed: Awaited<ReturnType<typeof rpc>> | undefined
    for (let attempt = 0; attempt < 200; attempt++) {
      completed = await rpc("actions.author.publish", { ...publication, write: false, invocationId: `receipt-${attempt}` })
      if (completed.status === 200) break
      await Bun.sleep(50)
    }
    expect(completed?.status, completed?.text).toBe(200)
    const receipt = completed!.value as ContextLoadReceipt
    expect(receipt).toMatchObject({ requestId: publication.requestId, contextId: "published-child", destinationName: publication.destinationName,
      activation: { machine: peer }, viewStatus: "absent" })
    expect(await readFile(join(macContexts, publication.destinationName, "tend.context.ts"), "utf8")).toBe(childSource)
    const activated = JSON.parse(await readFile(join(remoteContexts, "published-child", ".tend-host.json"), "utf8"))
    expect(receipt.activation).toEqual({ machine: peer, fingerprint: activated.fingerprint, revision: activated.activatedRevision })
    expect(await readFile(lostAck, "utf8")).toBe("settled")
    expect((await rpc("actions.published-child.version", {})).value).toEqual({ version: "captured-before-offline", calls: 1 })
    expect((await rpc("actions.author.publish", { ...publication, write: false, invocationId: "replay-without-activation" })).value).toEqual(receipt)
    expect((await rpc("actions.published-child.version", {})).value).toEqual({ version: "captured-before-offline", calls: 2 })
    await mac.stop(); await devbox.stop(); devbox = await startRemote(); mac = await startMac()
    expect((await rpc("actions.author.publish", { ...publication, write: false, invocationId: "both-restarted" })).value).toEqual(receipt)
    const changed = await rpc("actions.author.publish", { ...publication, write: false, destinationName: "different", invocationId: "changed-input" })
    expect(changed.status).toBe(400); expect(changed.text).toContain("different input")
    await mkdir(authoring); await writeFile(join(authoring, "tend.context.ts"), childSource.replace("captured-before-offline", "changed-after-intent"))
    const changedBytes = await rpc("actions.author.publish", { ...publication, requestId: "new-changed-source", write: false, invocationId: "changed-source" })
    expect(changedBytes.status).toBe(400); expect(changedBytes.text).toContain("expected")
    expect((await readdir(join(remoteState, "source-publications"))).filter(name => name.startsWith("request-"))).toHaveLength(1)
    const replace = async (previous: ContextLoadReceipt, requestId: string, version: string, local = false) => {
      const replacement = { ...publication, requestId, version, local, replacement: { expectedContextId: previous.contextId, expectedSourceDigest: previous.sourceDigest } }
      if (local) await writeFile(interruptRetirement, "armed")
      let answer = await rpc("actions.author.publish", { ...replacement, invocationId: `${requestId}-start` })
      if (local) {
        for (let attempt = 0; attempt < 200; attempt++) {
          if (await Bun.file(retired).exists()) break
          await Bun.sleep(25)
        }
        expect(await readFile(retired, "utf8")).toBe("retired-before-exchange")
        expect((await rpc("actions.published-child.version", {})).status).toBe(400)
        await mac.stop(); mac = await startMac()
      }
      for (let attempt = 0; answer.status !== 200 && attempt < 200; attempt++) {
        await Bun.sleep(50)
        answer = await rpc("actions.author.publish", { ...replacement, write: false, invocationId: `${requestId}-${attempt}` })
      }
      expect(answer.status, answer.text).toBe(200)
      return { input: replacement, receipt: answer.value as ContextLoadReceipt }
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
      replacement: { expectedContextId: receipt.contextId, expectedSourceDigest: receipt.sourceDigest } }
    let refusal = await rpc("actions.author.publish", { ...stale, invocationId: "stale-start" })
    for (let attempt = 0; refusal.status === 500 && attempt < 200; attempt++) {
      await Bun.sleep(25)
      refusal = await rpc("actions.author.publish", { ...stale, invocationId: `stale-${attempt}` })
    }
    expect(refusal.status).toBe(400); expect(refusal.text).toContain("expected-source")
    await mac.stop(); await devbox.stop(); devbox = await startRemote(); mac = await startMac()
    for (const completed of [remoteReplacement, identicalRemote, localReplacement, returnedRemote]) {
      expect((await rpc("actions.author.publish", { ...completed.input, write: false, invocationId: `historical-${completed.input.requestId}` })).value).toEqual(completed.receipt)
    }
    expect((await rpc("actions.author.publish", { ...stale, invocationId: "historical-refusal" })).value).toEqual(refusal.value)
  } finally {
    const results = await Promise.allSettled([...owned].map(process => process.stop()))
    await rm(root, { recursive: true })
    const errors = results.flatMap(result => result.status === "rejected" ? [result.reason] : [])
    if (errors.length) throw new AggregateError(errors, "Owned daemon cleanup failed.")
  }
}, 60_000)
