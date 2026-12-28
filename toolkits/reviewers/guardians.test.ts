import { describe, expect, test } from "bun:test";

import {
  repositoryIn,
  claimOf,
  guardianOf,
  hereOf,
  refusedOf,
  takenOf,
  waitedOn,
  type Guard,
  type Known,
  type Pick,
  type Pull,
  type Seen,
  type Waiting,
} from "./guardians";
import {
  awayWords,
  endedFirstWords,
  NO_SHARED_PATHS,
  notTakingWords,
  noWorktreeWords,
  staleWords,
  uncarriedWords,
  untakenWords,
} from "./words";

const PULL: Pull = {
  lookout: "t-watch",
  machine: "mac",
  repository: { owner: "o", repo: "r" },
  head: { kind: "here", branch: "kim/kettle" },
  paths: [
    "apps/daemon/src/link/retry.ts",
    "apps/daemon/src/link/index.ts",
    "bun.lock",
  ],
};

type Place = {
  readonly distance: number;
  readonly machine: string;
  readonly remote: string;
  readonly branch: string;
};

const HERE: Place = {
  distance: 2,
  machine: "mac",
  remote: "https://github.com/o/r.git",
  branch: "own/work",
};

const working = (
  tendy: string,
  paths: readonly string[],
  place: Place,
): Seen => ({
  tendy,
  name: tendy.slice(2, 3).toUpperCase() + tendy.slice(3),
  distance: place.distance,
  machine: place.machine,
  work: {
    kind: "worktree",
    remote: place.remote,
    branch: place.branch,
    paths,
    cut: false,
  },
});

const UNCARRIED = [{ role: "reviewer", name: "Review approval" }];

const known = (seen: readonly Seen[], kept: Known["kept"]): Known => ({
  seen,
  taking: seen.map((one) => one.tendy),
  uncarried: {},
  kept,
});

const picked = (pick: Pick): string =>
  pick.kind === "guardian" ? pick.name : `none: ${pick.why}`;

