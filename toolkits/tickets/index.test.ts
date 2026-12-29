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
  quiet,
  why,
} from "./linear-fixtures";
import { LINEAR } from "./linear";

const TOKEN_TEXT = "lin_api_made_up_for_tests";

describe("tickets.rows", () => {
  test("answers a team's rows paged to the end, each with its state, title, identifier, project and the open tickets that block it", async () => {
    const b = bench(TOKEN_TEXT);
    data(
      b,
      page(
        [
          issue("GAR-12", "Sow the beds", "Todo", "Spring planting", [
            { by: "GAR-9", relation: "blocks", state: "started" },
          ]),
        ],
        "cursor-1",
      ),
    );
    data(
      b,
      page(
        [
          issue("GAR-13", "Mend the fence", "In Progress", null, [
            { by: "GAR-4", relation: "blocks", state: "completed" },
            { by: "GAR-5", relation: "related", state: "started" },
          ]),
        ],
        null,
      ),
    );
    const answer = await b.tend.call("tickets.rows", { team: "GAR" });
    expect(answer).toEqual(
      doneAll({
        rows: [
          {
            identifier: "GAR-12",
            title: "Sow the beds",
            state: "Todo",
            project: "Spring planting",
            blockedBy: ["GAR-9"],
            generation: 0,
          },
          {
            identifier: "GAR-13",
            title: "Mend the fence",
            state: "In Progress",
            project: null,
            blockedBy: [],
            generation: 0,
          },
        ],
        warnings: [],
      }),
    );
    expect(asked(b).map((one) => one.variables)).toEqual([
      { team: "GAR", after: null },
      { team: "GAR", after: "cursor-1" },
    ]);
    expect(asked(b)[0]?.authorization).toBe(TOKEN_TEXT);
  });

  test("a ticket Linear answers that cannot be read is left out and named; the rest are rows", async () => {
    const b = bench(TOKEN_TEXT);
    data(
      b,
      page(
        [
          { identifier: "GAR-14", title: 7 },
          issue("GAR-15", "Turn the compost", "Todo", null, []),
        ],
        null,
      ),
    );
    const answer = await b.tend.call("tickets.rows", { team: "GAR" });
    expect(
      (field(answer, "rows") as { identifier: string }[]).map(
        (row) => row.identifier,
      ),
    ).toEqual(["GAR-15"]);
    expect(field(answer, "warnings")).toEqual([
      expect.stringContaining(
        "Linear's GAR-14 could not be read and was left out",
      ),
    ]);
  });
});

describe("tickets.led", () => {
  test("answers the open projects the token's user leads", async () => {
    const b = bench(TOKEN_TEXT);
    data(b, {
      projects: {
        nodes: [
          { id: "proj-1", name: "Spring planting", targetDate: "2027-03-01" },
          { id: "proj-2", name: "Greenhouse", targetDate: null },
        ],
      },
    });
    expect(await b.tend.call("tickets.led", {})).toEqual(
      doneAll({
        projects: [
          { id: "proj-1", name: "Spring planting", targetDate: "2027-03-01" },
          { id: "proj-2", name: "Greenhouse", targetDate: null },
        ],
        warnings: [],
      }),
    );
    expect(asked(b)[0]?.query).toContain("lead: { isMe: { eq: true } }");
  });
});

const closing = (
  state: string,
  relations: readonly { type: string; of: string }[],
  comments: readonly { body: string; createdAt: string }[],
) => ({
  identifier: "ignored",
  state: { type: state },
  relations: {
    nodes: relations.map((one) => ({
      type: one.type,
      relatedIssue: { identifier: one.of },
    })),
  },
  comments: { nodes: [...comments] },
});

