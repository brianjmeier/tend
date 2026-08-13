/**
 * A12–A15 of the live-acceptance runbook, automated.
 *
 * The cascade, the emergency stop, the refusal that keeps evidence, the
 * restart that reconciles instead of respawning, and move/revive. Everything
 * asserted is durable state: the roster file, the cleanup queue, the archive
 * in the state document, and the directories on disk.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync } from "node:fs"

import {
  BRIAN_SETUP_ROOT,
  TEST_TIMEOUT_MS,
  agentLog,
  archivedSessions,
  cleanupIntents,
  closeWorlds,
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
    const coordinator = await expectOk(world, "actions.workers.delegate", {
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

      const peer = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: "An unrelated peer [agent:idle#peer]",
      })
      await waitForAgent(world, "peer", "start")
      const coordinator = await threeDeepTree(world)

      const entries = await rosterEntries(world)
      const tree = entries.filter((entry) => entry.root === coordinator.slot)
      expect(tree).toHaveLength(3)
      const terminals = new Map(
        tree.map((entry) => [
          entry.slot,
          sessionById(world, entry.sessionId).terminalSessionId,
        ]),
      )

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

      /* Their processes were stopped through the adapter, and every isolated
         clone the tree held is off the disk. */
      const killed = events(world)
        .filter((event) => event.kind === "kill")
        .map((event) => event.terminalSessionId)
      for (const [slot, terminal] of terminals) {
        expect(killed).toContain(terminal)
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

      const worker = await expectOk(world, "actions.workers.delegate", {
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
      })
      chmodSync(managedRoot, 0o700)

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
    test("a new daemon on the same state redraws every Worker, respawns nothing, and leaves a lost intent pending", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const coordinator = await threeDeepTree(world)
      const returned = await expectOk(world, "actions.workers.delegate", {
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

      const after = await expectOk(world, "actions.workers.inspect", {})
      expect(after.workers).toEqual(before.workers)
      expect(after.ungrouped).toEqual([])
      expect(await rosterEntries(world)).toEqual(before.roster)
      expect(
        events(world).filter((event) => event.kind === "spawn").length,
      ).toBe(before.spawns)

      /* The lost intent is still an intent — never a second process. */
      const lost = after.workers.find((worker: any) => worker.slot === lostSlot)
      expect(lost).toMatchObject({ state: "pending", sessionId: null })
      expect(exists(lostCheckout)).toBe(true)

      /* Mail and the returned lane survived the restart with the graph. */
      expect(
        (await expectOk(world, "sessions.messages", {
          id: coordinator.sessionId,
        })).messages.map((message: any) => message.body),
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

      const worker = await expectOk(world, "actions.workers.delegate", {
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
      expect(recorded.args?.slice(-3, -1)).toEqual([
        "--model",
        "openai/gpt-5.6-sol",
      ])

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
