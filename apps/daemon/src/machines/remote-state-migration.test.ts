import { carryHostingWithoutSteps } from "../test-support/carry-hosting"
import { testIds } from "../test-support/ids"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { describe, expect, test } from "bun:test"
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import {
  migrateRemoteStateV1,
  REMOTE_STATE_MIGRATION_MANIFEST,
  RemoteStateMigrationFailure,
  remoteStateMigrationMarkerV1,
  rewriteRemoteStateDocumentV1,
} from "./remote-state-migration"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { gatewayDocumentAt, type GatewayDocument } from "../phone/phone-gateway"
import type { StationHost } from "../stations/station-hosting"
import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { startRemoteHostingController } from "./remote-hosting"
import { homeGardenAsShipped, type ConfiguredAgentLaunchRecord, type LaunchRecord, type RawLaunchSessionRecord, type SessionRecord, type StateDocument } from "../state/state-document"
import { openStateWriter, STATE_DOCUMENT_FILENAME } from "../state/state-writer"
import { tendiesOfRole, tendyIn, withTendyAdded } from "../state/tendies"
import { stateDocumentOf, stationRecordOf } from "../test-support/documents"
import {
  restoreStateDocument,
  STATE_DOCUMENT_SCHEMA_VERSION,
  StateDocumentNewerError,
  NO_ADDED_ACCOUNTS,
} from "../state/state-document-version"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { pi } from "../../../../packages/tend/src/agents"
import { createSessionBoards } from "../sessions/session-boards"

const sourceRoot = "/tmp/tend-daemon-1000"
const targetState = "/home/brian/.local/share/dev.michiadas.tend/state"

const rawLaunchOf = (session: SessionRecord): LaunchRecord => {
  if (!("executable" in session.launch)) throw new Error("The migration fixture needs a raw launch record.")
  return session.launch
}

const conversation = (id: string): RawLaunchSessionRecord => {
  const sessionFile = `${sourceRoot}/conversations/${id}.jsonl`
  return {
    id,
    callsign: `called-${id}`,
    identityRevision: 0,
    displayName: id,
    alive: false,
    machine: "brian@dev.internal",
    terminal: "pi",
    terminalSessionId: null,
    token: `token-${id}`,
    launch: {
      executable: "/usr/bin/pi",
      args: ["--session", sessionFile, `opaque=${sourceRoot}`],
      cwd: `${sourceRoot}/opaque-cwd`,
      env: { OPAQUE_PATH: `${sourceRoot}/opaque-env` },
    },
    card: {
      station: { opaque: `${sourceRoot}/opaque-card` },
      agent: null,
    },
    asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    run: {
      kind: "conversation", keepAlive: false, rest: { kind: "released" },
      program: "pi",
      sessionFile,
      summary: {
        status: "exited",
        revision: 7,
        epoch: 2,
        pendingRequests: 0,
      },
    },
  }
}

const respelled = (value: unknown, pairs: readonly (readonly [string, string])[]): any =>
  JSON.parse(pairs.reduce((text, [from, to]) => text.replaceAll(from, to), JSON.stringify(value)))
const PRE_RENAME = [['"stations":', '"contexts":'], ['"stationId":', '"contextId":'], ['"station":', '"context":']] as const
const preRename = (value: unknown) => respelled(value, PRE_RENAME)
const stationSpelled = (value: unknown) => respelled(value, PRE_RENAME.map(([to, from]) => [from, to] as const))

const workers = () => stationRecordOf("workers", { title: "Workers", updatedRevision: 18, draw: { opaque: `${sourceRoot}/opaque-draw` } })

const document = (): StateDocument => stateDocumentOf({
  revision: 19,
  homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
  stations: [{ ...workers(), sessions: [conversation("active")] }],
  archived: [
    { stationId: "workers", session: conversation("archived") },
  ],
  invocations: {
    "inv-1": {
      outcome: "result",
      result: { opaque: `${sourceRoot}/opaque-invocation` },
    },
  },
  retainedInvocations: ["inv-1"],
  requests: [],
})

const privateFile = async (path: string, contents: string): Promise<void> => {
  await writeFile(path, contents, { mode: 0o600 })
}

const gatewayFixture: GatewayDocument = {
  enabled: true,
  port: 7421,
  devices: [
    {
      id: "phone-1",
      name: "Brian's phone",
      credential: { kind: "publicKey", jwk: { kty: "EC", crv: "P-256", x: "x".repeat(43), y: "y".repeat(43) } },
      pairedAt: "2026-09-01T00:00:00.000Z",
      lastSeenVia: "away",
    },
  ],
  home: { id: "a".repeat(26) },
}

const hostingRecoveryStub = {
  declaredFacts: () => undefined,
  tick: async () => {},
  reload: async () => {
    throw new Error("The staging-only fixture must not reload a station.")
  },
} as unknown as StationHost

const hostedSyncInput = () => {
  const files = [
    {
      path: "tend.station.ts",
      contents: Buffer.from("export default { id: 'workers' }\n").toString(
        "base64",
      ),
    },
  ]
  return {
    machineId: "brian@dev.internal",
    stationId: "workers",
    fingerprint: "hosted-fingerprint-v1",
    transferDigest: digestEncodedStationTransferFiles(files),
    files,
  }
}

const createRecoverableHostedStage = async (input: {
  stateDirectory: string
  stationsRoot: string
}): Promise<ReturnType<typeof hostedSyncInput>> => {
  await rm(input.stationsRoot, { recursive: true, force: true })
  await mkdir(input.stationsRoot, { mode: 0o700 })
  await rm(join(input.stateDirectory, "hosted-staging"), {
    recursive: true,
    force: true,
  })
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: input.stateDirectory })
  const controller = startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime,
    stateDirectory: input.stateDirectory,
    stationsRoot: input.stationsRoot,
    machineId: "brian@dev.internal",
    hosting: hostingRecoveryStub,
    writer,
  })
  const sync = hostedSyncInput()
  try {
    await controller.sync(sync)
  } finally {
    await controller.stop()
    await writer.close()
  }
  return sync
}

const filesystemDocument = (legacy: string): StateDocument => {
  const active = conversation("active")
  const archived = conversation("archived")
  const rebase = (session: RawLaunchSessionRecord): SessionRecord => {
    if (session.run?.kind !== "conversation") {
      throw new Error("The migration fixture needs a conversation.")
    }
    const oldFile = session.run.sessionFile!
    const newFile = oldFile.replace(sourceRoot, legacy)
    return {
      ...session,
      launch: {
        ...session.launch,
        args: rawLaunchOf(session).args?.map((argument) =>
          argument === oldFile ? newFile : argument,
        ),
      },
      run: { ...session.run, sessionFile: newFile },
    }
  }
  return stateDocumentOf({
    ...document(),
    stations: [{ ...workers(), sessions: [rebase(active)] }],
    archived: [{ stationId: "workers", session: rebase(archived) }],
  })
}