describe("the guardian of a pull request, picked by code from who changes what", () => {
  test("the Tendy that changes most of the same files guards it, and the reason names them", () => {
    const pick = guardianOf(
      PULL,
      known(
        [
          working(
            "t-fern",
            ["apps/daemon/src/link/retry.ts", "apps/daemon/src/link/index.ts"],
            HERE,
          ),
          working("t-sage", ["apps/daemon/src/link/retry.ts"], HERE),
        ],
        {},
      ),
    );
    expect(pick).toEqual({
      kind: "guardian",
      tendy: "t-fern",
      name: "Fern",
      reason:
        "2 files it changes: apps/daemon/src/link/retry.ts, apps/daemon/src/link/index.ts",
    });
  });

  test.each([
    [
      "more shared files beat more shared folders",
      [
        working("t-fern", ["apps/daemon/src/link/retry.ts"], HERE),
        working(
          "t-sage",
          ["apps/daemon/src/link/other.ts", "apps/daemon/src/a/b.ts"],
          HERE,
        ),
      ],
      {},
      "Fern",
    ],
    [
      "with files equal, more shared folders three levels deep win",
      [
        working("t-fern", ["apps/daemon/src/x.ts"], HERE),
        working("t-sage", ["apps/daemon/src/link/other.ts"], HERE),
      ],
      {},
      "Sage",
    ],
    [
      "with files and folders equal, more memories of its garden win",
      [
        working("t-fern", ["apps/daemon/src/link/retry.ts"], HERE),
        working("t-sage", ["apps/daemon/src/link/retry.ts"], HERE),
      ],
      { "t-sage": 2 },
      "Sage",
    ],
    [
      "with all else equal, the nearest the Lookout wins",
      [
        working("t-fern", ["apps/daemon/src/link/retry.ts"], {
          ...HERE,
          distance: 3,
        }),
        working("t-sage", ["apps/daemon/src/link/retry.ts"], {
          ...HERE,
          distance: 1,
        }),
      ],
      {},
      "Sage",
    ],
  ] as const)("%s", (_, seen, kept, name) => {
    expect(picked(guardianOf(PULL, known(seen, kept)))).toBe(name);
  });

  test("a shared folder three levels deep alone is enough, and is named in the reason; a folder nearer the top is not", () => {
    expect(
      guardianOf(
        PULL,
        known([working("t-fern", ["apps/daemon/src/link/other.ts"], HERE)], {}),
      ),
    ).toEqual({
      kind: "guardian",
      tendy: "t-fern",
      name: "Fern",
      reason: "2 folders it changes in: apps/daemon/src, apps/daemon/src/link",
    });
    expect(
      picked(
        guardianOf(
          PULL,
          known([working("t-fern", ["apps/daemon/x.ts"], HERE)], {}),
        ),
      ),
    ).toBe(`none: ${NO_SHARED_PATHS}`);
    expect(
      picked(
        guardianOf(
          PULL,
          known([working("t-fern", ["apps/app/src/x.ts"], HERE)], {}),
        ),
      ),
    ).toBe(`none: ${NO_SHARED_PATHS}`);
  });

  test("a path more than half the candidates change, when three or more do, is left out of the comparison; two that change one file both stay in", () => {
    const seen = [
      working("t-fern", ["bun.lock"], HERE),
      working("t-sage", ["bun.lock", "apps/daemon/src/x.ts"], HERE),
      working("t-moss", ["bun.lock"], HERE),
    ];
    expect(picked(guardianOf(PULL, known(seen, {})))).toBe("Sage");
    expect(
      picked(guardianOf({ ...PULL, paths: ["bun.lock"] }, known(seen, {}))),
    ).toBe(`none: ${NO_SHARED_PATHS}`);
    expect(
      picked(
        guardianOf(
          { ...PULL, paths: ["bun.lock"] },
          known([working("t-fern", ["bun.lock"], HERE)], {}),
        ),
      ),
    ).toBe("Fern");
  });

  test("a folder more than half the candidates change in, when three or more do, is left out too", () => {
    const seen = [
      working("t-fern", ["apps/daemon/src/a.ts"], HERE),
      working("t-sage", ["apps/daemon/src/b.ts"], HERE),
      working("t-moss", ["apps/daemon/src/c.ts"], HERE),
    ];
    expect(picked(guardianOf(PULL, known(seen, {})))).toBe(
      `none: ${NO_SHARED_PATHS}`,
    );
    expect(
      guardianOf(
        PULL,
        known(
          [
            ...seen.slice(1),
            working("t-fern", ["apps/daemon/src/link/z.ts"], HERE),
          ],
          {},
        ),
      ),
    ).toEqual({
      kind: "guardian",
      tendy: "t-fern",
      name: "Fern",
      reason: "1 folder it changes in: apps/daemon/src/link",
    });
  });

  test("memories of its garden are named in the reason", () => {
    const pick = guardianOf(
      PULL,
      known([working("t-fern", ["bun.lock"], HERE)], { "t-fern": 3 }),
    );
    expect(pick.kind === "guardian" ? pick.reason : pick.why).toBe(
      "1 file it changes: bun.lock; 3 memories of its garden about them",
    );
  });

  test("more than three files are named three and an ellipsis", () => {
    const paths = ["a/b/1.ts", "a/b/2.ts", "a/b/3.ts", "a/b/4.ts"];
    const pick = guardianOf(
      { ...PULL, paths },
      known([working("t-fern", paths, HERE)], {}),
    );
    expect(pick.kind === "guardian" ? pick.reason : pick.why).toBe(
      "4 files it changes: a/b/1.ts, a/b/2.ts, a/b/3.ts, …",
    );
  });
});

