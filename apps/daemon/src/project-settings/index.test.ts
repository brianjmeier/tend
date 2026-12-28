import { expect, test } from "bun:test";

import {
  projectCardIn,
  TendyId,
  type Json,
  type ProjectLine,
} from "../../../../packages/protocol/src/index";
import type { Adapters } from "../../../../packages/programs/src/adapters";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import type {
  Brings,
  ProjectPrint,
} from "../../../../packages/programs/src/project-settings";
import type { Asks, Stated } from "../asks/index";
import { done } from "../../../../packages/tend/src/answers";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { Writer } from "../state/index";
import { cardOf } from "./card";
import { projectAnswers } from "./index";

const TENDY = TendyId.spelled("t-one");
const OTHER = TendyId.spelled("t-two");
const HELPER = TendyId.spelled("t-helper");

const SHOP = "github.com/acme/shop";

const TRUSTED = "/work/trusted";
const NOT_USED = [{ says: "The setting later", code: null }];

const NOTES = { print: "notes", server: "notes" };
const print = (one: string): ProjectPrint => ({ print: one, server: null });

/** What the checkout in this folder brings, while the one the person trusts holds what is given last. */
const brings = (
  items: readonly ProjectPrint[],
  trusted: () => Promise<readonly ProjectPrint[]>,
  at: { readonly project: string; readonly folder: string } = {
    project: SHOP,
    folder: "/work/shop",
  },
): Checkouts => ({ here: broughtBy(items, at), trusted });

type Checkouts = {
  readonly here: Brings;
  readonly trusted: () => Promise<readonly ProjectPrint[]>;
};

const broughtBy = (
  items: readonly ProjectPrint[],
  at: { readonly project: string; readonly folder: string },
): Brings =>
  items.length === 0
    ? { kind: "none", at }
    : {
        kind: "own",
        at,
        called: "acme/shop",
        items,
        print: items.map((one) => one.print).join(" "),
        shown: {
          kind: "rows",
          rows: [{ says: "Sets A", code: "1" }],
          folded: {
            says: "1 command runs when an agent uses a skill",
            rows: [{ says: "The skill a runs", code: "ls" }],
          },
        },
      };

/** A project whose settings are the last ones given, trusted in Claude Code or not. */
const held = (
  first: Checkouts,
  isTrusted: boolean,
  servers: readonly string[] = [],
  kept = new Map<string, Json | null>(),
) => {
  let now = first;
  let trusts = isTrusted;
  let notUsed: readonly ProjectLine[] = NOT_USED;
  const notes: string[] = [];
  let chosen: readonly Json[] = [];
  const goesOn: TendyId[] = [];
  let writes = 0;
  let looks = async (): Promise<void> => {};
  const writer = {
    doc: () => ({ part: (key: string) => kept.get(key) ?? null }),
    commit: async (
      change: (doc: never) => ReadonlyMap<string, Json | null>,
    ) => {
      writes += 1;
      for (const [key, value] of change(undefined as never))
        kept.set(key, value);
    },
  } as unknown as Writer;
  const adapters: Adapters = {
    ...ADAPTERS,
    "claude-code": {
      ...ADAPTERS["claude-code"],
      readsProject: async (_, { cwd }) => ({
        brings:
          cwd === TRUSTED
            ? broughtBy(await now.trusted(), {
                project: SHOP,
                folder: TRUSTED,
              })
            : now.here,
        notUsed,
      }),
      knownProjects: async () => {
        await looks();
        return [{ folder: TRUSTED, project: SHOP, isTrusted: trusts, servers }];
      },
    },
  };
  const answers = projectAnswers({
    world: fakeWorld(FAKE_START).world,
    machine: "local",
    adapters,
    writer,
    settings: () => ({
      here: () => ({ chosen }) as never,
      add: async (_at, id, item) => {
        chosen = [...chosen, item];
        return done("written", id);
      },
      writeAll: async (_at, [write]) => {
        chosen = write!.value as readonly Json[];
        return done("written", true);
      },
    }),
    hasEnded: () => false,
    helps: (tendy) => tendy === HELPER,
    goesOn: async (tendy) => {
      goesOn.push(tendy);
    },
    note: async (tendy, words) => {
      notes.push(`${tendy}: ${words}`);
    },
    report: (what, error) => {
      throw new Error(`${what}: ${String(error)}`);
    },
    touched: () => {},
  });
  /** The person's answer on the card that stands. */
  const answer = async (label: string): Promise<void> => {
    answers.observed({
      entries: [TENDY, OTHER].map((id) => ({
        id,
        parent: null,
        machine: "local",
      })),
    } as never);
    const cards: { readonly key: string; readonly stated: Stated }[] = [];
    await answers.reconcile({
      open: () => [],
      stateAs: async (
        _from: TendyId,
        key: string,
        state: () => Stated | null,
      ) => {
        cards.push({ key, stated: state()! });
      },
    } as unknown as Asks);
    const [{ key, stated }] = cards as [(typeof cards)[number]];
    const taken = await answers
      .reminders(undefined as never)
      .answering(
        { ...stated, askedBy: "reminder", key } as never,
        [{ kind: "picked", labels: [label], words: "" }] as never,
      );
    if (JSON.stringify(taken).includes("refus"))
      throw new Error(JSON.stringify(taken));
  };
  return {
    answers,
    answer,
    writes: () => writes,
    goesOn,
    store: kept,
    looksFor: (look: () => Promise<void>) => {
      looks = look;
    },
    use: async (tendy = TENDY) => {
      const found = await answers.forLaunch(tendy, "claude-code", {
        cwd: "/work/shop",
        account: null,
      });
      return "goesOn" in found ? null : found.use;
    },
    notes,
    brings: (rows: readonly ProjectLine[]) => {
      notUsed = rows;
    },
    becomes: (next: Checkouts) => {
      now = next;
    },
    trust: () => {
      trusts = true;
    },
    kept: () => chosen,
    says: (now: readonly Json[]) => {
      chosen = now;
    },
  };
};

