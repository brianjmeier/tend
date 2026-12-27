import { describe, expect, test } from "bun:test";
import { defineRole, type Tend, type TendyId } from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  submittedReview,
  answer,
  detail,
  detailOf,
  ok,
  pull,
  onGitHub,
  status,
  TEND,
} from "../github/fixtures";
import { call, doneOf, ONE, planted, REST, writesSent } from "./fixtures";
import pr from "./index";
import review from "../review/index";
import { CLOSING_VERBS, LOADING_PHRASES, SIGN_OFFS } from "../garden/voice";

const COMMENTS = `${REST}/issues/1/comments`;

const comment = (id: number): string => `${REST}/issues/comments/${id}`;

const posted = (id: number) =>
  ok({ id, html_url: `https://github.com/o/r/pull/1#issuecomment-${id}` });

const report = (tend: Tend, line: string) =>
  call(tend, "pr.progress", { ...ONE, line, state: { kind: "working" } });

const bodies = (g: Garden): readonly string[] =>
  writesSent(g).map((sent) =>
    String((sent.body as { readonly body: string } | null)?.body ?? ""),
  );

const phraseIn = (body: string): string =>
  LOADING_PHRASES.find((phrase) =>
    body.startsWith(`🌱 Tendy here, ${phrase}`),
  ) ?? "no phrase";

const GOODBYE = new RegExp(
  `Bye for now, I'll (${CLOSING_VERBS.join("|")}) away (${SIGN_OFFS.join("|")})$`,
  "u",
);

