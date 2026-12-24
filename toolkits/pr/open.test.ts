import { describe, expect, test } from "bun:test";
import type { Json } from "tend";
import type { Garden } from "tend/testing";

import {
  answer,
  kindOf,
  ok,
  status,
  why,
  type Answered,
} from "../github/fixtures";
import pr from "./index";
import {
  call,
  doneOf,
  missingRepository,
  planted,
  REST,
  writesSent,
} from "./fixtures";
import { BODY_LIMIT } from "./send";

const PULLS = `${REST}/pulls`;

const HEAD_SHA = "d".repeat(40);

const OPENED = {
  number: 12,
  html_url: "https://github.com/o/r/pull/12",
  head: { sha: HEAD_SHA },
};

const ASKED = {
  owner: "o",
  repo: "r",
  head: "robin/kettle",
  base: "main",
  title: "Teach the kettle to sing",
  body: "It sings when the water boils.",
};

type Open = {
  readonly number: number;
  readonly url: string;
  readonly isCrossRepository: boolean;
};

const looked = (
  branches: { readonly head: boolean; readonly base: boolean },
  open: readonly Open[],
): Answered =>
  ok({
    data: {
      rateLimit: { cost: 1, remaining: 3999, resetAt: "2026-01-05T10:00:00Z" },
      repository: {
        head: branches.head ? { name: "robin/kettle" } : null,
        base: branches.base ? { name: "main" } : null,
        pullRequests: { nodes: open },
      },
    },
  });

const BOTH = { head: true, base: true };

const asBuilder = (g: Garden, input: Json) =>
  call(g.wear("fixer"), "pr.open", input);

const posts = (g: Garden) => writesSent(g).filter((sent) => sent.url === PULLS);

