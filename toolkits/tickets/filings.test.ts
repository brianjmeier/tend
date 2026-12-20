import { describe, expect, test } from "bun:test";

import { doneAll, TOOL_DEADLINE_MS, type Json } from "tend";

import {
  asked,
  bench,
  data,
  field,
  issue,
  kindOf,
  page,
  peeked,
  quiet,
  seeded,
  why,
} from "./linear-fixtures";
import { LINEAR } from "./linear";
import { TITLE_AT_MOST } from "./filings";
import { issueIdOf } from "./index";

const TOKEN_TEXT = "lin_api_made_up_for_tests";

const flake = {
  key: "flake:garden/app#41:unit",
  as: { kind: "flake", team: "team-garden" },
  title: "The seed-tray test fails now and then",
  description: "It failed on the second run.",
};

const followUp = (key: string, follows: string, title: string) => ({
  key,
  as: { kind: "followUp", follows },
  title,
  description: "Asked for in review.",
});

const teamOf = (b: ReturnType<typeof bench>): void =>
  data(b, { issue: { team: { id: "team-garden" } } });

const madeTicket = (
  b: ReturnType<typeof bench>,
  id: string,
  identifier: string,
): void =>
  data(b, { issueCreate: { success: true, issue: { id, identifier } } });

const related = (b: ReturnType<typeof bench>): void =>
  data(b, { issueRelationCreate: { success: true } });

const ORG = "org-garden";

const inOrganization = (b: ReturnType<typeof bench>): void =>
  data(b, { viewer: { organization: { id: ORG } } });

type Input = {
  readonly id: string;
  readonly teamId: string;
  readonly title: string;
  readonly description: string;
};

const sentAs = (b: ReturnType<typeof bench>, name: string) =>
  asked(b).filter(
    (one) => one.query.includes(`${name}(`) || one.query.includes(`${name} {`),
  );

const created = (b: ReturnType<typeof bench>, at: number): Input =>
  sentAs(b, "TicketFile")[at]?.variables.input as Input;

const names = (b: ReturnType<typeof bench>) =>
  asked(b).map((one) => /(?:query|mutation) (\w+)/.exec(one.query)?.[1]);

describe("a filing is kept as the request it is sent as", () => {
  test("an over-long title is clipped before it is stored, and the stored filing is what Linear was sent", async () => {
    const b = bench(TOKEN_TEXT);
    inOrganization(b);
    madeTicket(b, "issue-31", "GAR-31");
    const title = `${"Rake ".repeat(60)}the leaves`;
    expect(await b.tend.call("tickets.file", { ...flake, title })).toEqual(
      doneAll({ ticket: "GAR-31", already: false, warnings: [] }),
    );
    const sent = created(b, 0);
    expect([...sent.title]).toHaveLength(TITLE_AT_MOST);
    expect(sent.title.endsWith("…")).toBe(true);
    expect(sent.description).toBe(
      "It failed on the second run.\n\nFiled by Tend as a flake.",
    );
    expect(await peeked(b, "filings")).toEqual([
      {
        key: flake.key,
        kind: "flake",
        team: "team-garden",
        title: sent.title,
        description: sent.description,
        follows: null,
        generation: 0,
        ticket: "GAR-31",
        sending: null,
      },
    ]);
  });

  test("a stored collection with one unreadable filing reads the others, sets that one aside, and warns once naming it", async () => {
    const b = bench(TOKEN_TEXT);
    const good = {
      key: "flake:garden/app#7:lint",
      kind: "flake",
      team: "team-garden",
      title: "Lint flakes",
      description: "d",
      follows: null,
      generation: 0,
      ticket: "GAR-7",
      sending: null,
    };
    const bad: Json = {
      key: "flake:garden/app#8:e2e",
      kind: "weed",
      title: 12,
    };
    await seeded(b, "filings", [good, bad]);
    const repeat = await b.tend.call("tickets.file", {
      ...flake,
      key: good.key,
    });
    expect(field(repeat, "ticket")).toBe("GAR-7");
    expect(field(repeat, "warnings")).toEqual([
      expect.stringContaining(
        "the stored filing flake:garden/app#8:e2e could not be read and was set aside",
      ),
    ]);
    expect(
      field(
        await b.tend.call("tickets.file", { ...flake, key: good.key }),
        "warnings",
      ),
    ).toEqual([]);
    data(b, page([issue("GAR-7", "Lint flakes", "Todo", null, [])], null));
    expect(
      field(await b.tend.call("tickets.rows", { team: "GAR" }), "warnings"),
    ).toEqual([]);
    const kept = (await peeked(b, "filings")) as readonly Json[];
    expect(kept).toContainEqual(good);
    expect(kept).toContainEqual({ unreadable: bad, why: expect.any(String) });
    expect(asked(b)).toHaveLength(1);
  });

  test("rows warn about an unreadable stored filing the first time they read it", async () => {
    const b = bench(TOKEN_TEXT);
    await seeded(b, "filings", [{ title: "no key at all" }]);
    data(b, page([], null));
    data(b, page([], null));
    expect(
      field(await b.tend.call("tickets.rows", { team: "GAR" }), "warnings"),
    ).toEqual([
      expect.stringContaining("the stored filing filing 1 could not be read"),
    ]);
    expect(
      field(await b.tend.call("tickets.rows", { team: "GAR" }), "warnings"),
    ).toEqual([]);
  });
});

