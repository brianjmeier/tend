import { describe, expect, test } from "bun:test";

import type { Answer, Json } from "tend";

import { ok } from "../github/fixtures";
import { commented } from "../garden/voice";
import { RegionId } from "../../packages/protocol/src/index";
import { GROUPS } from "./authors";
import {
  leave,
  asksForChanges,
  BOT,
  COMMENTS,
  headOf,
  idOf,
  KIM,
  LINK,
  LOOKED,
  opened,
  plantedOn,
  refusal,
  reviewsSent,
  shownAt,
} from "./fixtures";
import {
  CLOSER_LOOK,
  heldLine,
  notAnAuthor,
  ONLY_HERE,
  TAKEN_OFF_BY_THE_PERSON,
} from "./index";

const BASIL = { __typename: "User", login: "basil" };

const ADD = "Ask me every time";

const TAKE_OFF = "Allow routine approvals";

type Row = {
  readonly id: string;
  readonly title: string;
  readonly end: string;
  readonly group: string | null;
  readonly press: {
    readonly label: string;
    readonly tool: string;
    readonly input: Json;
  } | null;
  readonly asks: Json;
};

const rowsOf = (
  g: ReturnType<typeof plantedOn>["g"],
  garden: string,
): readonly Row[] => {
  const read = g.reading(garden as never, "reviewers.authors", {});
  return read !== null && read.kind === "read"
    ? (read.value as { readonly items: readonly Row[] }).items
    : [];
};

const seen = async () => {
  const planting = plantedOn(true, "reviewers.desk");
  await planting.lookStarting(
    [opened(7, 1, KIM), opened(8, 1, BASIL), opened(9, 1, BOT)],
    [opened(7, 1, KIM), opened(8, 1, BASIL)],
  );
  return { ...planting, lead: idOf(planting.head) };
};

const pressRow = (
  g: ReturnType<typeof plantedOn>["g"],
  lead: string,
  label: string,
): Promise<Answer> => {
  const rows = rowsOf(g, lead);
  const at = rows.findIndex((row) => row.press?.label === label);
  const row = rows[at];
  if (row === undefined || row.press === null)
    throw new Error(`no press ${label}`);
  return g.pressOn(lead as never, {
    region: RegionId.spelled("authors"),
    at,
    label,
    tool: row.press.tool,
    input: row.press.input,
  });
};

