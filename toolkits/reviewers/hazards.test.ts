import { describe, expect, test } from "bun:test";
import type { Json, Tend } from "tend";
import type { Garden } from "tend/testing";

import { staticNote } from "../../packages/kit/src/index";
import { ok, status, submittedReview } from "../github/fixtures";
import {
  checksRun,
  COMMENTS,
  EXAMPLE_CHANGE,
  FILES,
  filesAt,
  headOf,
  LINK,
  post,
  refusal,
  reviewerOn,
  REVIEWS,
  reviewsSent,
  shownAt,
} from "./fixtures";
import { hold } from "./hold";
import { CHECKED_MS } from "./index";
import { STEPS } from "./progress";
import { needsYesWords, NOT_EXERCISED } from "./words";

const MIGRATION = "db/migrations/7_plots.sql";

const added = (filename: string, text: string): Json => {
  const lines = text.split("\n");
  return {
    filename,
    status: "added",
    additions: lines.length,
    deletions: 0,
    changes: lines.length,
    patch: [
      `@@ -0,0 +1,${lines.length} @@`,
      ...lines.map((line) => `+${line}`),
    ].join("\n"),
  };
};

const DROPS = added(
  MIGRATION,
  [
    "alter table plots drop column owner_name;",
    "create policy read_all on plots for select to member using (true);",
  ].join("\n"),
);

const ADDS = added(MIGRATION, "create table plots (id int);");

const INFRA = added("infra/main.tf", "count = 0");

const RISKS = [
  {
    risk: "Owner names are gone for good",
    prevention: "They were copied to keepers first",
  },
  { risk: "Every member sees every plot", prevention: null },
];

const showing = (g: Garden, files: Json): void => {
  g.world.http.respond("GET", FILES, ok(files));
  for (let i = 0; i < 3; i++) shownAt(g, 1, "OPEN");
};

const accepting = (g: Garden): void =>
  g.world.http.respond("POST", REVIEWS, submittedReview("APPROVED", 40, LINK));

const approve = (g: Garden, as: Tend) => post(g, as, 1, "approve", "Fine.");

const holding = (as: Tend, risks: Json) =>
  as.call("review-approval.hold", {
    reasons: ["critical code"],
    risks,
    explain: EXAMPLE_CHANGE,
  });

const cardFor = async (files: Json) => {
  const on = await reviewerOn();
  expect(refusal(await holding(on.as, RISKS))).toBe("done");
  showing(on.g, files);
  on.g.world.http.respond("POST", COMMENTS, ok({ id: 90, html_url: LINK }));
  expect(refusal(await approve(on.g, on.as))).toBe("done");
  const ask = on.g.record().asks.at(-1)!;
  const visual = ask.wants.kind === "answer" ? ask.wants.argument : null;
  if (visual?.kind !== "visual") throw Error("No drawing on the card");
  return { ...on, ask, drawn: visual.statements };
};

describe("a pull request somebody else opened waits for the person where Tend's own would", () => {
  test.each([
    ["a migration that removes data", [DROPS], MIGRATION],
    ["infrastructure", [INFRA], "infra/main.tf"],
  ] as const)(
    "%s is not approved without a hold, though every check ran",
    async (_what, files, path) => {
      const { g, as } = await reviewerOn();
      await checksRun(g, as, 1);
      showing(g, files);
      accepting(g);
      expect(refusal(await approve(g, as))).toBe(
        `invalid: ${needsYesWords([path])}`,
      );
      expect(reviewsSent(g)).toEqual([]);
    },
  );

  test("a migration that only adds posts once it was exercised, unless the setting sends those to the person too", async () => {
    const { g, as } = await reviewerOn();
    await checksRun(g, as, 1);
    g.choose("pr.reviewerClearsAddOnly", false);
    showing(g, [ADDS]);
    const strict = await approve(g, as);
    g.choose("pr.reviewerClearsAddOnly", true);
    showing(g, [ADDS]);
    accepting(g);
    const cleared = await approve(g, as);
    expect([refusal(strict), refusal(cleared), reviewsSent(g).length]).toEqual([
      `invalid: ${needsYesWords([MIGRATION])}`,
      "done",
      1,
    ]);
  });

  test("files GitHub does not give keep the approval from posting", async () => {
    const { g, as } = await reviewerOn();
    await checksRun(g, as, 1);
    g.world.http.respond("GET", FILES, status(503, [], "{}"));
    shownAt(g, 1, "OPEN");
    expect((await approve(g, as)).kind).toBe("refused");
    expect(reviewsSent(g)).toEqual([]);
  });
});

