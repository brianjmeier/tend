import { describe, expect, test } from "bun:test";
import { defineRole, type Answer, type Json, type Tend } from "tend";
import { garden, memoryStore, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  bot,
  detailOf,
  draftsOf,
  handFacts,
  head,
  HEAD,
  OLD_HEAD,
  ok,
  person,
  pull,
  reviewed,
  onGitHub,
  startOf,
  status,
  TEND,
  type Pull,
} from "../github/fixtures";
import {
  allSent,
  doneOf,
  graphqlOk,
  keeping as plantable,
  lostAnswer,
  oldTrain,
  planted,
  ONE,
  plantAccepted,
  waits,
} from "./fixtures";
import { atWrite } from "./at-write";
import { unedited } from "./depends";
import { CARRIED, wasOnTrain } from "./old-trains";
import pr from "./index";
import { outvotedChangeRequests } from "./outvoted";
import { keyOf } from "./record";
import { DEFAULT_RULINGS } from "./rulings";

const GRAPHQL = "https://api.github.com/graphql";
const REST = "https://api.github.com/repos/o/r";
const COMMENTS = `${REST}/issues/1/comments`;
const MERGE = `${REST}/pulls/1/merge`;
const NODE = "PR_kettle_1";
const CALLS = Object.keys(pr.tools).map((name) => `pr.${name}`);
const role = (id: string) =>
  defineRole({
    id,
    tools: CALLS,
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
const DRAFT: Pull = { isDraft: true };
const AUTO: Pull = {
  autoMergeRequest: {
    enabledAt: "2026-01-04T00:00:00Z",
    mergeMethod: "SQUASH",
  },
};
const approvedAt = (at: string, ...by: readonly string[]): Pull => ({
  reviews: startOf(
    by.map((login, n) => ({
      id: `R${n}`,
      author: { __typename: "User", login },
      authorAssociation: "MEMBER",
      state: "APPROVED",
      body: "",
      commit: { oid: at },
    })),
  ),
});
const shows = (g: Garden, ...changes: readonly Pull[]): void =>
  answer(
    g.world.http,
    detailOf(Object.assign({ ...pull(1, 1), id: NODE }, ...changes), {
      login: TEND,
    }),
  );
const mutates = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach(() =>
    answer(g.world.http, graphqlOk({ done: { pullRequest: { number: 1 } } })),
  );
const comments = (g: Garden, times: number): void =>
  Array.from({ length: times }).forEach((_, n) =>
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({
        id: n + 1,
        html_url: `https://github.com/o/r/pull/1#issuecomment-${n + 1}`,
      }),
    ),
  );
const queryOf = (body: Json): string =>
  String((body as { readonly query: Json }).query);
const WRITES: readonly (readonly [string, string])[] = [
  ["dequeuePullRequest", "dequeue"],
  ["convertPullRequestToDraft", "draft"],
  ["markPullRequestReadyForReview", "ready"],
  ["disablePullRequestAutoMerge", "autoMergeOff"],
  ["enablePullRequestAutoMerge", "autoMergeOn"],
];
const did = (g: Garden): readonly string[] =>
  allSent(g).flatMap((sent) => {
    if (
      sent.url === GRAPHQL &&
      queryOf(sent.body).trimStart().startsWith("query")
    )
      return [];
    if (sent.url === GRAPHQL)
      return [
        WRITES.find(([mutation]) =>
          queryOf(sent.body).includes(mutation),
        )?.[1] ?? queryOf(sent.body),
      ];
    if (sent.method === "GET") return [];
    if (sent.method === "POST" && sent.url === COMMENTS) return ["comment"];
    if (sent.method === "PUT" && sent.url === MERGE) return ["merge"];
    return [`${sent.method} ${sent.url}`];
  });

type Resolvers = ReturnType<typeof Promise.withResolvers<void>>;

type Gate = { readonly arrived: Resolvers; readonly resume: Resolvers };

const newGate = (): Gate => ({
  arrived: Promise.withResolvers<void>(),
  resume: Promise.withResolvers<void>(),
});

type Pause = "afterAnswer" | "beforeSending";

const bodyOf = (body: unknown): string =>
  typeof body === "string"
    ? body
    : body instanceof Uint8Array
      ? new TextDecoder().decode(body)
      : "";

const gatedTool = (
  name: keyof typeof pr.tools,
  gate: Gate,
  when: (url: string, body: string) => boolean,
  pause: Pause,
): typeof pr => {
  const tool = pr.tools[name] as {
    call: (tend: Tend, input: Json) => Promise<Answer>;
  };
  const call = async (tend: Tend, input: Json): Promise<Answer> => {
    const held = async (): Promise<void> => {
      gate.arrived.resolve();
      await gate.resume.promise;
    };
    const http: typeof tend.world.http = {
      ...tend.world.http,
      send: async (request, signal) => {
        const hit = when(request.url, bodyOf(request.body));
        if (hit && pause === "beforeSending") await held();
        const response = await tend.world.http.send(request, signal);
        if (hit && pause === "afterAnswer") await held();
        return response;
      },
    };
    return tool.call({ ...tend, world: { ...tend.world, http } }, input);
  };
  return {
    ...plantable,
    tools: { ...plantable.tools, [name]: { ...tool, call } },
  } as typeof pr;
};

const reached = async (
  gate: Gate,
  running: Promise<unknown>,
): Promise<void> => {
  await Promise.race([
    gate.arrived.promise,
    running.then(() => {
      throw new Error("never reached the paused read");
    }),
  ]);
};

describe("the hold keeper's writes are judged again at the write", () => {
  test("the person takes over with Auto merge off while the keep reads GitHub: neither ready nor auto-merge goes out", async () => {
    const gate = newGate();
    const g = garden({
      toolkits: [
        github,
        gatedTool("keepBlocks", gate, (url) => url === GRAPHQL, "afterAnswer"),
      ],
      roles: [role("fixer")],
    });
    onGitHub(g.world, "t0ken");
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await waits(fixer, { ...ONE, on: "approvals: 2" });
    expect(did(g)).toEqual(["autoMergeOff", "draft", "comment", "comment"]);
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    const keeping = fixer.call("pr.keepBlocks", {
      ...ONE,
      from: { kind: "github" },
    });
    await reached(gate, keeping);
    shows(g, DRAFT);
    expect(
      doneOf(await g.press(g.home).call("pr.autoMerge", { ...ONE, on: false })),
    ).toEqual({ autoMerge: false, sent: false, dequeued: false });
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 2);
    comments(g, 2);
    gate.resume.resolve();
    await keeping;
    expect(writes(g).slice(2)).toEqual([]);
  });

  test("a pull request an older version kept on a merge train does not get auto-merge back from a Tendy's keep, and stays a draft for the person's yes", async () => {
    const g = garden({ toolkits: [github, plantable], roles: [role("fixer")] });
    onGitHub(g.world, "t0ken");
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    doneOf(await fixer.call("pr.take", ONE));
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await waits(fixer, { ...ONE, on: "approvals: 2" });
    doneOf(await g.press(g.home).call("pr.plant", oldTrain(g.home, [1], [])));
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 2);
    comments(g, 2);
    await fixer.call("pr.keepBlocks", { ...ONE, from: { kind: "github" } });
    expect(did(g).filter((one) => one !== "comment")).toEqual([
      "autoMergeOff",
      "draft",
    ]);
  });

  test("auto-merge that was on goes off at the first look at a pull request that was on a merge train, also where its branch is not known", async () => {
    const g = garden({ toolkits: [github, plantable], roles: [role("fixer")] });
    onGitHub(g.world, "t0ken");
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    doneOf(await fixer.call("pr.take", ONE));
    doneOf(await g.press(g.home).call("pr.plant", oldTrain(g.home, [1], [])));
    shows(g, AUTO, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 2);
    comments(g, 2);
    await fixer.call("pr.keepBlocks", { ...ONE, from: { kind: "github" } });
    expect(did(g).filter((one) => one !== "comment")).toEqual([
      "autoMergeOff",
      "draft",
    ]);
  });

  test("every decision at a write reads a store that is carried over, and is not made where that could not be kept", async () => {
    const { key, value } = oldTrain("t-garden", [1], []);
    const decided = async (broken: boolean) => {
      const store = memoryStore({ [key]: JSON.parse(value) }, () => broken);
      const seen: boolean[] = [];
      const kept = await atWrite({ store }, ONE, (local) => {
        seen.push(wasOnTrain(local.kept(CARRIED), ONE));
        return unedited(null);
      });
      return [kept.kind, seen, store.values.has(key)];
    };
    expect([await decided(false), await decided(true)]).toEqual([
      ["committed", [true], false],
      ["refused", [], true],
    ]);
  });

  test("a hold added while the ready write is in flight: the note saying nothing blocks it is not posted", async () => {
    const gate = newGate();
    const reads = { graphql: 0 };
    const g = garden({
      toolkits: [
        github,
        gatedTool(
          "keepBlocks",
          gate,
          (url) => url === GRAPHQL && ++reads.graphql === 2,
          "afterAnswer",
        ),
      ],
      roles: [role("fixer")],
    });
    onGitHub(g.world, "t0ken");
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await waits(fixer, { ...ONE, on: "approvals: 2" });
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 1);
    const keeping = fixer.call("pr.keepBlocks", {
      ...ONE,
      from: { kind: "github" },
    });
    await reached(gate, keeping);
    shows(g);
    mutates(g, 1);
    comments(g, 2);
    await waits(g.press(g.home), { ...ONE, on: "approvals: 9" });
    comments(g, 2);
    mutates(g, 2);
    shows(g, DRAFT);
    gate.resume.resolve();
    await keeping;
    const notes = allSent(g)
      .filter((sent) => sent.method === "POST" && sent.url === COMMENTS)
      .map((sent) => String((sent.body as { readonly body: Json }).body));
    expect(notes.at(-1) ?? "").not.toContain(
      "Nothing blocks this pull request now",
    );
  });
});