describe("tickets.closed", () => {
  test("the same look that checks a ticket also names the work still open", async () => {
    const b = bench(TOKEN_TEXT);
    data(b, { t0: { title: "Keep the lid shut", state: { type: "started" } } });
    const answer = await b.tend.call("tickets.closed", { tickets: ["GAR-12"] });
    expect(field(answer, "titles")).toEqual([
      { ticket: "GAR-12", title: "Keep the lid shut" },
    ]);
    expect(asked(b)).toHaveLength(1);
    expect(asked(b)[0]?.query).toContain("title");
  });

  test("a ticket closed as a duplicate reads the ticket Linear's relation names, before any comment", async () => {
    const b = bench(TOKEN_TEXT);
    data(b, {
      t0: closing(
        "duplicate",
        [
          { type: "related", of: "GAR-2" },
          { type: "duplicate", of: "GAR-40" },
        ],
        [
          {
            body: "Squashed into GAR-41",
            createdAt: "2026-11-01T00:00:00.000Z",
          },
        ],
      ),
    });
    expect(
      field(
        await b.tend.call("tickets.closed", { tickets: ["GAR-20"] }),
        "closed",
      ),
    ).toEqual([
      { ticket: "GAR-20", closing: { kind: "duplicate", of: "GAR-40" } },
    ]);
  });

  test("with no duplicate relation, the latest squash comment names where it went", async () => {
    const b = bench(TOKEN_TEXT);
    data(b, {
      t0: closing(
        "duplicate",
        [],
        [
          {
            body: "Duplicate of GAR-50",
            createdAt: "2026-11-02T00:00:00.000Z",
          },
          {
            body: "squashed into gar-51 after the review",
            createdAt: "2026-11-03T00:00:00.000Z",
          },
          { body: "Thanks!", createdAt: "2026-11-04T00:00:00.000Z" },
        ],
      ),
    });
    expect(
      field(
        await b.tend.call("tickets.closed", { tickets: ["GAR-21"] }),
        "closed",
      ),
    ).toEqual([
      { ticket: "GAR-21", closing: { kind: "duplicate", of: "GAR-51" } },
    ]);
  });

  test("done, canceled, a duplicate of nothing named, gone and still open each read as they are, in one request", async () => {
    const b = bench(TOKEN_TEXT);
    linearSaysClosed(b);
    const answer = await b.tend.call("tickets.closed", {
      tickets: ["GAR-1", "GAR-2", "GAR-3", "GAR-4", "GAR-5", "GAR-6"],
    });
    expect(field(answer, "closed")).toEqual([
      { ticket: "GAR-1", closing: { kind: "done" } },
      { ticket: "GAR-2", closing: { kind: "canceled" } },
      { ticket: "GAR-3", closing: { kind: "canceled" } },
      { ticket: "GAR-4", closing: { kind: "gone" } },
      { ticket: "GAR-6", closing: { kind: "gone" } },
    ]);
    expect(field(answer, "warnings")).toEqual([]);
    expect(asked(b)).toHaveLength(1);
    expect(asked(b)[0]?.variables).toEqual({
      t0: "GAR-1",
      t1: "GAR-2",
      t2: "GAR-3",
      t3: "GAR-4",
      t4: "GAR-5",
      t5: "GAR-6",
    });
  });

  test("no tickets asked about sends nothing", async () => {
    const b = bench(TOKEN_TEXT);
    expect(await b.tend.call("tickets.closed", { tickets: [] })).toEqual(
      doneAll({ closed: [], titles: [], warnings: [] }),
    );
    expect(asked(b)).toEqual([]);
  });
});

const linearSaysClosed = (b: ReturnType<typeof bench>): void =>
  b.http.respond("POST", LINEAR, {
    kind: "response",
    status: 200,
    headers: [],
    body: new TextEncoder().encode(
      JSON.stringify({
        data: {
          t0: closing("completed", [], []),
          t1: closing("canceled", [], []),
          t2: closing(
            "duplicate",
            [],
            [{ body: "Not needed", createdAt: "2026-11-01T00:00:00.000Z" }],
          ),
          t3: null,
          t4: closing("started", [], []),
        },
        errors: [{ message: "Entity not found: Issue", path: ["t5"] }],
      }),
    ),
  });

describe("cancelling", () => {
  const READS = "It only reads, so calling it again changes nothing.";
  const CHANGES =
    "It had started and it changes things, so look whether its change was made before calling it again.";
  const calls: readonly {
    readonly call: string;
    readonly input: Json;
    readonly after: string;
  }[] = [
    { call: "tickets.rows", input: { team: "GAR" }, after: READS },
    { call: "tickets.led", input: {}, after: READS },
    { call: "tickets.closed", input: { tickets: ["GAR-1"] }, after: READS },
    {
      call: "tickets.file",
      input: {
        key: "flake:garden/app#41:unit",
        as: { kind: "flake", team: "team-garden" },
        title: "Flaky unit test",
        description: "It failed once.",
      },
      after: CHANGES,
    },
  ];

  calls.forEach(({ call, input, after }) => {
    test(`${call} is cancelled by its signal: a Linear request still open when the call is dropped is let go`, async () => {
      const b = bench(TOKEN_TEXT);
      b.http.respondNever("POST", LINEAR);
      const calling = b.tend.call(call, input);
      await quiet();
      b.g.clock.advance(TOOL_DEADLINE_MS);
      const answer = await calling;
      expect(kindOf(answer)).toBe("unreachable");
      expect(why(answer)).toStartWith(
        `${call} did not answer within 60 s, so it was cancelled. ${after}`,
      );
      expect(b.g.clock.pending()).toEqual([]);
      expect(asked(b)).toHaveLength(1);
    });
  });

  test("a filing dropped mid-send is sent again by the next filing of its key once the dropped call is past its deadline", async () => {
    const b = bench(TOKEN_TEXT);
    const filing = {
      key: "flake:garden/app#41:unit",
      as: { kind: "flake", team: "team-garden" },
      title: "Flaky unit test",
      description: "It failed once.",
    };
    b.http.respondNever("POST", LINEAR);
    const dropped = b.tend.call("tickets.file", filing);
    await quiet();
    b.g.clock.advance(TOOL_DEADLINE_MS);
    await dropped;
    data(b, { viewer: { organization: { id: "org-garden" } } });
    data(b, { issue: null });
    data(b, {
      issueCreate: {
        success: true,
        issue: { id: "issue-31", identifier: "GAR-31" },
      },
    });
    expect(field(await b.tend.call("tickets.file", filing), "ticket")).toBe(
      "GAR-31",
    );
    expect(asked(b)).toHaveLength(4);
  });
});
