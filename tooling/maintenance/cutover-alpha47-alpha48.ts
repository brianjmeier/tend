#!/usr/bin/env bun
/** A one-shot, explicitly addressed alpha.47 -> alpha.48 devbox cutover. */
import { createHash } from "node:crypto"
import { spawn } from "node:child_process"
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { gunzipSync } from "node:zlib"

import {
  decodeLinuxArtifactDescriptor,
  describeLinuxArtifact,
  deriveArtifactGeneration,
} from "../../apps/daemon/src/machines/artifact-generation"
import { ALPHA_47_GENERATION } from "../../apps/daemon/src/machines/remote-offline-upgrade"
import { isRemoteMachineId } from "../../apps/daemon/src/machines/machine-id"
import { observePersistentRemoteDaemon, provePersistentRemoteDaemonAdoption } from "../../apps/daemon/src/machines/persistent-remote-daemon-adoption"
import { createRemoteUserServicePlan } from "../../apps/daemon/src/machines/remote-user-service"
import { decodeRemoteStateAuthorityProbe, remoteStateAuthorityProbeCommand } from "../../apps/daemon/src/machines/remote-state-authority"
import { TEND_BUILD_ID } from "../../packages/protocol/src/wire-vocabulary"
import { proveMacClientClosed } from "./bootstrap-remote"

const usage = "Usage: bun tooling/maintenance/cutover-alpha47-alpha48.ts stage|cutover --host <ssh-alias> --machine-id <id> --artifacts <final-sidecar-directory> --interrupt-active-turns"
const sha = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")
const shellQuote = (word: string) => "'" + word.replaceAll("'", "'\\''") + "'"
const refuse = (reason: string): never => { throw new Error(reason) }

export const parseCutoverArguments = (argv: readonly string[]) => {
  if (argv.length !== 8 || (argv[0] !== "stage" && argv[0] !== "cutover") ||
    argv[1] !== "--host" || argv[3] !== "--machine-id" ||
    argv[5] !== "--artifacts" || argv[7] !== "--interrupt-active-turns") refuse(usage)
  const host = argv[2]!
  const machineId = argv[4]!
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/.test(host)) refuse("The SSH host was refused.")
  if (!isRemoteMachineId(machineId)) refuse("The remote machine id was refused.")
  return { phase: argv[0] as "stage" | "cutover", host, machineId, artifacts: resolve(argv[6]!) }
}

type SshResult = Readonly<{ exitCode: number; stdout: string; stderr: string }>
export const runCutoverSsh = async (
  host: string, argv: readonly string[], stdin?: Uint8Array | string,
  options?: Readonly<{ timeoutMs?: number; reportProgress?: boolean }>,
): Promise<SshResult> => {
  const child = spawn("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10",
    "--", host, argv.map(shellQuote).join(" ")], { stdio: ["pipe", "pipe", "pipe"],
      timeout: options?.timeoutMs ?? 10 * 60_000 })
  const collect = (stream: NodeJS.ReadableStream, report: boolean): Promise<string> => new Promise((done, reject) => {
    const chunks: Buffer[] = []; let size = 0
    stream.on("data", (chunk: Buffer) => {
      size += chunk.length
      if (size > 65_536) { child.kill(); reject(new Error("SSH output exceeded its bound.")); return }
      chunks.push(chunk)
      if (report) process.stderr.write(chunk)
    })
    stream.on("error", reject)
    stream.on("end", () => done(Buffer.concat(chunks).toString("utf8")))
  })
  const stdout = collect(child.stdout, false)
  const stderr = collect(child.stderr, options?.reportProgress === true)
  child.stdin.end(stdin)
  const exitCode = await new Promise<number>((done, reject) => {
    child.on("error", reject)
    child.on("close", (code) => done(code ?? 255))
  })
  return { exitCode, stdout: await stdout, stderr: await stderr }
}

const requireSsh = async (host: string, argv: readonly string[], stdin?: Uint8Array | string,
  options?: Readonly<{ timeoutMs?: number; reportProgress?: boolean }>) => {
  const result = await runCutoverSsh(host, argv, stdin, options)
  if (result.exitCode !== 0) refuse("Remote command failed (" + result.exitCode + "): " +
    (result.stderr.trim() || result.stdout.trim()))
  return result
}

