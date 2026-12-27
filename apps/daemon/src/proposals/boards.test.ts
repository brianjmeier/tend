import { expect, test } from "bun:test";

import {
  CORE_SOURCES,
  TendyId,
  type Region,
} from "../../../../packages/protocol/src/index";
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { boards, shownBoard, type Boards } from "../boards/index";
import { drawnIn, forgotten } from "../draws/index";
import { openWriter, type Writer } from "../state/index";
import { regionsProposed, WENT_WITH_EARLIER } from "./boards";

const HOME = TendyId.spelled("t-home");
const FERN = TendyId.spelled("t-fern");
const REED = TendyId.spelled("t-reed");
const HOME_BOARD = { kind: "tendy", tendy: HOME } as const;
const STARTER = startingBoard("home");

const running: Region = {
  id: "running",
  title: "Always running",
  component: "always-running",
  source: { name: "garden.running", params: {} },
};
const queue: Region = {
  id: "queue",
  title: "Queue",
  component: "tendies",
  source: { name: "garden.tendies", params: {} },
};
const notes: Region = {
  id: "notes",
  title: "Notes",
  component: "tendies",
  source: { name: "garden.tendies", params: {} },
};

const opened = async (): Promise<{
  readonly layouts: Boards;
  readonly writer: Writer;
}> => {
  const fake = fakeWorld(FAKE_START);
  const answer = await openWriter(
    fake.world,
    "/tend/state",
    "the region proposals test",
  );
  if (answer.kind !== "opened") throw new Error(JSON.stringify(answer));
  const layouts = boards({
    writer: answer.writer,
    world: fake.world,
    root: () => HOME,
    place: (tendy) =>
      tendy === HOME
        ? { kind: "here", name: "Home", starter: STARTER }
        : { kind: "unknown" },
    catalogue: () => ({ sources: CORE_SOURCES, components: {} }),
    touched: () => {},
    forget: forgotten,
    drawnIn,
    proposed: () => {},
  });
  return { layouts, writer: answer.writer };
};

const proposed = async (
  layouts: Boards,
  edit: unknown,
  by: TendyId,
): Promise<void> => {
  const answer = await layouts.propose(HOME_BOARD, edit as never, {
    kind: "tendy",
    tendy: by,
  });
  if (answer.kind !== "proposed") throw new Error(answer.reasons.join(" "));
};

const home = [{ id: HOME, name: "Home" }];
const sourceOf = (layouts: Boards, writer: Writer) =>
  regionsProposed(layouts, () => home, writer.doc);

test("restoring every Tendy's card reads each board once while the roster and boards stay the same", async () => {
  const { layouts, writer } = await opened();
  let live = [...home, { id: REED, name: "Reed" }, { id: FERN, name: "Fern" }];
  const read: TendyId[] = [];
  const source = regionsProposed(
    {
      ...layouts,
      kept: (id) => {
        read.push(id);
        return layouts.kept(id);
      },
    },
    () => live,
    writer.doc,
  );
  const questions = async (id: TendyId) =>
    (await source(id)).map((one) => one.question);
  for (const garden of live) expect(await questions(garden.id)).toEqual([]);
  expect(read.splice(0)).toEqual([HOME, REED, FERN]);

  await proposed(layouts, { kind: "add", region: running }, FERN);
  await proposed(layouts, { kind: "add", region: queue }, REED);
  expect(await questions(HOME)).toEqual([]);
  expect(await questions(REED)).toEqual(["Add “Queue” to Home's board?"]);
  expect(await questions(FERN)).toEqual([
    "Add “Always running” to Home's board?",
  ]);
  expect(read.splice(0)).toEqual([HOME, REED, FERN]);

  live = live.slice(1);
  expect(await questions(FERN)).toEqual([]);
  live = [{ id: HOME, name: "Garden" }, ...live];
  expect(await questions(FERN)).toEqual([
    "Add “Always running” to Garden's board?",
  ]);
  await layouts.discard(HOME_BOARD);
  expect(await questions(FERN)).toEqual([]);
  expect(await questions(REED)).toEqual([]);
});

test("replacing a proposal with the same words leaves only the new choice able to keep it", async () => {
  const { layouts, writer } = await opened();
  const source = sourceOf(layouts, writer);
  const edit = { kind: "add", region: running };
  await proposed(layouts, edit, FERN);
  const [before] = await source(FERN);
  await layouts.discard(HOME_BOARD);
  await proposed(layouts, edit, FERN);
  const [after] = await source(FERN);

  expect(after!.question).toBe(before!.question);
  expect((await before!.decide(true, [], "")).kind).toBe("refused");
  expect((await after!.decide(true, [], "")).kind).toBe("decided");
  expect(await source(FERN)).toEqual([]);
  expect(layouts.kept(HOME)?.template.regions).toContainEqual(running);
});

test("each region a Tendy proposed is one question in its own verb, naming the region and the board, and another Tendy's proposals are not its", async () => {
  const { layouts, writer } = await opened();
  await proposed(layouts, { kind: "add", region: running }, FERN);
  await proposed(layouts, { kind: "add", region: queue }, REED);
  await proposed(layouts, { kind: "remove", region: "running" }, FERN);
  await proposed(layouts, { kind: "add", region: notes }, FERN);
  const choices = await sourceOf(layouts, writer)(FERN);
  expect(
    choices.map((one) => [one.question, one.yes?.label, one.no.label]),
  ).toEqual([
    ["Add “Always running” to Home's board?", "Add", "Drop"],
    ["Remove “Always running” from Home's board?", "Remove", "Keep"],
    ["Add “Notes” to Home's board?", "Add", "Drop"],
  ]);
});

test("a Keep after a Drop of the proposal it builds on is refused in words that say it applied only after it, and a Drop of it is done, since it went already", async () => {
  const { layouts, writer } = await opened();
  await proposed(layouts, { kind: "add", region: running }, FERN);
  await proposed(layouts, { kind: "remove", region: "running" }, FERN);
  const [add, remove] = await sourceOf(layouts, writer)(FERN);
  const dropped = await add!.decide(false, [], "");
  const kept = await remove!.decide(true, [], "");
  const droppedToo = await remove!.decide(false, [], "");
  expect([
    dropped.kind,
    kept,
    droppedToo.kind,
    shownBoard(writer.doc(), HOME, STARTER).proposals,
  ]).toEqual([
    "decided",
    {
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: WENT_WITH_EARLIER("Always running"),
      },
    },
    "decided",
    [],
  ]);
});

test("a Keep of a proposal while one before it still waits is refused in the board's words that it applies only after those", async () => {
  const { layouts, writer } = await opened();
  await proposed(layouts, { kind: "add", region: running }, REED);
  await proposed(layouts, { kind: "remove", region: "running" }, FERN);
  const [remove] = await sourceOf(layouts, writer)(FERN);
  const kept = await remove!.decide(true, [], "");
  expect(kept.kind === "refused" ? kept.refusal.why : kept.kind).toContain(
    "applies only after the proposals waiting before it",
  );
});