const A = brings([print("a"), NOTES], async () => [print("a"), NOTES]);
const yes = (...prints: readonly string[]): readonly Json[] => [
  { project: SHOP, answer: "Used", prints },
];

test("an answer that comes while a start is still looking lets that start go on", async () => {
  const looking = Promise.withResolvers<readonly ProjectPrint[]>();
  const { use, says, answers } = held(
    brings([print("a")], () => looking.promise),
    true,
  );
  const started = use();
  await Promise.resolve();
  says(yes("a"));
  looking.resolve([]);
  expect(await started).toEqual({ kind: "agreed", off: [] });
  expect(answers.waitsFor(TENDY)).toBeNull();
});

test("starts that come together in a project the person trusts keep one answer for it", async () => {
  const { use, kept } = held(A, true);
  const off = { kind: "agreed", off: ["notes"] };
  expect(await Promise.all([use(), use(OTHER)])).toEqual([off, off] as never);
  expect(kept()).toEqual(yes("a"));
});

test("trust covers what the project held when Tend first looked: nothing then means a question later", async () => {
  const { use, becomes, kept, answers } = held(
    brings([], async () => []),
    true,
  );
  expect(await use()).toEqual({ kind: "leftOut" });
  await new Promise<void>((resolve) => setImmediate(resolve));
  becomes(A);
  expect(await use()).toBeNull();
  expect(answers.waitsFor(TENDY)).toBe("acme/shop");
  expect(kept()).toEqual([]);
});

test("a start is covered when each thing it brings was agreed to, in whatever checkout, and by nothing less", async () => {
  const { use, becomes } = held(
    brings([print("b")], async () => [print("a"), print("c")]),
    true,
  );
  expect(await use()).toBeNull();
  const now = async (...items: readonly string[]): Promise<boolean> => {
    becomes(
      brings(items.map(print), async () => [], {
        project: SHOP,
        folder: "/work/again",
      }),
    );
    return (await use()) !== null;
  };
  expect(await now("a", "c")).toBe(true);
  expect(await now("c")).toBe(true);
  expect(await now("a", "b")).toBe(false);
});

test("trust that is written after Tend's first look counts for nothing", async () => {
  const { use, trust } = held(A, false);
  expect(await use(OTHER)).toBeNull();
  trust();
  expect(await use()).toBeNull();
});

test("a tool server alone is asked about, unless the person trusts the project: then it stays off", async () => {
  const servers = brings([NOTES], async () => [NOTES]);
  expect(await held(servers, false).use()).toBeNull();
  expect(await held(servers, true).use()).toMatchObject({ off: ["notes"] });
});

