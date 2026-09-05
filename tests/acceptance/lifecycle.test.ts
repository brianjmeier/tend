/**
 * A12–A15 of the live-acceptance runbook, automated.
 *
 * The cascade, the emergency stop, the refusal that keeps evidence, the
 * restart that preserves the graph while authored policy resumes supervisors,
 * and move/revive. Everything
 * asserted is durable state: the roster file, the cleanup queue, the archive
 * in the state document, and the directories on disk.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync, readFileSync } from "node:fs"
import { basename, join } from "node:path"

import {
  BRIAN_SETUP_ROOT,
  TEST_TIMEOUT_MS,
  agentLog,
  archivedSessions,
  cleanupIntents,
  closeWorlds,
  delegateWorker,
  events,
  exists,
  expectOk,
  installContext,
  instruct,
  liveSessions,
  openWorld,
  rosterEntries,
  rpc,
  sessionById,
  statePath,
  until,
  waitForAgent,
  type World,
} from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  /** A coordinator → lane → nested-lane tree, three deep, all still running. */
  const threeDeepTree = async (
    world: World,
  ): Promise<{ sessionId: string; slot: string }> => {
    const nested = {
      lanes: [{ tag: "deep", agent: "idle", goal: "The nested lane" }],
      rest: false,
    }
    const plan = {
      lanes: [
        {
          tag: "middle",
          agent: "coordinator",
          goal: `The middle lane ${instruct("plan", nested)}`,
        },
      ],
      rest: false,
    }
    const coordinator = await delegateWorker(world, {
      role: "frontline",
      goal: `The root goal [agent:coordinator#top] ${instruct("plan", plan)}`,
    })
    await waitForAgent(world, "deep", "start")
    await until("all three Workers in the tree to be rostered", async () =>
      (await rosterEntries(world)).filter(
        (entry) => entry.root === coordinator.slot,
      ).length === 3
        ? true
        : undefined,
    )
    return coordinator
  }

  describe("A12 — archiving the supervisor cascades and reclaims", () => {
    test("every supervised descendant is archived deepest-first, every isolated clone is gone, and a frontline peer elsewhere is untouched", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const peer = await delegateWorker(world, {
        role: "frontline",
        goal: "An unrelated peer [agent:idle#peer]",
      })
      await waitForAgent(world, "peer", "start")
      const coordinator = await threeDeepTree(world)

      const entries = await rosterEntries(world)
      const tree = entries.filter((entry) => entry.root === coordinator.slot)
      expect(tree).toHaveLength(3)
      const processes = new Map(tree.map((entry) => {
        const session = world.writer.current().contexts
          .flatMap((context) => context.sessions).find((candidate) => candidate.id === entry.sessionId)!
        if (session.run?.kind !== "conversation") throw new Error("The Worker must own a conversation.")
        const registration = JSON.parse(readFileSync(
          join(world.home, "conversations", `${basename(session.run.sessionFile)}.json`), "utf8",
        )) as { pid: number }
        return [entry.slot, registration.pid] as const
      }))

      expect(await expectOk(world, "sessions.archive", {
        id: coordinator.sessionId,
      })).toEqual({})

      /* Deepest first: the nested lane's record commits before its
         supervisor's, and the root's commits last. */
      const bySlot = new Map(tree.map((entry) => [entry.sessionId, entry.slot]))
      const archivedOrder = archivedSessions(world).map((session) =>
        bySlot.get(session.id),
      )
      const depthOf = (slot: string): number =>
        slot === coordinator.slot
          ? 0
          : tree.find((entry) => entry.slot === slot)!.supervisor ===
              coordinator.sessionId
            ? 1
            : 2
      expect(archivedOrder).toHaveLength(3)
      expect(archivedOrder.map((slot) => depthOf(slot!))).toEqual([2, 1, 0])

      /* The daemon relinquished every real child process, and each isolated
         clone the tree held is off the disk. */
      for (const [slot, pid] of processes) {
        expect(() => process.kill(pid, 0)).toThrow()
        expect(exists(statePath(world, "workers", "workspaces", slot))).toBe(false)
      }
      expect(await cleanupIntents(world)).toEqual([])
      for (const entry of await rosterEntries(world)) {
        if (entry.root === coordinator.slot) expect(entry.archived).toBe(true)
      }

      /* The peer is a peer: ancestry never sweeps one. */
      expect(sessionById(world, peer.sessionId).alive).toBe(true)
      expect(
        exists(statePath(world, "workers", "workspaces", peer.slot, "checkout")),
      ).toBe(true)
    }, TEST_TIMEOUT_MS)
  })

  describe("A13 — stopTree stops background work and spares frontline peers", () => {
    test("the background subtree stops deepest-first and the frontline head keeps running", async () => {
      const world = await openWorld()
      await installContext(world, "workers")
      const coordinator = await threeDeepTree(world)

      const stopped = await expectOk(world, "actions.workers.stopTree", {
        root: coordinator.slot,
      })
      expect(stopped.failures).toEqual([])
      expect(stopped.spared).toEqual([coordinator.slot])
      expect(stopped.stopped).toHaveLength(2)

      expect(sessionById(world, coordinator.sessionId).alive).toBe(true)
      expect(archivedSessions(world)).toHaveLength(2)
      expect(
        liveSessions(world).map((session) => session.id),
      ).toEqual([coordinator.sessionId])

      /* It is user-only: an agent in the tree cannot stop its own tree. */
      const refused = await rpc(
        world,
        "actions.workers.stopTree",
        { root: coordinator.slot },
        sessionById(world, coordinator.sessionId).token,
      )
      expect(refused.status).toBe(400)
    }, TEST_TIMEOUT_MS)

    test("a reclamation that cannot finish refuses the archive, queues the intent, and succeeds on retry", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const worker = await delegateWorker(world, {
        role: "frontline",
        goal: "A Worker whose clone will not go [agent:idle#stuck]",
      })
      await waitForAgent(world, "stuck", "start")
      const managedRoot = statePath(world, "workers", "workspaces")

      /* The managed root is read-only, so the quarantine rename fails: the
         clone is still there and the archive must not commit. */
      chmodSync(managedRoot, 0o500)
      const refused = await rpc(world, "sessions.archive", {
        id: worker.sessionId,
      }).finally(() => chmodSync(managedRoot, 0o700))

      expect(refused.status).toBe(400)
      expect(refused.body.error.message.length).toBeGreaterThan(0)
      expect(
        liveSessions(world).map((session) => session.id),
      ).toContain(worker.sessionId)
      expect(archivedSessions(world)).toEqual([])
      expect(
        exists(statePath(world, "workers", "workspaces", worker.slot, "checkout")),
      ).toBe(true)
      expect(await cleanupIntents(world)).toMatchObject([
        { slot: worker.slot, reason: "archive", sessionId: worker.sessionId },
      ])

      /* The retry is the same verb, and it finishes the job it queued. */
      expect(
        await expectOk(world, "sessions.archive", { id: worker.sessionId }),
      ).toEqual({})
      expect(exists(statePath(world, "workers", "workspaces", worker.slot))).toBe(
        false,
      )
      expect(await cleanupIntents(world)).toEqual([])
      expect(archivedSessions(world).map((session) => session.id)).toEqual([
        worker.sessionId,
      ])
    }, TEST_TIMEOUT_MS)
  })

  describe("A14 — daemon restart reconciles the graph", () => {
    test("a new daemon preserves the Worker graph, resumes owed supervisors, and leaves a lost intent pending", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const coordinator = await threeDeepTree(world)
      const returned = await delegateWorker(world, {
        role: "background",
        goal: "A lane that already came to rest [agent:once#done]",
      })
      await waitForAgent(world, "done", "rest")
      await until("the finished lane to be seen at rest", async () => {
        await world.sessions.pollOnce()
        return sessionById(world, returned.sessionId).alive ? undefined : true
      })
      await expectOk(world, "sessions.send", {
        id: coordinator.sessionId,
        body: "remember me",
      })

      /* The crash W1 is built for: an intent written, its clone prepared,
         and the spawn never reached. It is written through the roster's own
         API, exactly as the delegation that died would have left it. */
      const lostSlot = "019ff1f5-1410-72b1-8b46-f7a9b3fe5aaa"
      const lostCheckout = statePath(
        world,
        "workers",
        "workspaces",
        lostSlot,
        "checkout",
      )
      await seedLostIntent(lostSlot, lostCheckout)
      expect(exists(lostCheckout)).toBe(true)

      const before = {
        spawns: events(world).filter((event) => event.kind === "spawn").length,
        workers: (await expectOk(world, "actions.workers.inspect", {})).workers,
        roster: await rosterEntries(world),
      }
      expect(before.workers.map((worker: any) => worker.state).sort()).toEqual([
        "pending",
        "returned",
        "running",
        "running",
        "running",
      ])

      await world.restart()
      await world.sessions.pollOnce()

      // The daemon rests the records. The authored controller then resumes
      // the two supervisors whose children returned during that shutdown.
      const supervised = before.roster.filter((entry: any) => entry.supervisor !== null)
      const supervisorIds = new Set(supervised.map((entry: any) => entry.supervisor))
      const after = await until("the existing supervisors to resume for their completion mail", async () => {
        const inspected = await expectOk(world, "actions.workers.inspect", {})
        return [...supervisorIds].every((id) => inspected.workers.some((worker: any) =>
          worker.sessionId === id && worker.state === "running")) ? inspected : undefined
      })
      const identity = ({ state: _state, mail: _mail, ...worker }: any) => worker
      expect(after.workers.map(identity)).toEqual(before.workers.map(identity))
      expect(after.workers.map((worker: any) => worker.state).sort()).toEqual([
        "pending", "returned", "returned", "running", "running",
      ])
      expect(after.ungrouped).toEqual([])
      expect(await rosterEntries(world)).toMatchObject(before.roster)
      expect(liveSessions(world).map((session) => session.id).sort()).toEqual(
        before.roster.flatMap((entry: any) => entry.sessionId === undefined ? [] : [entry.sessionId]).sort(),
      )
      const resumed = events(world).filter((event) => event.kind === "spawn").slice(before.spawns)
      expect(resumed).toHaveLength(2)
      const resumedFiles = resumed.map((event) => event.sessionFile).sort()
      const supervisorFiles = world.writer.current().contexts.flatMap((context) => context.sessions)
        .filter((session) => supervisorIds.has(session.id)).map((session) => {
          if (session.run?.kind !== "conversation") throw new Error("A supervisor must retain its conversation.")
          return session.run.sessionFile
        }).sort()
      expect(resumedFiles).toEqual(supervisorFiles)

      /* The lost intent is still an intent — never a second process. */
      const lost = after.workers.find((worker: any) => worker.slot === lostSlot)
      expect(lost).toMatchObject({ state: "pending", sessionId: null })
      expect(exists(lostCheckout)).toBe(true)

      /* Mail and the returned lane survived the restart with the graph. */
      expect(
        (await expectOk(world, "sessions.messages", {
          id: coordinator.sessionId,
        })).messages.filter((message: any) => message.from.kind === "user").map((message: any) => message.body),
      ).toEqual(["remember me"])
      expect(
        after.workers.find((worker: any) => worker.slot === returned.slot).state,
      ).toBe("returned")
    }, TEST_TIMEOUT_MS)
  })

  describe("A15 — move and revive", () => {
    test("a moved Worker keeps its owner and its clone, detaches its subtree, and re-adopts its identity on return", async () => {
      const world = await openWorld()
      await installContext(world, "workers")
      await installContext(world, "shells")
      const coordinator = await threeDeepTree(world)

      const owner = sessionById(world, coordinator.sessionId).lifecycleOwner
      expect(owner).toMatchObject({ contextId: "workers" })

      expect(
        await expectOk(world, "sessions.move", {
          id: coordinator.sessionId,
          contextId: "shells",
        }),
      ).toEqual({})
      const moved = sessionById(world, coordinator.sessionId)
      expect(moved.contextId).toBe("shells")
      expect(moved.alive).toBe(true)
      /* The clone and the lifecycle owner travel with the session: only the
         owning context may reclaim what it gave. */
      expect(moved.lifecycleOwner).toMatchObject({ contextId: "workers" })
      expect(
        exists(
          statePath(world, "workers", "workspaces", coordinator.slot, "checkout"),
        ),
      ).toBe(true)

      /* Supervision is a live link: the subtree detaches rather than hanging
         from a session this context can no longer see. */
      const detached = await expectOk(world, "actions.workers.inspect", {})
      const middle = detached.workers.find(
        (worker: any) => worker.slot !== coordinator.slot && worker.depth === 0,
      )
      expect(middle).toMatchObject({ supervisor: null })
      expect(
        detached.workers.find((worker: any) => worker.slot === coordinator.slot),
      ).toMatchObject({ state: "departed" })

      expect(
        await expectOk(world, "sessions.move", {
          id: coordinator.sessionId,
          contextId: "workers",
        }),
      ).toEqual({})
      /* Arrival redraws it as the Worker its `worker:<slot>` name says it is,
         not as a stranger in the ungrouped lane. */
      const home = await until("the arrival to redraw the card", () => {
        const card = sessionById(world, coordinator.sessionId).card as any
        return card.context?.title === "frontline worker" ? card : undefined
      })
      expect(home.context.tone).toBe("active")
      const readopted = await expectOk(world, "actions.workers.inspect", {})
      expect(
        readopted.workers.find((worker: any) => worker.slot === coordinator.slot),
      ).toMatchObject({ state: "running", sessionId: coordinator.sessionId })
      expect(readopted.ungrouped).toEqual([])
    }, TEST_TIMEOUT_MS)

    test("revive re-runs the recorded launch — model route and all — under the same session id", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const worker = await delegateWorker(world, {
        role: "frontline",
        goal: "A Worker that stops at once [agent:once#revived]",
        model: "openai/gpt-5.6-sol",
      })
      await waitForAgent(world, "revived", "rest")
      await until("the Worker to come to rest", async () => {
        await world.sessions.pollOnce()
        return sessionById(world, worker.sessionId).alive ? undefined : true
      })

      const recorded = sessionById(world, worker.sessionId).launch
      const conversation = () => world.writer.current().contexts.flatMap((context) => context.sessions)
        .find((session) => session.id === worker.sessionId)?.run
      const run = conversation()
      if (run?.kind !== "conversation") throw new Error("The Worker must own a conversation.")
      expect(run.configured?.model).toEqual({ provider: "openai", modelId: "gpt-5.6-sol" })

      expect(
        await expectOk(world, "sessions.revive", { id: worker.sessionId }),
      ).toEqual({})
      await until("the revived Worker to announce itself twice", () =>
        agentLog(world, "revived").filter((event) => event.step === "start")
          .length === 2
          ? true
          : undefined,
      )
      const spawns = events(world).filter((event) => event.kind === "spawn")
      expect(spawns).toHaveLength(2)
      expect(spawns[1]!.args).toEqual(spawns[0]!.args)
      expect(sessionById(world, worker.sessionId).launch).toEqual(recorded)
      const revived = conversation()
      if (revived?.kind !== "conversation") throw new Error("Revive must preserve the conversation.")
      expect(revived.configured?.model).toEqual(run.configured?.model)
    }, TEST_TIMEOUT_MS)
  })
}