test("a bot under Tend's own login, named as the review bot, grants no outvote", () => {
  const shown = handFacts({
    decision: "CHANGES_REQUESTED",
    mergeQueue: true,
    reviews: [
      reviewed("R0", person("wren"), "CHANGES_REQUESTED", OLD_HEAD),
      reviewed("R1", person("ana"), "APPROVED", HEAD),
      reviewed("R2", bot(TEND), "APPROVED", HEAD),
    ],
  });
  expect(
    outvotedChangeRequests(shown, { ...DEFAULT_RULINGS, reviewBot: TEND }).map(
      (one) => one.id,
    ),
  ).toEqual([]);
});

const ADR: Pull = {
  labels: { pageInfo: { hasNextPage: false }, nodes: [{ name: "adr" }] },
};
const writes = (g: Garden): readonly string[] =>
  did(g).filter((one) => one !== "comment");
const firstGraphql = (): ((url: string) => boolean) => {
  const seen = { n: 0 };
  return (url) => url === GRAPHQL && ++seen.n === 1;
};

describe("the keeper plans each write again from the rules and the record at the write", () => {
  for (const relabel of [false, true]) {
    test(`the ADR label ruling turned on during the keep's read stops both ready and auto-merge (${relabel ? "race" : "control"})`, async () => {
      const gate = newGate();
      const g = garden({
        toolkits: [
          github,
          gatedTool("keepBlocks", gate, firstGraphql(), "afterAnswer"),
        ],
        roles: [role("fixer")],
      });
      onGitHub(g.world, "t0ken");
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      g.choose("pr.adrLabel", "decision");
      const fixer = g.wear("fixer");
      shows(g, ADR, AUTO);
      mutates(g, 2);
      comments(g, 2);
      await waits(fixer, { ...ONE, on: "approvals: 2" });
      expect(writes(g)).toEqual(["autoMergeOff", "draft"]);
      shows(g, DRAFT, ADR, approvedAt(head(1, 1), "ana", "kim"));
      mutates(g, 2);
      comments(g, 2);
      const keeping = fixer.call("pr.keepBlocks", {
        ...ONE,
        from: { kind: "github" },
      });
      await reached(gate, keeping);
      if (relabel) g.choose("pr.adrLabel", "adr");
      gate.resume.resolve();
      await keeping;
      expect(writes(g).slice(2)).toEqual(
        relabel ? [] : ["ready", "autoMergeOn"],
      );
    });
  }

  test("lifting the hold during the keep's read stops its auto-merge off", async () => {
    const gate = newGate();
    const g = garden({
      toolkits: [
        github,
        gatedTool("keepBlocks", gate, firstGraphql(), "afterAnswer"),
      ],
      roles: [role("fixer")],
    });
    onGitHub(g.world, "t0ken");
    const fixer = g.wear("fixer");
    const person = g.press(g.home);
    const lifts = async (): Promise<void> => {
      shows(g, DRAFT, AUTO);
      shows(g, DRAFT, AUTO);
      comments(g, 2);
      doneOf(await person.call("pr.unblock", { ...ONE, by: "approvals: 9" }));
    };
    shows(g, DRAFT);
    comments(g, 2);
    doneOf(await waits(person, { ...ONE, on: "approvals: 9" }));
    expect(writes(g)).toEqual([]);
    shows(g, DRAFT, AUTO);
    comments(g, 2);
    const keeping = fixer.call("pr.keepBlocks", {
      ...ONE,
      from: { kind: "github" },
    });
    await reached(gate, keeping);
    await lifts();
    mutates(g, 1);
    gate.resume.resolve();
    await keeping;
    expect(writes(g)).toEqual([]);
  });

  for (const at of ["ready", "autoMergeOn"] as const) {
    test(`the person's Auto merge off while the keep's ${at} is about to leave: auto-merge ends off`, async () => {
      const gate = newGate();
      const mutation =
        at === "ready"
          ? "markPullRequestReadyForReview"
          : "enablePullRequestAutoMerge";
      const g = garden({
        toolkits: [
          github,
          gatedTool(
            "keepBlocks",
            gate,
            (url, body) => url === GRAPHQL && body.includes(mutation),
            "beforeSending",
          ),
        ],
        roles: [role("fixer")],
      });
      onGitHub(g.world, "t0ken");
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      const fixer = g.wear("fixer");
      shows(g, AUTO);
      mutates(g, 2);
      comments(g, 2);
      await waits(fixer, { ...ONE, on: "approvals: 2" });
      expect(writes(g)).toEqual(["autoMergeOff", "draft"]);
      shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
      if (at === "autoMergeOn") mutates(g, 1);
      comments(g, 2);
      const keeping = fixer.call("pr.keepBlocks", {
        ...ONE,
        from: { kind: "github" },
      });
      await reached(gate, keeping);
      shows(
        g,
        at === "ready" ? DRAFT : {},
        approvedAt(head(1, 1), "ana", "kim"),
      );
      expect(
        doneOf(
          await g.press(g.home).call("pr.autoMerge", { ...ONE, on: false }),
        ),
      ).toEqual({ autoMerge: false, sent: false, dequeued: false });
      mutates(g, 2);
      shows(g, approvedAt(head(1, 1), "ana", "kim"));
      gate.resume.resolve();
      await keeping;
      expect(writes(g).slice(2)).toEqual(
        at === "ready" ? ["ready"] : ["ready", "autoMergeOn", "autoMergeOff"],
      );
    });
  }
});

