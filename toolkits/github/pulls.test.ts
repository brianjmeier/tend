import { describe, expect, test } from "bun:test";

import { defineToolkit, doneAll } from "tend";
import { garden, type Garden } from "tend/testing";

import {
  answer,
  detail,
  detailOf,
  drive,
  ends,
  flush,
  head,
  heads,
  itemsOf,
  kindOf,
  listPage,
  ok,
  picks,
  planted,
  pull,
  pulls,
  signedIn,
  status,
  why,
} from "./fixtures";
import github from "./index";
import { caughtUp, DETAIL_STALL_MS } from "./pulls";

const MINUTE = 60_000;

describe("a pass", () => {
  test("answers every open pull request with its facts, read now", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(http, detail(1, 1));
    answer(http, detail(2, 1));

    const items = itemsOf(await pulls(tend));

    expect(heads(items)).toEqual([head(1, 1), head(2, 1)]);
    const first = items[0];
    if (first?.item !== "read")
      throw new Error("the first pull request was not read");
    expect([
      first.facts.number,
      first.facts.mergeable,
      first.facts.ci,
      first.facts.draft,
      first.facts.autoMerge,
      first.facts.queuePosition,
    ]).toEqual([1, "MERGEABLE", "green", false, false, null]);
    expect(first.facts.reviews[0]?.state).toBe("APPROVED");
    expect(first.facts.comments[0]?.by.bot).toBe(true);
    expect(first.facts.threads[0]?.openedBy.login).toBe("ana");
    expect(first.readAt).toBe("2026-01-05T09:00:00.000Z");
  });

  test("a pass leaves no facts in the toolkit's durable state, so none can outlive their ten minutes there whether or not github.pulls runs again", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(http, detail(1, 1));
    answer(http, detail(2, 1));
    await pulls(tend);

    expect(await g.keys("github")).toEqual(["budget"]);
  });

  test("facts an earlier build kept in durable state are removed the first time a pass runs, for every repository", async () => {
    const earlier = defineToolkit({
      id: "github",
      name: "GitHub",
      jobs: [],
      needs: github.needs,
      results: [],
      settings: [],
      secrets: [],
      tools: {
        pulls: {
          says: "Kept facts as an earlier build did.",
          input: { owner: "string", repo: "string" },
          onlyReads: true,
          calledBy: "anyone",
          call: async (tend) => {
            await tend.store.put("facts:o/r#1", {
              listed: {},
              at: 0,
              facts: {},
            });
            await tend.store.put("facts:acme/kettle#7", {
              listed: {},
              at: 0,
              facts: {},
            });
            await tend.store.put("detail:acme/kettle#3", {
              listed: {},
              at: 0,
              facts: {},
            });
            return doneAll({ items: [], spent: 0 });
          },
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      ended: async () => {},
    });
    const g = garden({ toolkits: [earlier], roles: [picks("lander")] });
    signedIn(g.world.processes, "t0ken");
    const tend = g.wear("lander");
    await pulls(tend);
    expect(await g.keys("github")).toEqual([
      "detail:acme/kettle#3",
      "facts:acme/kettle#7",
      "facts:o/r#1",
    ]);
    g.swap({ kind: "toolkit", toolkit: github });
    answer(g.world.http, listPage([[1, 1]]));
    answer(g.world.http, detail(1, 1));

    expect(heads(itemsOf(await pulls(tend)))).toEqual([head(1, 1)]);
    expect(await g.keys("github")).toEqual(["budget"]);
  });

  test("facts kept in one daemon's memory are not seen by another's", async () => {
    const first = planted("t0ken");
    answer(first.world.http, listPage([[1, 1]]));
    answer(first.world.http, detail(1, 1));
    await pulls(first.wear("lander"));
    const second = planted("t0ken");
    answer(second.world.http, listPage([[1, 1]]));
    answer(second.world.http, detail(1, 1));

    expect(heads(itemsOf(await pulls(second.wear("lander"))))).toEqual([
      head(1, 1),
    ]);
    expect(second.world.http.sent().length).toBe(2);
  });

  test("an unchanged pull request whose detail is under ten minutes old is not read again", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(http, detail(1, 1));
    answer(http, detail(2, 1));
    await pulls(tend);
    g.clock.advance(9 * MINUTE);
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );

    const items = itemsOf(await pulls(tend));

    expect(http.sent().length).toBe(3 + 1);
    expect(heads(items)).toEqual([head(1, 1), head(2, 1)]);
    expect(
      items.every((item) => caughtUp(item, "2026-01-05T09:08:59.000Z")),
    ).toBe(true);
  });

  test("an unknown merge result is checked again even if GitHub repeats the list entry", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    answer(g.world.http, listPage([[1, 1]]));
    answer(
      g.world.http,
      detailOf({ ...pull(1, 1), mergeable: "UNKNOWN" }, { login: "robin" }),
    );
    expect(itemsOf(await pulls(tend))[0]).toMatchObject({
      item: "read",
      facts: { mergeable: "UNKNOWN" },
    });
    g.clock.advance(5 * MINUTE);
    answer(g.world.http, listPage([[1, 1]]));
    answer(g.world.http, detail(1, 1));
    expect(itemsOf(await pulls(tend))[0]).toMatchObject({
      item: "read",
      facts: { mergeable: "MERGEABLE" },
    });
  });

  test("a pull request whose list fields changed is read again alone", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(http, detail(1, 1));
    answer(http, detail(2, 1));
    await pulls(tend);
    answer(
      http,
      listPage([
        [1, 1],
        [2, 2],
      ]),
    );
    answer(http, detail(2, 2));

    const items = itemsOf(await pulls(tend));

    expect(http.sent().length).toBe(3 + 2);
    expect(heads(items)).toEqual([head(1, 1), head(2, 2)]);
  });

  test("a detail ten minutes old is read again though its list fields did not change", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, listPage([[1, 1]]));
    answer(http, detail(1, 1));
    await pulls(tend);
    g.clock.advance(10 * MINUTE);
    answer(http, listPage([[1, 1]]));
    answer(http, detail(1, 1));

    await pulls(tend);

    expect(http.sent().length).toBe(2 + 2);
  });

  test("a detail ten minutes old whose fresh read fails is answered from the kept copy, read when that copy was read", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, listPage([[1, 1]]));
    answer(http, detail(1, 1));
    await pulls(tend);
    g.clock.advance(10 * MINUTE);
    answer(http, listPage([[1, 1]]));
    answer(http, status(200, [], '{"data": {"repository": '));

    const items = itemsOf(await pulls(tend));

    expect(heads(items)).toEqual([head(1, 1)]);
    const kept = items[0];
    if (kept?.item !== "read")
      throw new Error("the kept copy was not answered");
    expect(kept.readAt).toBe("2026-01-05T09:00:00.000Z");
    expect(caughtUp(kept, "2026-01-05T09:05:00.000Z")).toBe(false);
  });

  test("one pull request whose read fails is one failed item naming why, and the others are answered", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
        [3, 1],
      ]),
    );
    answer(http, detail(1, 1));
    answer(http, status(200, [], '{"data": {"repository": '));
    answer(http, detail(3, 1));

    const items = itemsOf(await pulls(tend));

    expect(heads(items)).toEqual([head(1, 1), "#2 failed", head(3, 1)]);
    const failed = items[1];
    expect(failed?.item === "failed" && failed.fault.kind).toBe("decode");
    expect(failed?.item === "failed" && failed.why).toStartWith(
      "GitHub's answer could not be read: ",
    );
  });

  test("a pull request whose fields GitHub sent wrong fails only its own item", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(http, detail(1, 1));
    answer(
      http,
      ok({
        data: {
          viewer: { login: "tend-agent" },
          repository: {
            defaultBranchRef: { name: "main" },
            pullRequest: { number: 2, mergeable: 7 },
          },
        },
      }),
    );

    const items = itemsOf(await pulls(tend));

    expect(heads(items)).toEqual([head(1, 1), "#2 failed"]);
  });

  test("a pull request's facts say whether it is open, closed or merged, and a state GitHub does not have fails its read", async () => {
    const read = async (state: string): Promise<string> => {
      const g = planted("t0ken");
      answer(g.world.http, listPage([[1, 1]]));
      answer(
        g.world.http,
        detailOf({ ...pull(1, 1), state }, { login: "tend" }),
      );
      const item = itemsOf(await pulls(g.wear("lander")))[0]!;
      return item.item === "read" ? item.facts.state : item.item;
    };
    expect([
      await read("OPEN"),
      await read("CLOSED"),
      await read("MERGED"),
      await read("LOCKED"),
    ]).toEqual(["open", "closed", "merged", "failed"]);
  });

  test("a pull request GitHub no longer has open is left out", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(http, detail(1, 1));
    answer(http, ok({ data: { repository: { pullRequest: null } } }));

    expect(heads(itemsOf(await pulls(tend)))).toEqual([head(1, 1)]);
  });

  test("a read before the last act is not caught up, and a failed item never is", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, listPage([[1, 1]]));
    answer(http, detail(1, 1));

    const [read] = itemsOf(await pulls(tend));

    if (read === undefined) throw new Error("nothing was read");
    expect(caughtUp(read, "2026-01-05T09:00:00.000Z")).toBe(false);
    expect(caughtUp(read, "2026-01-05T08:59:59.000Z")).toBe(true);
    expect(
      caughtUp(
        {
          item: "failed",
          number: 1,
          fault: { kind: "timeout" },
          why: "GitHub did not answer in time",
        },
        "2026-01-05T08:00:00.000Z",
      ),
    ).toBe(false);
  });
});