describe("the list of authors who get the closer look", () => {
  test("an author's login is the row's plain title, and how many pull requests are open ends it", async () => {
    const { g, lead } = await seen();
    await g.advance(LOOKED);
    const row = rowsOf(g, lead)[0];
    expect([row?.id, row?.title, row?.end]).toEqual([
      "basil",
      "basil",
      "1 pull request open now",
    ]);
  });

  test("lists the authors this garden has seen, none on the list, each with a press that asks first; a bot is not among them", async () => {
    const { g, lead } = await seen();
    await g.advance(LOOKED);
    expect(
      rowsOf(g, lead).map((row) => [
        row.title,
        row.group,
        row.press?.label,
        row.asks !== null,
      ]),
    ).toEqual([
      ["basil", GROUPS.others, ADD, true],
      ["kim-okafor", GROUPS.others, ADD, true],
    ]);
  });

  test("the person's press adds an author and takes them off again", async () => {
    const { g, lead } = await seen();
    await g.advance(LOOKED);
    const added = await pressRow(g, lead, ADD);
    await g.advance(LOOKED);
    const on = rowsOf(g, lead).map((row) => [
      row.title,
      row.group,
      row.press?.label,
    ]);
    const taken = await pressRow(g, lead, TAKE_OFF);
    await g.advance(LOOKED);
    expect([
      added.kind,
      on,
      taken.kind,
      rowsOf(g, lead).map((row) => [row.title, row.group]),
    ]).toEqual([
      "done",
      [
        ["basil", GROUPS.listed, TAKE_OFF],
        ["kim-okafor", GROUPS.others, ADD],
      ],
      "done",
      [
        ["basil", GROUPS.others],
        ["kim-okafor", GROUPS.others],
      ],
    ] as never);
  });

  test("the Lookout adds an author, and adding twice keeps one", async () => {
    const { g, head: lead, lead: id } = await seen();
    const added = await lead.call("reviewers.addAuthor", { author: "Basil" });
    await lead.call("reviewers.addAuthor", { author: "basil" });
    await g.advance(LOOKED);
    expect([
      added.kind,
      rowsOf(g, id)
        .filter((row) => row.group === GROUPS.listed)
        .map((row) => row.title),
    ]).toEqual(["done", ["basil"]] as never);
  });

  test("the Lookout cannot take an author off: it is refused in words naming the person's press, and the list is unchanged", async () => {
    const { g, head: lead, lead: id } = await seen();
    await lead.call("reviewers.addAuthor", { author: "basil" });
    const taken = await lead.call("reviewers.removeAuthor", {
      author: "basil",
    });
    await g.advance(LOOKED);
    expect([
      refusal(taken),
      rowsOf(g, id)
        .filter((row) => row.group === GROUPS.listed)
        .map((row) => row.title),
    ]).toEqual([`denied: ${TAKEN_OFF_BY_THE_PERSON}`, ["basil"]] as never);
  });

  test("after the Lookout's refused remove, the same author's approval is still held for the person", async () => {
    const { g, head: lead, starts } = await seen();
    await lead.call("reviewers.addAuthor", { author: "kim-okafor" });
    await lead.call("reviewers.removeAuthor", { author: "kim-okafor" });
    const reviewer = starts().find((one) => one.brief.includes("o/r#7"))?.tendy;
    if (reviewer === undefined) throw new Error("no Reviewer started for #7");
    const as = g.tendOf(reviewer);
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 90, html_url: `${LINK}#issuecomment-90` }),
    );
    const approved = await leave(g, as, 1, "approve", "Reads well.");
    expect([approved.kind, reviewsSent(g)]).toEqual(["done", []] as never);
  });

  test("a Reviewer, and a Tendy that heads no garden, cannot take an author off either, and the list is unchanged", async () => {
    const { g, head: lead, lead: id, starts } = await seen();
    await lead.call("reviewers.addAuthor", { author: "basil" });
    const reviewer = starts()[0]?.tendy;
    if (reviewer === undefined) throw new Error("no Reviewer started");
    const other = g.wear("lead");
    expect(g.carry(idOf(other), "lead", "reviewers").kind).toBe("done");
    const [byReviewer, byOther] = await Promise.all([
      g.tendOf(reviewer).call("reviewers.removeAuthor", { author: "basil" }),
      other.call("reviewers.removeAuthor", { author: "basil" }),
    ]);
    await g.advance(LOOKED);
    expect([
      byReviewer.kind,
      refusal(byOther),
      rowsOf(g, id)
        .filter((row) => row.group === GROUPS.listed)
        .map((row) => row.title),
    ]).toEqual([
      "refused",
      `denied: ${TAKEN_OFF_BY_THE_PERSON}`,
      ["basil"],
    ] as never);
  });

  test("a login never seen as an author here, or a bot, is refused, naming who can be picked", async () => {
    const { head: lead } = await seen();
    const [stranger, bot] = await Promise.all([
      lead.call("reviewers.addAuthor", { author: "quince" }),
      lead.call("reviewers.addAuthor", { author: "renovate" }),
    ]);
    expect([refusal(stranger), refusal(bot)]).toEqual([
      `invalid: ${notAnAuthor("quince", ["basil", "kim-okafor"])}`,
      `invalid: ${notAnAuthor("renovate", ["basil", "kim-okafor"])}`,
    ]);
  });

  test("a Reviewer, and a Tendy that heads no garden looking at a repository, are refused", async () => {
    const { g, starts } = await seen();
    const reviewer = starts()[0]?.tendy;
    if (reviewer === undefined) throw new Error("no Reviewer started");
    const other = g.wear("lead");
    expect(g.carry(idOf(other), "lead", "reviewers").kind).toBe("done");
    const [byReviewer, byOther] = await Promise.all([
      g.tendOf(reviewer).call("reviewers.addAuthor", { author: "basil" }),
      other.call("reviewers.addAuthor", { author: "basil" }),
    ]);
    expect([byReviewer.kind, refusal(byOther)]).toEqual([
      "refused",
      `denied: ${ONLY_HERE}`,
    ]);
  });

  test("an added author's approval is held by code with no hold called, the author is told once, and a request for changes still posts", async () => {
    const { g, head: lead, starts } = await seen();
    await lead.call("reviewers.addAuthor", { author: "kim-okafor" });
    const reviewer = starts().find((one) => one.brief.includes("o/r#7"))?.tendy;
    if (reviewer === undefined) throw new Error("no Reviewer started for #7");
    const as = g.tendOf(reviewer);
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    shownAt(g, 1, "OPEN");
    g.world.http.respond(
      "POST",
      COMMENTS,
      ok({ id: 90, html_url: `${LINK}#issuecomment-90` }),
    );
    const approved = await leave(g, as, 1, "approve", "Reads well.");
    const asked = await asksForChanges(
      g,
      as,
      "abc1234\nsrc/kettle.ts:1 name the ticket.",
    );
    const card = g
      .record()
      .draws.filter((one) => one.on === reviewer)
      .at(0)?.view;
    const said = g.world.http
      .sent()
      .filter((one) => one.method === "POST" && one.url === COMMENTS)
      .map(
        (one) =>
          (
            JSON.parse(new TextDecoder().decode(one.body)) as {
              readonly body: string;
            }
          ).body,
      );
    expect([
      approved.kind,
      asked.kind,
      reviewsSent(g).map(([event]) => event),
      said,
      JSON.stringify(card).includes("You require confirmation for this author"),
    ]).toEqual([
      "done",
      "done",
      ["REQUEST_CHANGES"],
      [commented(heldLine(headOf(g, 7, 1)))],
      true,
    ] as never);
  });

  test("an added author's next Reviewer is briefed with the closer look", async () => {
    const { g, head: lead, lookStarting, starts } = await seen();
    await lead.call("reviewers.addAuthor", { author: "basil" });
    const first = starts().find((one) => one.brief.includes("o/r#8"))?.tendy;
    if (first === undefined) throw new Error("no Reviewer started for #8");
    await g.leave(first, { kind: "tendy", tendy: g.home });
    await lookStarting(
      [opened(7, 1, KIM), opened(8, 2, BASIL)],
      [opened(8, 2, BASIL)],
    );
    const brief =
      starts()
        .filter((one) => one.brief.includes("o/r#8"))
        .at(-1)?.brief ?? "";
    expect([
      brief.includes(CLOSER_LOOK),
      starts()
        .filter((one) => one.brief.includes("o/r#7"))
        .every((one) => !one.brief.includes(CLOSER_LOOK)),
    ]).toEqual([true, true]);
  });
});
