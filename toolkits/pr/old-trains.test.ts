import { describe, expect, test } from "bun:test";
import { defineRole, type Json, type Tend } from "tend";
import { garden, memoryStore, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detailOf,
  head,
  ok,
  onGitHub,
  pull,
  status,
  TEND,
  type Pull,
} from "../github/fixtures";
import {
  allSent,
  doneOf,
  keeping,
  oldTrain,
  plantAccepted,
  REST,
  writesSent,
} from "./fixtures";
import { branchKey } from "./agreement";
import { manualKey } from "./drafts";
import { CARRIED, endOnTrain, wasOnTrain } from "./old-trains";
import { OLD_TRAINS_MS } from "./old-trains-told";
import { EMPTY, keyOf, NOT_BLOCKED } from "./record";
import { WATCH_LOOK_MS } from "./watch";

const ref = (number: number) => ({ owner: "o", repo: "r", number });

const role = (id: string, palette: "home" | "role-1") =>
  defineRole({
    id,
    tools: [
      ...Object.keys(keeping.tools).map((name) => `pr.${name}`),
      "github.pulls",
    ],
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette,
    offeredFirst: false,
  });

const planted = (): Garden => {
  const g = garden({
    toolkits: [github, keeping],
    roles: [role("gardener", "home"), role("fixer", "role-1")],
  });
  onGitHub(g.world, "t0ken");
  g.setListeners(g.home, "on");
  return g;
};

const keep = async (tend: Tend, key: string, value: unknown): Promise<void> => {
  doneOf(await tend.call("pr.plant", { key, value: JSON.stringify(value) }));
};

/** How an update finds a train, before anything of this version has looked. */
const trained = async (
  g: Garden,
  garden: string,
  members: readonly number[],
  edges: readonly Json[],
): Promise<void> => {
  doneOf(
    await g.tendOf(g.home).call("pr.plant", oldTrain(garden, members, edges)),
  );
};

const peek = async (g: Garden, key: string): Promise<Json> =>
  doneOf(await g.tendOf(g.home).call("pr.peek", { key })).value ?? null;

const waitingOn = (reason: { readonly [field: string]: Json }) => ({
  ...NOT_BLOCKED,
  blocks: [{ block: { kind: "pr", pr: 1 }, ...reason }],
  unmet: [{ kind: "pr", pr: 1 }],
});

const STEP = { call: "pr.view", input: ref(2) };

const edge = (
  from: number,
  to: number,
  kind: "after" | "stacked",
  steps: readonly Json[],
): Json => ({
  from: ref(from),
  to: ref(to),
  kind,
  steps: [...steps],
  by: "tendy:t-fern",
  at: 7,
});

const shows = (g: Garden, n: number, more: Pull): void =>
  answer(
    g.world.http,
    detailOf(
      { ...pull(n, 1), id: `PR_tray_${n}`, title: `Tray ${n}`, ...more },
      { login: TEND },
    ),
  );

const looked = async (g: Garden): Promise<void> => {
  await g.advance(OLD_TRAINS_MS);
  await g.acted();
};

const said = (g: Garden): readonly Json[] =>
  g
    .record()
    .asks.flatMap((one) =>
      one.wants.kind === "look"
        ? [[one.from, one.wants.what, one.context, one.version]]
        : [],
    );

const trainKeys = async (g: Garden): Promise<readonly string[]> =>
  (await g.keys("pr")).filter(
    (key) => key.includes("train") && key !== CARRIED,
  );

const carried = async (g: Garden): Promise<readonly Json[]> =>
  ((await peek(g, CARRIED)) as { readonly members: readonly Json[] } | null)
    ?.members ?? [];

/** What pr.gates says holds a pull request, which the list and the board read, too. */
const holds = async (g: Garden, n: number, more: Pull): Promise<Json> => {
  shows(g, n, more);
  const { lands, manual, holds } = doneOf(
    await g.tendOf(g.home).call("pr.gates", ref(n)),
  );
  return [lands, manual, holds] as Json;
};

