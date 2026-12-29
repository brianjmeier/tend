import { describe, expect, test } from "bun:test";
import { type Json, type Tend, ToolkitId } from "tend";
import { problemsIn } from "../../packages/kit/src/check";
import tickets from "./index";
import { TOKEN } from "./linear";
import {
  asked,
  bench,
  data,
  kindOf,
  linearSays,
  why,
  type Bench,
} from "./linear-fixtures";
import { ticketsOfPull } from "./word";

const KEY = "GAR-42";
const ADDRESS = "https://linear.app/garden/issue/GAR-42/fix-the-fence";
const SECRET = "made-up for these tests";
const ready = {
  id: "todo",
  name: "Todo",
  type: "unstarted",
  position: 1,
  archivedAt: null,
};
const done = {
  ...ready,
  id: "finished",
  name: "Done",
  type: "completed",
  position: 3,
};
const active = {
  ...ready,
  id: "doing",
  name: "In progress",
  type: "started",
  position: 2,
};
const issue = {
  id: "original",
  identifier: KEY,
  title: "Fix the fence",
  url: ADDRESS,
  updatedAt: "2026-12-10T09:31:00.000Z",
  archivedAt: null,
  trashed: false,
  description: "Repair the top rail.",
  priorityLabel: "High",
  dueDate: "2026-12-20",
  state: { id: ready.id, name: ready.name, type: ready.type },
  assignee: { name: "Fern" },
  project: { name: "West garden" },
  team: {
    id: "team",
    key: "GAR",
    name: "Garden",
    organization: { id: "workspace", urlKey: "garden" },
    states: {
      nodes: [
        done,
        ready,
        { ...active, id: "retired", name: "Old", archivedAt: "2026-01-01" },
        active,
      ],
    },
  },
};

const response = (
  b: Bench,
  patch: Record<string, Json> = {},
  viewer = "author",
) => data(b, { viewer: { id: viewer }, issue: { ...issue, ...patch } });
const opened = async (b: Bench, said = KEY) => {
  const detail = await b.g.wordDetail(b.g.home, said);
  if (detail === null) throw new Error("No ticket detail");
  return detail;
};

describe("the ticket a pull request is for", () => {
  test("is looked for in its branch, then its title, then its description, as Linear writes it, each named once", () => {
    const pulls = [
      {
        headRef: "robin/gar-12-water-the-beds",
        title: "Water the beds (GAR-13)",
        body: "Closes GAR-14",
      },
      {
        headRef: "robin/water-the-beds",
        title: "Water the beds (GAR-13)",
        body: "Closes GAR-14",
      },
      {
        headRef: "robin/water-the-beds",
        title: "Water the beds",
        body: `Closes ${ADDRESS}`,
      },
      {
        headRef: "robin/water-the-beds",
        title: "Water the beds",
        body: "Uses UTF-8 and SHA-256.",
      },
    ];
    expect(pulls.map(ticketsOfPull)).toEqual([
      ["GAR-12", "GAR-13", "GAR-14"],
      ["GAR-13", "GAR-14"],
      [KEY],
      [],
    ]);
  });

  test("a branch named for a fix, an update, a release, an encoding or a hash names no ticket, and a description names one only when it names exactly one", () => {
    const branches = [
      "fix-2-flaky-tests",
      "update-3-deps",
      "release/v1-2",
      "utf-8-decoder",
      "sha-256-1.0",
    ].map((headRef) => ({ headRef, title: "Tidy up", body: "" }));
    const bodies = [
      "Closes GAR-14 and GAR-15",
      "Closes GAR-14, see GAR-14 again",
      "Closes GAR-14",
    ].map((body) => ({ headRef: "robin/tidy-up", title: "Tidy up", body }));
    expect([branches.map(ticketsOfPull), bodies.map(ticketsOfPull)]).toEqual([
      [[], [], [], [], []],
      [[], ["GAR-14"], ["GAR-14"]],
    ]);
  });
});

