import { expect, test } from "bun:test";

import {
  BuildId,
  isRecord,
  TendyId,
  WORD_BODY_LIMIT,
  type WordAction,
  type WordDetail,
} from "../../protocol/src/index";
import { FAKE_START, fakeWorld } from "../../world/src/fake";
import { FROM_UNKNOWN, localMachine } from "../../world/src/index";
import { done, refused } from "./answers";
import { findWords, openWord, pressWord, type Words } from "./live-words";
import type { OfferedCall } from "./offer";
import { toolkitCaller } from "./ports";
import type { Answer } from "../../protocol/src/index";
import type { Host, Store } from "./tend";
import { defineToolkit } from "./toolkit";

const asked = { garden: TendyId.spelled("t-fern"), said: "jar-1" };
const chip = { words: "on the shelf", tone: "ok" } as const;
const card = 'root = Stack("stack", [Title("Jam")])';
const TAKE_INPUT = { shelf: "top", jar: "1" };
const take: WordAction = {
  label: "Take jar",
  confirm: "Take a jar?",
  prompt: null,
  call: { tool: "pantry.take", input: TAKE_INPUT },
  then: [],
  by: null,
};
const tender = TendyId.spelled("t-tender");
const SHELF = defineToolkit({
  id: "shelf",
  name: "Shelf",
  jobs: [],
  needs: "Needs nothing beside it.",
  words: {},
  tools: {
    stack: {
      says: "Stacks the jars.",
      input: {},
      onlyReads: false,
      calledBy: "anyone",
      call: async () => done("stacked", true),
    },
  },
  settings: [],
  secrets: [],
  listens: [],
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});
const offered: WordDetail = {
  provider: "Pantry",
  reference: "jar-1",
  title: "Jam",
  subtitle: "Top shelf",
  status: chip,
  card,
  url: "https://example.test/jars/1",
  revision: "v1",
  actions: [take],
};