describe("pr.open", () => {
  test("opens a draft from the head branch into the base, sending the title and the body, and answers its number, link and head commit", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked(BOTH, []));
    g.world.http.respond("POST", PULLS, ok(OPENED));
    const done = doneOf(await asBuilder(g, ASKED));
    expect(done).toEqual({
      number: 12,
      url: "https://github.com/o/r/pull/12",
      head: HEAD_SHA,
    });
    expect(posts(g)).toEqual([
      {
        method: "POST",
        url: PULLS,
        body: {
          title: ASKED.title,
          head: "robin/kettle",
          base: "main",
          body: ASKED.body,
          draft: true,
        },
      },
    ]);
  });

  test("is a write, so Safety judges it", () => {
    expect(
      (pr.tools as { readonly [name: string]: { readonly onlyReads: boolean } })
        .open?.onlyReads,
    ).toBe(false);
  });

  test("clips the body as other bodies are clipped", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked(BOTH, []));
    g.world.http.respond("POST", PULLS, ok(OPENED));
    await asBuilder(g, { ...ASKED, body: "x".repeat(BODY_LIMIT + 10) });
    const sent = String((posts(g)[0]?.body as { readonly body: Json }).body);
    expect([[...sent].length, sent.endsWith("…")]).toEqual([BODY_LIMIT, true]);
  });

  test("a blank title, head or base is refused invalid, saying which, and nothing is sent", async () => {
    const g = planted("t0ken");
    const answers = [
      await asBuilder(g, { ...ASKED, title: "  " }),
      await asBuilder(g, { ...ASKED, head: "" }),
      await asBuilder(g, { ...ASKED, base: " ", head: "\t" }),
    ];
    expect(answers.map((one) => [kindOf(one), why(one)])).toEqual([
      ["invalid", "the title cannot be empty: nothing was sent"],
      ["invalid", "the head cannot be empty: nothing was sent"],
      ["invalid", "the head and the base cannot be empty: nothing was sent"],
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("head and base the same branch is refused invalid, and nothing is sent", async () => {
    const g = planted("t0ken");
    const answered = await asBuilder(g, { ...ASKED, base: "robin/kettle" });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "head and base are both robin/kettle: a pull request merges one branch into another; nothing was sent",
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a fork's branch as head is refused invalid, saying it opens only from a branch of the same repository, and nothing is sent", async () => {
    const g = planted("t0ken");
    const answered = await asBuilder(g, { ...ASKED, head: "someone:kettle" });
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "someone:kettle names a branch of another repository: pr.open opens only from a branch of o/r; nothing was sent",
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("an open pull request already on that head branch is refused invalid, naming it by number and link, and nothing is sent", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      looked(BOTH, [
        {
          number: 9,
          url: "https://github.com/o/r/pull/9",
          isCrossRepository: false,
        },
      ]),
    );
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "robin/kettle already has an open pull request, #9 https://github.com/o/r/pull/9: nothing was sent",
    ]);
    expect(posts(g)).toEqual([]);
  });

  test("a fork's open pull request whose branch has the same name does not count", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      looked(BOTH, [
        {
          number: 4,
          url: "https://github.com/o/r/pull/4",
          isCrossRepository: true,
        },
      ]),
    );
    g.world.http.respond("POST", PULLS, ok(OPENED));
    expect(doneOf(await asBuilder(g, ASKED)).number).toBe(12);
  });

  test("asked twice for one branch, it opens one", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked(BOTH, []));
    g.world.http.respond("POST", PULLS, ok(OPENED));
    answer(
      g.world.http,
      looked(BOTH, [
        { number: 12, url: OPENED.html_url, isCrossRepository: false },
      ]),
    );
    const first = await asBuilder(g, ASKED);
    const second = await asBuilder(g, ASKED);
    expect([first.kind, kindOf(second), why(second), posts(g).length]).toEqual([
      "done",
      "invalid",
      "robin/kettle already has an open pull request, #12 https://github.com/o/r/pull/12: nothing was sent",
      1,
    ]);
  });

  test("a head branch GitHub does not know is refused invalid, saying to push it first with branch.push, and nothing is sent", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked({ head: false, base: true }, []));
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "o/r has no branch robin/kettle: push it first with branch.push; nothing was sent",
    ]);
    expect(posts(g)).toEqual([]);
  });

  test("a base branch GitHub does not know is refused gone, and nothing is sent", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked({ head: true, base: false }, []));
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "gone",
      "o/r has no branch main: nothing was sent",
    ]);
    expect(posts(g)).toEqual([]);
  });

  test("a repository GitHub does not know is refused gone, and nothing is sent", async () => {
    const g = planted("t0ken");
    answer(g.world.http, missingRepository);
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "gone",
      "GitHub has no repository o/r that the sign-in of the machine this runs on can see: nothing was sent",
    ]);
    expect(posts(g)).toEqual([]);
  });

  test("a repository gone between the look and the send is refused gone", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked(BOTH, []));
    g.world.http.respond(
      "POST",
      PULLS,
      status(404, [], '{"message": "Not Found"}'),
    );
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "gone",
      "GitHub has no repository o/r that the sign-in of the machine this runs on can see: nothing was sent",
    ]);
  });

  test("a send whose answer was lost answers unreachable, says it may have landed and to look with pr.find before repeating, and is never sent again", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked(BOTH, []));
    g.world.http.respond("POST", PULLS, status(502, [], ""));
    g.world.http.respond("POST", PULLS, ok(OPENED));
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "unreachable",
      "GitHub answered HTTP 502, so opening it may have landed: look with pr.find, head robin/kettle, before you repeat it",
    ]);
    expect(posts(g)).toHaveLength(1);
  });

  test("a GitHub fault before the send is refused unreachable in the client's words, and nothing is sent", async () => {
    const g = planted("t0ken");
    answer(g.world.http, status(500, [], ""));
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "unreachable",
      "GitHub answered HTTP 500",
    ]);
    expect(posts(g)).toEqual([]);
  });

  test("a missing token is refused invalid, naming the secret, and nothing is sent", async () => {
    const g = planted(null);
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "the machine this runs on has no GitHub sign-in that gh or git can use: run gh auth login on it",
    ]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("two calls racing for one branch: GitHub refuses the second, and the look after it names the one the first opened", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked(BOTH, []));
    g.world.http.respond(
      "POST",
      PULLS,
      status(422, [], '{"message": "Validation Failed"}'),
    );
    answer(
      g.world.http,
      looked(BOTH, [
        { number: 12, url: OPENED.html_url, isCrossRepository: false },
      ]),
    );
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered), posts(g).length]).toEqual([
      "invalid",
      "robin/kettle already has an open pull request, #12 https://github.com/o/r/pull/12: nothing was sent",
      1,
    ]);
  });

  test("a refusal GitHub gives that the look after it does not explain is refused invalid, saying nothing was opened", async () => {
    const g = planted("t0ken");
    answer(g.world.http, looked(BOTH, []));
    g.world.http.respond(
      "POST",
      PULLS,
      status(422, [], '{"message": "Validation Failed"}'),
    );
    answer(g.world.http, looked(BOTH, []));
    const answered = await asBuilder(g, ASKED);
    expect([kindOf(answered), why(answered)]).toEqual([
      "invalid",
      "GitHub answered HTTP 422 and opened nothing: robin/kettle may have no commits that main lacks",
    ]);
  });

  test("its words say it opens a draft from a branch already pushed, and that asked again for that branch it names the one open", () => {
    expect(
      (pr.tools as { readonly [name: string]: { readonly says: string } }).open
        ?.says,
    ).toBe(
      "Open a draft pull request from a branch of the same repository, already pushed, into base; asked again for a branch that has an open pull request, it opens nothing and names that one. For a stacked one, base is its parent's branch. body opens with why the change is made: what was wrong or missing before, and for whom; then what it does.",
    );
  });
});
