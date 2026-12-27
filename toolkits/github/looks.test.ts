import type { Json } from "tend";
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
  livingGitHub,
  compared,
  type Pull,
  QUERY,
  startOf,
  isListing,
} from "./fixtures";
import github from "./index";
import { client, looker } from "./client";
import { TELLING } from "../pr/reads";
import { SIGN_IN_KEPT_MS } from "./sign-in";
import { loginOf } from "./allowance";
import type { PrFacts } from "./facts";
import {
  caughtUp,
  DETAIL_STALL_MS,
  headMoved,
  LISTING_SERVES_MS,
  look,
  STANDS_MS,
} from "./looks";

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

    expect(await g.keys("github")).toEqual([]);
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
    expect(await g.keys("github")).toEqual([]);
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

  test("an unchanged pull request read in full within the hour is not read again", async () => {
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

  test("a full read an hour old is read again though its list fields did not change", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, listPage([[1, 1]]));
    answer(http, detail(1, 1));
    await pulls(tend);
    g.clock.advance(STANDS_MS.open);
    answer(http, listPage([[1, 1]]));
    answer(http, detail(1, 1));

    await pulls(tend);

    expect(http.sent().length).toBe(2 + 2);
  });

  test("a full read an hour old whose next one fails is answered from the kept copy, read when that copy was read", async () => {
    const g = planted("t0ken");
    const tend = g.wear("lander");
    const http = g.world.http;
    answer(http, listPage([[1, 1]]));
    answer(http, detail(1, 1));
    await pulls(tend);
    g.clock.advance(STANDS_MS.open);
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

  test("the machine is asked once for everyone who reads, at once or one after another, until a short while passed", async () => {
    const g = planted("t0ken");
    livingGitHub(g.world, "t0ken", [pull(1, 1)]);
    const reads = () =>
      Promise.all([
        looker(g.wear("lander"), "look").graphql("query { a }", {}),
        look(g.wear("reviewer"), QUERY, 1, TELLING),
        looker(g.wear("reviewer"), "look").graphql("query { b }", {}),
      ]);
    await reads();
    g.clock.advance(SIGN_IN_KEPT_MS - 1);
    await reads();
    const before = asked(g).length;
    g.clock.advance(1);
    await reads();
    expect([before, asked(g).length]).toEqual([1, 2]);
  });

  test("a write goes out as whoever the machine is signed in as now, and one operation stays with whom it began as", async () => {
    const g = planted("0ld");
    livingGitHub(g.world, "0ld", [pull(1, 1)]);
    const tend = g.wear("lander");
    await look(tend, QUERY, 1, TELLING);
    const operation = client(tend);
    await operation.graphql("query { before }", {});
    signedIn(g.world.processes, "n3w");
    for (const _ of [1, 2]) answer(g.world.http, ok({ data: { done: true } }));
    const before = bearers(g).length;
    await client(tend).graphqlWrite("mutation { a }", {}, { kind: "safe" });
    await operation.graphqlWrite("mutation { b }", {}, { kind: "safe" });
    expect(bearers(g).slice(before)).toEqual(["bearer n3w", "bearer 0ld"]);
  });

  test("only the login the machine has and the one before it are kept, with what was read as them", () => {
    const g = planted("t0ken");
    const world = g.wear("lander").world;
    const [first, second] = ["a", "b"].map((token) => loginOf(world, token));
    loginOf(world, "a");
    const third = loginOf(world, "c");
    expect([
      loginOf(world, "c") === third,
      loginOf(world, "a") === first,
      loginOf(world, "b") === second,
    ]).toEqual([true, true, false]);
  });

  test("a sign-in that changed is used within that short while, with no restart, and the one before it is sent no more", async () => {
    const g = planted("0ld");
    const read = async (): Promise<void> => {
      answer(g.world.http, listPage([]));
      await pulls(g.wear("lander"));
    };
    await read();
    signedIn(g.world.processes, "n3w");
    g.clock.advance(SIGN_IN_KEPT_MS);
    await read();
    await read();
    expect(bearers(g)).toEqual(["bearer 0ld", "bearer n3w", "bearer n3w"]);
  });

  test("one GitHub refuses is asked for again at once, and every look after uses the new one", async () => {
    const g = planted("0ld");
    const reads = async (role: string): Promise<void> => {
      await looker(g.wear(role), "look").graphql("query { a }", {});
    };
    answer(g.world.http, ok({ data: { a: 1 } }));
    await reads("lander");
    signedIn(g.world.processes, "n3w");
    answer(g.world.http, status(401, [], '{"message": "Bad credentials"}'));
    for (const _ of [1, 2]) answer(g.world.http, ok({ data: { a: 1 } }));
    await reads("lander");
    await reads("reviewer");
    expect(bearers(g).slice(1)).toEqual([
      "bearer 0ld",
      "bearer n3w",
      "bearer n3w",
    ]);
    expect(asked(g).length).toBe(2);
  });

  test("a machine that was signed out, or whose sign-in GitHub refused twice, is asked again by the very next call", async () => {
    const out = planted(null);
    out.world.processes.scriptArgs("gh", ["auth", "token"], ends(1, ""));
    out.world.processes.scriptArgs(
      "git",
      ["credential", "fill"],
      ends(128, ""),
    );
    const signedOut = await pulls(out.wear("lander"));
    signedIn(out.world.processes, "back");
    answer(out.world.http, listPage([]));

    const g = planted("expired");
    for (const _ of [1, 2])
      answer(g.world.http, status(401, [], '{"message": "Bad credentials"}'));
    const twice = await pulls(g.wear("lander"));
    signedIn(g.world.processes, "back");
    answer(g.world.http, listPage([]));

    expect([
      why(signedOut),
      itemsOf(await pulls(out.wear("lander"))),
      why(twice),
      itemsOf(await pulls(g.wear("lander"))),
    ]).toEqual([NO_SIGN_IN, [], REFUSED, []]);
  });

  test("a call cut off while the machine is asked leaves the others that wait for it signed in", async () => {
    const g = planted("t0ken");
    livingGitHub(g.world, "t0ken", []);
    const cut = new AbortController();
    const tend = g.wear("lander");
    const first = client({ ...tend, signal: cut.signal }).graphql(
      "query { a }",
      {},
    );
    const second = client(tend).graphql("query { b }", {});
    cut.abort();
    expect([(await first).kind, (await second).kind]).toEqual([
      "fault",
      "read",
    ]);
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

describe("a look", () => {
  const living = (standing: readonly Pull[]) => {
    const g = planted(null);
    const github = livingGitHub(g.world, "t0ken", standing);
    const tend = g.wear("lander");
    const sees = async (number: number) => {
      const read = await look(tend, QUERY, number, TELLING);
      return read.kind === "read" ? read.value : read.fault;
    };
    /** The pull requests read in full since it was last asked. */
    const full = (): readonly number[] => github.meter.full.splice(0);
    return { g, tend, sees, full, ...github };
  };

  const RUNNING = {
    nodes: [{ commit: { statusCheckRollup: { state: "PENDING" } } }],
  };

  test("everyone who looks at once shares one listing and one full read", async () => {
    const { sees, full, meter } = living([pull(1, 1), pull(2, 1)]);
    const seen = await Promise.all([1, 1, 2, 1].map(sees));
    expect(seen.map((one) => (one as PrFacts).number)).toEqual([1, 1, 2, 1]);
    expect([meter.listings, full()]).toEqual([1, [1, 2]]);
  });

  test("a look cut off while others wait on its read costs them nothing: another reads", async () => {
    const { g, tend } = living([pull(1, 1)]);
    const cut = new AbortController();
    const first = look({ ...tend, signal: cut.signal }, QUERY, 1, TELLING);
    const second = look(tend, QUERY, 1, TELLING);
    cut.abort();
    await flush();
    expect([(await first).kind, (await second).kind]).toEqual([
      "fault",
      "read",
    ]);
    expect(g.world.http.sent().length).toBeLessThanOrEqual(4);
  });

  test.each([
    ["while its checks run", { commits: RUNNING }, STANDS_MS.moving],
    [
      "with a thread open, which may be resolved without a date moving",
      { baseRefName: "main" },
      STANDS_MS.moving,
    ],
    ["open and quiet", { reviewThreads: startOf([]) }, STANDS_MS.open],
    ["a draft", { isDraft: true }, STANDS_MS.draft],
    ["merged", { state: "MERGED" }, STANDS_MS.ended],
  ] as const)(
    "%s, a full read stands so long and no longer when the listing shows no change",
    async (_what, shown, stands) => {
      const { g, sees, full } = living([{ ...pull(1, 1), ...shown }]);
      await sees(1);
      g.clock.advance(stands - 1);
      await sees(1);
      const before = full();
      g.clock.advance(1);
      await sees(1);
      expect([before, full()]).toEqual([[1], [1]]);
    },
  );

  const CHECKED = (failed: number, passed: number, state = "FAILURE") => ({
    nodes: [
      {
        commit: {
          statusCheckRollup: {
            state,
            contexts: {
              pageInfo: { hasNextPage: false },
              nodes: [
                ...Array.from({ length: failed }, () => "FAILURE"),
                ...Array.from({ length: passed }, () => "SUCCESS"),
                ...(state === "PENDING" ? [null] : []),
              ].map((conclusion, at) => ({
                __typename: "CheckRun",
                name: `check-${at}`,
                status: conclusion === null ? "IN_PROGRESS" : "COMPLETED",
                conclusion,
                startedAt: "2026-01-05T09:00:00Z",
              })),
            },
          },
        },
      },
    ],
  });

  test("one red check that passes while another keeps them all red is read at the next look, and a listing that counts none as pending does not make it run", async () => {
    const quiet = { reviewThreads: startOf([]) };
    const { g, sees, full, change } = living([
      { ...pull(1, 1), ...quiet, commits: CHECKED(2, 5) },
    ]);
    await sees(1);
    g.clock.advance(STANDS_MS.moving);
    await sees(1);
    expect(full()).toEqual([1]);
    change(1, { commits: CHECKED(1, 6) }, "unseen");
    g.clock.advance(LISTING_SERVES_MS);
    await sees(1);
    expect(full()).toEqual([1]);
  });

  test("checks that end while others still run cost no full read each", async () => {
    const quiet = { reviewThreads: startOf([]) };
    const { g, sees, full, change } = living([
      { ...pull(1, 1), ...quiet, commits: CHECKED(1, 1, "PENDING") },
    ]);
    await sees(1);
    full();
    for (const passed of [2, 3, 4]) {
      change(1, { commits: CHECKED(1, passed, "PENDING") }, "unseen");
      g.clock.advance(LISTING_SERVES_MS);
      await sees(1);
    }
    expect(full()).toEqual([]);
  });

  test("a check only GitHub's REST answer shows running on a stacked pull request is read again as any that runs, though the listing says they passed", async () => {
    const { g, sees, full } = living([
      {
        ...pull(1, 1),
        isDraft: true,
        baseRefName: "robin/pr-0",
        reviewThreads: startOf([]),
      },
    ]);
    g.world.http.respondAlways((request) => {
      if (request.url.includes("/check-runs?"))
        return ok({
          total_count: 1,
          check_runs: [
            {
              name: "dispatched",
              status: "in_progress",
              conclusion: null,
              started_at: "2026-01-05T09:00:00Z",
              completed_at: null,
              check_suite: { id: 1 },
              app: { slug: "github-actions" },
            },
          ],
        });
      return request.url.includes("/compare/") ? compared(0) : null;
    });
    const first = (await sees(1)) as PrFacts;
    full();
    g.clock.advance(STANDS_MS.moving);
    await sees(1);
    expect([first.ci, full()]).toEqual(["running", [1]]);
  });

  test("a look that must act on what it sees now reads it again, unless this look already did", async () => {
    const { g, tend, sees, full } = living([pull(1, 1)]);
    await sees(1);
    g.clock.advance(1);
    const now = g.clock.now();
    full();
    await look(tend, QUERY, 1, { ...TELLING, since: now });
    await look(tend, QUERY, 1, { ...TELLING, since: now });
    expect(full()).toEqual([1]);
  });

  test("a comment on one that merged is read at the next look, and one that merged long before any the listing holds is not read again", async () => {
    const { g, sees, full, change } = living([
      { ...pull(1, 1), state: "MERGED" },
      { ...pull(2, 1), state: "MERGED" },
    ]);
    await Promise.all([1, 2].map(sees));
    full();
    g.clock.advance(LISTING_SERVES_MS);
    change(1, { title: "Said on" }, "seen");
    await Promise.all([1, 2].map(sees));
    expect(full()).toEqual([1]);
  });

  test("a base that moves is a change only to a pull request stacked on another branch, which owes a rebase", async () => {
    const { g, sees, full, change } = living([
      pull(1, 1),
      { ...pull(2, 1), baseRefName: "robin/pr-1" },
    ]);
    g.world.http.respondAlways((request) =>
      request.url.startsWith("https://api.github.com/repos/")
        ? compared(1)
        : null,
    );
    await Promise.all([1, 2].map(sees));
    full();
    g.clock.advance(LISTING_SERVES_MS);
    for (const number of [1, 2])
      change(number, { baseRefOid: head(0, 2) }, "unseen");
    await Promise.all([1, 2].map(sees));
    expect(full()).toEqual([2]);
  });

  const many = (count: number): readonly Pull[] =>
    Array.from({ length: count }, (_, at) => pull(at + 1, 1));

  const pagesTake = (g: Garden, ms: number): void =>
    g.world.http.respondAlways((request) => {
      if (isListing(request)) g.clock.advance(ms);
      return null;
    });

  test.each([
    ["more open pull requests than a look lists", 0, 1_000, 3],
    ["pages so slow that the listing never ends", 4_000, 250, 3],
    ["a first page that takes longer than a look waits", 11_000, 250, 1],
  ])(
    "with %s, a look at any of them still reads it, and what changed is seen within a minute",
    async (_what, takes, count, pages) => {
      const { g, sees, full, change, meter } = living(many(count));
      pagesTake(g, takes);
      const last = (await sees(count)) as PrFacts;
      const listed = [meter.listings, full()];
      change(count, { mergeable: "CONFLICTING" }, "unseen");
      g.clock.advance(LISTING_SERVES_MS);
      const next = (await sees(count)) as PrFacts;
      expect([last.mergeable, listed, next.mergeable]).toEqual([
        "MERGEABLE",
        [pages, [count]],
        "CONFLICTING",
      ]);
    },
  );

  test("a listing GitHub fails costs a look nothing but itself: the pull request is read alone", async () => {
    const { g, sees, full } = living([pull(1, 1)]);
    g.world.http.respondAlways((request) =>
      isListing(request) ? status(502, [], "") : null,
    );
    const first = (await sees(1)) as PrFacts;
    await sees(1);
    expect([first.number, full()]).toEqual([1, [1]]);
  });

  test("github.pulls lists every open pull request, however many a look would", async () => {
    const { tend } = living(many(350));
    expect(itemsOf(await pulls(tend)).length).toBe(350);
  });

  test("a check that failed while others run is no end of them: the last is seen within ten minutes, on a draft too", async () => {
    const check = (name: string, conclusion: string | null): Json => ({
      __typename: "CheckRun",
      name,
      status: conclusion === null ? "IN_PROGRESS" : "COMPLETED",
      conclusion,
      startedAt: "2026-01-05T08:00:00Z",
      completedAt: conclusion === null ? null : "2026-01-05T08:10:00Z",
      checkSuite: null,
    });
    const checks = (last: string | null): Pull => ({
      commits: {
        nodes: [
          {
            commit: {
              oid: head(1, 1),
              statusCheckRollup: {
                state: "FAILURE",
                contexts: {
                  totalCount: 2,
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [check("lint", "FAILURE"), check("unit", last)],
                },
              },
            },
          },
        ],
      },
    });
    const { g, sees, change } = living([
      { ...pull(1, 1), isDraft: true, ...checks(null) },
    ]);
    const first = (await sees(1)) as PrFacts;
    change(1, checks("SUCCESS"), "unseen");
    g.clock.advance(STANDS_MS.moving);
    const then = (await sees(1)) as PrFacts;
    expect([first.ci, first.passedChecks, then.passedChecks]).toEqual([
      "red",
      [],
      ["unit"],
    ]);
  });

  test("a look that keeps a hold reads on while the others leave the last calls for what is asked", async () => {
    const { g, tend, window } = living([pull(1, 1)]);
    window.remaining = 450;
    await client(tend).graphql("query { a }", {});
    const told = look(tend, QUERY, 1, TELLING);
    const keeps = look(tend, QUERY, 1, { ...TELLING, asking: "asked" });
    expect([(await told).kind, (await keeps).kind]).toEqual(["fault", "read"]);
    expect(g.world.http.sent().length).toBeGreaterThan(1);
  });

  test("what Tend writes is seen at once: the listing is read again, and the pull request it wrote to in full", async () => {
    const { g, tend, sees, full, meter } = living([pull(1, 1), pull(2, 1)]);
    await Promise.all([1, 2].map(sees));
    full();
    const listings = meter.listings;
    g.world.http.respond(
      "PATCH",
      "https://api.github.com/repos/o/r/pulls/1",
      ok({}),
    );
    await client(tend).restWrite(
      "PATCH",
      "/repos/o/r/pulls/1",
      { body: "" },
      {
        kind: "safe",
      },
    );
    await Promise.all([1, 2].map(sees));
    expect([meter.listings - listings, full()]).toEqual([1, [1]]);
  });

  test("a branch Tend moved with git is listed again at the next look", async () => {
    const { tend, sees, full, change } = living([pull(1, 1)]);
    await sees(1);
    full();
    change(1, { headRefOid: head(1, 2) }, "seen");
    const before = (await sees(1)) as PrFacts;
    headMoved(tend);
    const after = (await sees(1)) as PrFacts;
    expect([before.head, after.head, full()]).toEqual([
      head(1, 1),
      head(1, 2),
      [1],
    ]);
  });
});