describe("detail reads", () => {
  test("run four at a time", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
        [3, 1],
        [4, 1],
        [5, 1],
        [6, 1],
      ]),
    );
    Array.from({ length: 6 }, () =>
      http.respondNever("POST", "https://api.github.com/graphql"),
    );

    const pass = pulls(tend);
    await flush();
    const first = http.sent().length - 1;
    g.clock.advance(DETAIL_STALL_MS);
    await flush();
    const second = http.sent().length - 1;
    g.clock.advance(DETAIL_STALL_MS);
    const items = itemsOf(await pass);

    expect([first, second]).toEqual([4, 6]);
    expect(
      items.map((item) => item.item === "failed" && item.fault.kind),
    ).toEqual(Array.from({ length: 6 }, () => "timeout"));
  });

  test("listing shares the pass deadline even when the first GitHub page stalls", async () => {
    const g = planted("t0ken");
    g.world.http.respondNever("POST", "https://api.github.com/graphql");
    const { answer, waited } = await drive(
      g,
      pulls(g.wear("lander")),
      1_000,
      90_000,
    );
    expect(kindOf(answer)).toBe("unreachable");
    expect(waited).toBeLessThan(60_000);
    expect(why(answer)).toContain("GitHub did not answer in time");
  });

  test("a pass of thirteen stalled details answers inside the tool deadline", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage(Array.from({ length: 13 }, (_, at) => [at + 1, 1] as const)),
    );
    Array.from({ length: 13 }, () =>
      http.respondNever("POST", "https://api.github.com/graphql"),
    );

    const { answer: answered, waited } = await drive(
      g,
      pulls(tend),
      1_000,
      120_000,
    );

    expect(waited).toBeLessThan(60_000);
    expect(itemsOf(answered).length).toBe(13);
  });

  test("a stalled detail read keeps that pull request's last detail this pass, saying when it was read", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(http, detail(1, 1));
    answer(http, detail(2, 1));
    await pulls(tend);
    g.clock.advance(MINUTE);
    answer(
      http,
      listPage([
        [1, 2],
        [2, 2],
      ]),
    );
    answer(http, detail(1, 2));
    http.respondNever("POST", "https://api.github.com/graphql");

    const pass = pulls(tend);
    await flush();
    g.clock.advance(DETAIL_STALL_MS);
    const items = itemsOf(await pass);

    expect(heads(items)).toEqual([head(1, 2), head(2, 1)]);
    const kept = items[1];
    expect(kept?.item === "read" && kept.readAt).toBe(
      "2026-01-05T09:00:00.000Z",
    );
    expect(
      kept !== undefined && caughtUp(kept, "2026-01-05T09:00:00.000Z"),
    ).toBe(false);
  });
});