const bench = (
  detail: (() => Promise<WordDetail | null>) | null,
  read: () => Promise<unknown> = async () => ({ chip, card, url: null }),
) => {
  const fake = fakeWorld(FAKE_START);
  const host = new Proxy({} as Host, {
    get: (_, name) => {
      throw new Error(`Unexpected host call ${String(name)}`);
    },
  });
  const store: Store = {
    get: async () => null,
    keys: async () => [],
    put: async () => ({ kind: "written" }),
    remove: async () => ({ kind: "written" }),
    update: async () => ({ kind: "written" }),
    transact: async () => ({ kind: "written" }),
  };
  const load = () =>
    defineToolkit({
      id: "pantry",
      name: "Pantry",
      jobs: [],
      needs: "Needs nothing beside it.",
      words: {
        jar: {
          pattern: String.raw`jar-\d+`,
          read: read as never,
          detail,
          follows: (before, after, result) =>
            before.call.tool === after.call.tool &&
            isRecord(after.call.input) &&
            result.shelf === after.call.input.shelf,
        },
      },
      tools: {
        take: {
          says: "Takes a jar.",
          input: {
            shelf: "string",
            jar: "string",
            body: { type: "string", optional: true },
          },
          onlyReads: false,
          calledBy: "anyone",
          call: async () => done("taken", true),
        },
      },
      settings: [],
      secrets: [],
      listens: [],
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
  let current = load();
  const words: Words = {
    presses: new Set(),
    timers: fake.clock,
    toolkits: () => [current, SHELF],
    report: () => {},
    hand: (toolkit) => ({
      host,
      caller: toolkitCaller(asked.garden),
      madeBy: { kind: "toolkit", toolkit },
      machine: localMachine(),
      build: BuildId.spelled("test.1"),
      builtFrom: FROM_UNKNOWN,
      world: fake.world,
      folders: "/toolkits",
      store,
      toolkit,
    }),
  };
  const picked: OfferedCall[] = [];
  const pickedBy: (TendyId | null)[] = [];
  let answering = (call: OfferedCall): Answer | Promise<Answer> =>
    done(call.tool === "shelf.stack" ? "stacked" : "taken", true);
  const open = () => openWord(words, asked);
  const id = async () => {
    const opened = await open();
    if (opened.kind !== "card") throw new Error("Expected a word card");
    return opened.detail.actions[0]!.id;
  };
  const submit = (id: string, body: string | null) =>
    pressWord(words, { ...asked, id, body }, async (_, call, by) => {
      picked.push(call);
      pickedBy.push(by);
      return answering(call);
    });
  return {
    find: (texts: readonly string[]) => findWords(words, texts),
    open,
    id,
    submit,
    press: (id: string) => submit(id, null),
    picked,
    pickedBy,
    answer: (next: (call: OfferedCall) => Answer | Promise<Answer>) => {
      answering = next;
    },
    reload: () => {
      current = load();
    },
  };
};

test("a passive-only provider keeps its original card, an explicit miss returns plain text", async () => {
  expect(await bench(null).open()).toEqual({ kind: "original" });
  expect(await bench(async () => null).open()).toEqual({ kind: "plain" });
});

test("reloading the toolkit while the press is being checked invalidates the old offer", async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let checking = false;
  const gate = bench(async () => {
    if (checking) {
      started.resolve();
      await release.promise;
    }
    return offered;
  });
  const id = await gate.id();
  checking = true;
  const result = gate.press(id);
  await started.promise;
  gate.reload();
  release.resolve();
  expect((await result).kind).toBe("refused");
  expect(gate.picked).toEqual([]);
});

test("unchanged action inputs compare by value regardless of JSON field order", async () => {
  let current = offered;
  const gate = bench(async () => current);
  const id = await gate.id();
  current = {
    ...offered,
    actions: [
      {
        ...take,
        call: { tool: "pantry.take", input: { jar: "1", shelf: "top" } },
      },
    ],
  };
  expect((await gate.press(id)).kind).toBe("done");
  expect(gate.picked).toEqual([take.call]);
});

test("a different id, revision, target or confirmation cannot dispatch the original action", async () => {
  let current = offered;
  const gate = bench(async () => current);
  const id = await gate.id();
  expect((await gate.press("0".repeat(64))).kind).toBe("refused");
  for (const change of [
    { revision: "v2" },
    {
      actions: [
        { ...take, call: { ...take.call, input: { jar: "2", shelf: "top" } } },
      ],
    },
    { actions: [{ ...take, confirm: "Take two jars?" }] },
  ]) {
    current = { ...offered, ...change };
    expect((await gate.press(id)).kind).toBe("refused");
  }
  expect(gate.picked).toEqual([]);
});

test("provider exceptions stay out of the window's open and press answers", async () => {
  const privateText = "failed to read /private/example/fixture";
  let broken = false;
  const gate = bench(async () => {
    if (broken) throw new Error(privateText);
    return offered;
  });
  const id = await gate.id();
  broken = true;
  const opened = await gate.open();
  const pressed = await gate.press(id);
  expect([opened.kind, pressed.kind]).toEqual(["failed", "refused"]);
  expect(JSON.stringify([opened, pressed])).not.toContain(privateText);
  expect(gate.picked).toEqual([]);
});

test("a prompted action takes only the person's nonblank, bounded message beside its own fixed input", async () => {
  const gate = bench(async () => ({
    ...offered,
    actions: [{ ...take, prompt: "Note" }],
  }));
  const id = await gate.id();
  for (const body of [null, "   ", "x".repeat(WORD_BODY_LIMIT + 1)])
    expect((await gate.submit(id, body)).kind).toBe("refused");
  expect((await gate.submit(id, "  With care  ")).kind).toBe("done");
  expect(gate.picked).toEqual([
    { tool: take.call.tool, input: { ...TAKE_INPUT, body: "With care" } },
  ]);
});

test("a card can offer only its own declared tools and a credential-free HTTPS link", async () => {
  let current = offered;
  const gate = bench(async () => current);
  const id = await gate.id();
  for (const change of [
    ...["other.take", "pantry.missing"].map((tool) => ({
      actions: [{ ...take, call: { ...take.call, tool } }],
    })),
    ...[
      "http://example.test/",
      "https://user@example.test/",
      "file:///example",
      "not a URL",
    ].map((url) => ({ url })),
  ]) {
    current = { ...offered, ...change };
    expect((await gate.open()).kind).toBe("failed");
    expect((await gate.press(id)).kind).toBe("refused");
  }
  expect(gate.picked).toEqual([]);
});

test("a toolkit written before chips carried a link still shows its chip and card", async () => {
  const older = bench(
    async () => offered,
    async () => ({ chip, card }),
  );
  expect(await older.find(["see jar-1"])).toEqual({
    found: [{ said: "jar-1", chip, card, url: null }],
    plain: [],
  });
  expect((await older.open()).kind).toBe("card");
});

test("two presses from one card run in press order even when the first action changes the revision before the second read", async () => {
  const jars = (shelf: string): WordDetail => ({
    ...offered,
    revision: shelf,
    actions: ["1", "2"].map((jar) => ({
      ...take,
      by: tender,
      label: "Take " + jar,
      call: { tool: "pantry.take", input: { shelf, jar } },
    })),
  });
  let current = jars("top");
  const started = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const gate = bench(async () => current);
  const opened = await gate.open();
  if (opened.kind !== "card") throw new Error("No jars");
  const [one, two] = opened.detail.actions;
  gate.answer(async (call) => {
    if (isRecord(call.input) && call.input.jar === "1") {
      started.resolve();
      current = jars("bottom");
      await finish.promise;
    }
    return done("shelf", "bottom");
  });
  const first = gate.press(one!.id);
  await started.promise;
  const second = gate.press(two!.id);
  finish.resolve();
  expect(
    (await Promise.all([first, second])).map((answer) => answer.kind),
  ).toEqual(["done", "done"]);
  expect(gate.picked.at(-1)?.input).toEqual({ shelf: "bottom", jar: "2" });
  expect((await gate.press(two!.id)).kind).toBe("refused");
});

test("an action failure is not reported as a failed card read", async () => {
  const gate = bench(async () => offered);
  gate.answer(() => {
    throw new Error("Lost the reply");
  });
  await expect(gate.press(await gate.id())).rejects.toThrow("Lost the reply");
});

const stack = { tool: "shelf.stack", input: {} };

test("a chained action runs its calls in order as the Tendy it names, and stops at the first that is not done", async () => {
  const gate = bench(async () => ({
    ...offered,
    actions: [{ ...take, then: [stack], by: tender }],
  }));
  const id = await gate.id();
  expect(await gate.press(id)).toEqual(done("stacked", true));
  expect([gate.picked, gate.pickedBy]).toEqual([
    [take.call, stack],
    [tender, tender],
  ]);
  gate.answer(() => refused("invalid", "the jar is gone"));
  expect(await gate.press(id)).toEqual(refused("invalid", "the jar is gone"));
  expect(gate.picked).toEqual([take.call, stack, take.call]);
});

test("another toolkit's tool runs only as a Tendy, a chain takes no message, and a chain is at most four calls", async () => {
  let current = offered;
  const gate = bench(async () => current);
  for (const action of [
    { ...take, then: [stack] },
    { ...take, call: stack },
    { ...take, then: [stack], by: tender, prompt: "Note" },
    { ...take, then: [stack, stack, stack, stack], by: tender },
    { ...take, then: [{ tool: "shelf.missing", input: {} }], by: tender },
  ]) {
    current = { ...offered, actions: [action] };
    expect((await gate.open()).kind).toBe("failed");
  }
  current = { ...offered, actions: [{ ...take, call: stack, by: tender }] };
  expect((await gate.open()).kind).toBe("card");
});

test("a card from a toolkit written before actions could chain still opens, each action one call run as the person", async () => {
  const { then: _then, by: _by, ...older } = take;
  const gate = bench(async () => ({ ...offered, actions: [older] }) as never);
  expect(await gate.press(await gate.id())).toEqual(done("taken", true));
  expect([gate.picked, gate.pickedBy]).toEqual([[take.call], [null]]);
});