const directorySnapshot = async (root: string): Promise<unknown> => {
  const visit = async (directory: string, prefix: string): Promise<unknown[]> => {
    const entries = await readdir(directory, { withFileTypes: true })
    entries.sort((left, right) => left.name.localeCompare(right.name))
    const snapshot: unknown[] = []
    for (const entry of entries) {
      const path = join(directory, entry.name)
      const logical = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`
      const standing = await lstat(path)
      if (entry.isDirectory()) {
        snapshot.push({
          path: logical,
          kind: "directory",
          mode: standing.mode & 0o777,
          entries: await visit(path, logical),
        })
      } else {
        snapshot.push({
          path: logical,
          kind: entry.isFile() ? "file" : "other",
          mode: standing.mode & 0o777,
          bytes: Buffer.from(await readFile(path)).toString("base64"),
        })
      }
    }
    return snapshot
  }
  return visit(root, "")
}

const createFilesystemWorld = async () => {
  const legacy = await mkdtemp("/tmp/tend-migration-legacy-")
  const remoteHome = await mkdtemp(join(tmpdir(), "tend-migration-home-"))
  const remoteUid = String((await stat(remoteHome)).uid)
  const service = createRemoteUserServicePlan({
    remoteUid,
    remoteHome,
    machineId: "brian@dev.internal",
  })
  await mkdir(service.daemon.root, { recursive: true, mode: 0o700 })
  await chmod(service.daemon.root, 0o700)
  const durableDirectories = [
    "conversations",
    "contexts/workers",
    "context-pins/workers",
    "hosted-staging/.incoming-interrupted",
  ]
  for (const directory of durableDirectories) {
    await mkdir(join(legacy, directory), { recursive: true, mode: 0o700 })
  }
  await mkdir(join(legacy, "context-builds/derived"), {
    recursive: true,
    mode: 0o700,
  })
  await mkdir(join(legacy, "program-adapters-v1"), {
    mode: 0o700,
  })
  await mkdir(join(legacy, "artifacts"), { mode: 0o700 })
  await mkdir(join(legacy, "active"), { mode: 0o700 })
  await privateFile(
    join(legacy, STATE_DOCUMENT_FILENAME),
    `${JSON.stringify(preRename(filesystemDocument(legacy)), null, 2)}\n`,
  )
  await privateFile(join(legacy, "conversations/active.jsonl"), "active\n")
  await privateFile(join(legacy, "conversations/archived.jsonl"), "archived\n")
  await privateFile(join(legacy, "contexts/workers/tend.context.ts"), "context\n")
  await privateFile(join(legacy, "context-pins/workers/pin.json"), "pin\n")
  await privateFile(
    join(legacy, "hosted-staging/.incoming-interrupted/manifest.json"),
    "staged\n",
  )
  await gatewayDocumentAt(legacy).save(gatewayFixture)
  await privateFile(join(legacy, "relay.url"), "https://relay.example\n")
  await privateFile(join(legacy, "context-builds/derived/cache"), "derived\n")
  await privateFile(join(legacy, "program-adapters-v1/pi.ts"), "derived\n")
  await privateFile(join(legacy, "artifacts/runtime"), "lifecycle\n")
  await privateFile(join(legacy, "active/runtime"), "runtime\n")
  await privateFile(join(legacy, "active/daemon.mjs"), "daemon\n")
  await privateFile(join(legacy, "active/manifest"), "manifest\n")
  await privateFile(join(legacy, "provision.gate"), "gate\n")
  await privateFile(join(legacy, "provision.lock"), "lock\n")
  await privateFile(join(legacy, "unrelated-sentinel"), "unrelated\n")
  await privateFile(join(legacy, "tend.sock"), "runtime\n")
  await privateFile(join(legacy, "tend.sock.lock"), "runtime\n")
  await chmod(join(legacy, STATE_DOCUMENT_FILENAME), 0o644)
  await chmod(join(legacy, "gateway.json"), 0o644)
  await chmod(join(legacy, "context-pins"), 0o755)
  await chmod(join(legacy, "context-pins/workers"), 0o755)
  return { legacy, remoteHome, remoteUid, service }
}

const MIGRATED_AT = 1_000_000_000_000

describe("remote durable-state migration", () => {
  test("only typed active and archived conversation paths move to persistent state", () => {
    const source = document()
    const before = JSON.stringify(source)

    const { document: migrated } = rewriteRemoteStateDocumentV1({
      now: MIGRATED_AT,
      remoteUid: "1000",
      legacyStateDirectory: sourceRoot,
      persistentStateDirectory: targetState,
      document: source,
    })

    const active = tendiesOfRole(migrated, "workers")[0]!
    const archived = migrated.archived[0]!.session
    expect(active.run?.kind === "conversation" && active.run.sessionFile).toBe(
      `${targetState}/conversations/active.jsonl`,
    )
    expect(archived.run?.kind === "conversation" && archived.run.sessionFile).toBe(
      `${targetState}/conversations/archived.jsonl`,
    )
    expect(rawLaunchOf(active).args).toEqual([
      "--session",
      `${targetState}/conversations/active.jsonl`,
      `opaque=${sourceRoot}`,
    ])
    expect(rawLaunchOf(archived).args).toEqual([
      "--session",
      `${targetState}/conversations/archived.jsonl`,
      `opaque=${sourceRoot}`,
    ])
    expect({
      cwd: rawLaunchOf(active).cwd,
      env: rawLaunchOf(active).env,
      card: active.card,
      draw: migrated.stations[0]!.draw,
      invocations: migrated.invocations,
      revision: migrated.revision,
      token: active.token,
    }).toEqual({
      cwd: `${sourceRoot}/opaque-cwd`,
      env: { OPAQUE_PATH: `${sourceRoot}/opaque-env` },
      card: {
        station: { opaque: `${sourceRoot}/opaque-card` },
        agent: null,
      },
      draw: { opaque: `${sourceRoot}/opaque-draw` },
      invocations: {
        "inv-1": {
          outcome: "result",
          result: { opaque: `${sourceRoot}/opaque-invocation` },
        },
      },
      revision: 19,
      token: "token-active",
    })
    expect(JSON.stringify(source)).toBe(before)
  })

  test("a legacy document from before versioning climbs the ladder on its way: its sessions are stamped with the migration's clock", () => {
    const now = Date.parse("2026-09-10T12:00:00Z")
    const { document: migrated } = rewriteRemoteStateDocumentV1({
      remoteUid: "1000",
      legacyStateDirectory: sourceRoot,
      persistentStateDirectory: targetState,
      document: preRename(document()),
      now,
    })
    const stamp = new Date(now).toISOString()
    expect(tendiesOfRole(migrated, "workers")[0]).toMatchObject({ createdAt: stamp, lastActiveAt: stamp })
    expect(migrated.archived[0]!.session).toMatchObject({ createdAt: stamp, lastActiveAt: stamp })
  })

  test("a document a newer build wrote is refused by its versions, never as the generic refusal", () => {
    expect(() =>
      rewriteRemoteStateDocumentV1({
        now: MIGRATED_AT,
        remoteUid: "1000",
        legacyStateDirectory: sourceRoot,
        persistentStateDirectory: targetState,
        document: { schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: "9.9.9", ...document() },
        buildId: "0.0.5",
      }),
    ).toThrow(StateDocumentNewerError)
    expect(() =>
      rewriteRemoteStateDocumentV1({
        now: MIGRATED_AT,
        remoteUid: "1000",
        legacyStateDirectory: sourceRoot,
        persistentStateDirectory: targetState,
        document: { schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: "9.9.9", ...document() },
        buildId: "0.0.5",
      }),
    ).toThrow(`schema version ${STATE_DOCUMENT_SCHEMA_VERSION + 1}, written by build 9.9.9; this build (0.0.5)`)
  })

  test("a record with a state directory moves whole: every launch path inside it follows, its resume is carried verbatim, and the program still opens the forked file by name", () => {
    const sourceDir = `${sourceRoot}/conversations/branchy`
    const forked = `${sourceDir}/session-fork-1.jsonl`
    const branchy: SessionRecord = {
      ...conversation("branchy"),
      launch: {
        executable: "/usr/bin/pi",
        args: ["--mode", "rpc", "--session", forked, `opaque=${sourceRoot}`],
        env: { PROGRAM_HOME: `${sourceDir}/home`, OPAQUE_PATH: `${sourceRoot}/opaque-env` },
      },
      run: {
        kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
        program: "pi",
        stateDir: sourceDir,
        resume: { sessionFile: forked },
        summary: { status: "exited", revision: 3, epoch: 2, pendingRequests: 0 },
      },
    }
    const source = withTendyAdded(document(), "workers", branchy)

    const { document: migrated } = rewriteRemoteStateDocumentV1({
      now: MIGRATED_AT,
      remoteUid: "1000",
      legacyStateDirectory: sourceRoot,
      persistentStateDirectory: targetState,
      document: source,
    })
    const moved = tendiesOfRole(migrated, "workers")[1]!
    const targetDir = `${targetState}/conversations/branchy`
    if (moved.run?.kind !== "conversation") throw new Error("the record lost its run")
    expect(moved.run.stateDir).toBe(targetDir)
    expect(rawLaunchOf(moved).args).toEqual(["--mode", "rpc", "--session", `${targetDir}/session-fork-1.jsonl`, `opaque=${sourceRoot}`])
    expect(rawLaunchOf(moved).env).toEqual({ PROGRAM_HOME: `${targetDir}/home`, OPAQUE_PATH: `${sourceRoot}/opaque-env` })
    expect(moved.run.resume).toEqual({ sessionFile: forked })
    expect(pi().command({ newId: testIds(0), stateDir: moved.run.stateDir!, files: { "tend-pi.md": "/presence.md" }, resume: moved.run.resume }).args).toContain(`${targetDir}/session-fork-1.jsonl`)
    expect(pi().transport.transcript!.file(moved.run.stateDir!, moved.run.resume)).toBe(`${targetDir}/session-fork-1.jsonl`)
  })

  test("a configured agent record moves whole with its variant, rebasing only authored paths under the owned root", () => {
    const sourceDir = `${sourceRoot}/conversations/branchy`
    const summary = { status: "exited" as const, revision: 3, epoch: 2, pendingRequests: 0 }
    const configured = (launch: ConfiguredAgentLaunchRecord): StateDocument => {
      const source = withTendyAdded(document(), "workers", {
        ...conversation("branchy"),
        launch,
        run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir: sourceDir, summary },
      })
      return source
    }
    const { document: migrated } = rewriteRemoteStateDocumentV1({
      now: MIGRATED_AT,
      remoteUid: "1000",
      legacyStateDirectory: sourceRoot,
      persistentStateDirectory: targetState,
      document: configured({
        kind: "configured-agent",
        cwd: `${sourceDir}/work`,
        env: { PROGRAM_HOME: `${sourceDir}/home`, CALLER_HOME: "/home/brian" },
      }),
    })
    const moved = tendiesOfRole(migrated, "workers")[1]!
    const targetDir = `${targetState}/conversations/branchy`
    if (moved.run?.kind !== "conversation") throw new Error("the record lost its run")
    expect(moved.run.stateDir).toBe(targetDir)
    expect(moved.launch).toEqual({
      kind: "configured-agent",
      cwd: `${targetDir}/work`,
      env: { PROGRAM_HOME: `${targetDir}/home`, CALLER_HOME: "/home/brian" },
    })

    expect(() =>
      rewriteRemoteStateDocumentV1({
        now: MIGRATED_AT,
        remoteUid: "1000",
        legacyStateDirectory: sourceRoot,
        persistentStateDirectory: targetState,
        document: configured({ kind: "configured-agent", env: { OTHER: `${sourceRoot}/conversations/active` } }),
      }),
    ).toThrow("The remote state migration was refused.")
  })

  test("a switched record's retired directories move with it, and one outside the owned root refuses the migration", () => {
    const sourceDir = `${sourceRoot}/conversations/branchy-b`
    const summary = { status: "exited" as const, revision: 3, epoch: 3, pendingRequests: 0 }
    const switched = (retired: readonly string[]): StateDocument => {
      const source = withTendyAdded(document(), "workers", {
        ...conversation("branchy"),
        launch: { kind: "configured-agent" },
        run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "fake-b", stateDir: sourceDir, summary, retired },
      })
      return source
    }
    const { document: migrated } = rewriteRemoteStateDocumentV1({
      now: MIGRATED_AT,
      remoteUid: "1000",
      legacyStateDirectory: sourceRoot,
      persistentStateDirectory: targetState,
      document: switched([`${sourceRoot}/conversations/branchy`, `${sourceRoot}/conversations/branchy-a`]),
    })
    const moved = tendiesOfRole(migrated, "workers")[1]!
    if (moved.run?.kind !== "conversation") throw new Error("the record lost its run")
    expect(moved.run.stateDir).toBe(`${targetState}/conversations/branchy-b`)
    expect(moved.run.retired).toEqual([`${targetState}/conversations/branchy`, `${targetState}/conversations/branchy-a`])
    for (const outside of [["/elsewhere/branchy"], [`${sourceRoot}/conversations/nested/deeper`]]) {
      expect(() => rewriteRemoteStateDocumentV1({
        now: MIGRATED_AT,
        remoteUid: "1000",
        legacyStateDirectory: sourceRoot,
        persistentStateDirectory: targetState,
        document: switched(outside),
      })).toThrow("The remote state migration was refused.")
    }
  })

  test("a same-host state-directory cutover leaves external transcript authority verbatim and owned roots relative", () => {
    const sourceDir = `${sourceRoot}/conversations/branchy`
    const summary = { status: "exited" as const, revision: 3, epoch: 2, pendingRequests: 0 }
    const source = withTendyAdded(document(), "workers", {
      ...conversation("branchy"),
      launch: { kind: "configured-agent" },
      run: {
        kind: "conversation", keepAlive: false, rest: { kind: "none" as const },
        program: "pi",
        stateDir: sourceDir,
        summary,
        transcriptAccess: {
          epoch: 2,
          roots: [
            { kind: "owned", relative: "logs" },
            { kind: "external", anchor: "/Users/brian/.pi", device: "16777232", inode: "987", relative: "projects/slug" },
          ],
        },
      },
    })
    const { document: migrated } = rewriteRemoteStateDocumentV1({
      now: MIGRATED_AT,
      remoteUid: "1000",
      legacyStateDirectory: sourceRoot,
      persistentStateDirectory: targetState,
      document: source,
    })
    const moved = tendiesOfRole(migrated, "workers")[1]!
    if (moved.run?.kind !== "conversation") throw new Error("the record lost its run")
    expect(moved.run.stateDir).toBe(`${targetState}/conversations/branchy`)
    expect(moved.run.transcriptAccess).toEqual({
      epoch: 2,
      roots: [
        { kind: "owned", relative: "logs" },
        { kind: "external", anchor: "/Users/brian/.pi", device: "16777232", inode: "987", relative: "projects/slug" },
      ],
    })
  })

  test("a record with a state directory whose launch names another conversation's home is refused", () => {
    const sourceDir = `${sourceRoot}/conversations/branchy`
    const stateDirRecord = (launch: LaunchRecord): StateDocument => {
      const source = withTendyAdded(document(), "workers", {
        ...conversation("branchy"),
        launch,
        run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir: sourceDir, summary: { status: "exited", revision: 3, epoch: 2, pendingRequests: 0 } },
      })
      return source
    }
    const siblingArgument = stateDirRecord({ executable: "/usr/bin/pi", args: ["--session", `${sourceRoot}/conversations/active.jsonl`] })
    const siblingEnv = stateDirRecord({ executable: "/usr/bin/pi", args: [], env: { HOME: `${sourceRoot}/conversations/other` } })
    const rootItself = stateDirRecord({ executable: "/usr/bin/pi", args: [`${sourceRoot}/conversations`] })
    for (const refused of [siblingArgument, siblingEnv, rootItself]) {
      expect(() =>
        rewriteRemoteStateDocumentV1({
          now: MIGRATED_AT,
          remoteUid: "1000",
          legacyStateDirectory: sourceRoot,
          persistentStateDirectory: targetState,
          document: refused,
        }),
      ).toThrow("The remote state migration was refused.")
    }
    const elsewhere = stateDirRecord({ executable: "/usr/bin/pi", args: ["--resume", "abc"] })
    expect(rawLaunchOf(tendiesOfRole(rewriteRemoteStateDocumentV1({ now: MIGRATED_AT, remoteUid: "1000", legacyStateDirectory: sourceRoot, persistentStateDirectory: targetState, document: elsewhere })
      .document, "workers")[1]!).args).toEqual(["--resume", "abc"])
  })

  test("missing, duplicate, or out-of-root transcript bindings are refused", () => {
    const missing = document()
    rawLaunchOf(tendiesOfRole(missing, "workers")[0]!).args = ["--session"]
    const duplicate = document()
    const duplicateSession = tendiesOfRole(duplicate, "workers")[0]!
    rawLaunchOf(duplicateSession).args!.push(
      (duplicateSession.run as { sessionFile: string }).sessionFile,
    )
    const outside = document()
    ;(
      tendiesOfRole(outside, "workers")[0]!.run as { sessionFile: string }
    ).sessionFile = "/home/brian/other.jsonl"

    for (const refused of [missing, duplicate, outside]) {
      expect(() =>
        rewriteRemoteStateDocumentV1({
          now: MIGRATED_AT,
          remoteUid: "1000",
          legacyStateDirectory: sourceRoot,
          persistentStateDirectory: targetState,
          document: refused,
        }),
      ).toThrow("The remote state migration was refused.")
    }
  })

  test("publishes one verified durable generation and retires volatile legacy state", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const retiredLegacy = `${world.legacy}.retired`
    const hostedSync = await createRecoverableHostedStage({
      stateDirectory: world.legacy,
      stationsRoot: join(world.legacy, "contexts"),
    })
    try {
      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "a".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "published" })

      for (const retired of [
        STATE_DOCUMENT_FILENAME,
        "conversations",
        "contexts",
        "context-pins",
        "hosted-staging",
        "gateway.json",
        "relay.url",
      ]) {
        expect(await Bun.file(join(world.legacy, retired)).exists()).toBe(false)
      }
      for (const runtimeOnly of [
        "context-builds/derived/cache",
        "program-adapters-v1/pi.ts",
        "artifacts/runtime",
        "active/runtime",
        "active/daemon.mjs",
        "active/manifest",
        "provision.gate",
        "provision.lock",
        "tend.sock",
        "tend.sock.lock",
        "unrelated-sentinel",
      ]) {
        expect(await Bun.file(join(world.legacy, runtimeOnly)).exists()).toBe(true)
      }
      expect(await readFile(world.service.service.migrationReceipt.path, "utf8")).toBe(
        world.service.service.migrationReceipt.text,
      )
      expect(await gatewayDocumentAt(target).load()).toEqual(gatewayFixture)
      expect(await Bun.file(join(target, REMOTE_STATE_MIGRATION_MANIFEST)).exists()).toBe(
        true,
      )
      for (const durable of [
        "context-pins/workers/pin.json",
        "gateway.json",
        "relay.url",
      ]) {
        expect(await Bun.file(join(target, durable)).exists()).toBe(true)
      }
      expect((await lstat(join(target, "contexts"))).isDirectory()).toBe(true)
      expect(
        (await lstat(join(target, "hosted-staging"))).isDirectory(),
      ).toBe(true)
      for (const excluded of [
        "context-builds",
        "program-adapters-v1",
        "artifacts",
        "tend.sock",
        "tend.sock.lock",
      ]) {
        expect(await Bun.file(join(target, excluded)).exists()).toBe(false)
      }
      expect((await lstat(join(target, STATE_DOCUMENT_FILENAME))).mode & 0o777).toBe(
        0o600,
      )
      const published = JSON.parse(await readFile(join(target, STATE_DOCUMENT_FILENAME), "utf8"))
      expect(published).toMatchObject({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: TEND_BUILD_ID })
      const restored = restoreStateDocument(published, { now: MIGRATED_AT, buildId: TEND_BUILD_ID, homeAccounts: NO_ADDED_ACCOUNTS })
      expect(restored.migrations).toEqual([])
      expect(tendiesOfRole(restored.document, "workers")[0]!.createdAt).toBeDefined()
      expect((await lstat(join(target, "gateway.json"))).mode & 0o777).toBe(
        0o600,
      )
      expect((await lstat(join(target, "context-pins"))).mode & 0o777).toBe(
        0o700,
      )

      await rename(world.legacy, retiredLegacy)
      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: target })
      const hosted = startRemoteHostingController({ carry: carryHostingWithoutSteps(), randomId: testIds(0), runtime,
        stateDirectory: target,
        stationsRoot: join(target, "contexts"),
        machineId: "brian@dev.internal",
        hosting: hostingRecoveryStub,
        writer,
      })
      try {
        await hosted.ready()
        const stagedBefore = await directorySnapshot(
          join(target, "hosted-staging"),
        )
        await expect(hosted.sync(hostedSync)).resolves.toEqual({
          fingerprint: hostedSync.fingerprint,
          transferDigest: hostedSync.transferDigest,
          activeFingerprint: null,
        })
        expect(await directorySnapshot(join(target, "hosted-staging"))).toEqual(
          stagedBefore,
        )
        const active = tendiesOfRole(writer.current(), "workers")[0]!
        const archived = writer.current().archived[0]!.session
        expect(active.run?.kind === "conversation" && active.run.sessionFile).toBe(
          join(target, "conversations/active.jsonl"),
        )
        expect(archived.run?.kind === "conversation" && archived.run.sessionFile).toBe(
          join(target, "conversations/archived.jsonl"),
        )
        expect(await readFile((active.run as { sessionFile: string }).sessionFile, "utf8")).toBe(
          "active\n",
        )
        expect(await readFile((archived.run as { sessionFile: string }).sessionFile, "utf8")).toBe(
          "archived\n",
        )
      } finally {
        await hosted.stop()
        await writer.close()
      }
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(retiredLegacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a legacy document's whole closed boards land as files: the remote daemon lists each and restores it with its shapes", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const ids = ["plan", "notes.v2"]
    const shapesOf = (board: string) => [{ id: `kept-${board}`, kind: "rect", x: 0, y: 0, w: 100, h: 40, text: board }]
    try {
      const legacyPath = join(world.legacy, STATE_DOCUMENT_FILENAME)
      const legacy = JSON.parse(await readFile(legacyPath, "utf8"))
      legacy.contexts[0].sessions[0].run.archivedBoards = Object.fromEntries(ids.map((board) => [
        board,
        { name: `Old ${board}`, revision: 3, shapes: shapesOf(board) },
      ]))
      await writeFile(legacyPath, JSON.stringify(legacy))

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "c".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "published" })
      expect(await readFile(join(target, STATE_DOCUMENT_FILENAME), "utf8")).not.toContain("kept-plan")

      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: target })
      try {
        const boards = createSessionBoards({ writer, now: () => new Date(MIGRATED_AT), mintId: () => "bc-test", capturePages: async () => new Map() })
        const person = { kind: "user" } as const
        expect((await boards.archived({ session: "active" }, person)).boards).toEqual(
          ids.map((board) => ({ sessionId: "active", boardId: board, name: `Old ${board}` })),
        )
        for (const board of ids) {
          await boards.patch({ session: "active", board, ops: [{ op: "restore" }] }, person)
          expect(await boards.read({ session: "active", board }, person)).toMatchObject({ boards: { [board]: { name: `Old ${board}`, shapes: shapesOf(board) } } })
        }
      } finally {
        await writer.close()
      }
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a conversation's state directory moves whole and lands private: every file inside it, and nothing that is not a file or a directory", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    try {
      const home = join(world.legacy, "conversations/branchy")
      await mkdir(home, { mode: 0o700 })
      await mkdir(join(home, "home"), { mode: 0o700 })
      await writeFile(join(home, "session.jsonl"), "first\n", { mode: 0o644 })
      await writeFile(join(home, "session-fork-1.jsonl"), "branch\n", { mode: 0o600 })
      await writeFile(join(home, "home/settings.json"), "{}\n", { mode: 0o600 })
      const standing = stationSpelled(JSON.parse(await readFile(join(world.legacy, STATE_DOCUMENT_FILENAME), "utf8"))) as StateDocument
      const standingWithBranchy = withTendyAdded(standing, "workers", {
        ...conversation("branchy"),
        launch: { executable: "/usr/bin/pi", args: ["--mode", "rpc", "--session", join(home, "session-fork-1.jsonl")], env: { PROGRAM_HOME: join(home, "home") } },
        run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", stateDir: home, resume: { sessionFile: join(home, "session-fork-1.jsonl") }, summary: { status: "exited", revision: 3, epoch: 2, pendingRequests: 0 } },
      })
      await writeFile(join(world.legacy, STATE_DOCUMENT_FILENAME), `${JSON.stringify(preRename(standingWithBranchy), null, 2)}\n`)

      await symlink(join(world.legacy, "relay.url"), join(home, "elsewhere"))
      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "b".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).rejects.toThrow("The remote state migration was refused.")
      expect(await Bun.file(join(target, "conversations/branchy/session-fork-1.jsonl")).exists()).toBe(false)
      await unlink(join(home, "elsewhere"))

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "c".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "published" })
      const movedHome = join(target, "conversations/branchy")
      expect(await readFile(join(movedHome, "session.jsonl"), "utf8")).toBe("first\n")
      expect(await readFile(join(movedHome, "session-fork-1.jsonl"), "utf8")).toBe("branch\n")
      expect(await readFile(join(movedHome, "home/settings.json"), "utf8")).toBe("{}\n")
      expect((await lstat(movedHome)).mode & 0o777).toBe(0o700)
      expect((await lstat(join(movedHome, "session.jsonl"))).mode & 0o777).toBe(0o600)
      expect((await lstat(join(movedHome, "home"))).mode & 0o777).toBe(0o700)
      const moved = JSON.parse(await readFile(join(target, STATE_DOCUMENT_FILENAME), "utf8")) as StateDocument
      const branchy = tendyIn(moved, "branchy")?.session
      if (branchy?.run?.kind !== "conversation") throw new Error("the record lost its run")
      expect(branchy.run.stateDir).toBe(movedHome)
      expect(rawLaunchOf(branchy).args).toContain(join(movedHome, "session-fork-1.jsonl"))
      expect(rawLaunchOf(branchy).env).toEqual({ PROGRAM_HOME: join(movedHome, "home") })
      expect(branchy.run.resume).toEqual({ sessionFile: join(home, "session-fork-1.jsonl") })
      expect(pi().command({ newId: testIds(0), stateDir: branchy.run.stateDir!, files: { "tend-pi.md": "/presence.md" }, resume: branchy.run.resume }).args).toContain(join(movedHome, "session-fork-1.jsonl"))
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("adopting exact persistent authority also retires recreated legacy state", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    try {
      await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "1".repeat(32),
        boundedLegacyRootOverride: world.legacy,
      })
      await mkdir(join(world.legacy, "conversations"), {
        mode: 0o700,
      }).catch(() => undefined)
      await privateFile(
        join(world.legacy, "conversations/stale.jsonl"),
        "stale volatile transcript\n",
      )

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "2".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "adopted" })

      expect(
        await Bun.file(join(world.legacy, "conversations/stale.jsonl")).exists(),
      ).toBe(false)
      expect(
        await Bun.file(join(target, "conversations/active.jsonl")).exists(),
      ).toBe(true)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("legacy-state retirement refuses links without touching their targets", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const victim = await mkdtemp(join(tmpdir(), "tend-retirement-victim-"))
    try {
      await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "3".repeat(32),
        boundedLegacyRootOverride: world.legacy,
      })
      await privateFile(join(victim, "keep.jsonl"), "must survive\n")
      await symlink(victim, join(world.legacy, "conversations"))

      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "4".repeat(32),
        boundedLegacyRootOverride: world.legacy,
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "persistent",
      )
      expect(await readFile(join(victim, "keep.jsonl"), "utf8")).toBe(
        "must survive\n",
      )
      expect((await lstat(join(world.legacy, "conversations"))).isSymbolicLink()).toBe(
        true,
      )
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
      await rm(victim, { recursive: true, force: true })
    }
  })

  test("legacy-state retirement never deletes a directory replaced after identity capture", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const captured = join(world.legacy, "captured-conversations")
    let replaced = false
    try {
      await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "5".repeat(32),
        boundedLegacyRootOverride: world.legacy,
      })
      await mkdir(join(world.legacy, "conversations"), { mode: 0o700 })
      await privateFile(
        join(world.legacy, "conversations/captured.jsonl"),
        "captured\n",
      )

      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "6".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        beforeLegacyStateEntryRetirement: async (entry) => {
          if (entry.path !== "conversations") return
          replaced = true
          await rename(join(world.legacy, entry.path), captured)
          await mkdir(join(world.legacy, entry.path), { mode: 0o700 })
          await privateFile(
            join(world.legacy, entry.path, "replacement.jsonl"),
            "replacement\n",
          )
        },
      }).catch((error: unknown) => error)

      expect(replaced).toBe(true)
      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "persistent",
      )
      expect(await readFile(join(captured, "captured.jsonl"), "utf8")).toBe(
        "captured\n",
      )
      expect(
        await readFile(
          join(world.legacy, "conversations/replacement.jsonl"),
          "utf8",
        ),
      ).toBe("replacement\n")
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("partial legacy-state retirement resumes from persistent authority without recopying", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const receipt = world.service.service.migrationReceipt
    try {
      const interruption = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: receipt,
        stageToken: "7".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        beforeLegacyStateEntryRetirement: (entry) => {
          if (entry.path === "contexts") {
            throw new Error("lost process during legacy retirement")
          }
        },
      }).catch((error: unknown) => error)

      expect(interruption).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((interruption as RemoteStateMigrationFailure).authority).toBe(
        "persistent",
      )
      expect(await readFile(receipt.path, "utf8")).toBe(receipt.text)
      expect(
        await readFile(join(target, REMOTE_STATE_MIGRATION_MANIFEST), "utf8"),
      ).toBe(remoteStateMigrationMarkerV1({
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        boundedLegacyRootOverride: world.legacy,
      }).text)
      expect(
        await readFile(join(target, "conversations/active.jsonl"), "utf8"),
      ).toBe("active\n")
      await expect(lstat(join(world.legacy, STATE_DOCUMENT_FILENAME))).rejects.toMatchObject({
        code: "ENOENT",
      })
      await expect(lstat(join(world.legacy, "conversations"))).rejects.toMatchObject({
        code: "ENOENT",
      })
      for (const notYetRetired of [
        "contexts/workers/tend.context.ts",
        "context-pins/workers/pin.json",
        "hosted-staging/.incoming-interrupted/manifest.json",
        "gateway.json",
        "relay.url",
      ]) {
        expect(await Bun.file(join(world.legacy, notYetRetired)).exists()).toBe(true)
      }
      for (const runtimeOnly of [
        "active/runtime",
        "provision.gate",
        "provision.lock",
        "tend.sock",
        "tend.sock.lock",
        "unrelated-sentinel",
      ]) {
        expect(await Bun.file(join(world.legacy, runtimeOnly)).exists()).toBe(true)
      }

      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: target })
      await writer.write((standing) => ({
        ...standing,
        stations: standing.stations.map((station) => ({
          ...station,
          title: "persistent mutation after retirement interruption",
        })),
      }))
      await writer.close()
      await chmod(join(target, STATE_DOCUMENT_FILENAME), 0o600)

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: receipt,
          stageToken: "8".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "adopted" })

      const adopted = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: target })
      expect(adopted.current().stations[0]!.title).toBe(
        "persistent mutation after retirement interruption",
      )
      await adopted.close()
      for (const retired of [
        "contexts",
        "context-pins",
        "hosted-staging",
        "gateway.json",
        "relay.url",
      ]) {
        expect(await Bun.file(join(world.legacy, retired)).exists()).toBe(false)
      }
      for (const runtimeOnly of [
        "active/runtime",
        "provision.gate",
        "provision.lock",
        "tend.sock",
        "tend.sock.lock",
        "unrelated-sentinel",
      ]) {
        expect(await Bun.file(join(world.legacy, runtimeOnly)).exists()).toBe(true)
      }
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("preserves an exited archived session whose legacy transcript is already absent", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    try {
      await unlink(join(world.legacy, "conversations/archived.jsonl"))

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "9".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "published" })

      const migrated = await gatewayDocumentAt(target).load()
      expect(migrated).toEqual(gatewayFixture)
      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: target })
      try {
        const archived = writer.current().archived[0]!.session
        expect(archived.run?.kind).toBe("conversation")
        expect(
          archived.run?.kind === "conversation" && archived.run.sessionFile,
        ).toBe(join(target, "conversations/archived.jsonl"))
        expect(await Bun.file(join(target, "conversations/archived.jsonl")).exists()).toBe(
          false,
        )
        expect(await Bun.file(join(target, "conversations/active.jsonl")).exists()).toBe(
          true,
        )
      } finally {
        await writer.close()
      }
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("still refuses a live station session whose transcript is absent", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    try {
      await unlink(join(world.legacy, "conversations/active.jsonl"))
      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "8".repeat(32),
        boundedLegacyRootOverride: world.legacy,
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe("legacy")
      expect(await Bun.file(target).exists()).toBe(false)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a crash after state publication adopts target authority without recopying legacy", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const originalActive = "active\n"
    const sourceBefore = await directorySnapshot(world.legacy)
    const retiredLegacy = `${world.legacy}.unavailable`
    try {
      const publicationFailure = await migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "b".repeat(32),
          boundedLegacyRootOverride: world.legacy,
          afterStatePublication: () => {
            throw new Error("lost ssh after publication")
          },
        }).catch((error: unknown) => error)
      expect(publicationFailure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect(
        (publicationFailure as RemoteStateMigrationFailure).authority,
      ).toBe("persistent")
      expect(
        (publicationFailure as RemoteStateMigrationFailure).cause,
      ).toEqual(new Error("lost ssh after publication"))
      expect((await lstat(target)).isDirectory()).toBe(true)
      expect(
        await Bun.file(world.service.service.migrationReceipt.path).exists(),
      ).toBe(false)
      expect(await directorySnapshot(world.legacy)).toEqual(sourceBefore)

      const publishedWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: target })
      await publishedWriter.write((standing) => ({
        ...standing,
        stations: standing.stations.map((station) => ({
          ...station,
          title: "written after publication",
        })),
      }))
      await publishedWriter.close()
      await chmod(join(target, STATE_DOCUMENT_FILENAME), 0o600)
      await mkdir(join(target, "context-builds/rebuilt"), {
        recursive: true,
        mode: 0o700,
      })
      await privateFile(
        join(target, "context-builds/rebuilt/cache"),
        "derived after publication\n",
      )
      await mkdir(join(target, "program-adapters-v1"), { mode: 0o700 })
      await privateFile(
        join(target, "program-adapters-v1/pi-extension.ts"),
        "adapter rebuilt after publication\n",
      )
      await privateFile(
        join(world.legacy, "conversations/active.jsonl"),
        "stale legacy mutation\n",
      )
      await rename(world.legacy, retiredLegacy)
      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "c".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "adopted" })
      expect(await readFile(join(target, "conversations/active.jsonl"), "utf8")).toBe(
        originalActive,
      )
      expect(await readFile(world.service.service.migrationReceipt.path, "utf8")).toBe(
        world.service.service.migrationReceipt.text,
      )
      const adoptedWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: target })
      expect(adoptedWriter.current().stations[0]!.title).toBe(
        "written after publication",
      )
      await adoptedWriter.close()
      expect(
        await readFile(join(target, "context-builds/rebuilt/cache"), "utf8"),
      ).toBe("derived after publication\n")
      expect(
        await readFile(
          join(target, "program-adapters-v1/pi-extension.ts"),
          "utf8",
        ),
      ).toBe("adapter rebuilt after publication\n")
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(retiredLegacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a legacy root without a state document publishes an explicit empty state", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    try {
      await rm(join(world.legacy, STATE_DOCUMENT_FILENAME))

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "3".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "published" })

      const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: target })
      try {
        expect(writer.current()).toEqual({
          revision: 0,
          homeGarden: homeGardenAsShipped(),
          stations: [],
          archived: [],
          invocations: {},
          retainedInvocations: [],
          requests: [],
        })
      } finally {
        await writer.close()
      }
      expect(
        (await lstat(join(target, STATE_DOCUMENT_FILENAME))).mode & 0o777,
      ).toBe(0o600)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("an exact published marker without its required state stays persistent but cannot repair admission", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    try {
      await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "4".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        afterStatePublication: () => {
          throw new Error("receipt gap")
        },
      }).catch(() => undefined)
      await rm(join(target, STATE_DOCUMENT_FILENAME))

      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "5".repeat(32),
        boundedLegacyRootOverride: world.legacy,
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "persistent",
      )
      expect(
        await Bun.file(world.service.service.migrationReceipt.path).exists(),
      ).toBe(false)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a pre-publication failure keeps legacy authority and cleans its unpublished generation", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const sourceBefore = await directorySnapshot(world.legacy)
    try {
      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "d".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        beforeStatePublication: () => {
          throw new Error("stop before authority switch")
        },
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "legacy",
      )
      expect(await directorySnapshot(world.legacy)).toEqual(sourceBefore)
      expect(await Bun.file(target).exists()).toBe(false)
      expect(
        await Bun.file(world.service.service.migrationReceipt.path).exists(),
      ).toBe(false)
      expect(
        (await readdir(world.service.daemon.root)).some((entry) =>
          entry.startsWith("state.incoming-"),
        ),
      ).toBe(false)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("retry removes a bounded private generation left before publication", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const stale = `${target}.incoming-${"9".repeat(32)}`
    try {
      await mkdir(stale, { mode: 0o700 })
      await privateFile(join(stale, "partial-copy"), "unpublished\n")

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "a".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "published" })
      await expect(lstat(stale)).rejects.toMatchObject({ code: "ENOENT" })
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("cleanup never recursively deletes a generation replaced after ownership capture", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const token = "b".repeat(32)
    const stage = `${target}.incoming-${token}`
    const displaced = `${stage}.displaced`
    try {
      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: token,
        boundedLegacyRootOverride: world.legacy,
        beforeStatePublication: async () => {
          await rename(stage, displaced)
          await mkdir(stage, { mode: 0o700 })
          await privateFile(join(stage, "sentinel"), "replacement survives\n")
          throw new Error("stop after replacement")
        },
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "legacy",
      )
      expect(await readFile(join(stage, "sentinel"), "utf8")).toBe(
        "replacement survives\n",
      )
      expect((await lstat(displaced)).isDirectory()).toBe(true)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("two prepared publishers produce one authority and never report stale legacy after the winner", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    let arrivals = 0
    let release!: () => void
    const bothPrepared = new Promise<void>((resolve) => {
      release = resolve
    })
    const boundary = async (): Promise<void> => {
      arrivals += 1
      if (arrivals === 2) release()
      await bothPrepared
    }
    const run = (token: string) =>
      migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: token,
        boundedLegacyRootOverride: world.legacy,
        beforeStatePublication: boundary,
      })
    try {
      const results = await Promise.allSettled([
        run("c".repeat(32)),
        run("d".repeat(32)),
      ])
      const successes = results.filter(
        (result): result is PromiseFulfilledResult<{ kind: "published" | "adopted" }> =>
          result.status === "fulfilled",
      )
      const failures = results.filter(
        (result): result is PromiseRejectedResult => result.status === "rejected",
      )
      expect(successes).toHaveLength(1)
      expect(successes[0]!.value).toEqual({ kind: "published" })
      expect(failures).toHaveLength(1)
      expect(failures[0]!.reason).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failures[0]!.reason as RemoteStateMigrationFailure).authority).toBe(
        "persistent",
      )
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a conflicting receipt after state publication is preserved and reported as persistent authority", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const foreignReceipt = "foreign authority\n"
    try {
      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "e".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        afterStatePublication: () =>
          privateFile(
            world.service.service.migrationReceipt.path,
            foreignReceipt,
          ),
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "persistent",
      )
      expect((await lstat(target)).isDirectory()).toBe(true)
      expect(
        await readFile(world.service.service.migrationReceipt.path, "utf8"),
      ).toBe(foreignReceipt)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a receipt created in the publication race is never overwritten", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const foreignReceipt = "foreign authority won the race\n"
    try {
      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "6".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        beforeReceiptPublication: () =>
          privateFile(
            world.service.service.migrationReceipt.path,
            foreignReceipt,
          ),
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "persistent",
      )
      expect(
        await readFile(world.service.service.migrationReceipt.path, "utf8"),
      ).toBe(foreignReceipt)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("retry repairs a crash between receipt link and temporary-link removal", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const receipt = world.service.service.migrationReceipt
    try {
      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: receipt,
        stageToken: "7".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        afterReceiptLink: () => {
          throw new Error("power loss after receipt link")
        },
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "persistent",
      )
      expect((await lstat(receipt.path)).nlink).toBe(2)
      expect(
        (await readdir(dirname(receipt.path))).filter((entry) =>
          entry.startsWith("state-migration-v1.receipt.incoming-"),
        ),
      ).toEqual([`state-migration-v1.receipt.incoming-${"7".repeat(32)}`])

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: receipt,
          stageToken: "8".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "adopted" })
      expect((await lstat(receipt.path)).nlink).toBe(1)
      expect(
        (await readdir(dirname(receipt.path))).filter((entry) =>
          entry.startsWith("state-migration-v1.receipt.incoming-"),
        ),
      ).toEqual([])
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("retry discards a private partial receipt temporary left before linking", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const receipt = world.service.service.migrationReceipt
    const partial = `${receipt.path}.incoming-${"f".repeat(32)}`
    try {
      await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: receipt,
        stageToken: "1".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        afterStatePublication: () => {
          throw new Error("receipt gap")
        },
      }).catch(() => undefined)
      await privateFile(partial, receipt.text.slice(0, 11))

      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: target,
          migrationReceipt: receipt,
          stageToken: "2".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).resolves.toEqual({ kind: "adopted" })
      expect(await readFile(receipt.path, "utf8")).toBe(receipt.text)
      await expect(lstat(partial)).rejects.toMatchObject({ code: "ENOENT" })
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a semantically similar but byte-different authority marker is never adopted", async () => {
    const world = await createFilesystemWorld()
    const target = world.service.daemon.stateDirectory
    const retiredLegacy = `${world.legacy}.unavailable`
    try {
      await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "1".repeat(32),
        boundedLegacyRootOverride: world.legacy,
        afterStatePublication: () => {
          throw new Error("receipt gap")
        },
      }).catch(() => undefined)
      const marker = join(target, REMOTE_STATE_MIGRATION_MANIFEST)
      const sameValue = JSON.parse(await readFile(marker, "utf8"))
      await privateFile(marker, `${JSON.stringify(sameValue)}\n`)
      const reservedButUnowned = `${target}.incoming-${"0".repeat(32)}`
      await mkdir(reservedButUnowned, { mode: 0o700 })
      await privateFile(
        join(reservedButUnowned, "sentinel"),
        "conflict must not clean\n",
      )
      await rename(world.legacy, retiredLegacy)

      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: target,
        migrationReceipt: world.service.service.migrationReceipt,
        stageToken: "2".repeat(32),
        boundedLegacyRootOverride: world.legacy,
      }).catch((error: unknown) => error)
      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "conflict",
      )
      expect(
        await Bun.file(world.service.service.migrationReceipt.path).exists(),
      ).toBe(false)
      expect(
        await readFile(join(reservedButUnowned, "sentinel"), "utf8"),
      ).toBe("conflict must not clean\n")
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(retiredLegacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("an exact receipt without its published state is a preserved conflict", async () => {
    const world = await createFilesystemWorld()
    const receipt = world.service.service.migrationReceipt
    const sourceBefore = await directorySnapshot(world.legacy)
    try {
      await privateFile(receipt.path, receipt.text)
      const failure = await migrateRemoteStateV1({
        now: MIGRATED_AT,
        remoteUid: world.remoteUid,
        legacyStateDirectory: world.legacy,
        persistentStateDirectory: world.service.daemon.stateDirectory,
        migrationReceipt: receipt,
        stageToken: "e".repeat(32),
        boundedLegacyRootOverride: world.legacy,
      }).catch((error: unknown) => error)

      expect(failure).toBeInstanceOf(RemoteStateMigrationFailure)
      expect((failure as RemoteStateMigrationFailure).authority).toBe(
        "conflict",
      )
      expect(await readFile(receipt.path, "utf8")).toBe(receipt.text)
      expect(await directorySnapshot(world.legacy)).toEqual(sourceBefore)
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
    }
  })

  test("a symlinked persistent root is refused without mutating its target", async () => {
    const world = await createFilesystemWorld()
    const victim = await mkdtemp(join(tmpdir(), "tend-migration-victim-"))
    await chmod(victim, 0o755)
    try {
      await rm(world.service.daemon.root, { recursive: true })
      await symlink(victim, world.service.daemon.root)
      await expect(
        migrateRemoteStateV1({
          now: MIGRATED_AT,
          remoteUid: world.remoteUid,
          legacyStateDirectory: world.legacy,
          persistentStateDirectory: world.service.daemon.stateDirectory,
          migrationReceipt: world.service.service.migrationReceipt,
          stageToken: "f".repeat(32),
          boundedLegacyRootOverride: world.legacy,
        }),
      ).rejects.toThrow("The remote state migration was refused.")
      expect((await lstat(victim)).mode & 0o777).toBe(0o755)
      expect(await readdir(victim)).toEqual([])
    } finally {
      await rm(world.legacy, { recursive: true, force: true })
      await rm(world.remoteHome, { recursive: true, force: true })
      await rm(victim, { recursive: true, force: true })
    }
  })
})
