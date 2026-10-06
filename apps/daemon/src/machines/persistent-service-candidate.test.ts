import { expect, test } from "bun:test"
import { createHash } from "node:crypto"

import { preparePersistentServiceCandidate, publishPersistentPhoneProbeArtifact } from "./persistent-service-candidate"
import { deriveArtifactGeneration, describeLinuxArtifact } from "./artifact-generation"
import { CLEAN_ACTIVE_PREVIOUS, MOVE_ACTIVE_TO_PREVIOUS, PROMOTE_ACTIVE_GENERATION, READ_ACTIVE_GENERATION_IDENTITY, RESTORE_PREVIOUS_ACTIVE_GENERATION } from "./provision-activation-filesystem"
import { CLEAR_PERSISTENT_CANDIDATE_START, INSPECT_PERSISTENT_ACTIVE_CUSTODY, MARK_PERSISTENT_CANDIDATE_START, persistentStartIntentLine } from "./persistent-active-custody"
import { publishPrivateRemoteFileCommand } from "./remote-maintenance-commands"
import { createRemoteDaemonPlan } from "./remote-daemon-plan"
import { createRemoteUserServicePlan, remoteUserServiceUnitIdentity } from "./remote-user-service"

const legacy = createRemoteDaemonPlan({ remoteUid: "1000", machineId: "brian@devbox" })
const service = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@devbox" })
const installedUnit = remoteUserServiceUnitIdentity(service)
const unitAnswer = `${installedUnit.digest} ${installedUnit.bytes}\n`
const descriptor = {
  version: 1 as const,
  runtimeArchive: { sha256: "c".repeat(64), bytes: 30 },
  runtime: { sha256: "a".repeat(64), bytes: 10 },
  daemonBundle: { sha256: "b".repeat(64), bytes: 20 },
}

test("the inert persistent candidate is staged before manager enable and prerequisite proof", async () => {
  const calls: string[] = []
  await preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor,
    token: () => "f".repeat(32),
    runRemote: async (argv, options) => {
      calls.push(`${argv[3] ?? argv[0]}${options?.stdin === undefined ? "" : ":stdin"}`)
      return { exitCode: 0, stdout: argv === service.preflight.linger ? "yes\n" : argv === service.preflight.unit ? unitAnswer : "", stderr: "" }
    },
  })
  expect(calls.slice(0, 3)).toEqual([
    "tend-maintenance-prepare-persistent-root",
    "tend-maintenance-publish-active",
    "tend-user-service-install:stdin",
  ])
  expect(calls.length).toBeGreaterThan(5)
})

test("a refused inert candidate step does not enable the service", async () => {
  const calls: string[] = []
  await expect(preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor,
    token: () => "f".repeat(32),
    runRemote: async (argv) => {
      calls.push(argv[3] ?? argv[0]!)
      return { exitCode: calls.length === 2 ? 1 : 0, stdout: "", stderr: "refused" }
    },
  })).rejects.toThrow("refused")
  expect(calls).toHaveLength(2)
})

test("a descriptor-bound phone-only bundle is published privately before the persistent service is enabled", async () => {
  const source = new TextEncoder().encode("// distinct phone-only probe\n")
  const probe = { sha256: createHash("sha256").update(source).digest("hex"), bytes: source.byteLength }
  const calls: Array<{ argv: readonly string[]; stdin?: string }> = []
  await preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor: { ...descriptor, phoneProbeBundle: probe },
    phoneProbeBundle: source, token: () => "f".repeat(32),
    runRemote: async (argv, options) => {
      calls.push({ argv, ...(options?.stdin === undefined ? {} : { stdin: options.stdin }) })
      return { exitCode: 0, stdout: argv === service.preflight.linger ? "yes\n" : argv === service.preflight.unit ? unitAnswer : "", stderr: "" }
    },
  })
  expect(calls[2]?.argv[3]).toBe("tend-maintenance-publish-private")
  expect(calls[2]?.argv).toContain(`${service.daemon.active.directory}/phone-probe.mjs`)
  expect(calls[2]?.argv).toContain(probe.sha256)
  expect(calls[2]?.stdin).toBe(new TextDecoder().decode(source))
  expect(calls[3]?.argv[3]).toBe("tend-user-service-install")
})