describe("Tend undoes its auto-merge on only for the person's own Auto merge off", () => {
  const atEnable = (url: string, body: string): boolean =>
    url === GRAPHQL && body.includes("enablePullRequestAutoMerge");
  const nthEnable = (n: number): ((url: string, body: string) => boolean) => {
    const seen = { n: 0 };
    return (url, body) => atEnable(url, body) && ++seen.n === n;
  };

  for (const pause of ["afterAnswer", "beforeSending"] as const) {
    test(`the person's Auto merge on, pressed while the keep's retried auto-merge on is in flight (${pause}), stays on`, async () => {
      const gate = newGate();
      const g = garden({
        toolkits: [github, gatedTool("keepBlocks", gate, nthEnable(2), pause)],
        roles: [role("fixer")],
      });
      onGitHub(g.world, "t0ken");
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      const fixer = g.wear("fixer");
      const person = g.press(g.home);
      shows(g, AUTO);
      mutates(g, 2);
      comments(g, 2);
      await waits(fixer, { ...ONE, on: "approvals: 2" });
      expect(writes(g)).toEqual(["autoMergeOff", "draft"]);
      shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
      mutates(g, 1);
      answer(g.world.http, status(502, [], ""));
      comments(g, 2);
      expect(
        (
          await fixer.call("pr.keepBlocks", {
            ...ONE,
            from: { kind: "github" },
          })
        ).kind,
      ).toBe("refused");
      expect(writes(g)).toEqual([
        "autoMergeOff",
        "draft",
        "ready",
        "autoMergeOn",
      ]);
      shows(g, approvedAt(head(1, 1), "ana", "kim"));
      if (pause === "afterAnswer") mutates(g, 1);
      const keeping = fixer.call("pr.keepBlocks", {
        ...ONE,
        from: { kind: "github" },
      });
      await reached(gate, keeping);
      shows(
        g,
        pause === "afterAnswer" ? AUTO : {},
        approvedAt(head(1, 1), "ana", "kim"),
      );
      if (pause === "beforeSending") mutates(g, 1);
      expect(
        (await person.call("pr.autoMerge", { ...ONE, on: true })).kind,
      ).toBe("done");
      mutates(g, pause === "afterAnswer" ? 1 : 2);
      comments(g, 2);
      shows(g, AUTO, approvedAt(head(1, 1), "ana", "kim"));
      gate.resume.resolve();
      await keeping;
      expect(writes(g).at(-1)).toBe("autoMergeOn");
    });
  }

  test("a hold added while the keep's auto-merge on is about to leave: once that hold is removed, auto-merge comes back", async () => {
    const gate = newGate();
    const g = garden({
      toolkits: [
        github,
        gatedTool("keepBlocks", gate, atEnable, "beforeSending"),
      ],
      roles: [role("fixer")],
    });
    onGitHub(g.world, "t0ken");
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    const person = g.press(g.home);
    const free = approvedAt(head(1, 1), "ana", "kim");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await waits(fixer, { ...ONE, on: "approvals: 2" });
    expect(writes(g)).toEqual(["autoMergeOff", "draft"]);
    shows(g, DRAFT, free);
    mutates(g, 1);
    comments(g, 2);
    const keeping = fixer.call("pr.keepBlocks", {
      ...ONE,
      from: { kind: "github" },
    });
    await reached(gate, keeping);
    shows(g, free);
    Array.from({ length: 4 }).forEach(() => shows(g, AUTO, free));
    comments(g, 8);
    expect((await waits(person, { ...ONE, on: "approvals: 9" })).kind).toBe(
      "done",
    );
    gate.resume.resolve();
    await keeping;
    Array.from({ length: 6 }).forEach(() => shows(g, DRAFT, free));
    comments(g, 4);
    expect(
      (await person.call("pr.unblock", { ...ONE, by: "approvals: 9" })).kind,
    ).toBe("done");
    expect(writes(g)).toEqual([
      "autoMergeOff",
      "draft",
      "ready",
      "autoMergeOn",
      "autoMergeOff",
      "draft",
      "ready",
      "autoMergeOn",
    ]);
  });

  test("the person's Auto merge off while the keep's auto-merge on leaves, and the undo answers 502: the keep says so and does not answer settled", async () => {
    const gate = newGate();
    const g = garden({
      toolkits: [
        github,
        gatedTool("keepBlocks", gate, atEnable, "beforeSending"),
      ],
      roles: [role("fixer")],
    });
    onGitHub(g.world, "t0ken");
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const fixer = g.wear("fixer");
    shows(g, AUTO);
    mutates(g, 2);
    comments(g, 2);
    await waits(fixer, { ...ONE, on: "approvals: 2" });
    shows(g, DRAFT, approvedAt(head(1, 1), "ana", "kim"));
    mutates(g, 1);
    comments(g, 2);
    const keeping = fixer.call("pr.keepBlocks", {
      ...ONE,
      from: { kind: "github" },
    });
    await reached(gate, keeping);
    shows(g, approvedAt(head(1, 1), "ana", "kim"));
    expect(
      doneOf(await g.press(g.home).call("pr.autoMerge", { ...ONE, on: false })),
    ).toEqual({ autoMerge: false, sent: false, dequeued: false });
    mutates(g, 1);
    answer(g.world.http, status(502, [], ""));
    shows(g, AUTO, approvedAt(head(1, 1), "ana", "kim"));
    gate.resume.resolve();
    const kept = await keeping;
    expect(
      kept.kind === "done"
        ? (kept.done as unknown as { readonly kept: Json }).kept
        : kept.kind,
    ).not.toBe("settled");
    expect(JSON.stringify(kept)).toContain("turn it off again");
  });
});