describe("who never guards", () => {
  test.each([
    ["the Lookout itself", working("t-watch", ["bun.lock"], HERE)],
    [
      "a Tendy on the pull request's own branch, its author",
      working("t-fern", ["bun.lock"], { ...HERE, branch: "kim/kettle" }),
    ],
    [
      "a worktree of another repository",
      working("t-fern", ["bun.lock"], {
        ...HERE,
        remote: "git@github.com:o/elsewhere.git",
      }),
    ],
    [
      "a Tendy with no worktree",
      {
        tendy: "t-fern",
        name: "Fern",
        distance: 1,
        machine: "mac",
        work: { kind: "none" },
      } as Seen,
    ],
    [
      "a worktree git could not read",
      {
        tendy: "t-fern",
        name: "Fern",
        distance: 1,
        machine: "mac",
        work: { kind: "unread", why: "git failed" },
      } as Seen,
    ],
  ] as const)("%s", (_, one) => {
    expect(picked(guardianOf(PULL, known([one], {})))).toBe(
      `none: ${noWorktreeWords("o/r")}`,
    );
  });

  test("a pull request from a fork has no author here: a Tendy on a branch of the same name may guard it", () => {
    expect(
      picked(
        guardianOf(
          { ...PULL, head: { kind: "fork" } },
          known(
            [
              working("t-fern", ["bun.lock"], {
                ...HERE,
                branch: "kim/kettle",
              }),
            ],
            {},
          ),
        ),
      ),
    ).toBe("Fern");
  });

  test("a remote spelled with ssh or another case names the same repository", () => {
    expect(
      picked(
        guardianOf(
          PULL,
          known(
            [
              working("t-fern", ["bun.lock"], {
                ...HERE,
                remote: "git@github.com:O/R.git",
              }),
            ],
            {},
          ),
        ),
      ),
    ).toBe("Fern");
  });

  test("a Tendy on another machine is left out, and the reason says so", () => {
    expect(
      picked(
        guardianOf(
          PULL,
          known(
            [working("t-fern", ["bun.lock"], { ...HERE, machine: "devbox" })],
            {},
          ),
        ),
      ),
    ).toBe(`none: ${awayWords("Fern", "devbox")}`);
  });

  test("a Tendy whose take has not run lately is left out, and the reason says so", () => {
    expect(
      picked(
        guardianOf(PULL, {
          seen: [working("t-fern", ["bun.lock"], HERE)],
          taking: [],
          uncarried: {},
          kept: {},
        }),
      ),
    ).toBe(`none: ${notTakingWords("Fern")}`);
    expect(
      picked(
        guardianOf(PULL, {
          seen: [working("t-fern", ["bun.lock"], HERE)],
          taking: [],
          uncarried: { "t-fern": UNCARRIED },
          kept: {},
        }),
      ),
    ).toBe(`none: ${uncarriedWords("Fern", UNCARRIED)}`);
  });

  test("a left-out Tendy does not hide a candidate that shares less", () => {
    const seen = [
      working(
        "t-fern",
        ["apps/daemon/src/link/retry.ts", "apps/daemon/src/link/index.ts"],
        { ...HERE, machine: "devbox" },
      ),
      working("t-sage", ["apps/daemon/src/link/retry.ts"], HERE),
    ];
    expect(picked(guardianOf(PULL, known(seen, {})))).toBe("Sage");
  });
});