describe("a follow-up", () => {
  test("is filed in the team of the ticket it follows, titled after that ticket and related to it in Linear", async () => {
    const b = bench(TOKEN_TEXT);
    teamOf(b);
    inOrganization(b);
    madeTicket(b, "issue-32", "GAR-32");
    related(b);
    expect(
      await b.tend.call(
        "tickets.file",
        followUp(
          "follow:garden/app#50:1",
          "GAR-12",
          "Water the seedlings daily",
        ),
      ),
    ).toEqual(doneAll({ ticket: "GAR-32", already: false, warnings: [] }));
    expect(asked(b)[0]?.variables).toEqual({ id: "GAR-12" });
    expect(created(b, 0)).toEqual({
      id: issueIdOf(ORG, "follow:garden/app#50:1"),
      teamId: "team-garden",
      title: "[Follow-up from GAR-12] Water the seedlings daily",
      description: "Asked for in review.\n\nFiled by Tend as a follow-up.",
    });
    expect(sentAs(b, "TicketRelate")[0]?.variables).toEqual({
      input: { issueId: "issue-32", relatedIssueId: "GAR-12", type: "related" },
    });
  });

  test("filed again under the same key answers the ticket already filed and asks Linear nothing", async () => {
    const b = bench(TOKEN_TEXT);
    teamOf(b);
    inOrganization(b);
    madeTicket(b, "issue-32", "GAR-32");
    related(b);
    await b.tend.call(
      "tickets.file",
      followUp("follow:garden/app#50:1", "GAR-12", "Water the seedlings daily"),
    );
    expect(
      await b.tend.call(
        "tickets.file",
        followUp("follow:garden/app#50:1", "GAR-12", "Water them"),
      ),
    ).toEqual(doneAll({ ticket: "GAR-32", already: true, warnings: [] }));
    expect(asked(b)).toHaveLength(4);
  });

  test("is filed as a flake in a team or as a follow-up of a ticket, never both nor neither: anything else is refused before Linear is asked", async () => {
    const b = bench(TOKEN_TEXT);
    const filed = (as: Json) =>
      b.tend.call("tickets.file", {
        key: "follow:garden/app#50:1",
        as,
        title: "Water",
        description: "d",
      });
    const answers = [
      await filed({ kind: "followUp", follows: "GAR-12", team: "team-garden" }),
      await filed({ kind: "followUp" }),
      await filed({ kind: "flake", team: "team-garden", follows: "GAR-12" }),
      await filed({ kind: "flake" }),
      await filed({ kind: "weed" }),
    ];
    expect(
      answers.map((one) => [
        kindOf(one),
        why(one).startsWith(
          'as is { kind: "flake", team } or { kind: "followUp", follows }: ',
        ),
      ]),
    ).toEqual(Array.from({ length: 5 }, () => ["invalid", true]));
    expect(asked(b)).toEqual([]);
  });

  test("a ticket Linear does not know is followed by nothing, and nothing is filed", async () => {
    const b = bench(TOKEN_TEXT);
    data(b, { issue: null });
    const answer = await b.tend.call(
      "tickets.file",
      followUp("follow:garden/app#51:1", "GAR-404", "Prune the hedge"),
    );
    expect([kindOf(answer), why(answer), asked(b).length]).toEqual([
      "gone",
      "Linear knows no ticket GAR-404, so nothing follows it",
      1,
    ]);
  });

  test("already titled after its ticket is not titled twice", async () => {
    const b = bench(TOKEN_TEXT);
    teamOf(b);
    inOrganization(b);
    madeTicket(b, "issue-33", "GAR-33");
    related(b);
    await b.tend.call(
      "tickets.file",
      followUp(
        "follow:garden/app#50:2",
        "GAR-12",
        "[Follow-up from GAR-12] Label the rows",
      ),
    );
    expect(created(b, 0).title).toBe("[Follow-up from GAR-12] Label the rows");
  });

  test("a relation Linear refuses is reported, and the ticket stands", async () => {
    const b = bench(TOKEN_TEXT);
    teamOf(b);
    inOrganization(b);
    madeTicket(b, "issue-34", "GAR-34");
    b.http.respond("POST", LINEAR, {
      kind: "response",
      status: 200,
      headers: [],
      body: new TextEncoder().encode(
        JSON.stringify({
          data: null,
          errors: [
            {
              message: "Entity not found: Issue - GAR-404",
              extensions: { code: "INVALID_INPUT" },
            },
          ],
        }),
      ),
    });
    const answer = await b.tend.call(
      "tickets.file",
      followUp("follow:garden/app#51:1", "GAR-404", "Prune the hedge"),
    );
    expect(field(answer, "ticket")).toBe("GAR-34");
    expect(field(answer, "warnings")).toEqual([
      "Filed GAR-34, but it is not related to GAR-404: Linear refused the request: Entity not found: Issue - GAR-404",
    ]);
    expect(
      ((await peeked(b, "filings")) as readonly { ticket: string }[])[0]
        ?.ticket,
    ).toBe("GAR-34");
  });

  test("is one generation past the ticket it follows from, read back on its row", async () => {
    const b = bench(TOKEN_TEXT);
    teamOf(b);
    inOrganization(b);
    madeTicket(b, "issue-35", "GAR-35");
    related(b);
    teamOf(b);
    madeTicket(b, "issue-36", "GAR-36");
    related(b);
    await b.tend.call(
      "tickets.file",
      followUp("follow:garden/app#52:1", "GAR-12", "Stake the tomatoes"),
    );
    await b.tend.call(
      "tickets.file",
      followUp("follow:garden/app#53:1", "GAR-35", "Tie the stakes"),
    );
    data(
      b,
      page(
        [
          issue("GAR-12", "Plant tomatoes", "Todo", null, []),
          issue("GAR-35", "Stake", "Todo", null, []),
          issue("GAR-36", "Tie", "Todo", null, []),
        ],
        null,
      ),
    );
    const rows = field(
      await b.tend.call("tickets.rows", { team: "GAR" }),
      "rows",
    ) as readonly { identifier: string; generation: number }[];
    expect(rows.map((row) => [row.identifier, row.generation])).toEqual([
      ["GAR-12", 0],
      ["GAR-35", 1],
      ["GAR-36", 2],
    ]);
  });
});