describe("the person's press takes over before GitHub answers", () => {
  const refusal = ok({
    errors: [{ type: "UNPROCESSABLE", message: "not now" }],
  });
  const queued = {
    isMergeQueueEnabled: true,
    mergeQueueEntry: { position: 1 },
  };
  const merge = { ...ONE, head: head(1, 1) };
  const manual = async (g: Garden) => {
    shows(g);
    return doneOf(await g.wear("fixer").call("pr.gates", ONE)).manual;
  };

  test.each([
    ["ready", DRAFT, ONE],
    ["draft", {}, ONE],
    ["draft", queued, ONE],
    ["autoMerge", {}, { ...ONE, on: true }],
    ["autoMerge", AUTO, { ...ONE, on: false }],
    ["autoMerge", queued, { ...ONE, on: false }],
    ["merge", { isMergeQueueEnabled: true }, { ...merge, how: "queue" }],
    ["merge", {}, { ...merge, how: "squash" }],
  ] as const)(
    "%s on %s stays manual across a lost answer and restart",
    async (tool, facts, input) => {
      const g = planted("t0ken");
      await plantAccepted(g, merge.head, "robin/pr-1");
      expect(await manual(g)).toBe(false);
      shows(g, facts);
      if ("how" in input && input.how === "squash")
        g.world.http.respond("PUT", MERGE, lostAnswer);
      else answer(g.world.http, lostAnswer);
      const pressed = await g.press(g.home).call(`pr.${tool}`, input);
      expect(pressed.kind === "refused" && pressed.refusal.why).toContain(
        "may have landed",
      );
      g.restart();
      expect(await manual(g)).toBe(true);
      shows(g);
      doneOf(await g.press(g.home).call("pr.handBack", ONE));
      expect(await manual(g)).toBe(false);
    },
  );

  test("a successful dequeue keeps control even if GitHub refuses Draft", async () => {
    const g = planted("t0ken");
    await plantAccepted(g, merge.head, "robin/pr-1");
    shows(g, queued);
    mutates(g, 1);
    answer(g.world.http, refusal);
    expect((await g.press(g.home).call("pr.draft", ONE)).kind).toBe("refused");
    expect(await manual(g)).toBe(true);
  });

  for (const later of [
    "handBack",
    "autoMerge",
    "second refusal",
    "nothing",
  ] as const) {
    test(`a late refusal releases only its own Ready press (followed by ${later})`, async () => {
      const gate = newGate();
      const g = garden({
        toolkits: [
          github,
          gatedTool(
            "ready",
            gate,
            (_, body) => body.includes("markPullRequestReadyForReview"),
            "afterAnswer",
          ),
        ],
        roles: [role("fixer")],
      });
      onGitHub(g.world, "t0ken");
      await plantAccepted(g, merge.head, "robin/pr-1");
      const hand = g.press(g.home);
      if (later === "handBack") {
        shows(g);
        doneOf(await hand.call("pr.autoMerge", { ...ONE, on: false }));
      }
      shows(g, DRAFT);
      answer(g.world.http, refusal);
      const press = hand.call("pr.ready", ONE);
      await reached(gate, press);
      const during = await manual(g);
      if (later === "handBack") {
        shows(g);
        doneOf(await hand.call("pr.handBack", ONE));
      } else if (later === "second refusal") {
        shows(g);
        answer(g.world.http, refusal);
        expect(
          (await hand.call("pr.autoMerge", { ...ONE, on: true })).kind,
        ).toBe("refused");
        expect(await manual(g)).toBe(true);
      } else if (later === "autoMerge") {
        shows(g);
        mutates(g, 1);
        doneOf(await hand.call("pr.autoMerge", { ...ONE, on: true }));
      }
      gate.resume.resolve();
      expect((await press).kind).toBe("refused");
      expect(during).toBe(true);
      expect(await manual(g)).toBe(later === "autoMerge");
    });
  }
});