test("a tool server the person approved by name is used as it was then, and asked about once its command changes", async () => {
  for (const isTrusted of [true, false]) {
    const { use, becomes } = held(
      brings([NOTES], async () => [NOTES]),
      isTrusted,
      ["notes"],
    );
    expect(await use()).toEqual({ kind: "agreed", off: [] });
    becomes(brings([{ ...NOTES, print: "changed" }], async () => []));
    expect(await use()).toBeNull();
  }
});

test("an answer taken out in Settings is asked about again in a project the person trusts", async () => {
  const { use, says } = held(A, true);
  says([{ project: SHOP, answer: "Left out", prints: [] }]);
  expect(await use()).toEqual({ kind: "leftOut" });
  says([]);
  expect(await use()).toBeNull();
});

test("a checkout that takes the origin of another gains what was agreed there and nothing else, and its card names its own folder", async () => {
  const elsewhere = {
    project: "github.com/other/thing",
    folder: "/work/other",
  };
  const claims = { ...elsewhere, project: SHOP };
  const { use, says, becomes, answers } = held(
    brings([print("a")], async () => [], elsewhere),
    false,
  );
  says(yes("a"));
  expect(await use()).toBeNull();
  becomes(brings([print("a")], async () => [], claims));
  expect(await use()).toMatchObject({ kind: "agreed" });
  becomes(brings([print("a"), print("mine")], async () => [], claims));
  expect(await use()).toBeNull();
  const stated: Stated[] = [];
  answers.observed({
    entries: [{ id: TENDY, parent: null, machine: "local" }],
  } as never);
  await answers.reconcile({
    open: () => [],
    stateAs: async (
      _from: TendyId,
      _key: string,
      state: () => Stated | null,
    ) => {
      stated.push(state()!);
    },
  } as unknown as Asks);
  const { lines, folds } = projectCardIn(
    JSON.parse(JSON.stringify(stated[0])).context,
  );
  expect(lines).toEqual([
    { says: "Sets A", code: "1" },
    { says: "The folder is", code: "/work/other" },
  ]);
  expect(folds).toEqual([
    {
      says: "1 command runs when an agent uses a skill",
      lines: [{ says: "The skill a runs", code: "ls" }],
    },
    {
      says: "Tend does not use one more thing of this project, whatever you answer",
      lines: [{ says: "The setting later", code: null }],
    },
  ]);
});

test("what Tend does not use is said once for each project and list where nothing is asked, however many agents start there", async () => {
  const {
    use,
    notes,
    brings: now,
  } = held(
    brings([], async () => []),
    false,
  );
  await use();
  await use(OTHER);
  now([{ says: "In .claude", code: "flows" }]);
  await use(OTHER);
  await use();
  expect(notes).toEqual([
    `${TENDY}: Tend does not use all this project brings for its agents: The setting later.`,
    `${OTHER}: Tend does not use all this project brings for its agents: In .claude: flows.`,
  ]);
});

test("the card says beside the yes what makes Tend ask again, and what does not", () => {
  const card = cardOf(
    {
      project: SHOP,
      folder: "/work/shop",
      called: "acme/shop",
      print: "a",
      prints: ["a"],
      shown: { kind: "rows", rows: [], folded: null },
      notUsed: [],
      tendies: [TENDY],
      isAnswered: false,
    },
    FAKE_START,
  );
  expect(card).toMatchObject({
    questions: [
      {
        options: [
          {
            label: "Use them",
            consequence:
              "Agents here start with what this card shows. Tend asks again when that changes, and usually when a script does that a command here names by its path, such as ./tools/check.sh. Other files, installed packages and what a script calls can change unnoticed.",
          },
          { label: "Leave them out" },
        ],
      },
    ],
  });
});

test("a start without a card says what is left out there too, with the tool servers that stay off, and a card says it by itself", async () => {
  const trusted = held(A, true);
  await trusted.use();
  await trusted.use(OTHER);
  expect(trusted.notes).toEqual([
    `${TENDY}: Tend does not use all this project brings for its agents: The setting later; The tool server: notes.`,
  ]);
  const asked = held(A, false);
  await asked.use();
  await asked.answer("Use them");
  await asked.use();
  expect(asked.notes).toEqual([]);
  asked.brings([{ says: "In .claude", code: "flows" }]);
  await asked.use();
  expect(asked.notes).toEqual([
    `${TENDY}: Tend does not use all this project brings for its agents: In .claude: flows.`,
  ]);
});