const asks = async (g: Garden, n: number, more: Pull) => ({
  yours: JSON.stringify(await holds(g, n, more)).includes(YOURS.line),
});

const YOURS = {
  who: "person",
  line: "your yes: you asked that nothing lands without you",
  holds: "draft",
};

const UNREAD = {
  ...YOURS,
  line: "your yes: the list of changes from your merge trains can't be read, so Tend lands no change before your yes to it",
};

const manualAs = (why: "unagreed" | "taken") => ({
  kind: "manual",
  why,
  who: "person",
  line: "Manual: only you mark it ready and merge it",
  holds: "draft",
});

const ASKED =
  "Tend lands none of these before your yes. It asks for it on a card of the change's own, once its proof, its review and what it waits for are in:";

const ONLY_YOU = "Only you mark these ready and merge them:";

const saysYes = async (g: Garden, n: number): Promise<void> => {
  shows(g, n, {});
  doneOf(
    await g.press(g.home).call("pr.sayYes", {
      ...ref(n),
      head: head(n, 1),
      covers: [`every-change:${n}`],
    }),
  );
};

describe("a pull request an older version kept on a merge train", () => {
  const on = (n: number) => ({ ...ref(n), head: head(n, 1) });

  test("waits for the person's yes where it is agreed, and stays manual where nothing is agreed or they took it over", async () => {
    const g = planted();
    await trained(g, g.home, [1, 2, 3], []);
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    await plantAccepted(g, head(3, 1), "robin/pr-3");
    await keep(g.tendOf(g.home), manualKey(ref(3)), "person");
    [1, 2, 3].forEach((n) => shows(g, n, {}));
    await looked(g);
    expect([
      await holds(g, 1, {}),
      await holds(g, 2, {}),
      await holds(g, 3, {}),
      await trainKeys(g),
    ]).toEqual([
      [false, false, [YOURS]],
      [false, true, [manualAs("unagreed")]],
      [false, true, [manualAs("taken")]],
      [],
    ]);
  });

  test("waits for that yes too where it is agreed only after the update", async () => {
    const g = planted();
    await trained(g, g.home, [1], []);
    shows(g, 1, {});
    await looked(g);
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    expect(await holds(g, 1, {})).toEqual([false, false, [YOURS]]);
  });

  test("is not answered by a yes the person gave before they put it on the train, whatever its branch is called", async () => {
    const g = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    await plantAccepted(g, head(2, 1), "robin/pr-2");
    await saysYes(g, 1);
    await saysYes(g, 2);
    await g.advance(60_000);
    await trained(g, g.home, [1], []);
    shows(g, 1, {});
    await looked(g);
    const other = (await peek(g, branchKey("o", "r", "robin/pr-2"))) as {
      readonly yes: readonly Json[];
    };
    const before = await holds(g, 1, {});
    await saysYes(g, 1);
    await looked(g);
    expect([before, other.yes.length, await holds(g, 1, {})]).toEqual([
      [false, false, [YOURS]],
      1,
      [true, false, []],
    ]);
  });

  test("is answered by a yes the person gives after the update, also where that is the first thing that happens", async () => {
    const g = planted();
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    await saysYes(g, 1);
    await g.advance(60_000);
    await trained(g, g.home, [1], []);
    await saysYes(g, 1);
    const first = await holds(g, 1, {});
    await looked(g);
    expect([await trainKeys(g), first, await holds(g, 1, {})]).toEqual([
      [],
      [true, false, []],
      [true, false, []],
    ]);
  });

  test("goes back to draft until the yes where a Tendy took it, and is left as it is where none did", async () => {
    const wrote = async (tended: boolean): Promise<number> => {
      const g = planted();
      const fixer = g.wear("fixer");
      if (tended) doneOf(await fixer.call("pr.take", ref(1)));
      await plantAccepted(g, head(1, 1), "robin/pr-1");
      await trained(g, g.home, [1], []);
      [1, 2, 3, 4, 5].forEach(() => shows(g, 1, {}));
      await g.advance(WATCH_LOOK_MS);
      await g.acted();
      return allSent(g).filter((one) =>
        JSON.stringify(one.body).includes("convertPullRequestToDraft"),
      ).length;
    };
    expect([(await wrote(true)) > 0, await wrote(false)]).toEqual([true, 0]);
  });

  test("is held with every other where the carried list does not read, says so, and that list is left as it is", async () => {
    const g = planted();
    await keep(g.tendOf(g.home), CARRIED, { members: "garbled" });
    await trained(g, g.home, [1], []);
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    await plantAccepted(g, head(2, 1), "robin/pr-2");
    await looked(g);
    const store = memoryStore(
      { [CARRIED]: { members: "garbled" } },
      () => false,
    );
    await endOnTrain({ store }, ref(1));
    expect([
      await holds(g, 1, {}),
      await holds(g, 2, {}),
      await peek(g, CARRIED),
      store.values.get(CARRIED),
    ]).toEqual([
      [false, false, [UNREAD]],
      [false, false, [UNREAD]],
      { members: "garbled" },
      { members: "garbled" },
    ]);
  });

  test("is answered once: another agreement does not end the wait, the person's yes does, and so it lands also after another agreement", async () => {
    const g = planted();
    await trained(g, g.home, [1], []);
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    shows(g, 1, {});
    await looked(g);
    const key = branchKey("o", "r", "robin/pr-1");
    const agreedAgain = async (by: string) => {
      const kept = (await peek(g, key)) as { readonly terms: object };
      await keep(g.tendOf(g.home), key, {
        ...kept,
        terms: { ...kept.terms, by },
      });
    };
    await agreedAgain("tendy:t-moss");
    const before = await holds(g, 1, {});
    shows(g, 1, {});
    doneOf(
      await g
        .press(g.home)
        .call("pr.sayYes", { ...on(1), covers: ["every-change:1"] }),
    );
    await agreedAgain("tendy:t-fern");
    expect([before, await holds(g, 1, {})]).toEqual([
      [false, false, [YOURS]],
      [true, false, []],
    ]);
  });

  test("still waits for the person once a time it also waited for has passed", async () => {
    const g = planted();
    const until = g.clock.now() + 60 * 60_000;
    await trained(g, g.home, [1], []);
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    const block = { kind: "until", at: until };
    await keep(g.tendOf(g.home), keyOf(ref(1)), {
      ...EMPTY,
      blocked: {
        ...NOT_BLOCKED,
        blocks: [
          { block, reasons: [{ kind: "hand", by: "tendy:t-fern", at: 9 }] },
        ],
        unmet: [block],
      },
    });
    shows(g, 1, {});
    await looked(g);
    await g.advance(2 * 60 * 60_000);
    await g.acted();
    expect([
      g.clock.now() > until,
      await holds(g, 1, {}),
      writesSent(g),
    ]).toEqual([true, [false, false, [YOURS]], []]);
  });

  test("changes nothing in its record, also not a hold an earlier version kept there on a Tendy or on the person", async () => {
    const g = planted();
    const older = (doer: string) => ({
      block: { kind: "action", doer, what: "try the kettle", startedBy: null },
      by: "person",
      at: 3,
    });
    const record = {
      ...EMPTY,
      blocked: {
        ...NOT_BLOCKED,
        blocks: [older("tendy:t-moss"), older("person")],
        unmet: [older("tendy:t-moss").block, older("person").block],
        proofs: [],
      },
    };
    await trained(g, g.home, [1, 2], []);
    await keep(g.tendOf(g.home), keyOf(ref(1)), record);
    await keep(g.tendOf(g.home), keyOf(ref(2)), { garbled: true });
    const before = [await peek(g, keyOf(ref(1))), await peek(g, keyOf(ref(2)))];
    shows(g, 1, {});
    shows(g, 2, {});
    await looked(g);
    expect([
      await peek(g, keyOf(ref(1))),
      await peek(g, keyOf(ref(2))),
      await trainKeys(g),
    ]).toEqual([...before, []] as never);
  });

  test("that shares its branch with another has a wait of its own: a yes to one, or its merge, leaves the other waiting", async () => {
    const g = planted();
    const second: Pull = { headRefName: "robin/pr-1" };
    const agreedFor = () => plantAccepted(g, head(1, 1), "robin/pr-1");
    await trained(g, g.home, [1, 2], []);
    await agreedFor();
    [1, 2].forEach((n) => shows(g, n, {}));
    await looked(g);
    shows(g, 1, {});
    doneOf(
      await g
        .press(g.home)
        .call("pr.sayYes", { ...on(1), covers: ["every-change:1"] }),
    );
    const answered = [await holds(g, 1, {}), (await asks(g, 2, second)).yours];
    const fixer = g.wear("fixer");
    doneOf(await fixer.call("pr.take", ref(1)));
    [1, 2, 3, 4, 5].forEach(() => shows(g, 1, { state: "MERGED" }));
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    const ended = (await carried(g)).map(
      (one) => (one as { readonly pull: Json }).pull,
    );
    expect([answered, ended]).toEqual([[[true, false, []], true], [ref(2)]]);
  });

  test("seen to have merged before anything was carried over leaves nothing behind, and the others wait", async () => {
    const { key, value } = oldTrain("t-garden", [1, 2], []);
    const store = memoryStore({ [key]: JSON.parse(value) }, () => false);
    await endOnTrain({ store }, ref(1));
    expect([
      store.values.has(key),
      wasOnTrain(store.values.get(CARRIED) ?? null, ref(1)),
      wasOnTrain(store.values.get(CARRIED) ?? null, ref(2)),
    ]).toEqual([false, false, true]);
  });

  test("is carried over in one write: where the store closes before it, the train stays whole, nothing is marked and nothing lands", async () => {
    const g = planted();
    await trained(g, g.home, [1, 2], []);
    const before = await peek(g, `train:${g.home}`);
    g.breakOnce({ keep: "pr" }, 0);
    shows(g, 1, {});
    const pressed = await g
      .press(g.home)
      .call("pr.merge", { ...on(1), how: "squash" });
    expect([
      pressed.kind,
      await peek(g, `train:${g.home}`),
      await g.keys("pr"),
      writesSent(g),
    ]).toEqual(["refused", before, [`train:${g.home}`], []]);
  });
});