export const loadCutoverArtifact = async (directory: string) => {
  if (String(TEND_BUILD_ID) !== "0.0.1-alpha.48") refuse("The source tree must carry the final alpha.48 build id.")
  const root = resolve(import.meta.dir, "../..")
  const [cargo, tauri, encoded, archive, bundle] = await Promise.all([
    readFile(resolve(root, "native/tend-shell/Cargo.toml"), "utf8"),
    readFile(resolve(root, "native/tend-shell/tauri.conf.json"), "utf8"),
    readFile(resolve(directory, "tend-linux-x64.artifact.json")),
    readFile(resolve(directory, "tend-bun-linux-x64.gz")),
    readFile(resolve(directory, "tend-daemon-linux-x64.mjs")),
  ])
  if (!/^version\s*=\s*"0\.0\.1-alpha\.48"/m.test(cargo) ||
      JSON.parse(tauri).version !== "0.0.1-alpha.48") refuse("The three alpha.48 version pins disagree.")
  const descriptor = decodeLinuxArtifactDescriptor(encoded)
  if (descriptor === undefined) refuse("The Linux artifact descriptor was refused.")
  const runtime = gunzipSync(archive, { maxOutputLength: 268_435_456 })
  const actual = describeLinuxArtifact({ runtimeArchive: archive, runtime, daemonBundle: bundle })
  if (JSON.stringify(descriptor) !== JSON.stringify(actual)) refuse("The artifact bytes disagree with the descriptor.")
  if (runtime.subarray(0, 20).toString("hex") !== "7f454c4602010100000000000000000002003e00" ||
      !bundle.toString("utf8").includes("0.0.1-alpha.48"))
    refuse("The Linux x64 runtime or alpha.48 daemon bundle was refused.")
  return { descriptor: actual, runtime, bundle, generation: deriveArtifactGeneration(actual.runtime.sha256, actual.daemonBundle.sha256) }
}

// The inner gate is held for every inert stage write and for the entire
// stop/backup/rename/start transaction. No normal provisioner can interleave.
export const gatedRemote = (root: string, uid: string, argv: readonly string[]) => {
  const script = "set -eu; root=$1; uid=$2; shift 2; gate=$root/provision.gate; " +
    "[ -d \"$root\" ] && [ ! -L \"$root\" ] && [ \"$(stat -c %u \"$root\")\" = \"$uid\" ] && [ \"$(stat -c %a \"$root\")\" = 700 ] || exit 1; " +
    "[ -f \"$gate\" ] && [ ! -L \"$gate\" ] && [ \"$(stat -c %u \"$gate\")\" = \"$uid\" ] && [ \"$(stat -c %a \"$gate\")\" = 600 ] && [ \"$(stat -c %h \"$gate\")\" = 1 ] && [ \"$(stat -c %s \"$gate\")\" = 0 ] || exit 1; " +
    "exec 8<\"$gate\"; flock -x 8; [ \"/proc/$$/fd/8\" -ef \"$gate\" ]; " +
    "[ ! -e \"$root/provision.lock\" ] && [ ! -L \"$root/provision.lock\" ] || exit 1; exec \"$@\""
  return ["/bin/sh", "-c", script, "tend-alpha48-gate", root, uid, ...argv]
}

export const STAGE_INIT = "set -eu; root=$1; stage=$2; uid=$3; " +
  "[ -z \"$(find \"$root\" -mindepth 1 -maxdepth 1 \\( -name 'active.incoming-*' -o -name 'active.previous-*' \\) -printf x)\" ]; " +
  "[ ! -e \"$stage\" ] && [ ! -L \"$stage\" ] || exit 1; " +
  "umask 077; mkdir -- \"$stage\"; [ \"$(stat -c %u \"$stage\")\" = \"$uid\" ]; sync -f \"$root\""
export const STAGE_FILE = "set -eu; stage=$1; uid=$2; name=$3; digest=$4; bytes=$5; mode=$6; " +
  "[ -d \"$stage\" ] && [ ! -L \"$stage\" ] && [ \"$(stat -c %u \"$stage\")\" = \"$uid\" ] && [ \"$(stat -c %a \"$stage\")\" = 700 ] || exit 1; " +
  "case \"$name:$mode\" in runtime:700|daemon.mjs:600) ;; *) exit 1;; esac; " +
  "path=$stage/$name; [ ! -e \"$path\" ] && [ ! -L \"$path\" ] || exit 1; umask 077; (set -C; : > \"$path\"); " +
  "dd of=\"$path\" bs=65536 2>/dev/null; chmod \"$mode\" \"$path\"; " +
  "[ \"$(stat -c %u \"$path\")\" = \"$uid\" ] && [ \"$(stat -c %s \"$path\")\" = \"$bytes\" ] && " +
  "[ \"$(sha256sum \"$path\" | cut -d ' ' -f 1)\" = \"$digest\" ] || exit 1; sync -f \"$path\"; sync -f \"$stage\""