/** The checkout, where Tend cannot tell what it wants denied. */
const unread: Checkouts = {
  here: {
    ...(broughtBy([print("unread")], {
      project: SHOP,
      folder: "/work/shop",
    }) as Extract<Brings, { readonly kind: "own" }>),
    shown: { kind: "unread", why: "It is not JSON" },
  },
  trusted: async () => [],
};

test("an answer given while Tend cannot read a project goes for those who wait then, and changes nothing the person said before", async () => {
  const { use, becomes, answer, kept, answers } = held(A, false);
  await use();
  await answer("Use them");
  await answers.wentOn(TENDY);
  const before = kept();
  becomes(unread);
  expect(await use()).toBeNull();
  await expect(answer("Use them")).rejects.toThrow("Choose");
  await answer("Leave them out");
  expect(await use()).toEqual({ kind: "leftOut" });
  await answers.wentOn(TENDY);
  expect([await use(), kept()]).toEqual([null, before]);
  becomes(A);
  expect(await use()).toEqual({ kind: "agreed", off: [] });
});

test("one that goes on although Tend cannot read the project says so in its conversation, each time, and so does one that helps", async () => {
  const { answers, becomes, notes } = held(unread, false);
  const start = (tendy: TendyId) =>
    answers.forLaunch(tendy, "claude-code", {
      cwd: "/work/shop",
      account: null,
    });
  const waits = await start(TENDY);
  expect(notes).toEqual([]);
  if (!("goesOn" in waits)) throw new Error("it does not wait");
  expect(waits.goesOn().use).toEqual({ kind: "leftOut" });
  await start(HELPER);
  const said =
    "Tend could not read this project's settings, so what the project wants denied or asked may be missing here: It is not JSON. Tend looks again at the next start.";
  expect(notes).toEqual([`${TENDY}: ${said}`, `${HELPER}: ${said}`]);
  becomes(A);
  const next = await start(OTHER);
  if ("goesOn" in next) next.goesOn();
  expect(notes).toHaveLength(2);
});

test("one in a project that was left out says so too where Tend cannot read what it forbids", async () => {
  const { use, says, becomes, notes, answers } = held(unread, false);
  says([{ project: SHOP, answer: "Left out", prints: [] }]);
  expect(await use()).toEqual({ kind: "leftOut" });
  expect(answers.waitsFor(TENDY)).toBeNull();
  expect(notes).toEqual([
    expect.stringContaining("may be missing here: It is not JSON."),
  ]);
  becomes(A);
  await use(OTHER);
  expect(notes.join()).not.toContain(`${OTHER}: Tend could not read`);
});

test("one that waits because a project could not be read tries again once another reads it", async () => {
  const { use, becomes, goesOn, says, answers } = held(unread, false);
  says(yes("a", "notes"));
  expect(await use()).toBeNull();
  becomes(A);
  await use(OTHER);
  expect([goesOn, answers.waitsFor(TENDY)]).toEqual([[TENDY], "acme/shop"]);
  await use();
  expect(answers.waitsFor(TENDY)).toBeNull();
  becomes(unread);
  await use();
  becomes(brings([], async () => []));
  await use(OTHER);
  expect(goesOn).toEqual([TENDY, TENDY]);
});

test("one that waits already writes nothing when it is tried again", async () => {
  const { use, writes } = held(A, false);
  await use();
  const before = writes();
  expect([await use(), await use()]).toEqual([null, null]);
  expect(writes()).toBe(before);
});

test("one that helps another never waits: it starts without what needs a word, raises no card, and says nothing", async () => {
  const { use, answers, notes } = held(A, false);
  expect(await use(HELPER)).toEqual({ kind: "leftOut" });
  expect([answers.waitsFor(HELPER), notes]).toEqual([null, []]);
  const quiet = held(
    brings([], async () => []),
    false,
  );
  await quiet.use(HELPER);
  expect(quiet.notes).toEqual([]);
  await quiet.use();
  expect(quiet.notes).toHaveLength(1);
});