describe("the pick, as properties", () => {
  const PATHS = [
    "a/b/c/d.ts",
    "a/b/c/e.ts",
    "a/b/f.ts",
    "g/h/i/j.ts",
    "g/h/i/k/l.ts",
    "m.ts",
  ];
  const seeded = (seed: number) => () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const cases = Array.from({ length: 200 }, (_, at) => {
    const random = seeded(at + 1);
    const some = () => PATHS.filter(() => random() < 0.4);
    const seen = Array.from(
      { length: 1 + Math.floor(random() * 4) },
      (__, one) =>
        working(`t-${"abcdefgh"[one]}x`, some(), {
          ...HERE,
          distance: 1 + Math.floor(random() * 3),
          machine: random() < 0.8 ? "mac" : "devbox",
        }),
    );
    return {
      pull: { ...PULL, paths: some() },
      known: {
        seen,
        taking: seen.filter(() => random() < 0.8).map((one) => one.tendy),
        uncarried: {},
        kept: {},
      },
    };
  });

  test("a guardian is always on this machine, taking, not the Lookout, and shares a file or a folder three levels deep with the pull request", () => {
    const wrong = cases.flatMap(({ pull, known: given }) => {
      const pick = guardianOf(pull, given);
      if (pick.kind === "none") return [];
      const one = given.seen.find((seen) => seen.tendy === pick.tendy)!;
      const theirs = one.work.kind === "worktree" ? one.work.paths : [];
      const folders = (paths: readonly string[]) =>
        paths.flatMap((path) =>
          path
            .split("/")
            .slice(0, -1)
            .flatMap((_, at, parts) =>
              at >= 2 ? [parts.slice(0, at + 1).join("/")] : [],
            ),
        );
      const shares =
        theirs.some((path) => pull.paths.includes(path)) ||
        folders(theirs).some((folder) => folders(pull.paths).includes(folder));
      return one.machine === "mac" &&
        given.taking.includes(one.tendy) &&
        one.tendy !== pull.lookout &&
        shares
        ? []
        : [pick];
    });
    expect(wrong).toEqual([]);
  });

  test("the pick does not depend on the order Tendies are listed in", () => {
    const moved = cases.filter(
      ({ pull, known: given }) =>
        picked(guardianOf(pull, given)) !==
        picked(guardianOf(pull, { ...given, seen: [...given.seen].reverse() })),
    );
    expect(moved).toEqual([]);
  });

  test("with nobody sharing a path, there is no guardian", () => {
    const lonely = cases.filter(
      ({ pull, known: given }) =>
        guardianOf({ ...pull, paths: ["z/y/x.ts"] }, given).kind !== "none",
    );
    expect(lonely).toEqual([]);
  });
});

const AT = { head: "abc", round: 0 };

const ASKED: Guard = {
  kind: "asked",
  ...AT,
  tendy: "t-fern",
  name: "Fern",
  reason: "1 file",
  since: 0,
};

describe("who reads the review is decided on the guard alone, by one conditional change each", () => {
  test("the guardian claims first: it takes, and the Lookout's fallback finds the ask gone", () => {
    const claim = claimOf(ASKED, "t-fern", AT, 9);
    expect([claim, hereOf(claim, ASKED, "untaken")]).toEqual([
      {
        kind: "taking",
        ...AT,
        tendy: "t-fern",
        name: "Fern",
        reason: "1 file",
        since: 9,
      },
      null,
    ]);
  });

  test("the Lookout falls back first: it reads here, and the guardian's claim loses", () => {
    const here = hereOf(ASKED, ASKED, "untaken");
    expect([here, claimOf(here, "t-fern", AT, 9)]).toEqual([
      { kind: "here", ...AT, why: "untaken" },
      null,
    ]);
  });

  test("a claim wins only on its own ask, at the same head and round; a taking claim is its own to resume", () => {
    const taking = claimOf(ASKED, "t-fern", AT, 9);
    expect([
      claimOf(ASKED, "t-sage", AT, 9),
      claimOf(ASKED, "t-fern", { head: "def", round: 0 }, 9),
      claimOf(null, "t-fern", AT, 9),
      claimOf(taking, "t-fern", AT, 12),
    ]).toEqual([null, null, null, taking]);
  });

  test("a claim ends taken, or refused with the start's words; the fallback moves a refused or taken guard only as it was read", () => {
    const taking = claimOf(ASKED, "t-fern", AT, 9);
    const refused: Guard = {
      kind: "refused",
      ...AT,
      tendy: "t-fern",
      name: "Fern",
      reason: "1 file",
      why: "denied",
    };
    expect([
      takenOf(taking, "t-fern", AT, "t-rev"),
      refusedOf(taking, "t-fern", AT, "denied"),
      takenOf(ASKED, "t-fern", AT, "t-rev"),
      hereOf(refused, refused, "x"),
      hereOf(refused, ASKED, "x"),
    ]).toEqual([
      {
        kind: "taken",
        ...AT,
        tendy: "t-fern",
        name: "Fern",
        reason: "1 file",
        reviewer: "t-rev",
      },
      {
        kind: "refused",
        ...AT,
        tendy: "t-fern",
        name: "Fern",
        reason: "1 file",
        why: "denied",
      },
      null,
      { kind: "here", ...AT, why: "x" },
      null,
    ]);
  });
});

