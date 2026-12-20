import { expect, test } from "bun:test";

import { KIT_DESCRIBER, refusedIn } from "../../../../packages/kit/src/index";
import { done, doneAll, refused } from "../../../../packages/tend/src/answers";
import { eraser } from "../../../../packages/tend/src/erase";
import { TendyId, type Answer } from "../../../../packages/protocol/src/index";
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { Place } from "../boards/index";
import { partKey } from "../runtime/stores";
import { openWriter, type Writer } from "../state/index";
import { descriptions, type Descriptions } from "./index";

const FERN = TendyId.spelled("t-fern");
const REED = TendyId.spelled("t-reed");
const SAGE = TendyId.spelled("t-sage");
const MOSS = TendyId.spelled("t-moss");

const FIVE_FIELDS = [
  'root = Stack("stack", [plan])',
  'plan = Graph("Plan", [["a", "Cut", "", "", ""], ["b", "Ship", "", "", ""]], [])',
].join("\n");

const READS = 'root = Stack("stack", [Text("Fine")])';

const placeOf = (tendy: TendyId): Place => {
  if (tendy === SAGE) return { kind: "ended", name: "Sage" };
  return {
    kind: "here",
    name: tendy === FERN ? "Fern" : tendy === REED ? "Reed" : "Moss",
    starter: startingBoard("garden"),
  };
};

type Told = {
  readonly tendy: TendyId;
  readonly words: string;
  readonly key: string | null;
};

const opened = async (): Promise<{
  readonly describing: Descriptions;
  readonly writer: Writer;
  readonly told: Told[];
}> => {
  const fake = fakeWorld(FAKE_START);
  const answer = await openWriter(
    fake.world,
    "/tend/state",
    "the unread descriptions test",
  );
  if (answer.kind !== "opened") throw new Error(JSON.stringify(answer));
  const told: Told[] = [];
  const describing = descriptions({
    describer: KIT_DESCRIBER,
    unread: refusedIn,
    written: () => new Map(),
    writer: answer.writer,
    place: placeOf,
    touched: () => {},
    tell: async (tendy, words, key): Promise<Answer> => {
      told.push({ tendy, words, key });
      return done("told", tendy);
    },
    template: () => FIVE_FIELDS,
    asks: {
      known: () => null,
      draw: async () => ({
        kind: "refused",
        answer: refused(
          "invalid",
          "no asks are drawn in the unread descriptions test",
        ),
      }),
    },
    kept: () => [],
    takes: () => null,
  });
  return { describing, writer: answer.writer, told };
};

const kept = (writer: Writer, tendy: TendyId, text: string) =>
  writer.commit(
    () =>
      new Map([
        [partKey(["descriptions", tendy]), { kind: "described", text, kit: 7 }],
      ]),
  );

test("a Tendy whose kept description no longer reads is told what to write again, with the rule said once and each node it breaks", async () => {
  const { describing, writer, told } = await opened();
  await kept(writer, FERN, FIVE_FIELDS);
  await describing.unreadTold([FERN]);
  const [one] = told;
  expect([told.length, one?.tendy]).toEqual([1, FERN]);
  expect(one?.words.split("a node is written").length).toBe(2);
  expect([
    one?.words.includes('["a","Cut","","",""]'),
    one?.words.includes('["b","Ship","","",""]'),
    one?.words.includes("board.describe"),
  ]).toEqual([true, true, true]);
});

test("told again for the same description, the Tendy is told the same words under the same key, so the mail is sent once", async () => {
  const { describing, writer, told } = await opened();
  await kept(writer, FERN, FIVE_FIELDS);
  await describing.unreadTold([FERN]);
  await describing.unreadTold([FERN]);
  const [first, again] = told;
  expect([
    first?.key !== null,
    first?.key === again?.key,
    first?.words === again?.words,
  ]).toEqual([true, true, true]);
});

