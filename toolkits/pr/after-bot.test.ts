import { describe, expect, test } from "bun:test";
import { defineRole, type Json } from "tend";
import { GARDENER } from "../../packages/protocol/src/index";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detailOf,
  head,
  ok,
  pull,
  signedIn,
  TEND,
  type Pull,
} from "../github/fixtures";
import { allSent, doneOf, keeping, ONE } from "./fixtures";
import { WATCH_LOOK_MS } from "./watch";

const REQUESTED =
  "https://api.github.com/repos/o/r/pulls/1/requested_reviewers";
const COMMENTS = "https://api.github.com/repos/o/r/issues/1/comments";
const MINUTE = 60_000;
const BOT = { __typename: "Bot", login: "review-bot" };
const AT = head(1, 1);

const roleOf = (id: string) =>
  defineRole({
    id,
    tools: [
      ...Object.keys(keeping.tools).map((name) => `pr.${name}`),
      "github.pulls",
    ],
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

const role = roleOf("fixer");

const botReviewAt = (
  oid: string,
  id: string,
  state: string,
  body: string,
): Json => ({
  id,
  author: BOT,
  authorAssociation: "NONE",
  state,
  body,
  commit: { oid },
});

const botReview = (id: string, state: string, body: string): Json =>
  botReviewAt(AT, id, state, body);

const shown = (reviews: readonly Json[]): Pull => ({
  ...pull(1, 1),
  reviews: {
    pageInfo: { hasPreviousPage: false, startCursor: null },
    nodes: reviews,
  },
  reviewThreads: { nodes: [] },
});

const UNREVIEWED = shown([]);
const CLEAN = shown([botReview("RB", "COMMENTED", "3 nitpicks")]);
const FINDINGS = shown([
  botReview("RB", "COMMENTED", "![P1 Badge] The kettle never closes its lid."),
]);
const DEALT_WITH: Pull = {
  ...pull(1, 2),
  reviews: {
    pageInfo: { hasPreviousPage: false, startCursor: null },
    nodes: [
      botReview(
        "RB",
        "COMMENTED",
        "![P1 Badge] The kettle never closes its lid.",
      ),
      botReviewAt(head(1, 2), "RC", "COMMENTED", "3 nitpicks"),
    ],
  },
  reviewThreads: { nodes: [] },
};

const shows = (g: Garden, facts: Pull, times: number): void => {
  Array.from({ length: times }).forEach(() =>
    answer(g.world.http, detailOf(facts, { login: TEND })),
  );
};

const planted = async (on: boolean): Promise<Garden> => {
  const g = garden({ toolkits: [github, keeping], roles: [role] });
  signedIn(g.world.processes, "t0ken");
  g.choose("automations", "on");
  g.choose("pr.botAsk", "@review-bot review");
  if (on) g.choose("pr.peopleAfterBot", true);
  await g.wear("fixer").call("pr.take", ONE);
  return g;
};

const ask = async (
  g: Garden,
  facts: Pull,
): Promise<{ readonly [field: string]: Json }> => {
  shows(g, facts, 1);
  g.world.http.respond("POST", REQUESTED, ok({}));
  return doneOf(
    await g
      .wear("fixer")
      .call("pr.requestReview", { ...ONE, reviewers: ["fern-dev"] }),
  );
};

const look = async (g: Garden, facts: Pull): Promise<void> => {
  shows(g, facts, 2);
  await g.advance(WATCH_LOOK_MS);
  await g.acted();
};

const requests = (g: Garden): readonly Json[] =>
  allSent(g)
    .filter((sent) => sent.method === "POST" && sent.url === REQUESTED)
    .map((sent) => sent.body);

const FERN = { reviewers: ["fern-dev"], team_reviewers: [] };

const spend = async (g: Garden): Promise<void> => {
  const now = g.world.clock.now();
  await g.wear("fixer").call("pr.plant", {
    key: "bot-asks:o/r#1",
    value: JSON.stringify({
      head: AT,
      slots: [90, 75, 60].map((ago) => ({
        at: now - ago * MINUTE,
        sent: true,
        uncertain: null,
      })),
    }),
  });
};

describe("with people asked after the review bot", () => {
  test("a request before the bot reviewed the head is held, and the watch sends it once the bot reviewed with nothing owed", async () => {
    const g = await planted(true);
    const held = await ask(g, UNREVIEWED);
    expect([held["requested"], held["held"], requests(g)]).toEqual([
      [],
      ["fern-dev"],
      [],
    ]);
    expect(String(held["afterBot"])).toContain(
      "review-bot has not reviewed 0000000",
    );
    await look(g, CLEAN);
    expect(requests(g)).toEqual([FERN]);
    await look(g, CLEAN);
    expect(requests(g)).toEqual([FERN]);
  });

  test("a request stays held while what the bot found at the head is owed, and goes out once it is dealt with", async () => {
    const g = await planted(true);
    const held = await ask(g, FINDINGS);
    expect([held["held"], requests(g)]).toEqual([["fern-dev"], []]);
    expect(String(held["afterBot"])).toContain(
      "@review-bot left review comments at the head",
    );
    await look(g, FINDINGS);
    expect(requests(g)).toEqual([]);
    await look(g, DEALT_WITH);
    expect(requests(g)).toEqual([FERN]);
  });

  test("the bot's own approval of the head keeps the request held, and an answer to its finding sends it with no new head", async () => {
    const g = await planted(true);
    const approved = shown([
      botReview(
        "RB",
        "COMMENTED",
        "![P1 Badge] The kettle never closes its lid.",
      ),
      botReview("RA", "APPROVED", ""),
    ]);
    const held = await ask(g, approved);
    expect(String(held["afterBot"])).toContain(
      "what review-bot found waits for an answer or a fix: @review-bot left review comments at the head",
    );
    await look(g, approved);
    expect(requests(g)).toEqual([]);
    shows(g, approved, 1);
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 5, html_url: "https://github.com/o/r/pull/1#c5" }),
    );
    const replied = doneOf(
      await g.wear("fixer").call("pr.reply", {
        ...ONE,
        replies: [
          {
            outcome: "left as it is",
            finding: "comment-review:RB",
            body: "The lid is closed in pour(), after the kettle boils.",
          },
        ],
      }),
    );
    const posted = allSent(g).find(
      (sent) => sent.method === "POST" && sent.url === COMMENTS,
    );
    const answered: Pull = {
      ...approved,
      comments: {
        nodes: [
          {
            id: "C5",
            author: { __typename: "User", login: TEND },
            authorAssociation: "MEMBER",
            body: String((posted?.body as { readonly body: string }).body),
          },
        ],
      },
    };
    expect(replied["posted"]).toBe(1);
    await look(g, answered);
    expect(requests(g)).toEqual([FERN]);
  });

  test("a held request is forgotten once the pull request closes", async () => {
    const g = await planted(true);
    await ask(g, UNREVIEWED);
    const key = "after-bot:pr:o/r#1";
    const kept = async (): Promise<Json> =>
      doneOf(await g.wear("fixer").call("pr.peek", { key }))["value"] ?? null;
    expect(await kept()).toEqual(["fern-dev"]);
    await look(g, { ...UNREVIEWED, state: "CLOSED" });
    expect([await kept(), requests(g)]).toEqual([null, []]);
  });

  test("a held request goes out once Tend's asks to the bot at the head are spent without a review, and says so", async () => {
    const g = await planted(true);
    await ask(g, UNREVIEWED);
    await spend(g);
    await look(g, UNREVIEWED);
    expect(requests(g)).toEqual([FERN]);
    const sent = await ask(g, UNREVIEWED);
    expect(sent["requested"]).toEqual(["fern-dev"]);
    expect(String(sent["afterBot"])).toContain(
      "review-bot did not review 0000000 after Tend spent its 3 asks at this head",
    );
  });
});