const NO_SIGN_IN =
  "the machine this runs on has no GitHub sign-in that gh or git can use: run gh auth login on it";

const REFUSED =
  "GitHub refused the sign-in of the machine this runs on (HTTP 401): run gh auth login on it again";

const bearers = (g: Garden): readonly (string | undefined)[] =>
  g.world.http
    .sent()
    .map(
      (request) =>
        request.headers.find(([name]) => name === "authorization")?.[1],
    );

const asked = (g: Garden): readonly string[] =>
  g.world.processes.ran().map((cmd) => [cmd.program, ...cmd.args].join(" "));

describe("the machine's sign-in", () => {
  test("the toolkit declares no secret and no setting, so settings show no GitHub row", () => {
    expect({ secrets: github.secrets, settings: github.settings }).toEqual({
      secrets: [],
      settings: [],
    });
  });

  test("with gh signed in, a read goes to GitHub with gh's token, and git is not asked", async () => {
    const g = planted("gh-t0ken");
    answer(g.world.http, listPage([]));

    expect(itemsOf(await pulls(g.wear("lander")))).toEqual([]);
    expect(bearers(g)).toEqual(["bearer gh-t0ken"]);
    expect(asked(g)).toEqual(["gh auth token --hostname github.com"]);
  });

  test("listeners use the machine's config locations without forwarding tokens or program homes", async () => {
    const g = planted(null);
    for (const name of [
      "GH_CONFIG_DIR",
      "XDG_CONFIG_HOME",
      "GH_TOKEN",
      "GITHUB_TOKEN",
      "CLAUDE_CONFIG_DIR",
    ])
      g.world.env.set(name, `/fixture/${name}`);
    g.world.processes.scriptArgs("gh", ["auth", "token"], ends(1, ""));
    g.world.processes.scriptArgs(
      "git",
      ["credential", "fill"],
      ends(0, "password=synthetic\n"),
    );
    answer(g.world.http, listPage([]));
    expect(itemsOf(await pulls(g.wear("lander")))).toEqual([]);
    for (const cmd of g.world.processes.ran()) {
      expect(cmd.env).toContainEqual([
        "GH_CONFIG_DIR",
        "/fixture/GH_CONFIG_DIR",
      ]);
      expect(cmd.env).toContainEqual([
        "XDG_CONFIG_HOME",
        "/fixture/XDG_CONFIG_HOME",
      ]);
      expect(
        cmd.env.filter(
          ([name]) => name.endsWith("TOKEN") || name === "CLAUDE_CONFIG_DIR",
        ),
      ).toEqual([]);
    }
  });

  test("a slow gh read is retryable and cannot turn into a request to sign in", async () => {
    const g = planted(null);
    g.world.processes.scriptOnce("gh", ["auth", "token"], { kind: "runs" });
    g.world.processes.scriptArgs("git", ["credential", "fill"], ends(128, ""));
    const tend = g.wear("lander");
    const first = pulls(tend);
    await flush();
    g.clock.advance(5_001);
    const failed = await first;
    expect(kindOf(failed)).toBe("unreachable");
    expect(why(failed)).toContain("gh did not answer");
    expect(why(failed)).not.toContain("login");
    signedIn(g.world.processes, "working");
    answer(g.world.http, listPage([]));
    expect(itemsOf(await pulls(tend))).toEqual([]);
  });

  test("with gh missing and git's credential helper answering, a read goes to GitHub with git's token, and git is told never to prompt", async () => {
    const g = planted(null);
    g.world.processes.scriptArgs(
      "git",
      ["credential", "fill"],
      ends(
        0,
        "protocol=https\nhost=github.com\nusername=octo\npassword=git-t0ken\n",
      ),
    );
    answer(g.world.http, listPage([]));

    expect(itemsOf(await pulls(g.wear("lander")))).toEqual([]);
    expect(bearers(g)).toEqual(["bearer git-t0ken"]);
    expect(asked(g)).toEqual([
      "gh auth token --hostname github.com",
      "git credential fill",
    ]);
    const git = g.world.processes.ran()[1]!;
    expect(new TextDecoder().decode(git.stdin)).toBe(
      "protocol=https\nhost=github.com\n\n",
    );
    expect(git.env).toContainEqual(["GIT_TERMINAL_PROMPT", "0"]);
  });

  test("with gh signed out and git's helper holding nothing, a read is refused in words a person can act on, and nothing is sent", async () => {
    const g = planted(null);
    g.world.processes.scriptArgs("gh", ["auth", "token"], ends(1, ""));
    g.world.processes.scriptArgs("git", ["credential", "fill"], ends(128, ""));

    const answered = await pulls(g.wear("lander"));

    expect([kindOf(answered), why(answered)]).toEqual(["invalid", NO_SIGN_IN]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("gh answering nothing but a line end counts as signed out, and git's helper is asked", async () => {
    const g = planted(null);
    g.world.processes.scriptArgs("gh", ["auth", "token"], ends(0, "\n"));
    g.world.processes.scriptArgs(
      "git",
      ["credential", "fill"],
      ends(
        0,
        "protocol=https\nhost=github.com\nusername=octo\npassword=git-t0ken\n",
      ),
    );
    answer(g.world.http, listPage([]));

    expect(itemsOf(await pulls(g.wear("lander")))).toEqual([]);
    expect(bearers(g)).toEqual(["bearer git-t0ken"]);
  });

  test("git's helper answering without a password is no sign-in, and nothing is sent", async () => {
    const g = planted(null);
    g.world.processes.scriptArgs("gh", ["auth", "token"], ends(1, ""));
    g.world.processes.scriptArgs(
      "git",
      ["credential", "fill"],
      ends(0, "protocol=https\nhost=github.com\nusername=octo\n"),
    );

    const answered = await pulls(g.wear("lander"));

    expect([kindOf(answered), why(answered)]).toEqual(["invalid", NO_SIGN_IN]);
    expect(g.world.http.sent()).toEqual([]);
  });

  test("a git helper that waits for a person is ended once a few seconds pass on the clock, and the read is retryable; git is given no askpass program to fall back on", async () => {
    const g = planted(null);
    g.world.processes.scriptArgs("git", ["credential", "fill"], {
      kind: "runs",
    });

    const answering = pulls(g.wear("lander"));
    await flush();
    g.clock.advance(10_000);
    const answered = await answering;

    expect(kindOf(answered)).toBe("unreachable");
    expect(why(answered)).toContain("git did not answer");
    expect(g.world.http.sent()).toEqual([]);
    expect(
      g.world.processes.ran().find((cmd) => cmd.program === "git")?.env,
    ).toContainEqual(["GIT_ASKPASS", ""]);
  });

  test("when GitHub refuses gh's token and gh gives the same one again, git's helper is asked and its token is used", async () => {
    const g = planted("stale");
    g.world.processes.scriptArgs(
      "git",
      ["credential", "fill"],
      ends(
        0,
        "protocol=https\nhost=github.com\nusername=octo\npassword=g00d\n",
      ),
    );
    answer(g.world.http, status(401, [], '{"message": "Bad credentials"}'));
    answer(g.world.http, listPage([]));

    expect(itemsOf(await pulls(g.wear("lander")))).toEqual([]);
    expect(bearers(g)).toEqual(["bearer stale", "bearer g00d"]);
    expect(asked(g)).toEqual([
      "gh auth token --hostname github.com",
      "gh auth token --hostname github.com",
      "git credential fill",
    ]);
  });

  test("a sign-in GitHub refuses is asked of the machine once more, and the second is used", async () => {
    const g = planted("n3w");
    g.world.processes.scriptOnce("gh", ["auth", "token"], ends(0, "old\n"));
    answer(g.world.http, status(401, [], '{"message": "Bad credentials"}'));
    answer(g.world.http, listPage([]));

    expect(itemsOf(await pulls(g.wear("lander")))).toEqual([]);
    expect(bearers(g)).toEqual(["bearer old", "bearer n3w"]);
    expect(asked(g)).toEqual([
      "gh auth token --hostname github.com",
      "gh auth token --hostname github.com",
    ]);
  });

  test("a sign-in GitHub refuses again after asking once more is refused in words a person can act on, and nothing more is sent", async () => {
    const g = planted("expired");
    answer(g.world.http, status(401, [], '{"message": "Bad credentials"}'));
    answer(g.world.http, status(401, [], '{"message": "Bad credentials"}'));

    const answered = await pulls(g.wear("lander"));

    expect([kindOf(answered), why(answered)]).toEqual(["invalid", REFUSED]);
    expect(g.world.http.sent().length).toBe(2);
  });

  test("a pass of several reads asks the machine once", async () => {
    const g = planted("t0ken");
    answer(
      g.world.http,
      listPage([
        [1, 1],
        [2, 1],
      ]),
    );
    answer(g.world.http, detail(1, 1));
    answer(g.world.http, detail(2, 1));

    expect(itemsOf(await pulls(g.wear("lander"))).length).toBe(2);
    expect(asked(g)).toEqual(["gh auth token --hostname github.com"]);
  });

  test("reads refused at once are asked of the machine once more between them, and the pass starts no read after the refusal", async () => {
    const g = planted("expired");
    const http = g.world.http;
    answer(
      http,
      listPage([
        [1, 1],
        [2, 1],
        [3, 1],
        [4, 1],
        [5, 1],
        [6, 1],
      ]),
    );
    for (const _ of [1, 2, 3, 4, 5, 6, 7, 8])
      answer(http, status(401, [], '{"message": "Bad credentials"}'));

    const answered = await pulls(g.wear("lander"));

    expect([kindOf(answered), why(answered)]).toEqual(["invalid", REFUSED]);
    const numbers = http.sent().map(
      (request) =>
        (
          JSON.parse(new TextDecoder().decode(request.body)) as {
            variables: { number?: number };
          }
        ).variables.number ?? "list",
    );
    expect(numbers).toEqual(["list", 1, 2, 3, 4, 1, 2, 3, 4]);
    expect(asked(g)).toEqual([
      "gh auth token --hostname github.com",
      "gh auth token --hostname github.com",
      "git credential fill",
    ]);
  });
});

describe("cancelling", () => {
  test("a call dropped at the tool deadline sends no further request", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    http.respondNever("POST", "https://api.github.com/graphql");
    answer(http, listPage([[1, 1]]));

    const pass = pulls(tend);
    await flush();
    g.clock.advance(60_000);
    const answered = await pass;
    await flush();
    g.clock.advance(60_000);
    await flush();

    expect(kindOf(answered)).toBe("unreachable");
    expect(http.sent().length).toBe(1);
  });
});