test("a missing or mismatched phone-only bundle refuses before any remote publication", async () => {
  const source = new TextEncoder().encode("// phone-only\n")
  const descriptorWithProbe = { ...descriptor, phoneProbeBundle: { sha256: createHash("sha256").update(source).digest("hex"), bytes: source.byteLength } }
  for (const phoneProbeBundle of [undefined, new TextEncoder().encode("different\n")]) {
    let calls = 0
    await expect(preparePersistentServiceCandidate({
      source: legacy, service, ownerUid: "1000", descriptor: descriptorWithProbe,
      ...(phoneProbeBundle === undefined ? {} : { phoneProbeBundle }), token: () => "f".repeat(32),
      runRemote: async () => { calls++; return { exitCode: 0, stdout: "", stderr: "" } },
    })).rejects.toThrow(/phone-only probe/)
    expect(calls).toBe(0)
  }
})

test("a probe bundle whose UTF-8 decoding would change signed bytes refuses before publication", async () => {
  const source = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("// probe\n")])
  const descriptorWithProbe = { ...descriptor, phoneProbeBundle: {
    sha256: createHash("sha256").update(source).digest("hex"), bytes: source.byteLength,
  } }
  let calls = 0
  await expect(preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor: descriptorWithProbe,
    phoneProbeBundle: source, token: () => "f".repeat(32),
    runRemote: async () => { calls++; return { exitCode: 0, stdout: "", stderr: "" } },
  })).rejects.toThrow(/phone-only probe/)
  expect(calls).toBe(0)
})


/* Mac runs use only an explicitly selected cached image, with no image pull or
 * service entrypoint. All publication/custody programs execute on fresh GNU
 * files in one joined child; Linux runs can execute the same programs directly.
 * This proves filesystem contracts, not a systemd manager or SSH transport. */