test("each Tendy is told under its own key, and a description broken another way is told under another", async () => {
  const { describing, writer, told } = await opened();
  await kept(writer, FERN, FIVE_FIELDS);
  await kept(writer, REED, FIVE_FIELDS);
  await describing.unreadTold([FERN, REED]);
  await kept(writer, FERN, 'root = Stack("stack", [Gauge("x")])');
  await describing.unreadTold([FERN]);
  expect(new Set(told.map((one) => one.key)).size).toBe(3);
});

test("a description that reads, a template never written, and an ended Tendy are not told", async () => {
  const { describing, writer, told } = await opened();
  await kept(writer, REED, READS);
  await kept(writer, SAGE, FIVE_FIELDS);
  await describing.unreadTold([REED, SAGE, MOSS]);
  expect(told).toEqual([]);
});

test("two old Graph notes do not block adding a note or erasing one note at a time", async () => {
  const { describing, writer, told } = await opened();
  const graph = 'Graph("Plan", [["a", "Cut", "", "", ""]], [])';
  const old = [
    'root = Stack("stack", [first, second])',
    `first = Card([Title("First"), ${graph}])`,
    'second = Card([Title("Second"), second__root])',
    `second__root = ${graph}`,
  ].join("\n");
  await kept(writer, FERN, old);
  const text = () => describing.shown([FERN])[0]!.text;
  const added = await describing.write(FERN, {
    kind: "note",
    name: "third",
    title: "Third",
    statements: 'Markdown("A new note")',
  });
  expect(added.kind).toBe("done");
  expect(added.kind === "done" && added.done.remaining).toEqual(refusedIn(old));
  expect(text()).toContain("A new note");
  expect(text()).toContain(graph);
  const before = text();
  expect(
    (
      await describing.write(FERN, {
        kind: "note",
        name: "bad",
        title: "Bad",
        statements: graph,
      })
    ).kind,
  ).toBe("refused");
  expect(text()).toBe(before);
  const eraseCard = eraser({
    describe: describing.write,
    boards: {
      remove: async () => {
        throw new Error("a note is not a region");
      },
    },
    draws: {
      erase: async () => {
        throw new Error("a note is not a drawing");
      },
    },
    roster: () => ({ entries: [] }),
    note: async () => {},
  });
  const erase = (name: string) =>
    eraseCard(FERN, { kind: "note", name }, { kind: "person" });
  expect(await erase("third")).toEqual(
    doneAll({ erased: FERN, remaining: refusedIn(old) }),
  );
  expect(text()).not.toContain("A new note");
  expect((await erase("second")).kind).toBe("done");
  expect(text()).not.toContain("second__root");
  expect(text()).toContain("First");
  expect(await erase("first")).toEqual(done("erased", FERN));
  expect(refusedIn(text())).toEqual([]);
  expect(text()).not.toContain("Graph");
  await describing.unreadTold([FERN]);
  expect(told).toEqual([]);
});

test("a broken inline Graph may stay when the holder gains or loses a note, and erasing removes every reference", async () => {
  const { describing, writer } = await opened();
  const graph = 'Graph("Plan", [["a", "Cut", "", "", ""]], [])';
  const label = 'Text("Keep [first, first] in these words")';
  const old = [
    `root = Stack("stack", [first, first, ${label}, ${graph}])`,
    `first = Card([Title("First"), ${graph}])`,
  ].join("\n");
  await kept(writer, FERN, old);
  const added = await describing.write(FERN, {
    kind: "note",
    name: "second",
    title: "Second",
    statements: 'Markdown("A new note")',
  });
  expect(added.kind).toBe("done");
  const removed = await describing.write(FERN, {
    kind: "unnote",
    name: "first",
  });
  expect(removed.kind).toBe("done");
  const text = describing.shown([FERN])[0]!.text;
  expect(text).toContain(label);
  expect(text).toContain(graph);
  expect(text).not.toContain("first =");
  expect(text).toContain("A new note");
  expect(refusedIn(text)).toHaveLength(1);
});