/**
 * Leave exactly what a crash between intent and spawn leaves — through the
 * roster and workspace modules the delegation itself uses, so the state is
 * the real thing rather than a hand-written imitation of it.
 */
const seedLostIntent = async (
  slot: string,
  checkout: string,
): Promise<void> => {
  const libraries = `${BRIAN_SETUP_ROOT}/tend/lib`
  const load = async (module: string): Promise<any> =>
    (await import(`${libraries}/${module}.ts`)) as unknown

  const { createManagedCommandRunner } = await load("managed-command")
  const { createManagedWorkspaces } = await load("managed-workspaces")
  const { createWorkerRoster } = await load("worker-roster")

  const runner = createManagedCommandRunner({
    manage: async (start: () => { result: Promise<unknown>; teardown(): unknown }) => {
      const work = start()
      try {
        return await work.result
      } finally {
        await work.teardown()
      }
    },
  })
  const prepared = await createManagedWorkspaces({
    namespace: "workers",
    runner,
  }).prepare({ slot, repository: "monorepo" })
  if (prepared.checkout !== checkout) {
    throw new Error(`the seeded clone landed at ${prepared.checkout}`)
  }
  await createWorkerRoster().mutate((entries: unknown[]) => ({
    entries: [
      ...entries,
      {
        slot,
        role: "background",
        origin: { kind: "user" },
        supervisor: null,
        root: slot,
        goal: "A delegation whose spawn was lost",
        workspace: {
          mode: "isolated",
          cwd: prepared.checkout,
          repository: "monorepo",
          branch: "main",
        },
        createdAt: new Date(0).toISOString(),
      },
    ],
    result: undefined,
  }))
}