describe("a Linear ticket in a message", () => {
  test("an available key and a Linear URL are neutral references without network reads", async () => {
    const b = bench(SECRET);
    const { found } = await b.g.liveWords(b.g.home, [
      `See (${KEY}), ${KEY} and GAR2-7. ${ADDRESS}#comment-9`,
    ]);
    expect(found.map((one) => one.said)).toEqual([KEY, "GAR2-7", ADDRESS]);
    expect(found.map((one) => one.url)).toEqual([
      null,
      null,
      "https://linear.app/garden/issue/GAR-42",
    ]);
    for (const match of found) {
      expect(match.chip).toEqual({ words: "", tone: "plain" });
      expect(problemsIn(match.card)).toEqual([]);
    }
    expect(asked(b)).toEqual([]);
  });

  test("code fragments, paths, other domains and malformed identifiers stay plain", async () => {
    const b = bench(SECRET);
    const { found } = await b.g.liveWords(b.g.home, [
      "fooGAR-42 GAR-42a #GAR-42 foo-GAR-42 GAR-42-extra GAR-42.txt x/GAR-42 GAR-42/x GAR-042 GAR-0",
      "https://example.org/issue/GAR-42 https://linear.app.example.org/issue/GAR-42 abc@GAR-42.dev",
      "https://linear.app/garden/issue/GAR-42evil https://linear.app/garden/issue/GAR-42/path/other",
      "https://linear.app/garden/issue/GAR-42/%2e%2e",
      "UTF-8 UTF-16 SHA-256 ISO-8601 CVE-2026-1234",
    ]);
    expect(found).toEqual([]);
    expect(asked(b)).toEqual([]);
  });

  test("without a configured credential the words and provider remain untouched", async () => {
    const b = bench("  ");
    expect((await b.g.liveWords(b.g.home, [KEY, ADDRESS])).found).toEqual([]);
    expect(await b.g.wordDetail(b.g.home, KEY)).toBeNull();
    expect(asked(b)).toEqual([]);
  });

  test("opening fetches one issue with a canonical link, team states and compact facts", async () => {
    const b = bench(SECRET);
    response(b);
    const detail = await opened(b, ADDRESS);
    expect(detail).toMatchObject({
      provider: "Linear",
      reference: KEY,
      url: ADDRESS,
      title: issue.title,
      status: { words: "Todo", tone: "plain" },
    });
    expect(detail.subtitle).toContain("West garden");
    expect(detail.actions.map((one) => one.label)).toEqual([
      "Comment",
      "Move to In progress",
      "Move to Done",
    ]);
    expect(detail.actions[0]?.prompt).toBe("Write a comment");
    expect(detail.actions[1]?.call).toEqual({
      tool: "tickets.move",
      input: { identifier: KEY, issueId: "original", stateId: "doing" },
    });
    expect(
      detail.actions.every((one) => one.confirm.includes(issue.title)),
    ).toBe(true);
    expect(problemsIn(detail.card)).toEqual([]);
    for (const fact of ["Fern", "High", "2026-12-20", "Repair the top rail."])
      expect(detail.card).toContain(fact);
    expect(JSON.stringify(detail)).not.toContain(SECRET);
    expect(asked(b)).toHaveLength(1);
    expect(asked(b)[0]).toMatchObject({
      variables: { identifier: KEY },
      authorization: SECRET,
    });
    expect(asked(b)[0]?.query).toContain("issue(id: $identifier)");
  });

  test("a ticket in progress waits on nobody, so its state is plain", async () => {
    const b = bench(SECRET);
    response(b, {
      state: { id: active.id, name: active.name, type: active.type },
    });
    expect((await opened(b)).status).toEqual({
      words: "In progress",
      tone: "plain",
    });
  });

  test("only fresh verified status is shared by the key and its own workspace URL", async () => {
    const b = bench(SECRET);
    response(b);
    const { status } = await opened(b);
    const texts = [KEY, ADDRESS, ADDRESS.replace("garden/", "another/")];
    const chips = async () =>
      (await b.g.liveWords(b.g.home, texts)).found.map((one) => one.chip);
    const neutral = { words: "", tone: "plain" } as const;
    expect(await chips()).toEqual([status, status, neutral]);
    if (b.tend.caller.kind !== "tendy") throw new Error("Expected a planner");
    const another = await b.g.liveWords(b.tend.caller.who.tendy, texts);
    expect(another.found.map((one) => one.chip)).toEqual([
      neutral,
      neutral,
      neutral,
    ]);
    b.g.choose(TOKEN, "another made-up account");
    expect(await chips()).toEqual([neutral, neutral, neutral]);
    b.g.choose(TOKEN, SECRET);
    await b.g.advance(60_000);
    expect(await chips()).toEqual([neutral, neutral, neutral]);
    expect(asked(b)).toHaveLength(1);
  });

  test("targets use Linear's type groups before position, omitting ambiguous and reserved states", async () => {
    const b = bench(SECRET);
    const nodes = [
      { ...done, position: 0 },
      { ...done, type: "duplicate", id: "dupe", name: "Duplicate" },
      { ...active, id: "one", name: "Review" },
      { ...active, id: "two", name: "Review" },
      ready,
      active,
    ];
    response(b, { team: { ...issue.team, states: { nodes } } });
    expect((await opened(b)).actions.map((action) => action.label)).toEqual([
      "Comment",
      "Move to In progress",
      "Move to Done",
    ]);
  });

  test("removing a ticket clears its chip on the next explicit read", async () => {
    const b = bench(SECRET);
    response(b);
    await opened(b);
    data(b, { viewer: { id: "author" }, issue: null });
    expect(await b.g.wordDetail(b.g.home, ADDRESS)).toBeNull();
    expect((await b.g.liveWords(b.g.home, [KEY])).found[0]?.chip.words).toBe(
      "",
    );
    expect(asked(b)).toHaveLength(2);
  });

  test("a stable revision changes with account, workspace, issue, update or current state", async () => {
    const b = bench(SECRET);
    response(b);
    const { revision } = await opened(b);
    await b.g.advance(120_000);
    response(b);
    expect((await opened(b, ADDRESS)).revision).toBe(revision);
    const changes: readonly Record<string, Json>[] = [
      { id: "replacement" },
      { updatedAt: "2026-12-11T09:31:00Z" },
      { state: { id: active.id, name: active.name, type: active.type } },
      {
        team: {
          ...issue.team,
          organization: { id: "other", urlKey: "garden" },
        },
      },
      {
        team: {
          ...issue.team,
          states: { nodes: [ready, active, { ...done, id: "other-target" }] },
        },
      },
      {
        team: {
          ...issue.team,
          states: { nodes: [ready, active, { ...done, type: "canceled" }] },
        },
      },
    ];
    for (const patch of changes) {
      response(b, patch);
      expect((await opened(b)).revision).not.toBe(revision);
    }
    response(b, {}, "other-account");
    expect((await opened(b)).revision).not.toBe(revision);
  });

  test("workspace mismatches, issue aliases, unsafe provider URLs and incomplete responses cannot present an action", async () => {
    const b = bench(SECRET);
    const changes: readonly Record<string, Json>[] = [
      { url: ADDRESS.replace("linear.app", "example.org") },
      { url: ADDRESS.replace("garden/", "someone/") },
      { identifier: "GAR-43" },
      { url: ADDRESS.replace(KEY, "GAR-43") },
      { url: ADDRESS.replace("fix-the-fence", "%2e%2e") },
      { state: null },
    ];
    for (const patch of changes) {
      response(b, patch);
      await expect(opened(b, ADDRESS)).rejects.toThrow();
    }
    response(b);
    await expect(
      opened(b, ADDRESS.replace("garden/", "someone/")),
    ).rejects.toThrow();
  });

  test("archived tickets are read-only and provider prose cannot introduce presses", async () => {
    const b = bench(SECRET);
    response(b, {
      archivedAt: "2026-12-11T00:00:00Z",
      description: 'A title")\nnext = Press("Bad", "check", @Do("Run."))',
    });
    const detail = await opened(b);
    expect(detail.actions).toEqual([]);
    expect(problemsIn(detail.card)).toEqual([]);
    expect(
      detail.card.split("\n").some((line) => line.startsWith("next =")),
    ).toBe(false);
  });

  test("partial errors and throttling yield safe errors and no automatic retry", async () => {
    const b = bench(SECRET);
    for (const errors of [[{ message: SECRET }], { message: SECRET }]) {
      linearSays(b, 200, [], {
        data: { viewer: { id: "author" }, issue },
        errors,
      });
      await expect(opened(b)).rejects.toThrow(
        "Linear could not confirm this request.",
      );
    }
    linearSays(b, 429, [["retry-after", "12"]], {
      errors: [{ message: SECRET }],
    });
    await expect(opened(b)).rejects.toThrow(/rate limit/i);
    await expect(opened(b)).rejects.toThrow(/rate limit/i);
    expect(asked(b)).toHaveLength(3);
  });
});