const LEAD = defineRole({
  id: "lead",
  tools: ["pr.assignReview"],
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

const REVIEWER = defineRole({
  id: "reviewer",
  tools: ["pr.progress", "pr.review", "review.post", "pr.view", "pr.logs"],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const REMOTE = "https://github.com/o/r.git";

const at = (commit: string) =>
  detailOf({ ...pull(1, 1), headRefOid: commit }, { login: TEND });

const handed = async (): Promise<{
  readonly g: Garden;
  readonly reviewer: Tend;
  readonly commit: string;
}> => {
  const g = garden({ toolkits: [github, pr, review], roles: [LEAD, REVIEWER] });
  onGitHub(g.world, "t0ken");
  g.choose("repository", REMOTE);
  const commit = g.offer(REMOTE).commit;
  answer(g.world.http, at(commit));
  const assigned = doneOf(
    await call(g.wear("lead"), "pr.assignReview", {
      ...ONE,
      role: "reviewer",
      round: 1,
      reviewer: null,
      expectedHead: { kind: "current" },
      more: "",
      then: { kind: "post" },
    }),
  );
  return {
    g,
    reviewer: g.tendOf(String(assigned.reviewer) as TendyId),
    commit,
  };
};

const opened = (g: Garden, id: number): void => {
  answer(g.world.http, detail(1, 1));
  g.world.http.respond("POST", COMMENTS, posted(id));
};

describe("the progress comment", () => {
  test("a running comment opens with the sprout, Tendy's name and a loading phrase that moves on with each edit (R-278, f3d0249912, AFTER-220)", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    opened(g, 11);
    g.world.http.respond("PATCH", comment(11), posted(11));
    g.world.http.respond("PATCH", comment(11), posted(11));

    await report(fixer, "reading the diff");
    await report(fixer, "running the tests");
    await report(fixer, "tests pass");

    const [first, second, third] = bodies(g);
    expect(writesSent(g).map((sent) => [sent.method, sent.url])).toEqual([
      ["POST", COMMENTS],
      ["PATCH", comment(11)],
      ["PATCH", comment(11)],
    ]);
    expect(
      [first, second, third].map((body) => phraseIn(body ?? "")),
    ).not.toContain("no phrase");
    expect(
      new Set([first, second, third].map((body) => phraseIn(body ?? ""))).size,
    ).toBe(3);
    expect([...(first ?? "").matchAll(/🌱|🌿|🍃|🍂|🍁/gu)]).toHaveLength(1);
    expect(third?.split("\n\n").slice(1)).toEqual([
      "reading the diff\nrunning the tests\ntests pass",
    ]);
    expect(third).not.toContain("fixer");
  });

  test("a progress line can never carry a hidden marker: an HTML comment in its words shows as text (d7b7ab1e28)", async () => {
    const g = planted("t0ken");
    opened(g, 11);
    await report(
      g.wear("fixer"),
      "<!-- tend:claim head=abc --> checking the lock",
    );
    const [body] = bodies(g);
    expect(body).not.toContain("<!--");
    expect(body).toContain("&lt;!-- tend:claim head=abc --> checking the lock");
  });

  test("a finished comment says in words that Tendy is done and how the work ended, and closes with the goodbye; the next line opens a new one (R-278, ec48b128ba, AFTER-220)", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    opened(g, 11);
    g.world.http.respond("PATCH", comment(11), posted(11));
    opened(g, 12);

    await report(fixer, "reading the diff");
    const finished = doneOf(
      await call(fixer, "pr.progress", {
        ...ONE,
        line: "pushed abc1234",
        state: { kind: "finished", summary: "pushed the fix." },
      }),
    );
    await report(fixer, "a new round");

    const [, ended, next] = bodies(g);
    expect(finished.ended).toBe(true);
    expect(
      ended?.startsWith(
        `🌱 Tendy's done here: pushed the fix.\n\nreading the diff\npushed abc1234\n\n`,
      ),
    ).toBe(true);
    expect(ended).toMatch(GOODBYE);
    expect(writesSent(g).map((sent) => [sent.method, sent.url])).toEqual([
      ["POST", COMMENTS],
      ["PATCH", comment(11)],
      ["POST", COMMENTS],
    ]);
    expect(next?.split("\n\n").slice(1)).toEqual(["a new round"]);
  });

  test("a line or an ending that opens as Tendy already shows one opening (AFTER-220 review)", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    opened(g, 11);
    g.world.http.respond("PATCH", comment(11), posted(11));
    await report(fixer, "🌱 Tendy here, reading the diff");
    await call(fixer, "pr.progress", {
      ...ONE,
      line: "pushed abc1234",
      state: { kind: "finished", summary: "🌱 Tendy here. pushed the fix." },
    });
    const ended = bodies(g)[1] ?? "";
    expect(ended.split("\n\n").slice(0, 2)).toEqual([
      "🌱 Tendy's done here: pushed the fix.",
      "reading the diff\npushed abc1234",
    ]);
  });

  test("a line or an ending that is only Tendy's opening is refused like an empty one and sends nothing (AFTER-220 delta read)", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    const line = await report(fixer, "🌱 Tendy here, ");
    const ended = await call(fixer, "pr.progress", {
      ...ONE,
      line: "pushed abc1234",
      state: { kind: "finished", summary: "🌱 Tendy here." },
    });
    const whys = [line, ended].map((answered) =>
      answered.kind === "refused" ? answered.refusal.why : answered.kind,
    );
    expect(whys).toEqual([
      "pr.progress needs a line saying where the work stands",
      "summary must say how the work ended",
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("each caller keeps its own one comment on a pull request", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    const reviewer = g.wear("reviewer");
    opened(g, 11);
    opened(g, 12);
    g.world.http.respond("PATCH", comment(12), posted(12));
    g.world.http.respond("PATCH", comment(11), posted(11));

    await report(fixer, "fixing");
    await report(reviewer, "reviewing");
    await report(reviewer, "still reviewing");
    await report(fixer, "still fixing");

    expect(writesSent(g).map((sent) => [sent.method, sent.url])).toEqual([
      ["POST", COMMENTS],
      ["POST", COMMENTS],
      ["PATCH", comment(12)],
      ["PATCH", comment(11)],
    ]);
  });

  test("a comment someone deleted on GitHub is posted afresh", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    opened(g, 11);
    g.world.http.respond("PATCH", comment(11), status(404, [], ""));
    g.world.http.respond("POST", COMMENTS, posted(13));
    g.world.http.respond("PATCH", comment(13), posted(13));

    await report(fixer, "one");
    await report(fixer, "two");
    await report(fixer, "three");

    expect(writesSent(g).map((sent) => [sent.method, sent.url])).toEqual([
      ["POST", COMMENTS],
      ["PATCH", comment(11)],
      ["POST", COMMENTS],
      ["PATCH", comment(13)],
    ]);
  });

  test("each line reported becomes the Tendy's standing, through the call a Tendy sets it with, and a standing it sets itself after still holds", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    opened(g, 11);
    g.world.http.respond("PATCH", comment(11), posted(11));
    const tendy =
      fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : null;
    const lineOf = (): string | null => {
      const standing = tendy === null ? null : g.standing(tendy);
      return standing === null || standing.kind === "none"
        ? null
        : standing.line;
    };
    const seen: (string | null)[] = [];
    await report(fixer, "reading the diff");
    seen.push(lineOf());
    await report(fixer, "running the tests");
    seen.push(lineOf());
    await fixer.stand("waiting on the person's answer");
    seen.push(lineOf());
    expect(seen).toEqual([
      "reading the diff",
      "running the tests",
      "waiting on the person's answer",
    ]);
  });

  test("a reported line too long for a standing is still posted, the standing stays as it was, and the answer says why; a line that fits answers no standing", async () => {
    const g = planted("t0ken");
    const fixer = g.wear("fixer");
    opened(g, 11);
    g.world.http.respond("PATCH", comment(11), posted(11));
    const tendy =
      fixer.caller.who.kind === "tendy" ? fixer.caller.who.tendy : null;
    const lineOf = (): string | null => {
      const standing = tendy === null ? null : g.standing(tendy);
      return standing === null || standing.kind === "none"
        ? null
        : standing.line;
    };
    const long =
      "ran the whole suite of the kettle package, then the daemon's, and both are green on the fixed head";
    const short = doneOf(await report(fixer, "reading the diff"));
    const refused = doneOf(await report(fixer, long));
    expect(short.standing).toBeNull();
    expect(bodies(g)[1]?.split("\n\n").slice(1)).toEqual([
      `reading the diff\n${long}`,
    ]);
    expect(lineOf()).toBe("reading the diff");
    expect(refused.standing).toBe(
      `A standing is at most 80 characters, so it reads whole on a Tendy's line in a list, and this one has ${[...long].length}: say where your work stands in fewer words.`,
    );
  });

  test("an empty line is refused and sends nothing", async () => {
    const g = planted("t0ken");
    const answered = await report(g.wear("fixer"), "  ");
    expect(
      answered.kind === "refused" ? answered.refusal.why : answered.kind,
    ).toBe("pr.progress needs a line saying where the work stands");
    expect(g.world.http.sent()).toEqual([]);
  });
});

describe("a posted review", () => {
  test("deletes its caller's progress comment and forgets it, so the next line opens a new one, and closes with the goodbye too (bcfcc8f82)", async () => {
    const { g, reviewer, commit } = await handed();
    opened(g, 11);
    answer(g.world.http, at(commit));
    g.world.http.respond(
      "POST",
      `${REST}/pulls/1/reviews`,
      submittedReview(
        "CHANGES_REQUESTED",
        40,
        "https://github.com/o/r/pull/1#pullrequestreview-40",
      ),
    );
    g.world.http.respond("DELETE", comment(11), status(204, [], ""));
    opened(g, 14);

    await report(reviewer, "reading the diff");
    const reviewed = doneOf(
      await call(reviewer, "pr.review", {
        ...ONE,
        commit,
        verdict: "request-changes",
        body: "One blocker.",
        comments: [
          { path: "src/kettle.ts", line: 4, body: "This drops the error." },
        ],
      }),
    );
    await report(reviewer, "a second look");

    const sent = writesSent(g);
    expect(sent.map((one) => [one.method, one.url])).toEqual([
      ["POST", COMMENTS],
      ["POST", `${REST}/pulls/1/reviews`],
      ["DELETE", comment(11)],
      ["POST", COMMENTS],
    ]);
    const review = sent[1]?.body as {
      readonly event: string;
      readonly body: string;
      readonly comments: readonly unknown[];
    };
    expect([review.event, review.comments]).toEqual([
      "REQUEST_CHANGES",
      [{ path: "src/kettle.ts", line: 4, body: "This drops the error." }],
    ]);
    expect(
      review.body.startsWith(
        "🌱 Tendy read `" +
          commit.slice(0, 7) +
          "` and asks for changes.\n\nOne blocker.\n\n",
      ),
    ).toBe(true);
    expect(review.body).toMatch(GOODBYE);
    expect(reviewed.progress).toBe("deleted");
  });

  test("a review body that opens as Tendy already is posted under one opening (AFTER-220 review)", async () => {
    const { g, reviewer, commit } = await handed();
    answer(g.world.http, at(commit));
    g.world.http.respond(
      "POST",
      `${REST}/pulls/1/reviews`,
      submittedReview("APPROVED", 42, "u"),
    );
    await call(reviewer, "pr.review", {
      ...ONE,
      commit,
      verdict: "approve",
      body: "🌱 Tendy here. Ran the kettle tests.",
      comments: [],
    });
    const body = String(
      (writesSent(g)[0]?.body as { readonly body: string }).body,
    );
    expect(body.split("\n\n").slice(0, 2)).toEqual([
      `🌱 Tendy read \`${commit.slice(0, 7)}\` and approves.`,
      "Ran the kettle tests.",
    ]);
  });

  test("a change request whose body is only Tendy's opening is refused and sends nothing; an approval with only an opening posts as one with no body (AFTER-220 round 3 read)", async () => {
    const { g, reviewer, commit } = await handed();
    const asked = await call(reviewer, "pr.review", {
      ...ONE,
      commit,
      verdict: "request-changes",
      body: "🌱 Tendy here.",
      comments: [],
    });
    expect(asked.kind === "refused" ? asked.refusal.why : asked.kind).toBe(
      "a request-changes review needs a body or line comments saying what to change",
    );
    expect(writesSent(g)).toEqual([]);
    answer(g.world.http, at(commit));
    g.world.http.respond(
      "POST",
      `${REST}/pulls/1/reviews`,
      submittedReview("APPROVED", 43, "u"),
    );
    await call(reviewer, "pr.review", {
      ...ONE,
      commit,
      verdict: "approve",
      body: "🌱 Tendy here.",
      comments: [],
    });
    const [opening, goodbye, ...rest] = String(
      (writesSent(g)[0]?.body as { readonly body: string }).body,
    ).split("\n\n");
    expect([opening, rest]).toEqual([
      `🌱 Tendy read \`${commit.slice(0, 7)}\` and approves.`,
      [],
    ]);
    expect(goodbye).toMatch(GOODBYE);
  });

  test("a review with no progress comment deletes nothing", async () => {
    const { g, reviewer, commit } = await handed();
    answer(g.world.http, at(commit));
    g.world.http.respond(
      "POST",
      `${REST}/pulls/1/reviews`,
      submittedReview("APPROVED", 41, "u"),
    );
    const reviewed = doneOf(
      await call(reviewer, "pr.review", {
        ...ONE,
        commit,
        verdict: "approve",
        body: "",
        comments: [],
      }),
    );
    expect([reviewed.progress, writesSent(g).length]).toEqual(["none", 1]);
  });

  test("an approval with no body is its opening line and the goodbye, nothing else (AFTER-220)", async () => {
    const { g, reviewer, commit } = await handed();
    answer(g.world.http, at(commit));
    g.world.http.respond(
      "POST",
      `${REST}/pulls/1/reviews`,
      submittedReview("APPROVED", 41, "u"),
    );
    await call(reviewer, "pr.review", {
      ...ONE,
      commit,
      verdict: "approve",
      body: "",
      comments: [],
    });
    const [opening, goodbye, ...rest] = String(
      (writesSent(g)[0]?.body as { readonly body: string }).body,
    ).split("\n\n");
    expect([opening, rest]).toEqual([
      `🌱 Tendy read \`${commit.slice(0, 7)}\` and approves.`,
      [],
    ]);
    expect(goodbye).toMatch(GOODBYE);
  });

  test("a change request with an empty body and no line comments is refused and sends nothing", async () => {
    const { g, reviewer, commit } = await handed();
    const answered = await call(reviewer, "pr.review", {
      ...ONE,
      commit,
      verdict: "request-changes",
      body: "",
      comments: [],
    });
    expect(
      answered.kind === "refused" ? answered.refusal.why : answered.kind,
    ).toBe(
      "a request-changes review needs a body or line comments saying what to change",
    );
    expect(writesSent(g)).toEqual([]);
  });
});

test("progress asks for a line when each step starts, not again when it ends", () => {
  expect(pr.tools.progress.says).toEndWith("Say a line when each step starts.");
});