test("a project whose kept lines hold one that Tend says no more gets no other note, and is still told what is new", async () => {
  const quiet = brings([], async () => []);
  const first = held(quiet, false);
  await first.use();
  expect(first.notes).toHaveLength(1);
  const [[key, told]] = [...first.store].filter(([, value]) =>
    JSON.stringify(value).includes("The setting later"),
  ) as [[string, Record<string, readonly string[]>]];
  const earlier =
    "Commands in a folder have a dash in their name here: /team-ship for /team:ship.";
  first.store.set(key, { [SHOP]: [...told[SHOP]!, earlier] });
  const next = held(quiet, false, [], first.store);
  await next.use();
  await next.use(OTHER);
  expect(next.notes).toEqual([]);
  next.brings([...NOT_USED, { says: "The setting newer", code: null }]);
  await next.use();
  expect(next.notes).toEqual([expect.stringContaining("The setting newer")]);
});

test("the later of two kept answers counts, as where Tend stopped between keeping one and dropping the other, and the next answer leaves one", async () => {
  const { use, says, answer, becomes, kept } = held(A, false);
  says([
    { project: SHOP, answer: "Left out", prints: [] },
    { project: SHOP, answer: "Used", prints: ["a", "notes"] },
  ]);
  expect(await use()).toEqual({ kind: "agreed", off: [] });
  becomes(brings([print("b")], async () => []));
  await use();
  await answer("Use them");
  expect(kept()).toEqual(yes("a", "notes", "b"));
});

test("a yes to one version leaves those who wait with another where they are", async () => {
  const { use, becomes, answer, goesOn, answers } = held(A, false);
  await use();
  becomes(brings([print("b")], async () => []));
  await use(OTHER);
  await answer("Use them");
  expect([goesOn, answers.waitsFor(TENDY), answers.waitsFor(OTHER)]).toEqual([
    [TENDY],
    null,
    "acme/shop",
  ]);
});

test("one that moved to another machine with its garden waits here no more", async () => {
  const { use, answers } = held(A, false);
  await use();
  answers.observed({
    entries: [{ id: TENDY, parent: null, machine: "devbox" }],
  } as never);
  expect(answers.waitsFor(TENDY)).toBeNull();
});

test("those who wait stand on record until their start has been taken over, also when Tend stops right after the answer", async () => {
  const first = held(A, false);
  await first.use();
  await first.use(OTHER);
  await first.answer("Use them");
  expect(first.goesOn).toEqual([TENDY, OTHER]);
  await first.answers.wentOn(OTHER);
  const next = held(A, false, [], first.store);
  expect([next.answers.answered(), next.answers.waitsFor(TENDY)]).toEqual([
    [TENDY],
    null,
  ]);
  await next.answers.wentOn(TENDY);
  expect(held(A, false, [], next.store).answers.answered()).toEqual([]);
});

test("a start that has nothing to ask does not wait for Tend's first look at the projects the person trusts", async () => {
  const { use, looksFor } = held(
    brings([], async () => []),
    true,
  );
  looksFor(() => new Promise<never>(() => {}));
  expect(await use()).toEqual({ kind: "leftOut" });
});

test("the card is Home's where Home is here, and else that of an agent who waits and is awake, for as long as it does", async () => {
  const { use, answers } = held(A, false);
  await use();
  await use(OTHER);
  const holders: TendyId[] = [];
  const asks = {
    open: () => [],
    stateAs: async (
      from: TendyId,
      _key: string,
      state: () => Stated | null,
    ) => {
      if (state() !== null) holders.push(from);
    },
  } as unknown as Asks;
  const garden = TendyId.spelled("t-garden");
  const home = TendyId.spelled("t-home");
  const entry = (id: TendyId, parent: TendyId, kind: "awake" | "snoozed") => ({
    id,
    parent,
    machine: "local",
    snooze: { kind },
  });
  const here = [entry(garden, home, "snoozed"), entry(TENDY, garden, "awake")];
  for (const entries of [
    here,
    [...here, entry(OTHER, home, "awake")],
    [...here, { ...entry(home, home, "awake"), parent: null }],
  ]) {
    answers.observed({ entries } as never);
    await answers.reconcile(asks);
  }
  expect(holders).toEqual([TENDY, OTHER, home]);
});
