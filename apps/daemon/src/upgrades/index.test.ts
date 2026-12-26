import { describe, expect, test } from "bun:test";

import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import {
  openWriter,
  parsePartKey,
  type PartKey,
  type Writer,
} from "../state/index";
import { upgradedAtStart, type Upgrade } from "./index";

const STATE = "/home/someone/tend/state";

const key = (text: string): PartKey => {
  const parsed = parsePartKey(text);
  if (typeof parsed !== "string") throw new Error(`${text} is not a part key`);
  return parsed;
};

const writerOf = async (): Promise<Writer> => {
  const opened = await openWriter(fakeWorld(FAKE_START).world, STATE, "a test");
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  return opened.writer;
};

const marking = (name: string, runs: Upgrade["runs"]): Upgrade => ({
  runs,
  failing: "waits for the next start",
  unfinished: `${name} could not finish`,
  step: async (writer) => {
    await writer.commit(() => new Map([[key(`upgrades/${name}`), true]]));
  },
});

const throwing = (failing: Upgrade["failing"]): Upgrade => ({
  runs: "as the state opens",
  failing,
  unfinished: "the broken step could not finish",
  step: () => Promise.reject(new Error("the disk is full")),
});

describe("the upgrades a start takes", () => {
  test("a start takes only the steps for the point it has reached, in their order", async () => {
    const writer = await writerOf();
    const upgrades = [
      marking("first", "as the state opens"),
      marking("home", "once the roster opens, where Home is"),
      marking("second", "as the state opens"),
    ];
    expect(
      await upgradedAtStart(writer, upgrades, "as the state opens", () => {}),
    ).toEqual({ kind: "upgraded" });
    expect(writer.doc().keys()).toEqual([
      key("upgrades/first"),
      key("upgrades/second"),
    ]);
    await writer.close();
  });

  test("a step that can wait is reported, and the start goes on to the next one", async () => {
    const writer = await writerOf();
    const reported: string[] = [];
    const answer = await upgradedAtStart(
      writer,
      [
        throwing("waits for the next start"),
        marking("after", "as the state opens"),
      ],
      "as the state opens",
      (what, error) =>
        reported.push(
          `${what}: ${error instanceof Error ? error.message : String(error)}`,
        ),
    );
    expect([answer, reported, writer.doc().keys()]).toEqual([
      { kind: "upgraded" },
      [
        "the broken step could not finish; Tend will retry on restart: the disk is full",
      ],
      [key("upgrades/after")],
    ]);
    await writer.close();
  });

  test("a step that refuses the start stops it in its words", async () => {
    const writer = await writerOf();
    expect(
      await upgradedAtStart(
        writer,
        [throwing("refuses the start"), marking("after", "as the state opens")],
        "as the state opens",
        () => {},
      ),
    ).toEqual({
      kind: "refused",
      why: "the broken step could not finish: the disk is full",
    });
    expect(writer.doc().keys()).toEqual([]);
    await writer.close();
  });
});
