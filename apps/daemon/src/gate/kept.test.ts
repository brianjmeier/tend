import { describe, expect, test } from "bun:test";

import {
  CheckId,
  RegionId,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { doneAll } from "../../../../packages/tend/src/answers";
import { defineRole } from "../../../../packages/tend/src/role";
import { defineToolkit } from "../../../../packages/tend/src/toolkit";
import board from "../../../../toolkits/board/index";
import databases from "../../../../toolkits/databases/index";
import safetyRules from "../../../../toolkits/safety-rules/index";
import safetyReviewer from "../../../../roles/safety-reviewer/index";
import { safetyDaemon } from "../runtime/test-support/bench";
import type { KeptRefusal } from "./index";

const REFUSALS_KEPT = 300;

const SHELF = defineToolkit({
  id: "shelf",
  name: "Shelf",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    put: {
      says: "Puts one item on the shelf.",
      input: { item: "string" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (_tend, input) => doneAll({ put: input.item }),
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

const BUILDER = defineRole({
  id: "builder",
  tools: ["shelf.put"],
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

const TIERS = { allow: [], deny: [], check: [], denyAbsolute: [] };

const RULES = {
  bash: TIERS,
  tend: {
    edit: TIERS,
    read: TIERS,
    mcp: TIERS,
    web: TIERS,
    other: TIERS,
    tend: { ...TIERS, deny: ["shelf.put *"] },
  },
};

const planted = async () => {
  const b = await safetyDaemon(
    [safetyRules, SHELF, board, databases],
    [BUILDER, safetyReviewer],
  );
  b.choose("safety-rules.rules", RULES);
  b.env.set("HOME", "/Users/person");
  const tend = await b.wear("builder");
  if (tend.caller.who.kind !== "tendy")
    throw new Error("the bench wore no Tendy");
  const tendy: TendyId = tend.caller.who.tendy;
  return { b, tendy };
};

type Bench = Awaited<ReturnType<typeof planted>>["b"];

const listedOnHome = async (b: Bench): Promise<readonly string[]> => {
  await b.acted();
  const read = b.reading(b.home, "safety-rules.refused", {});
  const value: Json = read === null || read.kind !== "read" ? null : read.value;
  return (
    (
      value as {
        readonly items: readonly { readonly address: string }[];
      } | null
    )?.items ?? []
  ).map((one) => one.address);
};

const listedTitled = async (
  b: Bench,
): Promise<readonly (readonly [string, string])[]> => {
  await b.acted();
  const read = b.reading(b.home, "safety-rules.refused", {});
  const value: Json = read === null || read.kind !== "read" ? null : read.value;
  return (
    (
      value as {
        readonly items: readonly {
          readonly title: string;
          readonly address: string;
        }[];
      } | null
    )?.items ?? []
  ).map((one) => [one.title, one.address] as const);
};

const keptBefore = (tendy: TendyId, count: number): readonly KeptRefusal[] =>
  Array.from({ length: count }, (_, at) => count - 1 - at).map((at) => ({
    check: CheckId.spelled(`kept-before-${at}`),
    tendy,
    by: { kind: "tendy" },
    call: `shelf.put {"item":"kept-${at}"}`,
    reason: "shelf.put is denied",
    at: "2026-01-01T00:00:00.000Z",
  }));

const put = async (b: Bench, tendy: TendyId, item: string): Promise<void> => {
  await (await b.tendOf(tendy)).call("shelf.put", { item });
};

describe("a call Safety refused is kept in the daemon's state", () => {
  test("a refusal made before a restart is listed after it on Home, and the Tendy itself is refused the read", async () => {
    const { b, tendy } = await planted();
    await put(b, tendy, "jam");
    await b.restart();
    expect([
      (await b.tendOf(tendy)).refused().kind,
      await listedOnHome(b),
    ]).toEqual(["refused", ['shelf.put {"item":"jam"}']]);
  });

  test(`at most ${REFUSALS_KEPT} refusals are kept across a restart, and the oldest goes first`, async () => {
    const { b, tendy } = await planted();
    await b.refusedAsBefore(keptBefore(tendy, REFUSALS_KEPT));
    await b.restart();
    await put(b, tendy, "jam");
    await put(b, tendy, "honey");
    await b.restart();
    const kept = await listedOnHome(b);
    expect([kept.length, kept.slice(0, 3), kept.at(-1)]).toEqual([
      REFUSALS_KEPT,
      [
        'shelf.put {"item":"honey"}',
        'shelf.put {"item":"jam"}',
        `shelf.put {"item":"kept-${REFUSALS_KEPT - 1}"}`,
      ],
      'shelf.put {"item":"kept-2"}',
    ]);
  });

  test("a refusal is listed on Home at once, not a minute later", async () => {
    const { b, tendy } = await planted();
    expect(await listedOnHome(b)).toEqual([]);
    await put(b, tendy, "jam");
    expect(await listedOnHome(b)).toEqual(['shelf.put {"item":"jam"}']);
  });
});

describe("a call a toolkit's own code makes is judged by Safety's rules as that toolkit's", () => {
  const STOCKER = defineToolkit({
    id: "stocker",
    name: "Stocker",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      look: {
        says: "Looks at the stock.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => doneAll({ looked: true }),
      },
    },
    listens: [],
    words: {},
    publishes: {
      stock: {
        shape: "list",
        every: 60_000,
        params: ["kind"],
        read: async (tend) => {
          const put = await tend.call("shelf.put", { item: "crate" });
          const looked = await tend.call("stocker.look", {});
          return {
            from: "stock",
            items: [],
            put: put.kind,
            looked: looked.kind,
          };
        },
      },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {
      desk: [
        {
          id: "stock",
          title: null,
          component: "bound-list",
          source: { name: "stocker.stock", params: { kind: "all" } },
        },
      ],
    },
    results: [],
    ended: async () => {},
  });
  const STOCKIST = defineRole({
    id: "stockist",
    tools: ["stocker.look"],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "stocker.desk",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

  test("one the rules deny is refused and listed on Home under the toolkit's name, and one they leave to judgment runs with no reviewer started", async () => {
    const b = await safetyDaemon(
      [safetyRules, SHELF, STOCKER, board, databases],
      [STOCKIST, safetyReviewer],
    );
    b.choose("safety-rules.rules", RULES);
    b.env.set("HOME", "/Users/person");
    const tend = await b.wear("stockist");
    if (tend.caller.who.kind !== "tendy")
      throw new Error("the bench wore no Tendy");
    await b.advance(60_000);
    await b.acted();
    const read = b.reading(tend.caller.who.tendy, "stocker.stock", {
      kind: "all",
    });
    const listed = b.reading(b.home, "safety-rules.refused", {});
    const items =
      (
        (listed !== null && listed.kind === "read" ? listed.value : null) as {
          readonly items: readonly {
            readonly title: string;
            readonly address: string;
          }[];
        } | null
      )?.items ?? [];
    expect([
      read !== null && read.kind === "read" ? read.value : read,
      items.map((one) => [one.title, one.address]),
      b.helpers(),
    ]).toEqual([
      { from: "stock", items: [], put: "refused", looked: "done" },
      [["stocker", 'shelf.put {"item":"crate"}']],
      [],
    ]);
  });
});

describe("a call a pressed tool makes is judged as the person's", () => {
  const KNOCKER = defineToolkit({
    id: "knocker",
    name: "Knocker",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      knock: {
        says: "Puts a knock on the shelf.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => tend.call("shelf.put", { item: "knock" }),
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
  const KNOCKING = defineRole({
    id: "knocking",
    tools: ["knocker.knock"],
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
  const CANVAS = RegionId.spelled("canvas");

  test("is kept in the journal as the person's press, and the rules, which judge a press only for a window credential, let it run", async () => {
    const b = await safetyDaemon(
      [safetyRules, SHELF, KNOCKER, board, databases],
      [KNOCKING, safetyReviewer],
    );
    b.choose("safety-rules.rules", RULES);
    b.env.set("HOME", "/Users/person");
    const tend = await b.wear("knocking");
    if (tend.caller.who.kind !== "tendy")
      throw new Error("the bench wore no Tendy");
    const own = tend.caller.who.tendy;
    await tend.draw(
      CANVAS,
      {
        kind: "press",
        label: "Knock",
        tool: "knocker.knock",
        input: {},
        open: [],
        glyph: null,
      },
      "own",
    );
    const pressed = await b.pressOn(own, {
      region: CANVAS,
      at: 0,
      label: "Knock",
      tool: "knocker.knock",
      input: {},
    });
    const nested = b
      .journal()
      .find(
        (one) =>
          one.call.gated.kind === "tool" && one.call.gated.call === "shelf.put",
      );
    expect([
      pressed.kind,
      nested?.call.caller.kind,
      nested?.call.madeBy.kind,
      nested?.decided.kind,
      await listedTitled(b),
    ]).toEqual(["done", "person", "pressed", "allowed", []]);
  });
});
