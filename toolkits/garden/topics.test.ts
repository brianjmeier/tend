import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { RegionId } from "../../packages/protocol/src/index";
import { garden } from "tend/testing";

import messages from "../messages/index";
import gardenToolkit from "./index";
import { TOPICS, TOPICS_REGION } from "./topics";
import { WORDS } from "./words";

const lead = defineRole({
  id: "lead",
  tools: ["messages.mail"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "shelf.topics",
  helpers: [],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const shelf = defineToolkit({
  id: "shelf",
  name: "Shelf",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: { topics: [TOPICS_REGION] },
  results: [],
  ended: async () => {},
});

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("worn by a Tendy");
  return tend.caller.who.tendy;
};

type Row = {
  readonly id: string;
  readonly reference: string | null;
  readonly title: string;
  readonly press: {
    readonly label: string;
    readonly tool: string;
    readonly input: Json;
  };
};

const planted = async () => {
  const g = garden({
    toolkits: [gardenToolkit, messages, shelf],
    roles: [lead],
  });
  const tendy = idOf(g.wear("lead"));
  await g.advance(60_000);
  await g.acted();
  const read = g.reading(tendy, "garden.topics", {});
  const rows =
    read !== null && read.kind === "read"
      ? (read.value as unknown as { readonly items: readonly Row[] }).items
      : [];
  return { g, tendy, rows };
};

describe("the board's list, garden.topics", () => {
  test("every question is about a word garden.about explains, and none is listed twice", () => {
    const known = new Set(WORDS.map((one) => one.word));
    expect(TOPICS.filter((topic) => !known.has(topic.word))).toEqual([]);
    expect(new Set(TOPICS.map((topic) => topic.asks)).size).toBe(TOPICS.length);
  });

  test("asks which toolkits come with Tend, then what each does, right after what a toolkit is", () => {
    const asks = TOPICS.map((topic) => topic.asks);
    expect(
      asks.slice(
        asks.indexOf("What's a toolkit?"),
        asks.indexOf("What's a toolkit?") + 3,
      ),
    ).toEqual([
      "What's a toolkit?",
      "What toolkits come with Tend?",
      "Can you explain what each does?",
    ]);
  });

  test("lists each topic as the person's question, with an Ask press that mails it to the Tendy whose board shows it", async () => {
    const { tendy, rows } = await planted();
    expect(rows.filter((row) => row.reference !== null)).toEqual([]);
    expect(rows.map((row) => [row.id, row.title, row.press])).toEqual(
      TOPICS.map((topic) => [
        topic.asks,
        topic.asks,
        {
          label: "Ask",
          tool: "messages.mail",
          input: { to: tendy, body: topic.asks },
          open: [],
          glyph: "play",
        },
      ]) as never,
    );
  });

  test("pressing Ask says the question to that Tendy as the person's own words", async () => {
    const { g, tendy, rows } = await planted();
    const at = rows.findIndex((one) => one.id === "What roles are there?");
    const row = rows[at]!;
    const pressed = await g.pressOn(tendy, {
      region: RegionId.spelled(TOPICS_REGION.id),
      at,
      label: row.press.label,
      tool: row.press.tool,
      input: row.press.input,
    });
    expect(pressed).toEqual({ kind: "done", done: { said: tendy } } as never);
  });
});
