import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import type { Stats } from "node:fs"
import {
  link,
  mkdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import { describeLinuxArtifact } from "./artifact-generation"
import { encodeGatewayDocument, type GatewayDocument } from "../phone/phone-gateway"
import {
  preparePersistentRemoteRootCommand,
  publishPersistentActiveCommand,
  publishPrivateRemoteFileCommand,
} from "./remote-maintenance-commands"
import {
  createRemoteDaemonPlan,
  type RemoteDaemonPlan,
} from "./remote-daemon-plan"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

type Fixture = Readonly<{
  source: RemoteDaemonPlan
  target: RemoteDaemonPlan
  targetHome: string
  uid: string
  runtime: Buffer
  bundle: Buffer
  descriptor: ReturnType<typeof describeLinuxArtifact>
  gatewayPath: string
  gatewaySnapshot: string
}>

const mode = (value: Stats): number => value.mode & 0o777

const run = (argv: readonly string[], stdin?: string) => {
  const result = spawnSync(argv[0]!, [...argv.slice(1)], {
    encoding: "utf8",
    input: stdin,
  })
  if (result.error !== undefined) throw result.error
  return {
    exitCode: result.status ?? -1,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

const openFixture = async (): Promise<Fixture> => {
  const sourceRoot = await temporary.create("tend-maint-src-")
  const targetHome = await temporary.create("tend-maint-home-")
  const uid = String(process.getuid?.() ?? 0)
  const machineId = "brian@dev.internal"
  const source = createRemoteDaemonPlan({
    remoteUid: uid,
    machineId,
    remoteRoot: sourceRoot,
  })
  const target = createRemoteDaemonPlan({
    remoteUid: uid,
    machineId,
    remoteHome: targetHome,
  })
  const runtime = Buffer.from("#!/bin/sh\nexit 0\n")
  const bundle = Buffer.from("export const boot = true\n")
  const descriptor = describeLinuxArtifact({
    runtimeArchive: Buffer.from("runtime archive"),
    runtime,
    daemonBundle: bundle,
  })
  const manifest =
    `runtime ${descriptor.runtime.sha256}\n` +
    `daemon ${descriptor.daemonBundle.sha256}\n`

  await mkdir(source.active.directory, { mode: 0o700 })
  await writeFile(source.active.runtimePath, runtime, { mode: 0o700 })
  await writeFile(source.active.bundlePath, bundle, { mode: 0o600 })
  await writeFile(source.active.manifestPath, manifest, { mode: 0o600 })
  await link(source.active.runtimePath, join(source.root, "runtime-cache"))
  await link(source.active.bundlePath, join(source.root, "bundle-cache"))

  const gateway: GatewayDocument = {
    enabled: true,
    port: 7420,
    devices: [{
      id: "phone-1",
      name: "Brian's phone 📱",
      credential: { kind: "publicKey", jwk: { kty: "EC", crv: "P-256", x: "x".repeat(43), y: "y".repeat(43) } },
      pairedAt: "2026-09-02T00:00:00.000Z",
      lastSeenVia: "away",
    }],
    home: { id: "b".repeat(26) },
  }

  return {
    source,
    target,
    targetHome,
    uid,
    runtime,
    bundle,
    descriptor,
    gatewayPath: join(target.stateDirectory, "gateway.json"),
    gatewaySnapshot: encodeGatewayDocument(gateway),
  }
}

const closeFixture = async (fixture: Fixture): Promise<void> => {
  await Promise.all([
    rm(fixture.source.root, { recursive: true, force: true }),
    rm(fixture.targetHome, { recursive: true, force: true }),
  ])
}

const prepareTarget = async (fixture: Fixture): Promise<void> => {
  const command = preparePersistentRemoteRootCommand({
    daemon: fixture.target,
    ownerUid: fixture.uid,
  })
  expect(run(command)).toEqual({ exitCode: 0, stdout: "", stderr: "" })

  const root = await stat(fixture.target.root)
  const gate = await stat(fixture.target.provision.gatePath)
  expect({
    rootMode: mode(root),
    rootUid: root.uid,
    gateMode: mode(gate),
    gateUid: gate.uid,
    gateLinks: gate.nlink,
    gateBytes: gate.size,
  }).toEqual({
    rootMode: 0o700,
    rootUid: Number(fixture.uid),
    gateMode: 0o600,
    gateUid: Number(fixture.uid),
    gateLinks: 1,
    gateBytes: 0,
  })

  expect(run(command)).toEqual({ exitCode: 0, stdout: "", stderr: "" })
  expect((await stat(fixture.target.root)).ino).toBe(root.ino)
  expect((await stat(fixture.target.provision.gatePath)).ino).toBe(gate.ino)
}

const publishActive = (fixture: Fixture, token: string) =>
  run(publishPersistentActiveCommand({
    source: fixture.source,
    target: fixture.target,
    ownerUid: fixture.uid,
    descriptor: fixture.descriptor,
    token,
  }))

const publishGateway = (fixture: Fixture, token: string) => {
  const publication = publishPrivateRemoteFileCommand({
    path: fixture.gatewayPath,
    ownerUid: fixture.uid,
    contents: fixture.gatewaySnapshot,
    token,
  })
  return run(publication.argv, publication.stdin)
}

test.skipIf(process.platform !== "linux")(
  "a persistent active generation published by another build refuses the next publication and says so",
  async () => {
    const fixture = await openFixture()
    try {
      await prepareTarget(fixture)
      expect(publishActive(fixture, "1".repeat(32)).exitCode).toBe(0)
      const nextBuild = run(publishPersistentActiveCommand({
        source: fixture.source,
        target: fixture.target,
        ownerUid: fixture.uid,
        descriptor: { ...fixture.descriptor, runtime: { ...fixture.descriptor.runtime, sha256: "f".repeat(64) } },
        token: "2".repeat(32),
      }))
      expect(nextBuild.exitCode).not.toBe(0)
      expect(nextBuild.stderr).toBe(`The persistent active generation at ${fixture.target.active.directory} was published from another Tend build than the one deploying now.\n`)
      expect((await readFile(fixture.target.active.runtimePath)).toString("hex")).toBe(fixture.runtime.toString("hex"))
    } finally {
      await closeFixture(fixture)
    }
  },
)

const otherBuildManifest = `runtime ${"f".repeat(64)}\ndaemon ${"e".repeat(64)}\n`
const unprovenTargets: ReadonlyArray<readonly [string, (fixture: Fixture) => Promise<void>]> = [
  ["a symlink to a directory holding another build's manifest", async (fixture) => {
    const elsewhere = join(fixture.target.root, "elsewhere")
    await mkdir(elsewhere, { mode: 0o700 })
    await writeFile(join(elsewhere, "manifest"), otherBuildManifest, { mode: 0o600 })
    await symlink(elsewhere, fixture.target.active.directory)
  }],
  ["a directory with no manifest", async (fixture) => {
    await mkdir(fixture.target.active.directory, { mode: 0o700 })
  }],
  ["a directory whose manifest is a symlink to another build's manifest", async (fixture) => {
    const elsewhere = join(fixture.target.root, "elsewhere-manifest")
    await writeFile(elsewhere, otherBuildManifest, { mode: 0o600 })
    await mkdir(fixture.target.active.directory, { mode: 0o700 })
    await symlink(elsewhere, fixture.target.active.manifestPath)
  }],
  ["a regular file", async (fixture) => {
    await writeFile(fixture.target.active.directory, otherBuildManifest, { mode: 0o600 })
  }],
]
for (const [label, stand] of unprovenTargets) {
  test.skipIf(process.platform !== "linux")(
    `a persistent active target that is ${label} is refused without naming another build`,
    async () => {
      const fixture = await openFixture()
      try {
        await prepareTarget(fixture)
        await stand(fixture)
        const refused = publishActive(fixture, "3".repeat(32))
        expect(refused.exitCode).not.toBe(0)
        expect(refused.stderr).not.toContain("another Tend build")
      } finally {
        await closeFixture(fixture)
      }
    },
  )
}

test.skipIf(process.platform !== "linux")(
  "real maintenance publications copy linked artifacts and preserve exact private state on replay",
  async () => {
    const fixture = await openFixture()
    try {
      expect((await stat(fixture.source.active.runtimePath)).nlink).toBe(2)
      expect((await stat(fixture.source.active.bundlePath)).nlink).toBe(2)
      await prepareTarget(fixture)

      expect(publishActive(fixture, "1".repeat(32))).toEqual({
        exitCode: 0,
        stdout: "",
        stderr: "",
      })
      const firstRuntime = await stat(fixture.target.active.runtimePath)
      const firstBundle = await stat(fixture.target.active.bundlePath)
      expect({
        directoryMode: mode(await stat(fixture.target.active.directory)),
        runtimeHex: (await readFile(fixture.target.active.runtimePath)).toString("hex"),
        runtimeMode: mode(firstRuntime),
        runtimeLinks: firstRuntime.nlink,
        bundleHex: (await readFile(fixture.target.active.bundlePath)).toString("hex"),
        bundleMode: mode(firstBundle),
        bundleLinks: firstBundle.nlink,
      }).toEqual({
        directoryMode: 0o700,
        runtimeHex: fixture.runtime.toString("hex"),
        runtimeMode: 0o700,
        runtimeLinks: 1,
        bundleHex: fixture.bundle.toString("hex"),
        bundleMode: 0o600,
        bundleLinks: 1,
      })

      await mkdir(fixture.target.stateDirectory, { mode: 0o700 })
      expect(publishGateway(fixture, "2".repeat(32))).toEqual({
        exitCode: 0,
        stdout: "",
        stderr: "",
      })
      const firstGateway = await stat(fixture.gatewayPath)
      expect({
        contents: await readFile(fixture.gatewayPath, "utf8"),
        bytes: firstGateway.size,
        mode: mode(firstGateway),
        links: firstGateway.nlink,
      }).toEqual({
        contents: fixture.gatewaySnapshot,
        bytes: Buffer.byteLength(fixture.gatewaySnapshot),
        mode: 0o600,
        links: 1,
      })

      expect(publishActive(fixture, "3".repeat(32)).exitCode).toBe(0)
      expect(publishGateway(fixture, "4".repeat(32)).exitCode).toBe(0)
      expect((await stat(fixture.target.active.runtimePath)).ino).toBe(firstRuntime.ino)
      expect((await stat(fixture.target.active.bundlePath)).ino).toBe(firstBundle.ino)
      expect((await stat(fixture.gatewayPath)).ino).toBe(firstGateway.ino)
      expect(await readFile(fixture.gatewayPath, "utf8")).toBe(fixture.gatewaySnapshot)
    } finally {
      await closeFixture(fixture)
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "real maintenance publications refuse conflicting standing bytes without replacing them",
  async () => {
    const fixture = await openFixture()
    try {
      await prepareTarget(fixture)
      expect(publishActive(fixture, "5".repeat(32)).exitCode).toBe(0)
      await mkdir(fixture.target.stateDirectory, { mode: 0o700 })
      expect(publishGateway(fixture, "6".repeat(32)).exitCode).toBe(0)

      const foreignRuntime = Buffer.from("#!/bin/sh\nexit 91\n")
      await writeFile(fixture.target.active.runtimePath, foreignRuntime)
      const runtimeInode = (await stat(fixture.target.active.runtimePath)).ino
      expect(publishActive(fixture, "7".repeat(32)).exitCode).not.toBe(0)
      expect((await readFile(fixture.target.active.runtimePath)).toString("hex")).toBe(
        foreignRuntime.toString("hex"),
      )
      expect((await stat(fixture.target.active.runtimePath)).ino).toBe(runtimeInode)

      const foreignGateway = "{\"foreign\":true}\n"
      await writeFile(fixture.gatewayPath, foreignGateway)
      const gatewayInode = (await stat(fixture.gatewayPath)).ino
      expect(publishGateway(fixture, "8".repeat(32)).exitCode).not.toBe(0)
      expect(await readFile(fixture.gatewayPath, "utf8")).toBe(foreignGateway)
      expect((await stat(fixture.gatewayPath)).ino).toBe(gatewayInode)
    } finally {
      await closeFixture(fixture)
    }
  },
)
