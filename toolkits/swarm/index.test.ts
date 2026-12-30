import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden } from "tend/testing";

import swarmGarden from "../../roles/swarm-garden/index";
import swarm from "./index";

const REFRESH_MS = 60_000;

const WORKER = defineRole({
  id: "worker",
  tools: ["swarm.post", "swarm.read", "messages.mail"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: ["swarm"],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-2",
  offeredFirst: false,
});

const doneOf = (answer: Answer): Record<string, Json> => {
  if (answer.kind !== "done")
    throw new Error(`expected done, got ${JSON.stringify(answer)}`);
  return answer.done as Record<string, Json>;
};

const spawn = async (parent: Tend, name: string): Promise<TendyId> => {
  const started = await parent.start({
    role: "worker",
    parent: actsFor(parent.caller),
    name,
    brief: `Work as ${name}.`,
    machine: null,
    route: null,
    works: { kind: "garden" },
    once: null,
    reads: { kind: "tip" },
    reach: "all",
    tells: "nobody",
  });
  const id = doneOf(started).started;
  if (typeof id !== "string")
    throw new Error(`expected started TendyId, got ${JSON.stringify(started)}`);
  return id as TendyId;
};

const plantSwarm = async () => {
  const g = garden({ toolkits: [swarm], roles: [swarmGarden, WORKER] });
  const boardHead = g.wear("swarm-garden");
  const gardenId = actsFor(boardHead.caller);
  const mossId = await spawn(boardHead, "Moss");
  const fernId = await spawn(boardHead, "Fern");
  const alderId = await spawn(boardHead, "Alder");
  return {
    g,
    boardHead,
    gardenId,
    mossId,
    fernId,
    alderId,
    moss: g.tendOf(mossId),
    fern: g.tendOf(fernId),
    alder: g.tendOf(alderId),
  };
};

describe("Swarm board toolkit and swarm-garden role", () => {
  test("serializes claims atomically with synchronous conflict refusals", async () => {
    const { boardHead, moss, fern } = await plantSwarm();

    const opened = await boardHead.call("swarm.post", {
      task: "auth-rls",
      action: "open",
      title: "Tighten RLS policy",
      text: "Check workspace isolation on notifications.",
    });
    expect(opened.kind).toBe("done");

    const claimed = await moss.call("swarm.post", {
      task: "auth-rls",
      action: "claim",
      text: "Reading the migration now.",
    });
    expect(doneOf(claimed).task).toMatchObject({
      id: "auth-rls",
      state: "claimed",
      ownerName: "Moss",
    });

    const conflict = await fern.call("swarm.post", {
      task: "auth-rls",
      action: "claim",
      text: "Taking auth-rls too.",
    });
    expect(conflict.kind).toBe("refused");
    if (conflict.kind === "refused") {
      expect(conflict.refusal.why).toContain("already claimed by Moss");
    }

    const stomp = await fern.call("swarm.post", {
      task: "auth-rls",
      action: "done",
      text: "Trying to finish Moss's task.",
    });
    expect(stomp.kind).toBe("refused");

    const finished = await moss.call("swarm.post", {
      task: "auth-rls",
      action: "done",
      text: "Added workspace_id check and unit tests.",
    });
    expect(doneOf(finished).task).toMatchObject({
      id: "auth-rls",
      state: "done",
      ownerName: "Moss",
    });

    const afterDone = await fern.call("swarm.post", {
      task: "auth-rls",
      action: "claim",
      text: "Re-claiming finished task.",
    });
    expect(afterDone.kind).toBe("refused");
  });

  test("tracks per-agent read cursors without pushing broadcast noise", async () => {
    const { g, moss, fern, alder } = await plantSwarm();

    await moss.call("swarm.post", { text: "Profiled query A: 420ms -> 40ms." });
    await alder.call("swarm.post", { text: "Found stale index on case_id." });

    expect(g.record().mails).toEqual([]);

    const peeked = doneOf(await fern.call("swarm.read", { peek: true }));
    expect(peeked.unreadBefore).toBe(2);
    expect(peeked.cursor).toBe(0);
    expect((peeked.entries as Json[]).length).toBe(2);

    const firstRead = doneOf(await fern.call("swarm.read", {}));
    expect(firstRead.unreadBefore).toBe(2);
    expect(firstRead.cursor).toBe(2);
    expect((firstRead.entries as Json[]).length).toBe(2);

    const secondRead = doneOf(await fern.call("swarm.read", {}));
    expect(secondRead.unreadBefore).toBe(0);
    expect(secondRead.entries).toEqual([]);

    await moss.call("swarm.post", { text: "Pushed fix to branch." });
    const delta = doneOf(await fern.call("swarm.read", {}));
    expect(delta.unreadBefore).toBe(1);
    expect((delta.entries as Json[]).length).toBe(1);

    const full = doneOf(await fern.call("swarm.read", { since: "all" }));
    expect((full.entries as Json[]).length).toBe(3);
  });

  test("wakes only explicitly @mentioned or notified siblings, including sentence-ending punctuation", async () => {
    const { g, moss, fernId, alderId } = await plantSwarm();

    const posted = doneOf(
      await moss.call("swarm.post", {
        task: "cache-key",
        action: "post",
        text: "Hit a mismatch in @Fern's encoder; check with @Alder. @Moss double-checking locally.",
      }),
    );

    expect(posted.notified).toEqual(["Fern", "Alder"]);
    const mails = g.record().mails;
    expect(mails.map((mail) => mail.to)).toEqual([fernId, alderId]);
    expect(mails[0]?.body).toContain("Moss");
    expect(mails[0]?.body).toContain("[cache-key]");
  });

  test("publishes live zero-token Tasks and Feed sources isolated per Garden", async () => {
    const { g, boardHead, gardenId, moss, mossId } = await plantSwarm();

    const otherHead = g.wear("swarm-garden");
    const otherGardenId = actsFor(otherHead.caller);

    await boardHead.call("swarm.post", {
      task: "t-open",
      action: "open",
      text: "Unclaimed task.",
    });
    await moss.call("swarm.post", {
      task: "t-claimed",
      action: "claim",
      text: "Working on parser.",
    });

    await g.advance(REFRESH_MS);

    const tasksReading = g.reading(gardenId, "swarm.tasks", {});
    expect(tasksReading?.kind).toBe("read");
    if (tasksReading?.kind === "read") {
      const value = tasksReading.value as {
        groups: { name: string }[];
        items: {
          id: string;
          group: string;
          opens: string | null;
          press: { label: string } | null;
        }[];
      };
      expect(value.groups.map((grp) => grp.name)).toEqual([
        "Open",
        "Claimed",
        "Done",
      ]);
      const claimedRow = value.items.find((item) => item.id === "t-claimed");
      expect(claimedRow?.group).toBe("Claimed");
      expect(claimedRow?.opens).toBe(mossId);
      expect(claimedRow?.press?.label).toBe("Release");
    }

    const feedReading = g.reading(gardenId, "swarm.feed", {});
    expect(feedReading?.kind).toBe("read");
    if (feedReading?.kind === "read") {
      const value = feedReading.value as { items: { id: string }[] };
      expect(value.items.length).toBe(2);
    }

    const otherTasks = g.reading(otherGardenId, "swarm.tasks", {});
    expect(otherTasks?.kind).toBe("read");
    if (otherTasks?.kind === "read") {
      expect((otherTasks.value as { items: Json[] }).items).toEqual([]);
    }
  });

  test("automatically releases claims when a subgarden ends and lets the person release from the board", async () => {
    const { g, gardenId, moss, mossId, fern } = await plantSwarm();

    await moss.call("swarm.post", {
      task: "flaky-test",
      action: "claim",
      text: "Investigating timeout.",
    });

    await g.leave(mossId, { kind: "person" });

    const afterEnd = doneOf(await fern.call("swarm.read", { since: "all" }));
    const tasks = afterEnd.tasks as { open: { id: string }[]; claimed: Json[] };
    expect(tasks.open.map((t) => t.id)).toEqual(["flaky-test"]);
    expect(tasks.claimed).toEqual([]);

    await fern.call("swarm.post", {
      task: "flaky-test",
      action: "claim",
      text: "Picking up flaky-test.",
    });
    const released = await g.press(gardenId).call("swarm.post", {
      task: "flaky-test",
      action: "unclaim",
      text: "Released from board.",
    });
    expect(doneOf(released).task).toMatchObject({
      id: "flaky-test",
      state: "open",
      owner: null,
    });
  });

  test("renders swarm.desk board regions and lets any Gardener seed its own board via board='own'", async () => {
    const { g, gardenId } = await plantSwarm();
    const regions = g
      .board(gardenId)
      .template.regions.map((region) => [region.id, region.component]);
    expect(regions).toContainEqual(["tasks", "bound-columns"]);
    expect(regions).toContainEqual(["feed", "bound-list"]);

    const lead = g.wear("worker");
    const leadId = actsFor(lead.caller);
    const childId = await spawn(lead, "API Worker");
    const child = g.tendOf(childId);

    const seeded = await lead.call("swarm.post", {
      task: "seed-1",
      action: "open",
      text: "Seeded by lead.",
      board: "own",
    });
    expect(doneOf(seeded).garden).toBe(leadId);

    const seenByChild = doneOf(await child.call("swarm.read", {}));
    expect(seenByChild.garden).toBe(leadId);
    expect(
      (seenByChild.tasks as { open: { id: string }[] }).open.map((t) => t.id),
    ).toEqual(["seed-1"]);
  });

  test("validates bad task ids, blank text, and invalid since cursors", async () => {
    const { moss } = await plantSwarm();

    expect((await moss.call("swarm.post", { text: "   " })).kind).toBe(
      "refused",
    );
    expect(
      (await moss.call("swarm.post", { task: "BAD ID!", text: "hi" })).kind,
    ).toBe("refused");
    expect(
      (await moss.call("swarm.post", { action: "claim", text: "no task id" }))
        .kind,
    ).toBe("refused");
    expect((await moss.call("swarm.read", { since: "yesterday" })).kind).toBe(
      "refused",
    );
  });
});