export const STAGE_FINISH = "set -eu; stage=$1; uid=$2; rd=$3; rb=$4; bd=$5; bb=$6; " +
  "[ -d \"$stage\" ] && [ ! -L \"$stage\" ] && [ \"$(stat -c %u \"$stage\")\" = \"$uid\" ] && [ \"$(stat -c %a \"$stage\")\" = 700 ] || exit 1; " +
  "[ \"$(find \"$stage\" -mindepth 1 -maxdepth 1 -printf x | wc -c)\" = 2 ]; " +
  "[ \"$(stat -c %u \"$stage/runtime\")\" = \"$uid\" ] && [ \"$(stat -c %a \"$stage/runtime\")\" = 700 ] && [ \"$(stat -c %s \"$stage/runtime\")\" = \"$rb\" ] && [ \"$(sha256sum \"$stage/runtime\" | cut -d ' ' -f 1)\" = \"$rd\" ] || exit 1; " +
  "[ \"$(stat -c %u \"$stage/daemon.mjs\")\" = \"$uid\" ] && [ \"$(stat -c %a \"$stage/daemon.mjs\")\" = 600 ] && [ \"$(stat -c %s \"$stage/daemon.mjs\")\" = \"$bb\" ] && [ \"$(sha256sum \"$stage/daemon.mjs\" | cut -d ' ' -f 1)\" = \"$bd\" ] || exit 1; " +
  "[ ! -e \"$stage/manifest\" ] && [ ! -L \"$stage/manifest\" ] || exit 1; umask 077; printf 'runtime %s\\ndaemon %s\\n' \"$rd\" \"$bd\" > \"$stage/manifest\"; " +
  "sync -f \"$stage/manifest\"; sync -f \"$stage\"; sync -f \"$(dirname \"$stage\")\""

/** The shipped Linux runtime is a fixed daemon launcher, not a general Bun
 * interpreter. Use the devbox's already-proven Python parser for state proof. */
export const cutoverContinuityCommand = (currentPath: string, oldPath: string): readonly string[] => [
  "python3", "-c", `import json, sys
with open(sys.argv[1], encoding="utf-8") as source:
    current = json.load(source)
with open(sys.argv[2], encoding="utf-8") as source:
    old = json.load(source)
def identities(document):
    return sorted((context["id"], tuple(sorted(session["id"] for session in context.get("sessions", [])))) for context in document["contexts"])
def archived(document):
    return sorted(entry["session"]["id"] for entry in document.get("archived", []))
if old["schemaVersion"] != 2 or current["schemaVersion"] != 8 or current["buildId"] != "0.0.1-alpha.48" or identities(old) != identities(current) or archived(old) != archived(current) or current["revision"] < old["revision"]:
    sys.exit(1)
print("continuity-v1")`, currentPath, oldPath,
]