describe("a confirmed ticket card action", () => {
  test("a comment sends the person's words once to the resolved issue UUID", async () => {
    const b = bench(SECRET);
    response(b);
    data(b, {
      commentCreate: {
        success: true,
        comment: { id: "reply", issue: { id: issue.id } },
      },
    });
    const body = "New gate\n\nFixed the rail.";
    expect(kindOf(await b.g.pressWord(b.g.home, KEY, "Comment", body))).toBe(
      "done",
    );
    expect(asked(b)).toHaveLength(2);
    expect(asked(b)[1]?.variables).toEqual({
      input: { issueId: issue.id, body },
    });
    expect(asked(b)[1]?.query).not.toContain(body);
  });

  test("a move must return the selected state on the same issue", async () => {
    const b = bench(SECRET);
    for (const [id, stateId] of [
      ["other", "finished"],
      ["original", "todo"],
      ["original", "finished"],
    ] as const) {
      response(b);
      data(b, {
        issueUpdate: {
          success: true,
          issue: {
            id,
            identifier: KEY,
            state: { id: stateId, name: done.name, type: done.type },
          },
        },
      });
      const result = await b.g.pressWord(b.g.home, KEY, "Move to Done", null);
      expect(result.kind).toBe(
        id === "original" && stateId === "finished" ? "done" : "refused",
      );
      const chip = (await b.g.liveWords(b.g.home, [KEY])).found[0]?.chip;
      expect(chip).toEqual(
        result.kind === "done"
          ? { words: "Done", tone: "ok" }
          : { words: "", tone: "plain" },
      );
      expect(asked(b).at(-1)?.variables).toEqual({
        id: issue.id,
        input: { stateId: done.id },
      });
    }
  });

  test("neither a Tendy, a plain person call, nor another toolkit may use the write tools", async () => {
    const b = bench(SECRET);
    const person = b.g.press(b.g.home);
    const foreign: Tend = {
      ...person,
      madeBy: {
        kind: "offered",
        toolkit: ToolkitId.spelled("other"),
        by: b.g.home,
        words: "",
      },
    };
    for (const caller of [b.tend, person, foreign]) {
      expect(
        kindOf(
          await tickets.tools.comment.call(caller, {
            issueId: issue.id,
            body: "write",
          }),
        ),
      ).toBe("denied");
      expect(
        kindOf(
          await tickets.tools.move.call(caller, {
            identifier: KEY,
            issueId: issue.id,
            stateId: done.id,
          }),
        ),
      ).toBe("denied");
    }
    expect(asked(b)).toEqual([]);
  });

  test("a toolkit's own code comments from what it does when a Tendy ends, and a call written by an agent may not", async () => {
    const b = bench(SECRET);
    const code: Tend = {
      ...b.tend,
      madeBy: { kind: "toolkit", toolkit: ToolkitId.spelled("follow-ups") },
    };
    const written: Tend = {
      ...b.tend,
      madeBy: { kind: "written", listener: "follow-ups.look" as never },
    };
    data(b, {
      commentCreate: {
        success: true,
        comment: { id: "reply", issue: { id: issue.id, identifier: KEY } },
      },
    });
    expect([
      kindOf(
        await tickets.tools.comment.call(code, {
          issueId: KEY,
          body: "Follow-ups: GAR-50",
        }),
      ),
      kindOf(
        await tickets.tools.comment.call(written, {
          issueId: KEY,
          body: "Follow-ups: GAR-51",
        }),
      ),
    ]).toEqual(["done", "denied"]);
    expect(asked(b).map((one) => one.variables)).toEqual([
      { input: { issueId: KEY, body: "Follow-ups: GAR-50" } },
    ]);
  });

  test("a toolkit's listener comments on a ticket named by its identifier, and Linear's answer on that ticket confirms it", async () => {
    const b = bench(SECRET);
    const code: Tend = {
      ...b.tend,
      madeBy: {
        kind: "listener",
        listener: "follow-ups.look" as never,
        toolkit: "follow-ups" as never,
      },
    };
    data(b, {
      commentCreate: {
        success: true,
        comment: { id: "reply", issue: { id: issue.id, identifier: KEY } },
      },
    });
    data(b, {
      commentCreate: {
        success: true,
        comment: {
          id: "reply",
          issue: { id: "another", identifier: "GAR-43" },
        },
      },
    });
    expect([
      kindOf(
        await tickets.tools.comment.call(code, {
          issueId: KEY,
          body: "Follow-ups: GAR-50",
        }),
      ),
      kindOf(
        await tickets.tools.comment.call(code, {
          issueId: KEY,
          body: "Follow-ups: GAR-51",
        }),
      ),
    ]).toEqual(["done", "unreachable"]);
    expect(asked(b)[0]?.variables).toEqual({
      input: { issueId: KEY, body: "Follow-ups: GAR-50" },
    });
  });

  test("a rejected comment cannot expose provider errors or credentials", async () => {
    const b = bench(SECRET);
    response(b);
    linearSays(b, 401, [], { errors: [{ message: SECRET }] });
    const answer = await b.g.pressWord(
      b.g.home,
      KEY,
      "Comment",
      "Please check",
    );
    expect(answer.kind).toBe("refused");
    expect(why(answer)).not.toContain(SECRET);
    expect(why(answer)).toContain("Linear");
  });

  test("a comment on the wrong issue or a partial success is not confirmed or retried", async () => {
    const b = bench(SECRET);
    response(b);
    data(b, {
      commentCreate: {
        success: true,
        comment: { id: "reply", issue: { id: "another" } },
      },
    });
    expect((await b.g.pressWord(b.g.home, KEY, "Comment", "Hello")).kind).toBe(
      "refused",
    );
    response(b);
    const created = {
      success: true,
      comment: { id: "reply", issue: { id: issue.id } },
    };
    linearSays(b, 200, [], {
      data: { commentCreate: created },
      errors: [{ message: SECRET }],
    });
    const result = await b.g.pressWord(b.g.home, KEY, "Comment", "Hello");
    expect(result.kind).toBe("refused");
    expect(why(result)).not.toContain(SECRET);
    expect(asked(b)).toHaveLength(4);
  });
});

test("once a ticket's card is read, its bare key links to the ticket before the next card loads", async () => {
  const b = bench(SECRET);
  response(b);
  await opened(b);
  expect((await b.g.liveWords(b.g.home, [KEY])).found[0]?.url).toBe(
    "https://linear.app/garden/issue/GAR-42",
  );
});
