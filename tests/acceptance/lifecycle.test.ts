/**
 * A12–A15 of the case map in `tests/acceptance/README.md`.
 *
 * The cascade, the emergency stop, the refusal that keeps evidence, the
 * restart that preserves the graph while authored policy resumes supervisors,
 * and move/revive. Everything
 * asserted is durable state: the roster file, the cleanup queue, the archive
 * in the state document, and the directories on disk.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { chmodSync } from "node:fs"
import { join } from "node:path"

import { registeredProcess } from "./fixtures/events"
import {
  seedLostIntent,
  TEST_TIMEOUT_MS,
  archivedSessions,
  boardSnapshots,
  cleanupIntents,
  closeWorlds,
  delegateWorker,
  events,
  exists,
  expectOk,
  installStation,
  liveSessions,
  mailbox,
  openWorld,
  rosterEntries,
  rpc,
  sessionById,
  statePath,
  until,
  waitForAgent,
  waitForRest,
  workspacePath,
  type CoordinatorPlan,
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
    const nested: CoordinatorPlan = {
      lanes: [{ scenario: { tag: "deep", kind: "idle" }, goal: "The nested lane" }],
      rest: false,
    }
    const plan: CoordinatorPlan = {
      lanes: [
        {
          scenario: { tag: "middle", kind: "coordinator", ...nested },
          goal: "The middle lane",
        },
      ],
      rest: false,
    }
    const coordinator = await delegateWorker(world, {
      role: "frontline",
      goal: "The root goal", scenario: { kind: "coordinator", tag: "top", ...plan },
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
      await installStation(world, "workers")

      const peer = await delegateWorker(world, {
        role: "frontline",
        goal: "An unrelated peer", scenario: { kind: "idle", tag: "peer" },
      })
      await waitForAgent(world, "peer", "start")
      const coordinator = await threeDeepTree(world)

      const entries = await rosterEntries(world)
      const tree = entries.filter((entry) => entry.root === coordinator.slot)
      expect(tree).toHaveLength(3)
      const processes = new Map(tree.map((entry) => {
        const session = sessionById(world, entry.sessionId!)
        if (session.run?.kind !== "conversation") throw new Error("The Worker must own a conversation.")
        const registration = registeredProcess(world.home, "conversations", session.id)
        if (registration === undefined) throw new Error("The Worker's process never registered.")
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
        expect(exists(workspacePath(world, slot))).toBe(false)
      }
      expect(await cleanupIntents(world)).toEqual([])
      for (const entry of await rosterEntries(world)) {
        if (entry.root === coordinator.slot) expect(entry.archived).toBe(true)
      }

      /* The peer is a peer: ancestry never sweeps one. */
      expect(sessionById(world, peer.sessionId).alive).toBe(true)
      expect(exists(workspacePath(world, peer.slot, "checkout"))).toBe(true)
    }, TEST_TIMEOUT_MS)

    /* REL-14: no snapshot a renderer draws from ever holds a sub-Worker
       whose parent has already left — the children go first, then the
       parent, and the board never shows the subtree orphaned. */
    test("a parent with three children archived: every board snapshot holds each child under a parent still standing", async () => {
      const world = await openWorld()
      await installStation(world, "workers")
      const lanes = ["one", "two", "three"].map((tag) => ({ scenario: { tag, kind: "idle" as const }, goal: `Sub-Worker ${tag}` }))
      const parent = await delegateWorker(world, {
        role: "frontline",
        goal: "The parent", scenario: { kind: "coordinator", tag: "parent", lanes, rest: false },
      })
      for (const { scenario } of lanes) await waitForAgent(world, scenario.tag, "start")
      await until("the parent's three children to be tethered on the board", async () =>
        liveSessions(world).filter((session) => session.parentId === parent.sessionId).length === 3 ? true : undefined,
      )

      const stream = boardSnapshots(world)
      const first = await stream.next()
      expect(first.sessions.filter((session) => session.parentId === parent.sessionId)).toHaveLength(3)
      expect(await expectOk(world, "sessions.archive", { id: parent.sessionId })).toEqual({})
      const seen = [first]
      while (seen.at(-1)!.sessions.length > 0) seen.push(await stream.next())
      await stream.close()

      for (const snapshot of seen) {
        const standing = new Set(snapshot.sessions.map((session) => session.id))
        const orphans = snapshot.sessions.filter((session) => session.parentId !== undefined && !standing.has(session.parentId))
        expect({ revision: snapshot.revision, orphans }).toEqual({ revision: snapshot.revision, orphans: [] })
      }
      /* The children only ever leave; none returns mid-archive. */
      const childCounts = seen.map((snapshot) => snapshot.sessions.filter((session) => session.parentId === parent.sessionId).length)
      expect(childCounts).toEqual([...childCounts].sort((left, right) => right - left))
    }, TEST_TIMEOUT_MS)
  })

  describe("A13 — stopTree stops background work and spares frontline peers", () => {
    test("the background subtree stops deepest-first and the frontline head keeps running", async () => {
      const world = await openWorld()
      await installStation(world, "workers")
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
      await installStation(world, "workers")

      const worker = await delegateWorker(world, {
        role: "frontline",
        goal: "A Worker whose clone will not go", scenario: { kind: "idle", tag: "stuck" },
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
      expect(exists(workspacePath(world, worker.slot, "checkout"))).toBe(true)
      expect(await cleanupIntents(world)).toMatchObject([
        { slot: worker.slot, reason: "archive", sessionId: worker.sessionId },
      ])

      /* The retry is the same verb, and it finishes the job it queued. */
      expect(
        await expectOk(world, "sessions.archive", { id: worker.sessionId }),
      ).toEqual({})
      expect(exists(workspacePath(world, worker.slot))).toBe(false)
      expect(await cleanupIntents(world)).toEqual([])
      expect(archivedSessions(world).map((session) => session.id)).toEqual([
        worker.sessionId,
      ])
    }, TEST_TIMEOUT_MS)
  })

  describe("A14 — daemon restart reconciles the graph", () => {
    test("a new daemon preserves the Worker graph, resumes owed supervisors, and leaves a lost intent pending", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      const coordinator = await threeDeepTree(world)
      const returned = await delegateWorker(world, {
        role: "background",
        goal: "A lane that already came to rest", scenario: { kind: "once", tag: "done" },
      })
      await waitForAgent(world, "done", "rest")
      await waitForRest(world, returned.sessionId)
      await expectOk(world, "sessions.send", {
        id: coordinator.sessionId,
        delivery: "queue", body: "remember me",
      })

      /* The crash a lost delegation leaves behind: an intent written, its
         clone prepared, and the spawn never reached. It is admitted through
         the station's own action, exactly as the delegation that died would
         have left it. */
      const lostSlot = "019ff1f5-1410-72b1-8b46-f7a9b3fe5aaa"
      const lostCheckout = workspacePath(world, lostSlot, "checkout")
      await seedLostIntent(world, lostSlot)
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
      const supervisorFiles = liveSessions(world)
        .filter((session) => supervisorIds.has(session.id)).map((session) => {
          if (session.run?.kind !== "conversation") throw new Error("A supervisor must retain its conversation.")
          return join(session.run.stateDir!, "session.jsonl")
        }).sort()
      expect(resumedFiles).toEqual(supervisorFiles)

      /* The lost intent is still an intent — never a second process. */
      const lost = after.workers.find((worker: any) => worker.slot === lostSlot)
      expect(lost).toMatchObject({ state: "pending", sessionId: null })
      expect(exists(lostCheckout)).toBe(true)

      /* Mail and the returned lane survived the restart with the graph. */
      expect(
        (await mailbox(world, coordinator.sessionId)).filter((message) => message.from.kind === "user").map((message) => message.body),
      ).toEqual(["remember me"])
      expect(
        after.workers.find((worker: any) => worker.slot === returned.slot).state,
      ).toBe("returned")
    }, TEST_TIMEOUT_MS)
  })

  describe("A15 — move and revive", () => {
    test("a moved Worker keeps its owner and its clone, detaches its subtree, and re-adopts its identity on return", async () => {
      const world = await openWorld()
      await installStation(world, "workers")
      await installStation(world, "shells")
      const coordinator = await threeDeepTree(world)

      const owner = sessionById(world, coordinator.sessionId).lifecycleOwner
      expect(owner).toMatchObject({ stationId: "workers" })

      expect(
        await expectOk(world, "sessions.move", {
          id: coordinator.sessionId,
          stationId: "shells",
        }),
      ).toEqual({})
      const moved = sessionById(world, coordinator.sessionId)
      expect(moved.stationId).toBe("shells")
      expect(moved.alive).toBe(true)
      /* The clone and the lifecycle owner travel with the session: only the
         owning station may reclaim what it gave. */
      expect(moved.lifecycleOwner).toMatchObject({ stationId: "workers" })
      expect(exists(workspacePath(world, coordinator.slot, "checkout"))).toBe(true)

      /* Supervision is a live link: the subtree detaches rather than hanging
         from a session this station can no longer see. */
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
          stationId: "workers",
        }),
      ).toEqual({})
      /* Arrival redraws it as the Worker its `worker:<slot>` name says it is,
         not as a stranger in the ungrouped lane. */
      const home = await until("the arrival to redraw the card", () => {
        const card = sessionById(world, coordinator.sessionId).card as any
        return card.station?.title === "frontline worker" ? card : undefined
      })
      expect(home.station.tone).toBe("active")
      const readopted = await expectOk(world, "actions.workers.inspect", {})
      expect(
        readopted.workers.find((worker: any) => worker.slot === coordinator.slot),
      ).toMatchObject({ state: "running", sessionId: coordinator.sessionId })
      expect(readopted.ungrouped).toEqual([])
    }, TEST_TIMEOUT_MS)

    test("revive re-runs the recorded launch — model route and all — under the same session id", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      const worker = await delegateWorker(world, {
        role: "frontline",
        goal: "A Worker that stops at once", scenario: { kind: "once", tag: "revived" },
        model: "openai/gpt-5.6-sol",
      })
      await waitForAgent(world, "revived", "rest")
      await waitForRest(world, worker.sessionId)

      const recorded = sessionById(world, worker.sessionId).launch
      const conversation = () => sessionById(world, worker.sessionId).run
      const run = conversation()
      if (run?.kind !== "conversation") throw new Error("The Worker must own a conversation.")
      expect(run.configured?.model).toEqual({ provider: "openai", modelId: "gpt-5.6-sol" })

      expect(
        await expectOk(world, "sessions.revive", { id: worker.sessionId }),
      ).toEqual({})
      await waitForAgent(world, "revived", "start", 2)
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