describe("how long the Lookout waits on a guardian", () => {
  const MINUTE = 60_000;
  const waiting: Waiting = {
    kind: "asked",
    ...AT,
    tendy: "t-fern",
    name: "Fern",
    reason: "1 file",
    since: 0,
  };

  test.each([
    [
      "a guardian that ended",
      { alive: false, taking: false, uncarried: [] },
      MINUTE,
      endedFirstWords("Fern"),
    ],
    [
      "a guardian whose take mark went stale",
      { alive: true, taking: false, uncarried: [] },
      MINUTE,
      staleWords("Fern"),
    ],
    [
      "a guardian whose garden lacks the carries a Reviewer needs",
      { alive: true, taking: false, uncarried: UNCARRIED },
      MINUTE,
      uncarriedWords("Fern", UNCARRIED),
    ],
    [
      "an ask fifteen minutes old",
      { alive: true, taking: true, uncarried: [] },
      15 * MINUTE,
      untakenWords("Fern", 15),
    ],
    [
      "a living, taking guardian within fifteen minutes",
      { alive: true, taking: true, uncarried: [] },
      15 * MINUTE - 1,
      "wait",
    ],
  ] as const)("an ask, %s", (_, guardian, now, why) => {
    const waited = waitedOn(waiting, guardian, now);
    expect(waited.kind === "back" ? waited.why : waited.kind).toBe(why);
  });

  test.each([
    [
      "a guardian that ended",
      { alive: false, taking: true, uncarried: [] },
      MINUTE,
      endedFirstWords("Fern"),
    ],
    [
      "a claim whose guardian's mark is stale, as when its take resumes after a pause",
      { alive: true, taking: false, uncarried: [] },
      MINUTE,
      "wait",
    ],
    [
      "a claim fifteen minutes old",
      { alive: true, taking: true, uncarried: [] },
      15 * MINUTE,
      untakenWords("Fern", 15),
    ],
  ] as const)("a claim, %s", (_, guardian, now, why) => {
    const waited = waitedOn({ ...waiting, kind: "taking" }, guardian, now);
    expect(waited.kind === "back" ? waited.why : waited.kind).toBe(why);
  });
});

test("a local folder that ends like a GitHub URL still needs its origin checked", () => {
  expect(repositoryIn("/work/github.com/fern/studio")).toBeNull();
  expect(repositoryIn("git@github.com:fern/studio.git")).toEqual({
    owner: "fern",
    repo: "studio",
  });
  expect(repositoryIn("https://github.com/fern/studio")).toEqual({
    owner: "fern",
    repo: "studio",
  });
});

test.each([
  "https://example:placeholder@github.com/o/shed.git",
  "org-123@github.com:o/shed.git",
  "github.com:o/shed.git",
  "https://www.github.com/o/shed",
  "http://github.com/o/shed",
  "ssh://moss@github.com/o/shed.git",
])("reviewers keep recognizing a GitHub project in origin %s", (address) => {
  expect(repositoryIn(address)).toEqual({ owner: "o", repo: "shed" });
});
test.each([
  "/tmp/github.com/o/shed",
  "https://elsewhere.test/github.com/o/shed",
  "https://notgithub.com/o/shed",
  "git@notgithub.com:o/shed.git",
  "https://github.com/o/shed/extra",
])("a lookalike origin cannot match an approval (%s)", (address) =>
  expect(repositoryIn(address)).toBeNull(),
);