describe("the card for a held approval", () => {
  test("draws the migration, its policies and each risk with its prevention, and stays the same card at the next look", async () => {
    const { g, ask, drawn } = await cardFor([DROPS]);
    expect(staticNote(drawn).kind).toBe("drawn");
    for (const part of [
      'Migration("7_plots.sql", "removes"',
      "owner_name",
      "Policies(",
      "read_all",
      `Risks(${JSON.stringify([
        [RISKS[0]!.risk, RISKS[0]!.prevention, "prevented"],
        [RISKS[1]!.risk, "", "open"],
      ])})`,
    ])
      expect(drawn).toContain(part);
    expect(ask.context).toContain(
      `- ${RISKS[0]!.risk}. Prevention: ${RISKS[0]!.prevention}.`,
    );
    expect(ask.context).toContain(`- ${RISKS[1]!.risk}. Not prevented.`);
    expect(ask.context).toContain(`Schema change in ${MIGRATION}:`);
    g.restart();
    await g.advance(CHECKED_MS);
    await g.acted();
    expect(g.record().asks.at(-1)?.id).toBe(ask.id);
  });

  test("names infrastructure files, which it cannot draw", async () => {
    const { ask, drawn } = await cardFor([INFRA]);
    expect(staticNote(drawn).kind).toBe("drawn");
    expect(drawn).toContain("1 file needs your approval");
    expect(ask.context).toContain("- infra/main.tf");
  });

  test("a hold needs one to six risks, each on one line", async () => {
    const { as } = await reviewerOn();
    for (const risks of [
      [],
      Array.from({ length: 7 }, () => RISKS[0]!),
      [{ risk: "Two\nlines", prevention: null }],
      ["Only words"],
    ])
      expect(refusal(await holding(as, risks))).toStartWith("invalid: ");
  });

  test("a hold an older Tend kept still reads, its weak spots as risks nothing prevents", () => {
    const older = {
      id: "one",
      head: "a",
      reasons: ["critical code"],
      spots: ["1. The order is not written down.", " "],
      words: "Fine.",
    };
    const refuse = (why: string): never => {
      throw Error(why);
    };
    expect(hold.decode(older, "hold", refuse)).toEqual({
      id: "one",
      head: "a",
      reasons: ["critical code"],
      risks: [{ risk: "1. The order is not written down.", prevention: null }],
      words: "Fine.",
    });
  });
});

describe("an approval needs the changed behavior exercised at its head", () => {
  const reporting = async (line: string | null) => {
    const { g, as } = await reviewerOn();
    if (line !== null) {
      await checksRun(g, as, 1);
      await as.call("review-approval.progress", {
        head: headOf(g, 7, 1),
        step: STEPS[1],
        state: "done",
        line,
      });
    }
    filesAt(g);
    for (let i = 0; i < 3; i++) shownAt(g, 1, "OPEN");
    accepting(g);
    const answer = await approve(g, as);
    return [refusal(answer), reviewsSent(g).length] as const;
  };

  test("with nothing reported it does not post, and names the check", async () => {
    const [why, sent] = await reporting(null);
    expect(why).toContain(STEPS[1]);
    expect(sent).toBe(0);
  });

  test.each([
    "Stopped: the server would not start",
    "Not rerun: only the docs moved",
    "Unchanged since abc1234",
  ])("“%s” does not post", async (line) => {
    expect(await reporting(line)).toEqual([`invalid: ${NOT_EXERCISED}`, 0]);
  });

  test("a change with nothing to run posts once the report says why", async () => {
    expect(await reporting("Skipped: it only fixes a typo")).toEqual([
      "done",
      1,
    ]);
  });
});