const gnuFixtureImage = process.env.TEND_GNU_FILESYSTEM_IMAGE
const shellQuote = (value: string): string => `'${value.replaceAll("'", "'\\''")}'`
const shellCommand = (argv: readonly string[]): string => argv.map(shellQuote).join(" ")
const runGnuFixture = async (source: string) => {
  const argv = gnuFixtureImage === undefined
    ? ["/bin/sh", "-s"]
    : ["docker", "run", "--rm", "-i", "--pull=never", "--network", "none", "--read-only", "--cap-drop", "ALL",
      "--cap-add", "CHOWN", "--tmpfs", "/tmp:rw,mode=1777", "--entrypoint", "/bin/sh", gnuFixtureImage, "-s"]
  const child = Bun.spawn(argv, { stdin: new Blob([source]), stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited,
    new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { exitCode, stdout, stderr }
}

for (const result of ["commit", "rollback", "interrupted rollback cleanup"] as const) {
  test.skipIf(process.platform !== "linux" && gnuFixtureImage === undefined)(
    `real GNU publication, unchanged custody retry and ${result} retain only the canonical private probe`, async () => {
      const ownerUid = gnuFixtureImage === undefined ? String(process.getuid?.() ?? 0) : "0"
      const remoteHome = `/tmp/tend-probe-contract-${crypto.randomUUID().replaceAll("-", "")}`
      const installed = createRemoteUserServicePlan({ remoteUid: ownerUid, remoteHome, machineId: "fixture@linux.test" })
      const root = installed.daemon.root, active = installed.daemon.active.directory
      const previous = `${root}/active.previous-${"a".repeat(16)}`
      const stage = `${root}/active.incoming-${"b".repeat(16)}`
      const text = (s: string) => new TextEncoder().encode(s)
      const before = { runtime: text("runtime-before\n"), daemonBundle: text("daemon-before\n"), phoneProbeBundle: text("// probe-before\n") }
      const after = { runtime: text("runtime-after\n"), daemonBundle: text("daemon-after\n"), phoneProbeBundle: text("// probe-after\n") }
      const beforeDescriptor = describeLinuxArtifact({ ...before, runtimeArchive: before.runtime })
      const afterDescriptor = describeLinuxArtifact({ ...after, runtimeArchive: after.runtime })
      const identity = (d: typeof beforeDescriptor) => ({ runtimeDigest: d.runtime.sha256, runtimeBytes: d.runtime.bytes,
        bundleDigest: d.daemonBundle.sha256, bundleBytes: d.daemonBundle.bytes })
      const wire = (d: typeof beforeDescriptor) => `active-generation-v1\nruntime ${d.runtime.sha256} ${d.runtime.bytes}\ndaemon ${d.daemonBundle.sha256} ${d.daemonBundle.bytes}`
      const sh = (program: string, ...args: string[]) => shellCommand(["/bin/sh", "-c", program, "tend-private-fixture", ...args])
      const file = (path: string, contents: string, mode: string) =>
        `printf '%s' ${shellQuote(contents)} > ${shellQuote(path)}\nchmod ${mode} ${shellQuote(path)}\n`
      const generation = (directory: string, bytes: typeof before, d: typeof beforeDescriptor) =>
        `mkdir -m700 ${shellQuote(directory)}\n` +
        file(`${directory}/runtime`, new TextDecoder().decode(bytes.runtime), "700") +
        file(`${directory}/daemon.mjs`, new TextDecoder().decode(bytes.daemonBundle), "600") +
        file(`${directory}/manifest`, `runtime ${d.runtime.sha256}\ndaemon ${d.daemonBundle.sha256}\n`, "600")
      const check = (program: string, expected: string) => `[ "$(${program})" = ${shellQuote(expected)} ]\n`
      const intent = persistentStartIntentLine({ buildId: "0.0.1-alpha.71",
        generation: deriveArtifactGeneration(afterDescriptor.runtime.sha256, afterDescriptor.daemonBundle.sha256),
        candidateIdentity: identity(afterDescriptor), previous: { path: previous, identity: identity(beforeDescriptor) }, unit: { kind: "unchanged" } })
      const nextProbe = publishPrivateRemoteFileCommand({ path: `${active}/phone-probe.mjs`, ownerUid,
        contents: new TextDecoder().decode(after.phoneProbeBundle), token: "c".repeat(32) })
      const readActive = sh(READ_ACTIVE_GENERATION_IDENTITY, active, ownerUid)
      let calls = 0
      await publishPersistentPhoneProbeArtifact({ service: installed, ownerUid, descriptor: beforeDescriptor,
        phoneProbeBundle: before.phoneProbeBundle, token: () => "d".repeat(32), runRemote: async (argv, options) => {
          calls++
          let source = `set -eu\ntrap ${shellQuote(`rm -rf -- ${shellQuote(remoteHome)}`)} EXIT\n` +
            `mkdir -p -m700 ${shellQuote(root)}\n` + generation(active, before, beforeDescriptor) +
            `printf '%s' ${shellQuote(options!.stdin)} | ${shellCommand(argv)}\n` +
            check(readActive, wire(beforeDescriptor)) + check(readActive, wire(beforeDescriptor)) +
            sh(MOVE_ACTIVE_TO_PREVIOUS, active, previous, ownerUid) + "\n" +
            check(`cat ${shellQuote(`${previous}/phone-probe.mjs`)}`, "// probe-before") +
            generation(stage, after, afterDescriptor) +
            sh(PROMOTE_ACTIVE_GENERATION, stage, active, ownerUid, String(afterDescriptor.runtime.bytes), String(afterDescriptor.daemonBundle.bytes)) + "\n" +
            `printf '%s' ${shellQuote(nextProbe.stdin)} | ${shellCommand(nextProbe.argv)}\n` +
            sh(MARK_PERSISTENT_CANDIDATE_START, root, ownerUid, previous, intent) + "\n" +
            sh(INSPECT_PERSISTENT_ACTIVE_CUSTODY, root, ownerUid) + "\n" +
            check(readActive, wire(afterDescriptor))
          if (result === "commit") {
            source += sh(CLEAN_ACTIVE_PREVIOUS, previous, ownerUid) + "\n" +
              sh(CLEAR_PERSISTENT_CANDIDATE_START, root, ownerUid, intent) + "\n" +
              check(readActive, wire(afterDescriptor)) + check(readActive, wire(afterDescriptor)) +
              check(`cat ${shellQuote(`${active}/phone-probe.mjs`)}`, "// probe-after")
          } else {
            if (result === "interrupted rollback cleanup") {
              source += `mv -T ${shellQuote(active)} ${shellQuote(stage)}\nmv -T ${shellQuote(previous)} ${shellQuote(active)}\n` +
                `rm -- ${shellQuote(`${stage}/phone-probe.mjs`)} ${shellQuote(`${stage}/runtime`)}\n`
            }
            source += sh(RESTORE_PREVIOUS_ACTIVE_GENERATION, root, active, previous, stage, ownerUid,
              beforeDescriptor.runtime.sha256, String(beforeDescriptor.runtime.bytes), beforeDescriptor.daemonBundle.sha256, String(beforeDescriptor.daemonBundle.bytes),
              afterDescriptor.runtime.sha256, String(afterDescriptor.runtime.bytes), afterDescriptor.daemonBundle.sha256, String(afterDescriptor.daemonBundle.bytes)) + "\n" +
              check(readActive, wire(beforeDescriptor)) +
              check(`cat ${shellQuote(`${active}/phone-probe.mjs`)}`, "// probe-before") +
              `[ ! -e ${shellQuote(stage)} ]\n[ ! -e ${shellQuote(previous)} ]\n`
          }
          source += "printf 'gnu-probe-contract-passed\\n'\n"
          const observed = await runGnuFixture(source)
          expect(observed.stderr).toBe("")
          expect(observed.stdout).toContain("persistent-active-custody-v1\n")
          expect(observed.stdout).toContain(`start-intent ${intent}\n`)
          expect(observed.stdout).toContain("gnu-probe-contract-passed\n")
          expect(observed.exitCode).toBe(0)
          return observed
        } })
      expect(calls).toBe(1)
    },
  )
}


for (const variant of ["foreign", "symlink", "hardlink", "mode", "empty", "oversized", "directory", "owner"] as const) {
  test.skipIf((process.platform !== "linux" && gnuFixtureImage === undefined) ||
    (variant === "owner" && gnuFixtureImage === undefined && process.getuid?.() !== 0))(
    `real GNU ${variant} probe refusal preserves read, movement, cleanup, intent and rollback custody`, async () => {
      const uid = gnuFixtureImage === undefined ? String(process.getuid?.() ?? 0) : "0"
      const root = `/tmp/tend-probe-refusal-${crypto.randomUUID().replaceAll("-", "")}`
      const active = `${root}/active`, previous = `${root}/active.previous-${"a".repeat(16)}`, rejected = `${root}/active.incoming-${"b".repeat(16)}`
      const sh = (program: string, ...args: string[]) => shellCommand(["/bin/sh", "-c", program, "tend-private-refusal", ...args])
      const bytes = new TextEncoder().encode("fixture\n")
      const descriptor = describeLinuxArtifact({ runtime: bytes, runtimeArchive: bytes, daemonBundle: bytes })
      const identity = { runtimeDigest: descriptor.runtime.sha256, runtimeBytes: bytes.byteLength,
        bundleDigest: descriptor.daemonBundle.sha256, bundleBytes: bytes.byteLength }
      const intent = persistentStartIntentLine({ buildId: "0.0.1-alpha.71",
        generation: deriveArtifactGeneration(identity.runtimeDigest, identity.bundleDigest), candidateIdentity: identity,
        previous: { path: previous, identity }, unit: { kind: "unchanged" } })
      let source = `set -eu\ntrap ${shellQuote(`rm -rf -- ${shellQuote(root)}`)} EXIT\nmkdir -m700 ${shellQuote(root)}\n`
      for (const directory of [active, previous]) {
        source += `mkdir -m700 ${shellQuote(directory)}\n`
        for (const [name, mode, text] of [["runtime", "700", "fixture\n"], ["daemon.mjs", "600", "fixture\n"],
          ["manifest", "600", `runtime ${identity.runtimeDigest}\ndaemon ${identity.bundleDigest}\n`], ["phone-probe.mjs", "600", "// probe\n"]]) {
          source += `printf '%s' ${shellQuote(text!)} > ${shellQuote(`${directory}/${name}`)}\nchmod ${mode} ${shellQuote(`${directory}/${name}`)}\n`
        }
        const probe = shellQuote(`${directory}/phone-probe.mjs`)
        if (variant === "foreign") source += `printf foreign > ${shellQuote(`${directory}/foreign`)}\n`
        if (variant === "symlink") source += `rm -- ${probe}\nln -s ${shellQuote(`${directory}/daemon.mjs`)} ${probe}\n`
        if (variant === "hardlink") source += `ln ${probe} ${shellQuote(`${directory}-probe-alias`)}\n`
        if (variant === "mode") source += `chmod 644 ${probe}\n`
        if (variant === "empty") source += `truncate -s0 ${probe}\n`
        if (variant === "oversized") source += `truncate -s8388609 ${probe}\n`
        if (variant === "directory") source += `rm -- ${probe}\nmkdir -m700 ${probe}\n`
        if (variant === "owner") source += `chown 1:1 ${probe}\n`
      }
      source += `snapshot() {\nfind ${shellQuote(root)} -printf '%P %y %m %U %n %s %l\\n' | sort\nfor directory in ${shellQuote(active)} ${shellQuote(previous)}; do\nfor name in runtime daemon.mjs manifest phone-probe.mjs; do\nif [ -r "$directory/$name" ] && [ -f "$directory/$name" ]; then sha256sum "$directory/$name"; fi\ndone\ndone\n}\nbefore=$(snapshot)\n`
      const commands = [
        sh(READ_ACTIVE_GENERATION_IDENTITY, active, uid),
        sh(MOVE_ACTIVE_TO_PREVIOUS, active, `${root}/another-previous`, uid),
        sh(CLEAN_ACTIVE_PREVIOUS, previous, uid),
        sh(INSPECT_PERSISTENT_ACTIVE_CUSTODY, root, uid),
        sh(MARK_PERSISTENT_CANDIDATE_START, root, uid, previous, intent),
        sh(RESTORE_PREVIOUS_ACTIVE_GENERATION, root, active, previous, rejected, uid,
          identity.runtimeDigest, String(identity.runtimeBytes), identity.bundleDigest, String(identity.bundleBytes),
          identity.runtimeDigest, String(identity.runtimeBytes), identity.bundleDigest, String(identity.bundleBytes)),
      ]
      for (const command of commands) {
        source += `status=0\n${command} >/tmp/tend-fixture-answer 2>/tmp/tend-fixture-error || status=$?\n[ "$status" = 1 ]\n[ "$(snapshot)" = "$before" ]\n`
      }
      source += `printf '%s\\n' ${shellQuote(intent)} > ${shellQuote(`${root}/active.start-intent`)}\nchmod 600 ${shellQuote(`${root}/active.start-intent`)}\nbefore=$(snapshot)\n` +
        `status=0\n${sh(CLEAR_PERSISTENT_CANDIDATE_START, root, uid, intent)} >/tmp/tend-fixture-answer 2>/tmp/tend-fixture-error || status=$?\n[ "$status" = 1 ]\n[ "$(snapshot)" = "$before" ]\n` +
        "printf 'gnu-unsafe-probe-refused\\n'\n"
      expect(await runGnuFixture(source)).toEqual({ exitCode: 0, stdout: "gnu-unsafe-probe-refused\n", stderr: "" })
    },
  )
}
