/**
 * A8–A11 of the live-acceptance runbook, automated.
 *
 * Peer inspection, bidirectional mail with a wait that really parks, the
 * report → rest → dismiss end state, and the whole tend-mode review
 * choreography walked mechanically. The review's *quality* is not automatable
 * and stays a live item; that a coordinator can drive two lanes to reports and
 * a dry-run draft without a hidden subagent is exactly what is proved here.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { join } from "node:path"

import {
  FIXTURE_BRANCH,
  TEST_TIMEOUT_MS,
  agentLog,
  archivedSessions,
  cleanupIntents,
  closeWorlds,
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
} from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  describe("A8 — peer inspect answers identity, state and working directory", () => {
    test("a Worker's own inspect and the user's agree, field for field", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const peer = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: "Hold a workspace open [agent:idle#peer]",
      })
      await waitForAgent(world, "peer", "start")
      const inspector = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: `Look at my peers [agent:inspector#eyes] ${instruct("inspect", {})}`,
      })
      const observed = await waitForAgent(world, "eyes", "inspected")

      const mine = await expectOk(world, "actions.workers.inspect", {})
      const theirs = (observed.answer as any).workers
      expect(theirs).toEqual(mine.workers)

      const held = theirs.find((worker: any) => worker.sessionId === peer.sessionId)
      expect(held).toMatchObject({
        slot: peer.slot,
        sessionId: peer.sessionId,
        role: "frontline",
        origin: { kind: "user" },
        supervisor: null,
        root: peer.slot,
        depth: 0,
        state: "running",
        workspace: {
          mode: "isolated",
          cwd: statePath(world, "workers", "workspaces", peer.slot, "checkout"),
          repository: "monorepo",
          branch: "main",
        },
        mail: { revision: 0, count: 0 },
      })
      expect(held.goal).toContain("Hold a workspace open")
      expect(theirs.map((worker: any) => worker.sessionId).sort()).toEqual(
        [peer.sessionId, inspector.sessionId].sort(),
      )
    }, TEST_TIMEOUT_MS)
  })

  describe("A9 — bidirectional mail, and a wait that parks instead of polling", () => {
    test("two Workers speak to each other, each reads only its own inbox, and a park sleeps until the wire wakes it", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const alpha = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: "Speak with beta [agent:mailer#alpha]",
      })
      const beta = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: "Speak with alpha [agent:mailer#beta]",
      })
      await waitForAgent(world, "alpha", "start")
      await waitForAgent(world, "beta", "start")

      /* Neither can discover the other by itself; the user introduces them,
         and mail arrives without executing anything. */
      await expectOk(world, "sessions.send", {
        id: alpha.sessionId,
        body: `peer:${beta.sessionId}`,
      })
      await expectOk(world, "sessions.send", {
        id: beta.sessionId,
        body: `peer:${alpha.sessionId}`,
      })

      const trespass = await waitForAgent(world, "alpha", "trespass")
      expect(trespass.status).toBe(400)
      expect((trespass.body as any).error.message).toBe(
        "A session credential reads only its own inbox.",
      )

      /* Both have now heard each other — the send was agent-to-agent. Each
         one's hello may already have been in the other's mailbox by the time
         it looked, and a peer that then parks waiting for what it is already
         holding burns a whole park bound. That is the flake this asserts
         against: syncing is a read, not a wait. */
      for (const who of ["alpha", "beta"] as const) {
        const sent = await waitForAgent(world, who, "sent")
        const synced = await waitForAgent(world, who, "synced")
        expect((synced.at as number) - (sent.at as number)).toBeLessThan(5_000)
      }
      const inboxOf = async (id: string): Promise<string[]> =>
        (await expectOk(world, "sessions.messages", { id })).messages.map(
          (message: any) => `${(message.from as any).kind}:${message.body}`,
        )
      expect(await inboxOf(alpha.sessionId)).toEqual([
        `user:peer:${beta.sessionId}`,
        "agent:hello from Speak with alpha [agent:mailer#beta]",
      ])
      expect(await inboxOf(beta.sessionId)).toEqual([
        `user:peer:${alpha.sessionId}`,
        "agent:hello from Speak with beta [agent:mailer#alpha]",
      ])

      /* Now the park. Its mailbox is drained, so nothing standing can answer
         it and only the wire can: the send is 400 ms late and deliberate. */
      const parked = await waitForAgent(world, "alpha", "parked")
      await Bun.sleep(400)
      await expectOk(world, "sessions.send", {
        id: alpha.sessionId,
        body: "the report landed",
      })
      const woken = await waitForAgent(world, "alpha", "woken")
      /* The answer is the daemon's own, not a bound that quietly elapsed. */
      expect(woken.answer).toEqual({ kind: "message", revision: 3 })
      /* And it really parked: it was still waiting when the send happened. */
      expect(woken.elapsedMs as number).toBeGreaterThanOrEqual(350)
      expect((woken.at as number) - (parked.at as number)).toBeGreaterThanOrEqual(
        350,
      )
      /* One park was enough: a wake that needed several means a bound expired
         under it, which is survivable but never the ordinary case. */
      expect(woken.parks).toBe(1)

      /* Mail never revived anything: the recipient was already alive, and
         the message it woke on is the one that was sent. */
      const tail = await waitForAgent(world, "alpha", "tail")
      expect(tail.messages).toEqual(["the report landed"])
    }, TEST_TIMEOUT_MS)
  })

  describe("A10 — a mailed report, then rest, then an explicit dismiss", () => {
    test("the lane reports and comes to rest visible, and dismiss archives it, reclaims its clone and keeps its mail", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const plan = {
        lanes: [{ tag: "lane", agent: "reporter", goal: "One bounded lane" }],
        brief: true,
        synthesize: true,
        rest: true,
      }
      const coordinator = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: `Drive one lane [agent:coordinator#coord] ${instruct("plan", plan)}`,
      })
      await waitForAgent(world, "lane", "reported")
      const lane = await until("the lane to be rostered", async () =>
        (await rosterEntries(world)).find((entry) => entry.role === "background"),
      )

      /* Rest is the process exiting, not an archive: the card, the mail and
         the roster entry are all still there. */
      await until("the lane to come to rest", async () => {
        await world.sessions.pollOnce()
        return sessionById(world, lane.sessionId).alive ? undefined : true
      })
      const projected = await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })
      expect(projected.workers[0]).toMatchObject({
        state: "returned",
        role: "background",
        supervisor: coordinator.sessionId,
      })
      expect(archivedSessions(world)).toEqual([])
      expect(
        exists(statePath(world, "workers", "workspaces", lane.slot, "checkout")),
      ).toBe(true)

      /* The coordinator really received it and synthesized from it. */
      const synthesis = await waitForAgent(world, "coord", "synthesized")
      expect(synthesis.reports).toEqual([
        expect.stringContaining("report(One bounded lane"),
      ])
      expect(synthesis.draft).toContain("--dry-run")

      /* The direct supervisor may dismiss its returned child. This is direct
         lifecycle authority because durable mail does not wake a resting
         Worker; the one archive path still owns cleanup and evidence. */
      const dismissedBySupervisor = await rpc(
        world,
        "actions.workers.dismiss",
        { sessionId: lane.sessionId },
        sessionById(world, coordinator.sessionId).token,
      )
      expect(dismissedBySupervisor).toEqual({
        status: 200,
        body: { slot: lane.slot, sessionId: lane.sessionId, role: "background" },
      })

      expect(
        liveSessions(world).map((session) => session.id),
      ).not.toContain(lane.sessionId)
      expect(
        exists(statePath(world, "workers", "workspaces", lane.slot)),
      ).toBe(false)
      expect(await cleanupIntents(world)).toEqual([])
      expect(
        (await rosterEntries(world)).find((entry) => entry.slot === lane.slot),
      ).toMatchObject({ archived: true })

      /* The evidence survives the archive: its mailbox rides the record. */
      const archived = archivedSessions(world)
      expect(archived.map((session) => session.id)).toEqual([lane.sessionId])
      expect(
        (archived[0] as any).mail.messages.map((message: any) => message.body),
      ).toEqual([expect.stringContaining("brief(lane)")])
    }, TEST_TIMEOUT_MS)
  })

  describe("A11 — the review choreography, mechanically", () => {
    test("one coordinator drives two shared-workspace lanes to reports and a dry-run draft, with no hidden child anywhere", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const plan = {
        lanes: [
          {
            tag: "code",
            agent: "reporter",
            goal: "Correctness of the diff",
            model: "openai/gpt-5.6-sol",
            workspace: { mode: "shared", branch: FIXTURE_BRANCH },
          },
          {
            tag: "adr",
            agent: "reporter",
            goal: "ADR impact of the diff",
            model: "anthropic/claude-fable-5",
            workspace: { mode: "shared", branch: FIXTURE_BRANCH },
          },
        ],
        brief: true,
        synthesize: true,
        rest: true,
      }
      await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: `Review PR #101 with ai-pr-review [agent:coordinator#coord] ${instruct("plan", plan)}`,
      })

      const synthesis = await waitForAgent(world, "coord", "synthesized")
      expect((synthesis.reports as string[]).sort()).toEqual([
        expect.stringContaining("report(ADR impact of the diff"),
        expect.stringContaining("report(Correctness of the diff"),
      ])
      expect(synthesis.draft).toContain("2 lane report(s) verified, nothing posted.")

      /* Both lanes were briefed before they reported, and each reported to
         the coordinator rather than acting on its own. The coordinator can
         synthesize the moment the last report lands, which is before the lane
         that sent it has come to rest — so each lane's own end is waited for
         rather than assumed. */
      for (const lane of ["code", "adr"]) {
        await waitForAgent(world, lane, "rest")
        const steps = agentLog(world, lane).map((event) => event.step)
        expect(steps).toEqual(["start", "parked", "briefed", "reported", "rest"])
      }

      /* Three visible sessions, three visible processes, nothing hidden:
         every process this world started is a Tend session. */
      expect(liveSessions(world)).toHaveLength(3)
      expect(
        readdirSync(join(world.home, "terminals")).filter(
          (entry) => entry.endsWith(".json"),
        ),
      ).toHaveLength(3)
    }, TEST_TIMEOUT_MS)
  })
}
