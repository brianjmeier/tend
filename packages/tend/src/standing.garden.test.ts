import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  doneAll,
  factKey,
  refused,
  seenOnce,
  standingOf,
  standingWords,
  tellOnce,
  type Answer,
  type Fact,
  type Json,
  type Need,
  type Seen,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

const MINUTE = 60_000;

const HOUR = 60 * MINUTE;

const THREADS = "https://chat.example/threads";

const FRESH_FOR = 10 * MINUTE;

type Errand = {
  readonly action: string;
  readonly owner: string;
  readonly needs: readonly Need[];
  readonly followUpAt: number | null;
};

type Kept = { readonly [key: string]: Seen };

const errandsIn = async (
  tend: Tend,
  owner: string | null,
): Promise<readonly Errand[]> => {
  const keys = (await tend.store.keys()).filter((key) =>
    key.startsWith(owner === null ? "errand/" : `errand/${owner}/`),
  );
  const all = (
    await Promise.all(keys.map((key) => tend.store.get(key)))
  ).flatMap((one) => (one === null ? [] : [one as unknown as Errand]));
  return [...all].sort((one, other) => one.action.localeCompare(other.action));
};

const keptSeen = async (tend: Tend): Promise<ReadonlyMap<string, Seen>> =>
  new Map(
    Object.entries(((await tend.store.get("seen")) ?? {}) as unknown as Kept),
  );

const callerOf = (tend: Tend): string | null =>
  tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null;

const replyFact = (thread: string, sender: string, after: string): Fact => ({
  source: "errands.reply",
  key: `${thread}/${sender}`,
  generation: after,
});

const resultFact = (tendy: string, before: string): Fact => ({
  source: "errands.result",
  key: tendy,
  generation: before,
});

const resultStamp = (answer: Answer): string =>
  answer.kind === "done" && Object.hasOwn(answer.done, "result")
    ? JSON.stringify(answer.done["result"])
    : "none";

const linesOf = async (tend: Tend): Promise<Json> => {
  const [errands, seen, now] = [
    await errandsIn(tend, null),
    await keptSeen(tend),
    tend.world.clock.now(),
  ];
  return errands.map((one) => ({
    action: one.action,
    lines: [...standingWords(standingOf(one.needs, seen, now, FRESH_FOR), now)],
  }));
};

const looked = async (
  tend: Tend,
  reads: boolean,
  fact: Fact,
  followUpAt: number | null,
): Promise<Seen> => {
  const now = tend.world.clock.now();
  if (fact.source === "errands.result") {
    const stamp = resultStamp(await tend.resultOf(fact.key));
    return stamp !== "none" && stamp !== fact.generation
      ? { kind: "met", at: now }
      : { kind: "pending", at: now, resume: { kind: "look", every: MINUTE } };
  }
  if (!reads)
    return followUpAt === null
      ? { kind: "unknown", at: null, why: "nothing here reads that thread" }
      : { kind: "pending", at: now, resume: { kind: "at", at: followUpAt } };
  const [thread, sender] = fact.key.split("/") as [string, string];
  const sent = await tend.world.http.send(
    {
      method: "GET",
      url: `${THREADS}/${thread}?after=${fact.generation}`,
      socket: null,
      headers: [],
      body: new Uint8Array(),
      redirects: "answer",
    },
    null,
  );
  if (sent.kind !== "response") throw new Error(sent.why);
  const from = (
    JSON.parse(new TextDecoder().decode(sent.body)) as readonly {
      readonly from: string;
    }[]
  ).map((one) => one.from);
  return from.includes(sender)
    ? { kind: "met", at: now }
    : { kind: "pending", at: now, resume: { kind: "look", every: MINUTE } };
};

