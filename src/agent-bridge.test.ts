import { expect, test } from "bun:test"
import {
  chmod,
  mkdtemp,
  readdir,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { Effect } from "effect"
import {
  applyAgentCapabilityEnvironment,
  makeAgentCapabilityManager,
  readAgentCapability,
  TEND_AGENT_CAPABILITY_FILE_ENV,
} from "./agent-bridge"

test("preparing a session writes one private capability at a stable opaque path", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-capability-"))
  const directoryPath = join(root, "capabilities")
  const manager = makeAgentCapabilityManager({
    directoryPath,
    socketPath: join(root, "tend.sock"),
  })

  try {
    const prepared = await Effect.runPromise(
      manager.prepare("session/../../../private"),
    )
    const capability = await Effect.runPromise(
      readAgentCapability(prepared.capabilityFilePath),
    )

    expect(prepared.capabilityFilePath.startsWith(`${directoryPath}/`)).toBe(
      true,
    )
    expect(basename(prepared.capabilityFilePath)).toMatch(
      /^session-[a-f0-9]{64}\.json$/,
    )
    expect(prepared.capabilityFilePath).not.toContain("private")
    expect(capability).toEqual({
      version: 1,
      socketPath: join(root, "tend.sock"),
      token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
    })
    expect((await stat(directoryPath)).mode & 0o777).toBe(0o700)
    expect((await stat(prepared.capabilityFilePath)).mode & 0o777).toBe(
      0o600,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("preparing the same session rotates its token while preserving its path and exact attribution", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-capability-"))
  const manager = makeAgentCapabilityManager({
    directoryPath: join(root, "capabilities"),
    socketPath: join(root, "tend.sock"),
  })

  try {
    const first = await Effect.runPromise(manager.prepare("session-1"))
    const firstToken = (
      await Effect.runPromise(readAgentCapability(first.capabilityFilePath))
    ).token
    const second = await Effect.runPromise(manager.prepare("session-1"))
    const secondToken = (
      await Effect.runPromise(readAgentCapability(second.capabilityFilePath))
    ).token

    expect(second.capabilityFilePath).toBe(first.capabilityFilePath)
    expect(secondToken).not.toBe(firstToken)
    expect(
      (await Effect.runPromise(manager.resolveCaller(secondToken))).sessionId,
    ).toBe("session-1")
    expect(
      await Effect.runPromise(
        manager.resolveCaller(firstToken).pipe(Effect.either),
      ),
    ).toMatchObject({
      _tag: "Left",
      left: {
        _tag: "AgentCapabilityError",
        message: "The Tend agent capability is unavailable.",
      },
    })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("refresh rotates active sessions and removes only stale Tend capability files", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-capability-"))
  const directoryPath = join(root, "capabilities")
  const options = {
    directoryPath,
    socketPath: join(root, "tend.sock"),
  }
  const firstManager = makeAgentCapabilityManager(options)

  try {
    const active = await Effect.runPromise(
      firstManager.prepare("active-session"),
    )
    const stale = await Effect.runPromise(
      firstManager.prepare("stale-session"),
    )
    const previousToken = (
      await Effect.runPromise(readAgentCapability(active.capabilityFilePath))
    ).token
    await writeFile(join(directoryPath, "user-notes.txt"), "keep me")
    await writeFile(
      join(directoryPath, ".agent-capability.abandoned.tmp"),
      "partial",
    )

    const restartedManager = makeAgentCapabilityManager(options)
    await Effect.runPromise(
      restartedManager.refresh(["active-session", "active-session"]),
    )
    const refreshed = await Effect.runPromise(
      readAgentCapability(active.capabilityFilePath),
    )

    expect(refreshed.token).not.toBe(previousToken)
    expect(
      await Effect.runPromise(
        restartedManager
          .resolveCaller(refreshed.token)
          .pipe(Effect.map(({ sessionId }) => sessionId)),
      ),
    ).toBe("active-session")
    // Sorted, because the claim is WHICH files survive, not what order the
    // filesystem hands them back. Unsorted this passes on APFS and fails on
    // ext4/overlayfs, where readdir order is hash-derived — so it was green on
    // every Mac and red the first time the suite ran on Linux, which is where
    // a remote home runs it.
    expect((await readdir(directoryPath)).sort()).toEqual(
      [basename(active.capabilityFilePath), "user-notes.txt"].sort(),
    )
    expect(
      await stat(stale.capabilityFilePath).then(
        () => "present",
        () => "missing",
      ),
    ).toBe("missing")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("revoking a session is retry-safe and leaves other session capabilities usable", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-capability-"))
  const manager = makeAgentCapabilityManager({
    directoryPath: join(root, "capabilities"),
    socketPath: join(root, "tend.sock"),
  })

  try {
    const revoked = await Effect.runPromise(manager.prepare("session-1"))
    const retained = await Effect.runPromise(manager.prepare("session-2"))
    const revokedToken = (
      await Effect.runPromise(readAgentCapability(revoked.capabilityFilePath))
    ).token
    const retainedToken = (
      await Effect.runPromise(readAgentCapability(retained.capabilityFilePath))
    ).token

    await Effect.runPromise(manager.revoke("session-1"))
    await Effect.runPromise(manager.revoke("session-1"))

    expect(
      await stat(revoked.capabilityFilePath).then(
        () => "present",
        () => "missing",
      ),
    ).toBe("missing")
    expect(
      await Effect.runPromise(
        manager.resolveCaller(revokedToken).pipe(Effect.either),
      ),
    ).toMatchObject({ _tag: "Left" })
    expect(
      (await Effect.runPromise(manager.resolveCaller(retainedToken)))
        .sessionId,
    ).toBe("session-2")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the client reader rejects malformed or exposed capability files with one safe error", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-capability-"))
  const capabilityFilePath = join(root, "capability.json")
  const invalidDocuments = [
    "not json and /private/secret",
    JSON.stringify({
      version: 2,
      socketPath: join(root, "tend.sock"),
      token: "a".repeat(43),
    }),
    JSON.stringify({
      version: 1,
      socketPath: "relative.sock",
      token: "a".repeat(43),
    }),
    JSON.stringify({
      version: 1,
      socketPath: join(root, "tend.sock"),
      token: "too-short",
    }),
    JSON.stringify({
      version: 1,
      socketPath: join(root, "tend.sock"),
      token: "a".repeat(43),
      sessionId: "forged-session",
    }),
  ]

  try {
    for (const document of invalidDocuments) {
      await writeFile(capabilityFilePath, document, { mode: 0o600 })
      await chmod(capabilityFilePath, 0o600)
      const result = await Effect.runPromise(
        readAgentCapability(capabilityFilePath).pipe(Effect.either),
      )
      expect(result).toMatchObject({
        _tag: "Left",
        left: {
          _tag: "AgentCapabilityError",
          message: "The Tend agent capability is unavailable.",
        },
      })
      expect(JSON.stringify(result)).not.toContain(root)
    }

    await writeFile(
      capabilityFilePath,
      JSON.stringify({
        version: 1,
        socketPath: join(root, "tend.sock"),
        token: "a".repeat(43),
      }),
    )
    await chmod(capabilityFilePath, 0o644)
    expect(
      await Effect.runPromise(
        readAgentCapability(capabilityFilePath).pipe(Effect.either),
      ),
    ).toMatchObject({ _tag: "Left" })

    await chmod(capabilityFilePath, 0o600)
    await chmod(root, 0o755)
    expect(
      await Effect.runPromise(
        readAgentCapability(capabilityFilePath).pipe(Effect.either),
      ),
    ).toMatchObject({ _tag: "Left" })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the capability environment overlay is reserved and always applied last", () => {
  const requestedEnvironment = {
    COLORFGBG: "0;15",
    TEND_AGENT_CAPABILITY_FILE: "/tmp/forged-capability.json",
  }

  const launchEnvironment = applyAgentCapabilityEnvironment(
    requestedEnvironment,
    "/private/tend/session-capability.json",
  )

  expect(TEND_AGENT_CAPABILITY_FILE_ENV).toBe(
    "TEND_AGENT_CAPABILITY_FILE",
  )
  expect(launchEnvironment).toEqual({
    COLORFGBG: "0;15",
    TEND_AGENT_CAPABILITY_FILE: "/private/tend/session-capability.json",
  })
  expect(requestedEnvironment.TEND_AGENT_CAPABILITY_FILE).toBe(
    "/tmp/forged-capability.json",
  )
  expect(Object.isFrozen(launchEnvironment)).toBe(true)
})

test("refresh forgets bearer tokens for sessions no longer active", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-capability-"))
  const manager = makeAgentCapabilityManager({
    directoryPath: join(root, "capabilities"),
    socketPath: join(root, "tend.sock"),
  })

  try {
    const stale = await Effect.runPromise(manager.prepare("stale-session"))
    const staleToken = (
      await Effect.runPromise(readAgentCapability(stale.capabilityFilePath))
    ).token

    await Effect.runPromise(manager.refresh([]))

    expect(
      await Effect.runPromise(
        manager.resolveCaller(staleToken).pipe(Effect.either),
      ),
    ).toMatchObject({ _tag: "Left" })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("a companion's grant is narrower than its session's and dies with it", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-agent-capability-"))
  const directoryPath = join(root, "capabilities")
  const manager = makeAgentCapabilityManager({
    directoryPath,
    socketPath: join(root, "tend.sock"),
  })

  try {
    await Effect.runPromise(manager.prepare("worker-1"))
    const prepared = await Effect.runPromise(
      manager.prepareCompanion({
        sessionId: "worker-1",
        companionId: "scribe",
        capabilities: ["board"],
      }),
    )
    const quiet = await Effect.runPromise(
      manager.prepareCompanion({
        sessionId: "worker-1",
        companionId: "quiet",
        capabilities: [],
      }),
    )
    const companion = await Effect.runPromise(
      readAgentCapability(prepared.capabilityFilePath),
    )
    const quietCompanion = await Effect.runPromise(
      readAgentCapability(quiet.capabilityFilePath),
    )
    const caller = await Effect.runPromise(
      manager.resolveCaller(companion.token),
    )
    const quietCaller = await Effect.runPromise(
      manager.resolveCaller(quietCompanion.token),
    )

    expect(basename(prepared.capabilityFilePath)).toMatch(
      /^companion-[a-f0-9]{64}\.json$/,
    )
    expect(caller.sessionId).toBe("worker-1")
    expect([...caller.grants].sort()).toEqual(["board", "metadata"])
    expect([...quietCaller.grants]).toEqual(["metadata"])
    // The session's own agent keeps every grant.
    expect(
      [
        ...(
          await Effect.runPromise(
            manager.resolveCaller(
              (
                await Effect.runPromise(
                  readAgentCapability(
                    join(directoryPath, (await readdir(directoryPath)).find(
                      (entry) => entry.startsWith("session-"),
                    )!),
                  ),
                )
              ).token,
            ),
          )
        ).grants,
      ].sort(),
    ).toEqual(["board", "control", "metadata"])

    await Effect.runPromise(manager.revoke("worker-1"))

    expect(
      await Effect.runPromise(
        manager.resolveCaller(companion.token).pipe(Effect.either),
      ),
    ).toMatchObject({ _tag: "Left" })
    expect(await readdir(directoryPath)).toEqual([])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