describe("filing twice", () => {
  test("the same key files once: a repeat answers the ticket already filed and sends nothing", async () => {
    const b = bench(TOKEN_TEXT);
    inOrganization(b);
    madeTicket(b, "issue-37", "GAR-37");
    expect(field(await b.tend.call("tickets.file", flake), "ticket")).toBe(
      "GAR-37",
    );
    expect(
      await b.tend.call("tickets.file", {
        ...flake,
        title: "Worded another way",
      }),
    ).toEqual(doneAll({ ticket: "GAR-37", already: true, warnings: [] }));
    expect(names(b)).toEqual(["TicketOrganization", "TicketFile"]);
  });

  test("a repeat while the first is still sending waits on it and sends nothing", async () => {
    const b = bench(TOKEN_TEXT);
    b.http.respondNever("POST", LINEAR);
    const first = b.tend.call("tickets.file", flake);
    await quiet();
    const repeat = await b.tend.call("tickets.file", flake);
    expect(repeat).toEqual({
      kind: "queued",
      condition: {
        waitsFor: `the filing of ${flake.key} already under way`,
        on: { kind: "authored" },
      },
    });
    expect(asked(b)).toHaveLength(1);
    b.g.clock.advance(TOOL_DEADLINE_MS);
    expect((await first).kind).toBe("refused");
  });

  test("a filing Linear refused is sent again by the next filing of its key, under the same id, once Linear says it made none", async () => {
    const b = bench(TOKEN_TEXT);
    inOrganization(b);
    b.http.respond("POST", LINEAR, {
      kind: "response",
      status: 500,
      headers: [],
      body: new Uint8Array(),
    });
    expect((await b.tend.call("tickets.file", flake)).kind).toBe("refused");
    data(b, { issue: null });
    madeTicket(b, "issue-38", "GAR-38");
    expect(field(await b.tend.call("tickets.file", flake), "ticket")).toBe(
      "GAR-38",
    );
    const id = issueIdOf(ORG, flake.key);
    expect([
      created(b, 0).id,
      sentAs(b, "TicketMade")[0]?.variables,
      created(b, 1).id,
    ]).toEqual([id, { id }, id]);
  });

  test("a filing Linear made but whose answer was lost is answered by the next filing of its key, and filed once", async () => {
    const b = bench(TOKEN_TEXT);
    inOrganization(b);
    b.http.respond("POST", LINEAR, {
      kind: "response",
      status: 502,
      headers: [],
      body: new Uint8Array(),
    });
    expect((await b.tend.call("tickets.file", flake)).kind).toBe("refused");
    data(b, { issue: { id: issueIdOf(ORG, flake.key), identifier: "GAR-39" } });
    expect(await b.tend.call("tickets.file", flake)).toEqual(
      doneAll({ ticket: "GAR-39", already: false, warnings: [] }),
    );
    expect(names(b)).toEqual([
      "TicketOrganization",
      "TicketFile",
      "TicketMade",
    ]);
    expect(field(await b.tend.call("tickets.file", flake), "already")).toBe(
      true,
    );
  });
});

describe("the id a filing is sent under", () => {
  test("is a version 4 UUID, the same for the same workspace and key, and different in another workspace", () => {
    const id = issueIdOf(ORG, flake.key);
    expect([
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(
        id,
      ),
      issueIdOf(ORG, flake.key) === id,
      issueIdOf("org-other", flake.key) === id,
    ]).toEqual([true, true, false]);
  });
});

describe("a ticket's comments", () => {
  test("are read only from the API key's own user, ordered by when they were made, and a ticket Linear does not know is gone", async () => {
    const b = bench(TOKEN_TEXT);
    data(b, {
      issue: {
        comments: { nodes: [{ body: "Follow-ups filed by Tend: GAR-50" }] },
      },
    });
    data(b, { issue: null });
    const read = await b.tend.call("tickets.comments", { ticket: "GAR-12" });
    const gone = await b.tend.call("tickets.comments", { ticket: "GAR-404" });
    expect([
      field(read, "comments"),
      kindOf(gone),
      asked(b)[0]?.query.includes(
        "orderBy: createdAt, filter: { user: { isMe: { eq: true } } }",
      ),
    ]).toEqual([["Follow-ups filed by Tend: GAR-50"], "gone", true]);
  });
});