describe("draft attribution at dispatch", () => {
  const converted = { ...DRAFT, drafts: draftsOf(["ConvertToDraft"]) };
  const readyAgain = { drafts: draftsOf(["ConvertToDraft", "ReadyForReview"]) };
  const gates = async (g: Garden, facts: Pull = converted) => {
    shows(g, facts);
    return doneOf(await g.press(g.home).call("pr.gates", ONE));
  };
  const drafting = async (
    tool: "keepBlocks" | "draft",
    result: "sent" | "lost" | "refused",
  ) => {
    const gate = newGate();
    const g = garden({
      toolkits: [
        github,
        gatedTool(
          tool,
          gate,
          (_, body) => body.includes("convertPullRequestToDraft"),
          "afterAnswer",
        ),
      ],
      roles: [role("fixer")],
    });
    onGitHub(g.world, "t0ken");
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    g.choose("pr.nothingWithoutYou", "always");
    const fixer = g.wear("fixer");
    if (result === "refused") {
      shows(g, converted);
      doneOf(await g.press(g.home).call("pr.handBack", ONE));
      shows(g, readyAgain);
    } else shows(g);
    if (result === "sent") mutates(g, 1);
    else
      answer(
        g.world.http,
        result === "lost"
          ? lostAnswer
          : ok({ errors: [{ type: "UNPROCESSABLE", message: "not now" }] }),
      );
    const pending =
      tool === "keepBlocks"
        ? fixer.call("pr.keepBlocks", { ...ONE, from: { kind: "github" } })
        : fixer.call("pr.draft", ONE);
    await reached(gate, pending);
    return {
      g,
      finish: async () => {
        gate.resume.resolve();
        return pending;
      },
    };
  };

  for (const tool of ["keepBlocks", "draft"] as const) {
    const attribution = {
      manual: false,
      draftBy: tool === "keepBlocks" ? "tend" : "tendy",
    };
    test(`${tool}: a read before GitHub answers does not give the draft to the person`, async () => {
      const { g, finish } = await drafting(tool, "sent");
      const during = await gates(g);
      doneOf(await finish());
      g.restart();
      expect(await gates(g)).toMatchObject(attribution);
      expect(during).toMatchObject(attribution);
    });
    test(`${tool}: a draft whose answer was lost stays attributed after restart`, async () => {
      const { g, finish } = await drafting(tool, "lost");
      expect((await finish()).kind).toBe("refused");
      g.restart();
      expect(await gates(g)).toMatchObject(attribution);
    });
    test(`${tool}: a refusal does not claim a subsequent draft made on GitHub`, async () => {
      const { g, finish } = await drafting(tool, "refused");
      const during = await gates(g, readyAgain);
      await finish();
      expect(during.manual).toBe(false);
      expect((await gates(g, readyAgain)).manual).toBe(false);
      const later = {
        ...DRAFT,
        drafts: draftsOf([
          "ConvertToDraft",
          "ReadyForReview",
          "ConvertToDraft",
        ]),
      };
      expect(await gates(g, later)).toMatchObject({
        manual: true,
        draftBy: "hand",
      });
    });
  }

  for (const handBack of [false, true]) {
    test(`the person's Draft wins over a late Tendy answer (handed back: ${handBack})`, async () => {
      const { g, finish } = await drafting("draft", "sent");
      const person = g.press(g.home);
      shows(g, converted);
      doneOf(await person.call("pr.draft", ONE));
      if (handBack) {
        shows(g, converted);
        doneOf(await person.call("pr.handBack", ONE));
      }
      doneOf(await finish());
      expect(await gates(g)).toMatchObject(
        handBack
          ? { manual: false, draftBy: "tend" }
          : { manual: true, draftBy: "hand" },
      );
    });
  }

  test("only the person can stop a queued change whose record cannot be read, leaving that record intact", async () => {
    const g = planted("t0ken");
    const person = g.press(g.home);
    const key = keyOf(ONE);
    const later = { version: "later" };
    doneOf(
      await person.call("pr.plant", { key, value: JSON.stringify(later) }),
    );
    const queued = {
      isMergeQueueEnabled: true,
      mergeQueueEntry: { position: 1 },
    };
    shows(g, queued);
    expect((await g.wear("fixer").call("pr.draft", ONE)).kind).toBe("refused");
    expect(writes(g)).toEqual([]);
    shows(g, queued);
    mutates(g, 2);
    expect(doneOf(await person.call("pr.draft", ONE))).toEqual({
      draft: 1,
      sent: true,
      dequeued: true,
    });
    expect(doneOf(await person.call("pr.peek", { key })).value).toEqual(later);
  });
});
