import { describe, expect, test } from "bun:test";

import { CallName } from "../../../../packages/tend/src/ids";
import type { TendyId } from "../../../../packages/tend/src/index";
import builder from "../../../../roles/builder/index";
import fixer from "../../../../roles/fixer/index";
import gardener from "../../../../roles/gardener/index";
import github from "../../../../toolkits/github/index";
import { PIPELINE, pipelineOf } from "../../../../toolkits/pr/pipeline";
import { HOLDING } from "../../../../toolkits/pr/fixtures";
import {
  byPersonWords,
  LEFT_TITLE,
  leftLine,
} from "../../../../toolkits/pr/left";
import pr from "../../../../toolkits/pr/index";
import { ORPHAN_LOOK_MS } from "../../../../toolkits/pr/orphans";
import { holdingDaemon } from "./test-support/bench";

const inAFolder = { kind: "folder" } as const;

const opening = {
  ...builder,
  worksIn: inAFolder,
  tools: [...builder.tools, CallName.spelled("pr.open")],
};

describe("on the daemon, the real Gardener at Home looks for a pull request nobody holds", () => {
  test("a Builder in Home opens one, the Gardener ends the finished Builder, GitHub says it owes something: one look starts one Fixer under Home that holds it, the next look sees nothing, and Home's conversation gets nothing", async () => {
    const b = await holdingDaemon(
      [github, pr],
      [gardener, opening, { ...fixer, worksIn: inAFolder }],
    );
    HOLDING.signIn(b.processes);
    const opener = await b.wear("builder");
    HOLDING.open.script(b.http);
    const opened = await opener.call(HOLDING.open.call, HOLDING.open.input);
    if (opener.caller.who.kind !== "tendy")
      throw new Error("the bench wore no Tendy");
    const ended = await (
      await b.tendOf(b.home)
    ).end(opener.caller.who.tendy, "it opened its pull request");
    HOLDING.github(b.http, "owes");
    const first = (await b.advance(ORPHAN_LOOK_MS))
      .filter(
        (one) =>
          one.listener === "orphans" &&
          one.for.kind === "tendy" &&
          one.for.tendy === b.home,
      )
      .map((one) => one.seen);
    await b.acted();
    const home = await b.tendOf(b.home);
    const fixers = home
      .roster()
      .entries.filter((entry) => entry.role === "fixer");
    const held =
      fixers.length === 1
        ? await (
            await b.tendOf(fixers[0]!.id as TendyId)
          ).call(HOLDING.held, {})
        : null;
    const second = (await b.advance(ORPHAN_LOOK_MS))
      .filter(
        (one) =>
          one.listener === "orphans" &&
          one.for.kind === "tendy" &&
          one.for.tendy === b.home,
      )
      .map((one) => one.seen);
    await b.acted();
    expect([
      opened.kind,
      ended.kind,
      first,
      fixers.map((entry) => entry.parent),
      held === null ? null : HOLDING.holds(held),
      second,
      await b.started("fixer"),
      await b.letters(b.home),
    ]).toEqual([
      "done",
      "done",
      ["acting"],
      [b.home],
      true,
      ["nothing"],
      1,
      [],
    ]);
  });

  test("a Builder in Home opens one, the person ends the Builder, GitHub says it owes something: no look starts a Fixer, and the pull request is listed as left alone with what it owes", async () => {
    const b = await holdingDaemon(
      [github, pr],
      [gardener, opening, { ...fixer, worksIn: inAFolder }],
    );
    HOLDING.signIn(b.processes);
    const opener = await b.wear("builder");
    HOLDING.open.script(b.http);
    await opener.call(HOLDING.open.call, HOLDING.open.input);
    if (opener.caller.who.kind !== "tendy")
      throw new Error("the bench wore no Tendy");
    const tendy = opener.caller.who.tendy;
    const name =
      opener.roster().entries.find((entry) => entry.id === tendy)?.name ?? "";
    await b.endByPerson(tendy);
    HOLDING.github(b.http, "owes");
    await b.advance(ORPHAN_LOOK_MS);
    await b.acted();
    HOLDING.github(b.http, "owes");
    await b.advance(ORPHAN_LOOK_MS);
    await b.acted();
    await b.advance(60_000);
    expect([
      await b.started("fixer"),
      b.published(`pr.${PIPELINE}`),
      await b.letters(b.home),
    ]).toEqual([
      0,
      pipelineOf(
        [
          leftLine(
            { owner: "o", repo: "r", number: 1 },
            byPersonWords(name),
            "it owes this: CI fails at the head",
            LEFT_TITLE,
          ),
        ],
        [],
      ),
      [],
    ]);
  });
});