describe("without people asked after the review bot", () => {
  test("a request before the bot reviewed the head goes out at once, as before", async () => {
    const g = await planted(false);
    expect(await ask(g, UNREVIEWED)).toEqual({ requested: ["fern-dev"] });
    expect(requests(g)).toEqual([FERN]);
  });

  test("a pr setting that cannot be read, other than this one, does not hold the request back", async () => {
    const g = await planted(false);
    const loose = {
      ...keeping,
      settings: keeping.settings.map((one) =>
        one.id === "pr.holdHours"
          ? {
              ...one,
              default: "",
              control: { kind: "text" as const, trims: true },
            }
          : one,
      ),
    };
    g.swap({ kind: "toolkit", toolkit: loose as typeof keeping });
    g.choose("pr.holdHours", "many");
    g.swap({ kind: "toolkit", toolkit: keeping });
    expect(await ask(g, UNREVIEWED)).toEqual({ requested: ["fern-dev"] });
    expect(requests(g)).toEqual([FERN]);
  });
});

describe("work its tender owes on a pull request its head leaves", () => {
  test("is settled for the tender, so nothing reminds it of a pull request nobody tends now", async () => {
    const head = roleOf(GARDENER);
    const g = garden({ toolkits: [github, keeping], roles: [role, head] });
    signedIn(g.world.processes, "t0ken");
    g.choose("automations", "on");
    g.choose("pr.botAsk", "@review-bot review");
    const fixer = g.wear("fixer");
    const tender =
      fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : null;
    await fixer.call("pr.take", ONE);
    await look(g, FINDINGS);
    const owing = g.owed(tender!);
    await g.tendOf(g.home).call("pr.leave", {
      ...ONE,
      why: "the person will finish it by hand",
    });
    expect([owing, g.owed(tender!)]).toEqual([["pr pr:o/r#1"], []]);
  });
});