describe("the arrows of an old merge train", () => {
  test("leave the waits they set as ordinary ones, which whoever tends the pull request lifts", async () => {
    const reasons = [
      { by: "tendy:t-fern", at: 9 },
      { by: "tendy:t-fern", at: 9, reason: "drawn" },
      {
        reasons: [{ kind: "train", by: "tendy:t-fern", at: 9, steps: [STEP] }],
      },
    ];
    const lifted: Json[] = [];
    for (const reason of reasons) {
      const g = planted();
      const fixer = g.wear("fixer");
      doneOf(await fixer.call("pr.take", ref(2)));
      const taken = (await peek(g, keyOf(ref(2)))) as {
        readonly [field: string]: Json;
      };
      await keep(fixer, keyOf(ref(2)), {
        ...taken,
        blocked: waitingOn(reason as never),
      });
      await trained(g, g.home, [1, 2], [edge(1, 2, "after", [])]);
      shows(g, 1, {});
      shows(g, 2, {});
      await looked(g);
      shows(g, 2, {});
      const { blocked } = doneOf(await fixer.call("pr.gates", ref(2)));
      shows(g, 2, {});
      shows(g, 2, {});
      g.world.http.respond(
        "POST",
        `${REST}/issues/2/comments`,
        ok({ id: 1, html_url: "https://github.com/o/r/pull/2#issuecomment-1" }),
      );
      const after = doneOf(
        await fixer.call("pr.unblock", { ...ref(2), by: "#1" }),
      );
      lifted.push([
        (blocked as readonly { readonly by: Json }[]).map((one) => one.by),
        after.blocks ?? null,
      ]);
    }
    expect(lifted).toEqual([
      [["#1"], []],
      [["#1"], []],
      [["#1"], []],
    ]);
  });

  test("that the person drew stay theirs beside another's reason: whoever tends the pull request does not lift that wait, also before any look after the update", async () => {
    const arrow = (more: { readonly [field: string]: Json }) => ({
      kind: "train",
      by: "person",
      at: 9,
      steps: [],
      ...more,
    });
    const byHand = { kind: "hand", by: "tendy:t-fern", at: 5 };
    const after = async (
      reasons: readonly Json[],
      edges: readonly Json[],
    ): Promise<Json> => {
      const g = planted();
      const fixer = g.wear("fixer");
      doneOf(await fixer.call("pr.take", ref(2)));
      const taken = (await peek(g, keyOf(ref(2)))) as {
        readonly [field: string]: Json;
      };
      await keep(fixer, keyOf(ref(2)), {
        ...taken,
        blocked: waitingOn({ reasons } as never),
      });
      await trained(g, g.home, [1, 2], edges);
      shows(g, 2, { isDraft: true });
      shows(g, 2, { isDraft: true });
      g.world.http.respond(
        "GET",
        `${REST}/pulls/1`,
        ok({ number: 1, merged: false, state: "open" }),
      );
      const lifted = await fixer.call("pr.unblock", { ...ref(2), by: "#1" });
      const kept = (await peek(g, keyOf(ref(2)))) as {
        readonly blocked: {
          readonly blocks: readonly {
            readonly reasons: readonly { readonly by: Json }[];
          }[];
        };
      };
      return [
        lifted.kind === "refused"
          ? lifted.refusal.kind.kind
          : (doneOf(lifted).stillWaits ?? null),
        kept.blocked.blocks.flatMap((one) => one.reasons.map(({ by }) => by)),
      ];
    };
    const theirs = ["o/r#2 still waits for #1: the person set it", ["person"]];
    const onTrain = { ...(edge(1, 2, "after", []) as object), by: "person" };
    expect([
      await after([byHand, arrow({})], []),
      await after([byHand], [onTrain]),
      await after([arrow({})], []),
    ]).toEqual([theirs, theirs, ["denied", ["person"]]]);
  });

  test("that were stacked, or kept steps, are dropped and said to be gone", async () => {
    const dropped = "Nothing ever ran those steps.";
    const contextOf = async (
      edges: readonly Json[],
      reasons: readonly Json[],
    ): Promise<boolean> => {
      const g = planted();
      await trained(g, g.home, [1, 2], edges);
      if (reasons.length > 0)
        await keep(g.tendOf(g.home), keyOf(ref(2)), {
          ...EMPTY,
          blocked: waitingOn({ reasons } as never),
        });
      shows(g, 1, {});
      shows(g, 2, {});
      await looked(g);
      return JSON.stringify(said(g)).includes(dropped);
    };
    const drawn = { kind: "train", by: "tendy:t-fern", at: 9 };
    expect([
      await contextOf([], []),
      await contextOf([edge(1, 2, "after", [])], []),
      await contextOf([edge(1, 2, "stacked", [])], []),
      await contextOf([edge(1, 2, "after", [STEP])], []),
      await contextOf([], [{ ...drawn, steps: [] }]),
      await contextOf([], [{ ...drawn, steps: [STEP] }]),
    ]).toEqual([false, false, true, true, false, true]);
  });
});