const errands = (reads: boolean) =>
  defineToolkit({
    id: "errands",
    name: "Errands",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      awaitReply: {
        says: "Waits for a sender's reply in a thread after a cursor before an action.",
        input: {
          action: "string",
          thread: "string",
          sender: "string",
          after: "string",
          followUpInMs: "number",
        },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          const owner = callerOf(tend);
          if (owner === null) return refused("denied", "a Tendy waits");
          const errand: Errand = {
            action: input.action,
            owner,
            needs: [
              {
                fact: replyFact(input.thread, input.sender, input.after),
                waitsFor: `${input.sender}’s reply in #${input.thread}`,
              },
            ],
            followUpAt:
              input.followUpInMs > 0
                ? tend.world.clock.now() + input.followUpInMs
                : null,
          };
          const kept = await tend.store.put(
            `errand/${owner}/${input.action}`,
            errand as unknown as Json,
          );
          return kept.kind === "written"
            ? done("waits", input.action)
            : refused("unreachable", "not kept");
        },
      },
      awaitResult: {
        says: "Waits for another Tendy's next result before an action.",
        input: { action: "string", tendy: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          const owner = callerOf(tend);
          if (owner === null) return refused("denied", "a Tendy waits");
          const now = await tend.resultOf(input.tendy);
          if (now.kind === "refused") return now;
          const errand: Errand = {
            action: input.action,
            owner,
            needs: [
              {
                fact: resultFact(input.tendy, resultStamp(now)),
                waitsFor: `${input.tendy}’s result`,
              },
            ],
            followUpAt: null,
          };
          const kept = await tend.store.put(
            `errand/${owner}/${input.action}`,
            errand as unknown as Json,
          );
          return kept.kind === "written"
            ? done("waits", input.action)
            : refused("unreachable", "not kept");
        },
      },
      waits: {
        says: "What each errand waits for, as the board shows it.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => doneAll({ waits: await linesOf(tend) }),
      },
    },
    listens: [
      {
        id: "observe",
        every: MINUTE,
        when: async (tend) => {
          const own = await errandsIn(tend, callerOf(tend));
          if (own.length === 0) return null;
          const followUps = new Map(
            own.flatMap((one) =>
              one.needs.map(
                (need) => [factKey(need.fact), one.followUpAt] as const,
              ),
            ),
          );
          const facts = own.flatMap((one) =>
            one.needs.map((need) => need.fact),
          );
          return seenOnce(
            facts,
            await keptSeen(tend),
            tend.world.clock.now(),
            MINUTE,
            (fact) =>
              looked(tend, reads, fact, followUps.get(factKey(fact)) ?? null),
          );
        },
        then: async (tend, seen: ReadonlyMap<string, Seen>) => {
          await tend.store.update("seen", (now) => ({
            ...((now ?? {}) as { readonly [key: string]: Json }),
            ...(Object.fromEntries(seen) as unknown as {
              readonly [key: string]: Json;
            }),
          }));
          const now = tend.world.clock.now();
          for (const errand of await errandsIn(tend, callerOf(tend))) {
            const standing = standingOf(errand.needs, seen, now, FRESH_FOR);
            const owner = errand.owner as TendyId;
            if (standing.kind === "free") {
              await tellOnce(
                tend,
                `told/${owner}`,
                owner,
                `${errand.action}:free`,
                `Nothing holds ${errand.action} now.`,
              );
              await tend.store.remove(`errand/${owner}/${errand.action}`);
            } else if (errand.followUpAt !== null && errand.followUpAt <= now) {
              await tellOnce(
                tend,
                `told/${owner}`,
                owner,
                `${errand.action}:follow-up`,
                `Follow up on ${errand.needs[0]!.waitsFor} for ${errand.action}: Tend cannot read it, so check it yourself.`,
              );
            }
          }
          return { kind: "settled" };
        },
      },
    ],
    words: {},
    publishes: {
      waits: { shape: "list", every: MINUTE, params: [], read: linesOf },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const OWNER = defineRole({
  id: "owner",
  tools: ["errands.awaitReply", "errands.awaitResult", "errands.waits"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const planted = (reads: boolean) => {
  const g: Garden = garden({ toolkits: [errands(reads)], roles: [OWNER] });
  const thread = (from: readonly string[]): void =>
    g.world.http.respond("GET", `${THREADS}/launch?after=c1`, {
      kind: "response",
      status: 200,
      headers: [],
      body: new TextEncoder().encode(
        JSON.stringify(from.map((one) => ({ from: one }))),
      ),
    });
  const gets = (): number =>
    g.world.http.sent().filter((one) => one.url.startsWith(THREADS)).length;
  const mailsTo = (tendy: TendyId): readonly string[] =>
    g
      .record()
      .mails.filter((one) => one.to === tendy)
      .map((one) => one.body);
  const look = async (): Promise<void> => {
    await g.advance(MINUTE);
    await g.acted();
  };
  return { g, thread, gets, mailsTo, look };
};

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

const waitsOf = async (tend: Tend): Promise<Json> => {
  const read = await tend.call("errands.waits", {});
  return read.kind === "done" ? (read.done["waits"] ?? null) : null;
};

describe("an authored wait outside development uses the same standing", () => {
  test("D1: a wrong sender changes nothing, the right sender frees the action once, and a duplicate event or a later look tells nobody again", async () => {
    const { g, thread, gets, mailsTo, look } = planted(true);
    const owner = g.wear("owner");
    expect(
      (
        await owner.call("errands.awaitReply", {
          action: "send the estimate",
          thread: "launch",
          sender: "maya",
          after: "c1",
          followUpInMs: 0,
        })
      ).kind,
    ).toBe("done");
    thread(["sam"]);
    await look();
    const wrong = [await waitsOf(owner), mailsTo(idOf(owner))];
    thread(["sam", "maya"]);
    await look();
    const freed = [await waitsOf(owner), mailsTo(idOf(owner))];
    thread(["sam", "maya"]);
    await look();
    await look();
    expect([wrong, freed, mailsTo(idOf(owner)), gets()]).toEqual([
      [
        [
          {
            action: "send the estimate",
            lines: ["Waiting for maya’s reply in #launch"],
          },
        ],
        [],
      ],
      [[], ["Nothing holds send the estimate now."]],
      ["Nothing holds send the estimate now."],
      2,
    ] as never);
  });

  test("D1: with nothing to read the thread, a follow-up time only asks the owner to check, once, and never frees the action; without one the wait says it cannot be checked", async () => {
    const { g, mailsTo, look } = planted(false);
    const owner = g.wear("owner");
    const other = g.wear("owner");
    await owner.call("errands.awaitReply", {
      action: "send the estimate",
      thread: "launch",
      sender: "maya",
      after: "c1",
      followUpInMs: 3 * HOUR,
    });
    await other.call("errands.awaitReply", {
      action: "book the room",
      thread: "launch",
      sender: "fern",
      after: "c1",
      followUpInMs: 0,
    });
    await look();
    const before = [await waitsOf(owner), await waitsOf(other)];
    await g.advance(3 * HOUR);
    await g.acted();
    await look();
    expect([
      before,
      await waitsOf(owner),
      mailsTo(idOf(owner)),
      mailsTo(idOf(other)),
    ]).toEqual([
      [
        [
          {
            action: "book the room",
            lines: [
              "Can’t check for fern’s reply in #launch · nothing here reads that thread",
            ],
          },
          {
            action: "send the estimate",
            lines: ["Waiting for maya’s reply in #launch · Follow up in 3 h"],
          },
        ],
        [
          {
            action: "book the room",
            lines: [
              "Can’t check for fern’s reply in #launch · nothing here reads that thread",
            ],
          },
          {
            action: "send the estimate",
            lines: ["Waiting for maya’s reply in #launch · Follow up in 3 h"],
          },
        ],
      ],
      [
        {
          action: "book the room",
          lines: [
            "Can’t check for fern’s reply in #launch · nothing here reads that thread",
          ],
        },
        {
          action: "send the estimate",
          lines: ["Waiting for maya’s reply in #launch · Follow up due"],
        },
      ],
      [
        "Follow up on maya’s reply in #launch for send the estimate: Tend cannot read it, so check it yourself.",
      ],
      [],
    ] as never);
  });

  test("D1: a thread that cannot be reached, or a look that has not run for a while, keeps the wait and says so; it never frees the action", async () => {
    const { g, thread, mailsTo, look } = planted(true);
    const owner = g.wear("owner");
    await owner.call("errands.awaitReply", {
      action: "send the estimate",
      thread: "launch",
      sender: "maya",
      after: "c1",
      followUpInMs: 0,
    });
    thread(["sam"]);
    await look();
    g.clock.advance(30 * MINUTE);
    const stale = await waitsOf(owner);
    await look();
    expect([stale, await waitsOf(owner), mailsTo(idOf(owner))]).toEqual([
      [
        {
          action: "send the estimate",
          lines: [
            "Can’t check for maya’s reply in #launch · Last checked 30 min ago",
          ],
        },
      ],
      [
        {
          action: "send the estimate",
          lines: [
            "Can’t check for maya’s reply in #launch · nothing answers GET https://chat.example/threads/launch?after=c1",
          ],
        },
      ],
      [],
    ] as never);
  });
});

describe("an authored wait outlives a restart", () => {
  test("kept across a restart, it still waits on the same reply and frees its action once when the reply comes", async () => {
    const { g, thread, mailsTo, look } = planted(true);
    const owner = g.wear("owner");
    await owner.call("errands.awaitReply", {
      action: "send the estimate",
      thread: "launch",
      sender: "maya",
      after: "c1",
      followUpInMs: 0,
    });
    thread(["sam"]);
    await look();
    g.restart();
    const kept = await waitsOf(owner);
    thread(["maya"]);
    await look();
    thread(["maya"]);
    await look();
    expect([kept, await waitsOf(owner), mailsTo(idOf(owner))]).toEqual([
      [
        {
          action: "send the estimate",
          lines: ["Waiting for maya’s reply in #launch"],
        },
      ],
      [],
      ["Nothing holds send the estimate now."],
    ] as never);
  });
});

describe("another Tendy's result is a fact like any other", () => {
  test("D2: a result left before the wait does not count; the next one frees the action once; a Tendy out of reach cannot be waited on", async () => {
    const { g, mailsTo, look } = planted(true);
    const owner = g.wear("owner");
    const helper = g.wear("owner");
    expect(
      (await helper.leaveResult("done", "First count: 12 jars.")).kind,
    ).toBe("done");
    expect(
      (
        await owner.call("errands.awaitResult", {
          action: "order lids",
          tendy: idOf(helper),
        })
      ).kind,
    ).toBe("done");
    const unseen = await owner.call("errands.awaitResult", {
      action: "order caps",
      tendy: "t-nobody",
    });
    await look();
    const waiting = await waitsOf(owner);
    expect(
      (await helper.leaveResult("done", "Second count: 14 jars.")).kind,
    ).toBe("done");
    await look();
    await look();
    expect([
      unseen.kind,
      waiting,
      await waitsOf(owner),
      mailsTo(idOf(owner)),
    ]).toEqual([
      "refused",
      [
        {
          action: "order lids",
          lines: [`Waiting for ${idOf(helper)}’s result`],
        },
      ],
      [],
      ["Nothing holds order lids now."],
    ] as never);
  });
});

describe("one observation serves every action that needs it", () => {
  test("D3: three actions on one reply and one on another look twice a minute however often boards and Tendies read, and only the actions whose every fact is met go", async () => {
    const { g, gets, mailsTo, look } = planted(true);
    const tends = [g.wear("owner"), g.wear("owner"), g.wear("owner")];
    for (const [at, tend] of tends.entries())
      await tend.call("errands.awaitReply", {
        action: `step ${at + 1}`,
        thread: "launch",
        sender: "maya",
        after: "c1",
        followUpInMs: 0,
      });
    await tends[2]!.call("errands.awaitReply", {
      action: "step 4",
      thread: "launch",
      sender: "fern",
      after: "c2",
      followUpInMs: 0,
    });
    const fern = (from: readonly string[]): void =>
      g.world.http.respond("GET", `${THREADS}/launch?after=c2`, {
        kind: "response",
        status: 200,
        headers: [],
        body: new TextEncoder().encode(
          JSON.stringify(from.map((one) => ({ from: one }))),
        ),
      });
    const maya = (): void =>
      g.world.http.respond("GET", `${THREADS}/launch?after=c1`, {
        kind: "response",
        status: 200,
        headers: [],
        body: new TextEncoder().encode(JSON.stringify([{ from: "maya" }])),
      });
    maya();
    fern([]);
    await look();
    const afterLook = gets();
    for (const tend of tends) for (const _ of [1, 2, 3]) await waitsOf(tend);
    for (const _ of [1, 2, 3]) g.reading(g.home, "errands.waits", {});
    expect([
      afterLook,
      gets(),
      await Promise.all(tends.map(waitsOf)),
      tends.map((tend) => mailsTo(idOf(tend))),
    ]).toEqual([
      2,
      2,
      [0, 1, 2].map(() => [
        { action: "step 4", lines: ["Waiting for fern’s reply in #launch"] },
      ]),
      [
        ["Nothing holds step 1 now."],
        ["Nothing holds step 2 now."],
        ["Nothing holds step 3 now."],
      ],
    ] as never);
  });
});