export const main = async (argv: readonly string[]) => {
  const args = parseCutoverArguments(argv)
  const artifact = await loadCutoverArtifact(args.artifacts)
  await proveMacClientClosed({ allowedControlPath: resolve(import.meta.path) })
  const uidResult = await requireSsh(args.host, ["id", "-u"])
  if (!/^[1-9][0-9]{0,9}\n$/.test(uidResult.stdout)) refuse("The remote user id was refused.")
  const uid = uidResult.stdout.trim()
  const homeResult = await requireSsh(args.host,
    ["/bin/sh", "-c", "getent passwd \"$1\" | cut -d: -f6", "tend-home", uid])
  if (!/^\/[A-Za-z0-9_./-]+\n$/.test(homeResult.stdout)) refuse("The remote home was refused.")
  const home = homeResult.stdout.trim()
  const service = createRemoteUserServicePlan({ remoteUid: uid, remoteHome: home, machineId: args.machineId })
  const remote = (words: readonly string[]) => runCutoverSsh(args.host, words)
  await requireSsh(args.host, service.service.migrationReceipt.validation)
  const authority = await remote(remoteStateAuthorityProbeCommand({
    remoteUid: uid,
    legacyStateDirectory: "/tmp/tend-daemon-" + uid,
    persistentStateDirectory: service.daemon.stateDirectory,
  }))
  if (decodeRemoteStateAuthorityProbe(authority.exitCode, authority.stdout) !== "persistent")
    refuse("The persistent remote state authority was refused.")
  const source = await observePersistentRemoteDaemon(service, remote)
  if (source.health.buildId !== "0.0.1-alpha.47" || source.health.generation !== ALPHA_47_GENERATION)
    refuse("The exact alpha.47 source was refused.")
  if (JSON.stringify(source) !== JSON.stringify(await observePersistentRemoteDaemon(service, remote)))
    refuse("The alpha.47 source changed during observation.")
  const root = service.daemon.root
  const stage = root + "/active.incoming-" + artifact.generation.slice(0, 16)
  const previous = root + "/active.previous-" + ALPHA_47_GENERATION.slice(0, 16)
  const backup = root + ".alpha47-backup-" + artifact.generation.slice(0, 16)
  const target = artifact.descriptor
  const runGated = (script: string, parameters: string[], stdin?: Uint8Array) =>
    requireSsh(args.host, gatedRemote(root, uid, ["/bin/sh", "-c", script, "tend-alpha48", ...parameters]), stdin)
  if (args.phase === "stage") {
    await runGated(STAGE_INIT, [root, stage, uid])
    await runGated(STAGE_FILE, [stage, uid, "runtime", target.runtime.sha256, String(target.runtime.bytes), "700"], artifact.runtime)
    await runGated(STAGE_FILE, [stage, uid, "daemon.mjs", target.daemonBundle.sha256, String(target.daemonBundle.bytes), "600"], artifact.bundle)
    await runGated(STAGE_FINISH, [stage, uid, target.runtime.sha256, String(target.runtime.bytes),
      target.daemonBundle.sha256, String(target.daemonBundle.bytes)])
    if (JSON.stringify(source) !== JSON.stringify(await observePersistentRemoteDaemon(service, remote)))
      refuse("The alpha.47 source changed during staging.")
    console.log("Staged alpha.48 generation " + artifact.generation + " at " + stage + ".")
    return
  }
  const script = await readFile(resolve(import.meta.dir, "cutover-alpha47-alpha48-remote.sh"), "utf8")
  const sourcePair = source.activeIdentity
  let result!: SshResult
  try {
    result = await requireSsh(args.host, gatedRemote(root, uid, ["/bin/sh", "-s", "--",
      root, uid, service.service.unitPath, stage, previous, backup, sha(service.service.unitText), source.mainPid,
      sourcePair.runtimeDigest, String(sourcePair.runtimeBytes), sourcePair.bundleDigest, String(sourcePair.bundleBytes),
      target.runtime.sha256, String(target.runtime.bytes), target.daemonBundle.sha256, String(target.daemonBundle.bytes)]),
      script, { timeoutMs: 30 * 60_000, reportProgress: true })
  } catch (error) {
    refuse("The SSH result may hide a candidate start. Preserve " + backup + " and " + previous +
      " for state-aware inspection. " + String(error))
  }
  if (!result.stdout.startsWith("started-v1 backup=" + backup + " state="))
    refuse("Candidate start is uncertain. Preserve the backup and previous generation for state-aware recovery.")
  try {
    await provePersistentRemoteDaemonAdoption({
      service,
      expectedActiveIdentity: {
        runtimeDigest: target.runtime.sha256, runtimeBytes: target.runtime.bytes,
        bundleDigest: target.daemonBundle.sha256, bundleBytes: target.daemonBundle.bytes,
      },
      expectedHealth: { buildId: "0.0.1-alpha.48", generation: artifact.generation },
    }, remote)
  } catch (error) {
    refuse("Candidate may have written schema-8 state. Preserve " + backup + " and " + previous +
      "; do not restart alpha.47 without a state-aware recovery. " + String(error))
  }
  try {
    const continuity = await requireSsh(args.host, cutoverContinuityCommand(
      service.service.stateDocumentPath,
      backup + "/state/state-document.json",
    ))
    if (continuity.stdout !== "continuity-v1\n") throw new Error("Unexpected continuity proof.")
  } catch (error) {
    refuse("State context/session continuity was refused. Preserve " + backup + " and " +
      previous + " for state-aware recovery. " + String(error))
  }
  console.log("Alpha.48 healthy: " + artifact.generation + ". Backup: " + backup + ". Previous: " + previous + ".")
}

if (import.meta.main) main(Bun.argv.slice(2)).catch((error) => {
  console.error("Alpha.47 to alpha.48 cutover stopped: " + (error instanceof Error ? error.message : String(error)))
  process.exitCode = 1
})