describe("the person is told of their old merge trains", () => {
  test("once, by Home, with every open pull request of every garden by its title; one that merged is let go of, and one that closed is not named but still waits if it opens again", async () => {
    const g = planted();
    await trained(g, g.home, [1, 4], []);
    await trained(g, "t-gone", [2, 3], []);
    await trained(g, "t-empty", [], []);
    await keep(g.tendOf(g.home), `train-placed:${g.home}`, true);
    await keep(g.tendOf(g.home), "train-placed:t-gone", true);
    shows(g, 2, { isDraft: true });
    shows(g, 3, { state: "CLOSED" });
    shows(g, 1, {});
    shows(g, 4, { state: "MERGED" });
    g.wear("fixer");
    await looked(g);
    await looked(g);
    shows(g, 2, {});
    await g
      .press(g.home)
      .call("pr.merge", { ...ref(2), head: head(2, 1), how: "squash" });
    g.restart();
    await looked(g);
    expect([
      said(g),
      await trainKeys(g),
      (await carried(g)).map((one) => (one as { readonly pull: Json }).pull),
    ]).toEqual([
      [
        [
          g.home,
          "Tend no longer has merge trains",
          [
            ONLY_YOU,
            "- “Tray 2” (https://github.com/o/r/pull/2)",
            "- “Tray 1” (https://github.com/o/r/pull/1)",
          ].join("\n"),
          1,
        ],
      ],
      [],
      [ref(2), ref(3), ref(1)],
    ]);
  });

  test("in true words for each: one that asks for their yes, one only they merge, and none for one they answered since", async () => {
    const g = planted();
    await trained(g, g.home, [1, 2, 3], []);
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    await plantAccepted(g, head(3, 1), "robin/pr-3");
    // Carried over by a decision before Home looks, and answered then.
    shows(g, 9, {});
    await g
      .press(g.home)
      .call("pr.merge", { ...ref(9), head: head(9, 1), how: "squash" });
    await saysYes(g, 3);
    [1, 2, 3].forEach((n) => shows(g, n, {}));
    await looked(g);
    expect(said(g).map((one) => (one as readonly Json[])[2])).toEqual([
      [
        ASKED,
        "- “Tray 1” (https://github.com/o/r/pull/1)",
        ONLY_YOU,
        "- “Tray 2” (https://github.com/o/r/pull/2)",
      ].join("\n"),
    ]);
  });

  test("also of one whose train came back under the same name before they were told, and a yes given since stays", async () => {
    const g = planted();
    await trained(g, g.home, [1, 3], []);
    shows(g, 9, {});
    await g
      .press(g.home)
      .call("pr.merge", { ...ref(9), head: head(9, 1), how: "squash" });
    const first = await trainKeys(g);
    await plantAccepted(g, head(3, 1), "robin/pr-3");
    await saysYes(g, 3);
    await trained(g, g.home, [2], []);
    [1, 3, 2].forEach((n) => shows(g, n, {}));
    await looked(g);
    const words = JSON.stringify(said(g));
    const { yes } = (await peek(g, branchKey("o", "r", "robin/pr-3"))) as {
      readonly yes: readonly Json[];
    };
    expect([
      first.filter((key) => key.startsWith("train")),
      words.includes("Tray 1"),
      words.includes("Tray 2"),
      yes.length,
    ]).toEqual([[], true, true, 1]);
  });

  test("naming one by its number where GitHub does not say its title", async () => {
    const g = planted();
    await trained(g, g.home, [1], []);
    answer(g.world.http, status(502, [], ""));
    await looked(g);
    expect(JSON.stringify(said(g))).toContain(
      "GitHub did not show these just now. None of them lands before you say so:\\n- o/r#1 (https://github.com/o/r/pull/1)",
    );
  });

  test("and not at all where every pull request on them has merged", async () => {
    const g = planted();
    await trained(g, g.home, [1], []);
    shows(g, 1, { state: "MERGED" });
    await looked(g);
    expect([said(g), await trainKeys(g)]).toEqual([[], []]);
  });

  test("of one that does not read, which stays as it is, holds what is named on it and nothing else, and is told once", async () => {
    const g = planted();
    const key = `train:${g.home}`;
    const garbled = {
      members: [{ pull: ref(1), by: "tendy:t-fern", later: true }],
      edges: "garbled",
    };
    await keep(g.tendOf(g.home), key, garbled);
    await plantAccepted(g, head(1, 1), "robin/pr-1");
    await plantAccepted(g, head(2, 1), "robin/pr-2");
    shows(g, 1, {});
    await looked(g);
    await looked(g);
    expect([
      await holds(g, 1, {}),
      await holds(g, 2, {}),
      await peek(g, key),
      said(g).length,
      JSON.stringify(said(g)).includes("could not read one of the trains"),
    ]).toEqual([[false, false, [YOURS]], [true, false, []], garbled, 1, true]);
  });
});
