import { describe, expect, test } from "bun:test";

import {
  lockedBoard,
  type GardenBoard,
  type Json,
  type Region,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { openWriter } from "../state/index";
import { boardKey } from "./index";
import { turnLeaseLists, withResources } from "./lease-lists";

const listOf = (
  id: string,
  title: string,
  source: string,
  component = "bound-list",
): Region => ({ id, title, component, source: { name: source, params: {} } });

const boardOf = (...regions: readonly Region[]): GardenBoard =>
  lockedBoard({ id: "board.home", regions });

const RESOURCES = {
  component: "resources",
  source: { name: "garden.resources", params: {} },
};

const SAFETY = listOf("safety", "Safety", "safety-rules.refused");

describe("a kept board's lists of leases become Resources", () => {
  test("in the place and under the id the list had, with a title the person chose kept", () => {
    expect([
      withResources(
        boardOf(SAFETY, listOf("databases", "Databases", "databases.leases")),
      )?.template.regions,
      withResources(
        boardOf(
          listOf("pg", "Our Postgres", "databases.leases", "bound-columns"),
        ),
      )?.template.regions,
    ]).toEqual([
      [SAFETY, { id: "databases", title: "Resources", ...RESOURCES }],
      [{ id: "pg", title: "Our Postgres", ...RESOURCES }],
    ]);
  });

  test("once however many there were, and what was said about a list that went goes with it", () => {
    const board: GardenBoard = {
      ...boardOf(
        listOf("databases", "Databases", "databases.leases"),
        listOf("browsers", "Browsers", "browsers.leases"),
      ),
      proposals: ["databases", "browsers"].map((region) => ({
        id: `drop-${region}`,
        edit: { kind: "remove", region },
        by: { kind: "person" },
        at: "2026-12-22T10:00:00.000Z",
      })),
    };
    const next = withResources(board);
    expect([
      next?.template.regions.map((one) => one.id),
      next?.proposals.map((one) => one.id),
    ]).toEqual([["databases"], ["drop-databases"]]);
  });

  test("a board that lists no leases is left as it is", () => {
    expect(withResources(boardOf(SAFETY))).toBeNull();
  });

  test("on the first start only, so a list added again later stays", async () => {
    const { world } = fakeWorld(FAKE_START);
    const opened = await openWriter(world, "/state", "boards test");
    if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
    const { writer } = opened;
    const key = boardKey(TendyId.spelled("t-home"));
    const listed = boardOf(
      listOf("databases", "Databases", "databases.leases"),
    );
    const write = () =>
      writer.commit(() => new Map([[key, listed as unknown as Json]]));
    const component = () =>
      (writer.doc().part(key) as unknown as GardenBoard).template.regions.map(
        (one) => one.component,
      );
    await write();
    await turnLeaseLists(writer);
    const first = component();
    await write();
    await turnLeaseLists(writer);
    expect([first, component()]).toEqual([["resources"], ["bound-list"]]);
  });
});
