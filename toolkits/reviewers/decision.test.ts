import { expect, test } from "bun:test";
import {
  defineRole,
  defineToolkit,
  done,
  questionsOf,
  refused,
  type Json,
} from "tend";
import { gardenDescribedBy } from "tend/testing";
import { KIT_DESCRIBER } from "../../packages/kit/src/index";
import { decisionFor, syncDecision } from "./decision";

const pr = {
  number: 72,
  link: "https://github.com/fern/garden/pull/72",
  title: "Keep files private",
};
const held = {
  id: "one",
  head: "a".repeat(40),
  reasons: ["critical code"] as const,
  risks: [{ risk: "A file might be shared.", prevention: null }],
  words: "The access tests pass.",
};

const setup = () => {
  const raising: { first: (() => Promise<unknown>) | null } = { first: null };
  const posted: Json[] = [];
  const toolkit = defineToolkit({
    id: "reviewers",
    name: "Reviewers",
    needs: "Test",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      check: {
        says: "Check this decision.",
        input: { round: "number", waiting: "boolean" },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) =>
          syncDecision(
            {
              ...tend,
              trouble: async (card) => {
                const first = raising.first;
                raising.first = null;
                await first?.();
                return tend.trouble(card);
              },
            },
            "decision",
            input.waiting
              ? decisionFor(
                  pr,
                  held,
                  input.round,
                  tend.world.clock.now(),
                  null,
                  null,
                  [],
                )
              : null,
          ),
      },
      requestChanges: {
        says: "Post the change request.",
        input: {
          pullRequest: "string",
          head: "string",
          hold: "string",
          request: "string",
        },
        onlyReads: false,
        calledBy: "anyone",
        call: async (_tend, input) => done("asked", input.request),
      },
      approve: {
        says: "Post the approval.",
        input: { pullRequest: "string", head: "string", hold: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          if (tend.caller.kind !== "person" || tend.madeBy.kind !== "offered")
            return refused("denied", "Choose the approval.");
          posted.push({ ...input });
          return done("posted", true);
        },
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });
  const role = defineRole({
    id: "reviewer",
    tools: ["reviewers.check"],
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
  const g = gardenDescribedBy(
    { toolkits: [toolkit], roles: [role] },
    KIT_DESCRIBER,
  );
  const reviewer = g.wear("reviewer");
  const check = (round: number, waiting: boolean) =>
    reviewer.call("reviewers.check", { round, waiting });
  return { g, reviewer, check, posted, raising };
};

test("one actionable Needs you question per held review, with no post until the person approves", async () => {
  const { g, reviewer, check, posted } = setup();
  await check(1, true);
  await check(1, true);
  const asks = g.record().asks;
  expect(asks).toHaveLength(1);
  const first = asks[0]!;
  expect(first).toMatchObject({
    wants: { kind: "answer", wait: { kind: "blocks" } },
    askedBy: "tendy",
  });
  expect(questionsOf(first)[0]!.question).toBe(
    "What should Tend do with the review of “Keep files private” (#72)?",
  );
  expect(first.context).toContain("Critical code");
  expect(first.context).toContain(held.risks[0]!.risk);
  expect(first.context).toContain(held.words);
  expect(posted).toEqual([]);
  expect((await g.answer(first.id, "Approve on GitHub")).kind).toBe("done");
  expect(posted).toEqual([
    { pullRequest: pr.link, head: held.head, hold: held.id },
  ]);
  expect(reviewer.openAsks()).toEqual({ kind: "asks", asks: [] });
});

test("keeping the hold is quiet until another round and a stale question loses its action", async () => {
  const { g, check, posted } = setup();
  await check(1, true);
  expect((await g.answer(g.record().asks[0]!.id, "Keep on hold")).kind).toBe(
    "done",
  );
  await check(1, true);
  expect(g.record().asks).toHaveLength(1);
  await check(2, true);
  const next = g.record().asks[1]!;
  await check(2, false);
  expect((await g.answer(next.id, "Approve on GitHub")).kind).toBe("refused");
  expect(posted).toEqual([]);
});

test("a stop before the question is raised asks it at the next check", async () => {
  const { g, check, raising } = setup();
  raising.first = () => Promise.reject(new Error("Tend stopped"));
  await check(1, true).catch(() => null);
  expect(g.record().asks).toHaveLength(0);
  await check(1, true);
  expect(g.record().asks).toHaveLength(1);
});

test("a check that comes while the question is being raised raises no second", async () => {
  const { g, check, raising } = setup();
  raising.first = () => check(1, true);
  await check(1, true);
  expect(g.record().asks).toHaveLength(1);
});
