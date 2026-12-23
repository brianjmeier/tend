import { describe, expect, test } from "bun:test";

import {
  answersOf,
  questionsOf,
  bindsSource,
  type WorkState,
} from "../../protocol/src/index";
import { dataContract } from "./contract";
import {
  CATALOGUE,
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
  fromDevboxFixture,
  LEASES,
  linkDownFixture,
  snoozedFixture,
  waitingFixture,
} from "./fake";
import { homeOf } from "./index";
import { startingBoard } from "../../protocol/test-support/garden-boards";

dataContract("the fixture", fixture);

dataContract("the fixture with a wait of every kind", waitingFixture);

dataContract("the fixture with the link to devbox down", linkDownFixture);

dataContract(
  "the fixture as devbox shows it, with the link to Home down",
  fromDevboxFixture,
);

dataContract(
  "the fixture with a garden snoozed in the Backyard",
  snoozedFixture,
);

const STATES: readonly WorkState["kind"][] = [
  "working",
  "waitingOnYou",
  "waits",
  "idle",
  "stoppedByDaemon",
];

describe("the fixture", () => {
  const data = fixture();
  const below = (parent: string) =>
    data.tendies.filter((tendy) => tendy.parent === parent);

  test("says a Tendy by its name in a refusal, never by its id", () => {
    const ids = data.tendies.map((tendy) => tendy.id);
    expect(
      data.waiting.flatMap((call) =>
        call.refused === null
          ? []
          : ids.filter((id) => call.refused!.why.includes(id)),
      ),
    ).toEqual([]);
  });

  test("answers a fresh copy each time", () => {
    const first = fixture();
    expect(first).toEqual(fixture());
    expect(first).not.toBe(fixture());
  });

  test("holds two Tendies below Home's, and a Tendy below one of them that has its own below it", () => {
    const home = homeOf(data)!;
    expect(below(home.id).length).toBe(2);
    expect(
      below(home.id).some((tendy) =>
        below(tendy.id).some((child) => below(child.id).length > 0),
      ),
    ).toBe(true);
  });

  test("holds two Safety reviewers, one under a Tendy that stands directly under Home and one under a Tendy inside a garden, one of them working", () => {
    const home = homeOf(data)!;
    const reviewers = data.tendies.filter((tendy) => tendy.helping !== null);
    const parentOf = (id: string | null) =>
      data.tendies.find((tendy) => tendy.id === id)?.parent ?? null;
    const name =
      data.roles.find((role) => role.id === "safety-reviewer")?.name ?? null;
    expect([
      reviewers.map((one) => [String(one.role), String(one.helping)]),
      name,
    ]).toEqual([
      [
        ["safety-reviewer", "safety-rules"],
        ["safety-reviewer", "safety-rules"],
      ],
      "Safety reviewer",
    ]);
    expect(
      reviewers.map((one) => parentOf(one.parent) === home.id).sort(),
    ).toEqual([false, true]);
    expect(reviewers.some((one) => one.state.kind === "working")).toBe(true);
  });

  test("holds a Tendy in every state", () => {
    expect(
      [...new Set(data.tendies.map((tendy) => tendy.state.kind))].sort(),
    ).toEqual([...STATES].sort());
  });

  test("holds asks from two Tendies, one leaning, one past its answer-by time", () => {
    expect(new Set(data.asks.map((each) => each.from)).size).toBe(2);
    expect(
      data.asks.some((each) =>
        questionsOf(each).some((question) =>
          question.options.some((option) => option.lean),
        ),
      ),
    ).toBe(true);
    const answerBys = data.asks.flatMap(
      (each) => answersOf(each.wants)?.answerBy ?? [],
    );
    expect(
      answerBys.some((answerBy) => Date.parse(answerBy) < FIXTURE_NOW),
    ).toBe(true);
    expect(
      answerBys.some((answerBy) => Date.parse(answerBy) > FIXTURE_NOW),
    ).toBe(true);
  });

  test("holds a drawn region, a drawn page and a comment thread on it", () => {
    expect(data.drawn.length).toBeGreaterThan(0);
    expect(data.pages.length).toBeGreaterThan(0);
    expect(data.threads.length).toBeGreaterThan(0);
  });

  test("opens Home on the home starter board with a region for what a tool Home holds publishes, and its gardens on the garden starter board", () => {
    const home = homeOf(data)!;
    expect(
      home.board.template.regions.slice(
        0,
        startingBoard("home").template.regions.length,
      ),
    ).toEqual([...startingBoard("home").template.regions]);
    expect(
      home.board.template.regions
        .filter(bindsSource)
        .map((region) => region.source.name),
    ).toContain(LEASES);
    below(home.id).forEach((tendy) =>
      expect(tendy.board.template.id).toBe(startingBoard("garden").template.id),
    );
  });

  test("gives every region of its boards something to show", () => {
    const sources = new Set(
      data.tendies.flatMap((tendy) =>
        tendy.board.template.regions
          .filter(bindsSource)
          .map((region) => region.source.name),
      ),
    );
    const fed: Record<string, boolean> = {
      "garden.tendies": data.tendies.length > 0,
      "garden.asks": data.asks.length > 0,
      "garden.calls": data.asks.length > 0,
      "garden.canvas": true,
      "garden.resources": data.machines.length > 0,
      "garden.conversation": true,
      "garden.drawing": data.drawn.length > 0,
      [LEASES]: data.tendies.some((tendy) =>
        (tendy.readings ?? []).some((one) => one.source.name === LEASES),
      ),
    };
    sources.forEach((source) =>
      expect([source, fed[source]]).toEqual([source, true]),
    );
  });

  test("holds a Tendy with a markdown page on its canvas and another with an html page on its own", () => {
    const onCanvas = data.drawn.filter((drawn) => drawn.region === "canvas");
    const bodies = onCanvas.map((drawn) => {
      const view = drawn.view;
      if (view.kind !== "page")
        throw new Error(`${drawn.by} drew no page on its canvas.`);
      return data.pages.find(
        (page) => page.tendy === view.tendy && page.page === view.page,
      )?.format;
    });
    expect(new Set(onCanvas.map((drawn) => drawn.by)).size).toBe(2);
    expect([...bodies].sort()).toEqual(["html", "markdown"]);
  });

  test("answers the words of every page the data names, at the revision and in the format the data names", () => {
    expect(
      fixtureBodies().map(({ tendy, page, revision, body }) => ({
        tendy,
        page,
        format: body.kind,
        revision,
      })),
    ).toEqual([...data.pages]);
  });

  test("holds a board with a proposal waiting and a Tendy's board with a drawn region bound to a drawing", () => {
    expect(data.tendies.some((tendy) => tendy.board.proposals.length > 0)).toBe(
      true,
    );
    const drawn = data.drawn[0]!;
    const owner = data.tendies.find((tendy) => tendy.id === drawn.by)!;
    const region = owner.board.template.regions
      .filter(bindsSource)
      .find((each) => each.id === drawn.region)!;
    expect(CATALOGUE.sources[region.source.name]?.shape).toBe("drawing");
  });
});
