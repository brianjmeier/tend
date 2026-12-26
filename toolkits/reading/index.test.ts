import { describe, expect, test } from "bun:test";

import {
  actsFor,
  defineRole,
  defineToolkit,
  done,
  getTendy,
  refused,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { kindOf } from "../github/fixtures";
import { doneOf } from "../pr/fixtures";
import reading, {
  ITEM_WORDS,
  leftOutWords,
  moreLetter,
  NOT_A_READER,
  notShownWords,
  READ_CLAIM_MS,
  READER_BRIEF,
  receivingWords,
  THEN_INPUT,
  thenWords,
  WAITING_AT_MOST,
  type Received,
} from "./index";

const received: Json[] = [];

const refusing = { now: false };

const going = { now: false };

const GONE = "the seam no longer holds it";

const held: { gate: Promise<void> | null } = { gate: null };

const each: { told: { [item: string]: "gone" | "refused" | "left" } } = {
  told: {},
};

const batches: number[] = [];

const SEAM = defineToolkit({
  id: "seam",
  name: "Seam",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    status: {
      says: "Checks the assignment.",
      input: { key: "string" },
      onlyReads: true,
      calledBy: "anyone",
      call: (tend, input) => tend.call("reading.reader", { key: input.key }),
    },
    go: {
      says: "Assigns items through reading.",
      input: {
        adopt: "string",
        once: "string",
        key: "string",
        under: "string",
        items: { type: "schema", schema: {} },
        then: "string",
      },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) =>
        tend.call("reading.assign", input as unknown as Json),
    },
    receive: {
      says: "Receives an answer.",
      input: THEN_INPUT,
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const batch = input as unknown as Received;
        if (held.gate !== null) await held.gate;
        if (refusing.now) return refused("invalid", "the seam is not ready");
        if (going.now) return refused("gone", GONE);
        batches.push(batch.answers.length);
        const by =
          tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null;
        const answered = batch.answers.flatMap((one): Json[] => {
          const told = each.told[one.item];
          if (told === "left") return [];
          if (told === "gone")
            return [{ kind: "gone", item: one.item, why: GONE }];
          if (told === "refused")
            return [
              {
                kind: "refused",
                item: one.item,
                why: "the seam wants another answer",
              },
            ];
          received.push({
            input: {
              key: batch.key,
              item: one.item,
              about: one.about,
              answer: one.answer,
            },
            by,
          });
          return [{ kind: "kept", item: one.item }];
        });
        return done("answered", answered);
      },
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const role = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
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

const planted = (): Garden => {
  received.length = 0;
  refusing.now = false;
  going.now = false;
  held.gate = null;
  each.told = {};
  batches.length = 0;
  return garden({
    toolkits: [reading, SEAM],
    roles: [
      role("reader", ["reading.waiting", "reading.answer"]),
      role("lead", ["seam.go", "seam.status"]),
    ],
  });
};

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const readerOf = (answered: Answer): TendyId =>
  String(doneOf(answered)["reader"]) as TendyId;

const why = (answered: Answer): string =>
  answered.kind === "refused" ? answered.refusal.why : "";

const item = (id: string, words = `Words of ${id}.`): Json => ({
  id,
  words,
  asks: "Say whether it asks for work, as { verdict }.",
  about: { shelf: id },
});

const assigned = (
  lead: Tend,
  items: readonly Json[],
  under: "caller" | "garden" = "caller",
  key = "shelf",
): Promise<Answer> =>
  lead.call("seam.go", {
    adopt: "any",
    once: lead.world.ids.mint(),
    key,
    under,
    items,
    then: "seam.receive",
  });

const readers = (g: Garden) =>
  g.record().starts.filter((one) => String(one.role) === "reader");

const nextOf = (as: Tend): Promise<Answer> => as.call("reading.waiting", {});

const answeredAll = (
  as: Tend,
  ids: readonly string[],
  answer: Json = { verdict: "nothing" },
): Promise<Answer> =>
  as.call("reading.answer", { answers: ids.map((item) => ({ item, answer })) });

const answered = (
  as: Tend,
  id: string,
  answer: Json = { verdict: "nothing" },
): Promise<Answer> => answeredAll(as, [id], answer);

const shownIds = (answer: Answer): readonly string[] =>
  (doneOf(answer)["items"] as readonly { readonly item: string }[]).map(
    (one) => one.item,
  );

describe("reading.assign gives items to one Reader under a key", () => {
  test("a dedicated assignment leaves another Reader alone, reports its own status without mail and cannot restart", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const own = await lead.start({
      role: "reader",
      parent: idOf(lead),
      name: null,
      brief: "Other work",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const give = () =>
      lead.call("seam.go", {
        adopt: "none",
        once: "round",
        key: "draft",
        under: "caller",
        items: [item("a")],
        then: "seam.receive",
      });
    const status = async () =>
      doneOf(await lead.call("seam.status", { key: "draft" }));
    const reader = readerOf(await give());
    expect(reader).not.toBe(doneOf(own)["started"]);
    expect(await status()).toEqual({
      reader,
      state: { kind: "reading" },
    } as never);
    await g.leave(reader, { kind: "person" });
    expect(await status()).toEqual({
      reader: null,
      state: { kind: "idle" },
    } as never);
    expect(doneOf(await give())["state"]).toMatchObject({ kind: "unstarted" });
    expect([readers(g).length, g.record().mails.length]).toEqual([2, 0]);
  });

  test("a separator in the key cannot move an assignment onto another key's Reader", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const give = async (key: string, once: string) =>
      readerOf(
        await lead.call("seam.go", {
          adopt: "none",
          key,
          once,
          under: "caller",
          items: [item(key)],
          then: "seam.receive",
        }),
      );
    const first = await give("a@b", "c");
    const second = await give("a", "b@c");
    expect(shownIds(await nextOf(g.tendOf(first)))).toEqual(["a@b"]);
    expect(shownIds(await nextOf(g.tendOf(second)))).toEqual(["a"]);
  });

  test("the first assign starts one Reader under the caller, telling nobody, at the tip, briefed to read with reading.waiting, and answers it with what waits", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = await assigned(lead, [item("a"), item("b")]);
    const reader = readerOf(first);
    expect([
      doneOf(first),
      getTendy(lead.roster(), reader)?.parent,
      readers(g).map((one) => [one.tells, one.brief]),
      g.record().mails,
    ]).toEqual([
      { reader, waiting: 2, state: { kind: "reading" } },
      idOf(lead),
      [["nobody", READER_BRIEF]],
      [],
    ] as never);
  });

  test('under "garden" the Reader starts under the caller\'s garden, so the caller ending does not end it', async () => {
    const g = planted();
    const lead = g.wear("lead");
    const reader = readerOf(await assigned(lead, [item("a")], "garden"));
    await g.leave(idOf(lead), { kind: "person" });
    expect([
      getTendy(g.roster.roster(), reader)?.parent,
      getTendy(g.roster.roster(), reader) !== null,
    ]).toEqual([lead.caller.garden, true]);
  });

  test("an empty key, an under that is neither, items in the wrong shape and a then that names no tool are refused, and nothing starts", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const answers = [
      await lead.call("seam.go", {
        adopt: "any",
        once: lead.world.ids.mint(),
        key: " ",
        under: "caller",
        items: [item("a")],
        then: "seam.receive",
      }),
      await lead.call("seam.go", {
        adopt: "any",
        once: lead.world.ids.mint(),
        key: "shelf",
        under: "mine",
        items: [item("a")],
        then: "seam.receive",
      }),
      await lead.call("seam.go", {
        adopt: "any",
        once: lead.world.ids.mint(),
        key: "shelf",
        under: "caller",
        items: [{ id: "a", words: "", asks: "x", about: null }],
        then: "seam.receive",
      }),
      await lead.call("seam.go", {
        adopt: "any",
        once: lead.world.ids.mint(),
        key: "shelf",
        under: "caller",
        items: [item("a"), item("a")],
        then: "seam.receive",
      }),
      await lead.call("seam.go", {
        adopt: "any",
        once: lead.world.ids.mint(),
        key: "shelf",
        under: "caller",
        items: [item("a")],
        then: "nowhere",
      }),
    ];
    expect([
      answers.map(kindOf),
      why(answers[3]!),
      why(answers[4]!),
      g.record().starts.length,
    ]).toEqual([
      ["invalid", "invalid", "invalid", "invalid", "invalid"],
      ITEM_WORDS,
      thenWords("nowhere"),
      0,
    ]);
  });

  test("nothing waiting and no Reader starts none", async () => {
    const g = planted();
    const answer = await assigned(g.wear("lead"), []);
    expect([doneOf(answer), g.record().starts.length]).toEqual([
      { reader: null, waiting: 0, state: { kind: "idle" } },
      0,
    ] as never);
  });

  test("a later assign with new items mails the live Reader once with how many more wait, and the same items again mail nothing and start nothing", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const reader = readerOf(await assigned(lead, [item("a")]));
    const later = await assigned(lead, [item("a"), item("b"), item("c")]);
    await assigned(lead, [item("a"), item("b"), item("c")]);
    expect([
      doneOf(later),
      g.record().mails.map((one) => [one.to, one.body]),
      readers(g).length,
    ]).toEqual([
      { reader, waiting: 3, state: { kind: "reading" } },
      [[reader, moreLetter(2)]],
      1,
    ] as never);
  });

  test("two assigns at once start one Reader", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const both = await Promise.all([
      assigned(lead, [item("a")]),
      assigned(lead, [item("a")]),
    ]);
    expect([
      readerOf(both[0]!) === readerOf(both[1]!),
      readers(g).length,
    ]).toEqual([true, 1]);
  });

  test("a Reader that started and was not kept is adopted by the next assign once its start is lost, and is mailed what waits", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const other = g.wear("lead");
    g.breakOnce({ keep: "reading" }, 1);
    const lost = await assigned(lead, [item("a")], "garden");
    const orphan = readers(g)[0]!.tendy;
    const held = await assigned(other, [item("a")], "garden");
    g.clock.advance(READ_CLAIM_MS);
    const adopted = await assigned(lead, [item("a")], "garden");
    expect([
      kindOf(lost),
      doneOf(held),
      readerOf(adopted),
      readers(g).length,
      g.record().mails.map((one) => [one.to, one.body]),
    ]).toEqual([
      "unreachable",
      { reader: null, waiting: 1, state: { kind: "starting" } },
      orphan,
      1,
      [[orphan, moreLetter(1)]],
    ] as never);
  });

  test("after the Reader ends, the next assign starts one new Reader", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = readerOf(await assigned(lead, [item("a")]));
    await g.leave(first, { kind: "person" });
    const second = readerOf(await assigned(lead, [item("a")]));
    expect([second !== first, readers(g).length]).toEqual([true, 2]);
  });

  test('a key is the assigner\'s own: another caller under "caller" with the same key gets its own Reader, and its answers are handed back under the key it named', async () => {
    const g = planted();
    const one = readerOf(await assigned(g.wear("lead"), [item("a")]));
    const other = readerOf(await assigned(g.wear("lead"), [item("a")]));
    await nextOf(g.tendOf(other));
    await answered(g.tendOf(other), "a");
    expect([
      one !== other,
      readers(g).length,
      received.map(
        (one) =>
          (one as { readonly input: { readonly key: string } }).input.key,
      ),
    ]).toEqual([true, 2, ["shelf"]] as never);
  });

  test("an assign with no items ends the key's Reader, saying why, and forgets the key, so the next assign starts a new Reader and the same items wait again", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const first = readerOf(await assigned(lead, [item("a")]));
    await nextOf(g.tendOf(first));
    await answered(g.tendOf(first), "a");
    const emptied = doneOf(await assigned(lead, []));
    const keys = await g.keys("reading");
    const again = doneOf(await assigned(lead, [item("a")]));
    expect([
      emptied,
      g.record().ends.map((one) => one.tendy),
      keys,
      again["reader"] !== first,
      again["waiting"],
    ]).toEqual([
      { reader: null, waiting: 0, state: { kind: "idle" } },
      [first],
      [],
      true,
      1,
    ] as never);
  });

  test("a Reader that was stopped while shown an item is answered as failed, naming only the items it was told, so the assigner owes those and not one given in the same call", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const reader = readerOf(await assigned(lead, [item("a")]));
    await nextOf(g.tendOf(reader));
    const entry = getTendy(g.roster.roster(), reader)!;
    g.roster.put({ ...entry, state: { kind: "stoppedByDaemon" } as never });
    expect(doneOf(await lead.call("seam.status", { key: "shelf" }))).toEqual({
      reader,
      state: { kind: "failed", why: "its Reader was stopped", items: ["a"] },
    } as never);
    expect(g.record().mails).toEqual([]);
    expect(doneOf(await assigned(lead, [item("a"), item("b")]))).toEqual({
      reader,
      waiting: 2,
      state: { kind: "failed", why: "its Reader was stopped", items: ["a"] },
    } as never);
  });

  test("a Reader that ends leaves no index of what it read, a key with nothing waiting and no Reader is removed, and one with items still waiting stays for the next Reader", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const done = readerOf(await assigned(lead, [item("a")], "caller", "done"));
    await nextOf(g.tendOf(done));
    await answered(g.tendOf(done), "a");
    const waits = readerOf(
      await assigned(lead, [item("b")], "caller", "waits"),
    );
    const before = await g.keys("reading");
    await g.leave(done, { kind: "person" });
    await g.leave(waits, { kind: "person" });
    const after = await g.keys("reading");
    const next = readerOf(await assigned(lead, [item("b")], "caller", "waits"));
    expect([before, after, next !== waits, readers(g).length]).toEqual([
      [
        `assigned/${idOf(lead)}/done`,
        `assigned/${idOf(lead)}/waits`,
        `reader/${done}`,
        `reader/${waits}`,
      ].sort(),
      [`assigned/${idOf(lead)}/waits`],
      true,
      3,
    ] as never);
  });

  test("an assigner that ends with items still waiting leaves none of its keys behind", async () => {
    const g = planted();
    const lead = g.wear("lead");
    const other = g.wear("lead");
    await assigned(lead, [item("a")], "caller", "mine");
    await assigned(other, [item("b")], "caller", "theirs");
    await g.leave(idOf(lead), { kind: "person" });
    expect(
      (await g.keys("reading")).filter((one) => one.startsWith("assigned/")),
    ).toEqual([`assigned/${idOf(other)}/theirs`]);
  });

  test("a Reader that could not start is answered as unstarted, with why", async () => {
    const g = planted();
    g.unload("reader");
    const answer = await assigned(g.wear("lead"), [item("a")]);
    const state = (
      doneOf(answer) as {
        readonly state: { readonly kind: string; readonly why: string };
      }
    ).state;
    expect([
      state.kind,
      state.why.startsWith("no role is called reader"),
      g.record().starts.length,
    ]).toEqual(["unstarted", true, 0]);
  });
});

describe("reading.waiting and reading.answer are the Reader's way through what waits", () => {
  const onShelf = async (items: readonly Json[]) => {
    const g = planted();
    const lead = g.wear("lead");
    const reader = readerOf(await assigned(lead, items));
    return { g, lead, reader, as: g.tendOf(reader) };
  };

  const outcomes = (answer: Answer): Json => doneOf(answer)["answered"] as Json;

  test("waiting shows every item and its asks; one answer sends them all to then at once as the Reader, and then nothing waits", async () => {
    const { as, reader } = await onShelf([item("a"), item("b")]);
    const shown = doneOf(await nextOf(as));
    const kept = doneOf(
      await as.call("reading.answer", {
        answers: [
          { item: "a", answer: { verdict: "needs-change" } },
          { item: "b", answer: { verdict: "nothing" } },
        ],
      }),
    );
    const none = doneOf(await nextOf(as));
    expect([shown, kept, batches, none, received]).toEqual([
      {
        items: [
          {
            item: "a",
            words: "Words of a.",
            asks: "Say whether it asks for work, as { verdict }.",
          },
          {
            item: "b",
            words: "Words of b.",
            asks: "Say whether it asks for work, as { verdict }.",
          },
        ],
        more: 0,
      },
      {
        answered: [
          { kind: "kept", item: "a" },
          { kind: "kept", item: "b" },
        ],
        waiting: 0,
      },
      [2],
      { items: [], more: 0 },
      [
        {
          input: {
            key: "shelf",
            item: "a",
            about: { shelf: "a" },
            answer: { verdict: "needs-change" },
          },
          by: reader,
        },
        {
          input: {
            key: "shelf",
            item: "b",
            about: { shelf: "b" },
            answer: { verdict: "nothing" },
          },
          by: reader,
        },
      ],
    ] as never);
  });

  test("waiting shows items up to its bound of words, always at least one, and counts the rest as more", async () => {
    const third = "x".repeat(WAITING_AT_MOST / 3);
    const { as } = await onShelf([
      item("a", third),
      item("b", third),
      item("c", third),
      item("d", "Short."),
    ]);
    const first = doneOf(await nextOf(as));
    await answeredAll(as, shownIds(await nextOf(as)));
    const big = await onShelf([
      item("e", "y".repeat(WAITING_AT_MOST + 1)),
      item("f"),
    ]);
    expect([
      first["more"],
      shownIds(await nextOf(as)),
      shownIds(await nextOf(big.as)),
      doneOf(await nextOf(big.as))["more"],
    ]).toEqual([2, ["c", "d"], ["e"], 1]);
  });

  test("an answer for an item waiting did not show is refused on its own, and the shown ones in the same call are kept", async () => {
    const third = "x".repeat(WAITING_AT_MOST / 2);
    const { as } = await onShelf([item("a", third), item("b", third)]);
    const before = await answered(as, "a");
    await nextOf(as);
    const mixed = await answeredAll(as, ["a", "b"]);
    expect([outcomes(before), outcomes(mixed), received.length]).toEqual([
      [{ kind: "refused", item: "a", why: notShownWords("a") }],
      [
        { kind: "kept", item: "a" },
        { kind: "refused", item: "b", why: notShownWords("b") },
      ],
      1,
    ]);
  });

  test("answers that are not a list of items, name no item or name one twice are refused whole, and then receives nothing", async () => {
    const { as } = await onShelf([item("a")]);
    await nextOf(as);
    const answers = [
      await as.call("reading.answer", { answers: [] }),
      await answeredAll(as, ["a", "a"]),
      await as.call("reading.answer", { answers: [{ answer: {} }] }),
    ];
    expect([answers.map(kindOf), received]).toEqual([
      ["invalid", "invalid", "invalid"],
      [],
    ]);
  });

  test("each answer comes back on its own: kept and gone leave what waits, refused and one then left out stay shown to be answered again", async () => {
    const { as } = await onShelf([item("a"), item("b"), item("c"), item("d")]);
    await nextOf(as);
    each.told = { b: "gone", c: "refused", d: "left" };
    const first = doneOf(await answeredAll(as, ["a", "b", "c", "d"]));
    each.told = {};
    const again = doneOf(await answeredAll(as, ["c", "d"]));
    expect([first, again, shownIds(await nextOf(as))]).toEqual([
      {
        answered: [
          { kind: "kept", item: "a" },
          { kind: "gone", item: "b", why: GONE },
          { kind: "refused", item: "c", why: "the seam wants another answer" },
          { kind: "refused", item: "d", why: leftOutWords("d") },
        ],
        waiting: 2,
      },
      {
        answered: [
          { kind: "kept", item: "c" },
          { kind: "kept", item: "d" },
        ],
        waiting: 0,
      },
      [],
    ]);
  });

  test("a then that refuses the whole call refuses every answer in it with its why, and each stays shown to be answered again", async () => {
    const { as } = await onShelf([item("a"), item("b")]);
    await nextOf(as);
    refusing.now = true;
    const refusedNow = outcomes(await answeredAll(as, ["a", "b"]));
    refusing.now = false;
    const again = doneOf(await answeredAll(as, ["a", "b"]));
    expect([refusedNow, again]).toEqual([
      [
        { kind: "refused", item: "a", why: "the seam is not ready" },
        { kind: "refused", item: "b", why: "the seam is not ready" },
      ],
      {
        answered: [
          { kind: "kept", item: "a" },
          { kind: "kept", item: "b" },
        ],
        waiting: 0,
      },
    ]);
  });

  test("two answers at once while then still receives the first reach then once, and the second is refused in words", async () => {
    const { as } = await onShelf([item("a")]);
    await nextOf(as);
    const gate = Promise.withResolvers<void>();
    held.gate = gate.promise;
    const first = answered(as, "a");
    const second = await answered(as, "a");
    gate.resolve();
    expect([doneOf(await first), outcomes(second), received.length]).toEqual([
      { answered: [{ kind: "kept", item: "a" }], waiting: 0 },
      [{ kind: "refused", item: "a", why: receivingWords("a") }],
      1,
    ]);
  });

  test("waiting asked while then still receives an answer leaves that item out, so sending waiting and answer together never shows it twice", async () => {
    const { as } = await onShelf([item("a"), item("b")]);
    await nextOf(as);
    const gate = Promise.withResolvers<void>();
    held.gate = gate.promise;
    const first = answered(as, "a");
    const during = shownIds(await nextOf(as));
    gate.resolve();
    await first;
    const next = doneOf(await answered(as, "b"));
    expect([during, next]).toEqual([
      ["b"],
      { answered: [{ kind: "kept", item: "b" }], waiting: 0 },
    ]);
  });

  test("an item then refuses while waiting was asked during the call is shown again, so the Reader answers it again at once", async () => {
    const { as } = await onShelf([item("a"), item("b")]);
    await nextOf(as);
    const gate = Promise.withResolvers<void>();
    held.gate = gate.promise;
    each.told = { a: "refused" };
    const first = answeredAll(as, ["a", "b"]);
    const during = shownIds(await nextOf(as));
    gate.resolve();
    const refusedNow = outcomes(await first);
    each.told = {};
    const again = doneOf(await answered(as, "a"));
    expect([during, refusedNow, again]).toEqual([
      [],
      [
        { kind: "refused", item: "a", why: "the seam wants another answer" },
        { kind: "kept", item: "b" },
      ],
      { answered: [{ kind: "kept", item: "a" }], waiting: 0 },
    ]);
  });

  test("an item answered and assigned again with the same words does not wait again; with new words it does", async () => {
    const { lead, as } = await onShelf([item("a")]);
    await nextOf(as);
    await answered(as, "a");
    const same = doneOf(await assigned(lead, [item("a")]));
    const moved = doneOf(await assigned(lead, [item("a", "Other words.")]));
    const shown = doneOf(await nextOf(as))["items"] as readonly {
      readonly words: string;
    }[];
    expect([
      same["waiting"],
      moved["waiting"],
      shown.map((one) => one.words),
    ]).toEqual([0, 1, ["Other words."]]);
  });

  test("an assign that replaces a shown item's words clears it from what was shown, so the old answer is refused", async () => {
    const { lead, as } = await onShelf([item("a")]);
    await nextOf(as);
    await assigned(lead, [item("a", "Other words.")]);
    expect([outcomes(await answered(as, "a")), received]).toEqual([
      [{ kind: "refused", item: "a", why: notShownWords("a") }],
      [],
    ]);
  });

  test("a then that answers the whole call as gone drops every item in it, and only the assigner giving it again makes it wait again", async () => {
    const { lead, as } = await onShelf([item("a"), item("b")]);
    await nextOf(as);
    going.now = true;
    const gone = doneOf(await answered(as, "a"));
    going.now = false;
    const following = shownIds(await nextOf(as));
    const without = doneOf(await assigned(lead, [item("b")]));
    const again = doneOf(await assigned(lead, [item("a"), item("b")]));
    expect([
      gone,
      following,
      without["waiting"],
      again["waiting"],
      received,
    ]).toEqual([
      { answered: [{ kind: "gone", item: "a", why: GONE }], waiting: 1 },
      ["b"],
      1,
      2,
      [],
    ]);
  });

  test("anyone who is not the Reader of a key is denied both tools", async () => {
    const { g } = await onShelf([item("a")]);
    const stranger = g.wear("reader");
    expect(
      [await nextOf(stranger), await answered(stranger, "a")].map((one) => [
        kindOf(one),
        why(one),
      ]),
    ).toEqual([
      ["denied", NOT_A_READER],
      ["denied", NOT_A_READER],
    ]);
  });
});

const CRASHES = defineToolkit({
  id: "reading",
  name: "Reading",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    crash: {
      says: "Leaves reading's store as a start that crashed would: a claim taken now by the caller, and a Reader started or none.",
      input: { started: "boolean" },
      onlyReads: false,
      calledBy: "anyone",
      call: async (tend, input) => {
        const parent = tend.caller.garden;
        if (input.started)
          await tend.start({
            role: "reader",
            parent: parent as TendyId,
            name: null,
            brief: READER_BRIEF,
            machine: null,
            route: null,
            works: { kind: "garden" },
            once: null,
            reads: { kind: "tip" },
            tells: "nobody",
            reach: "all",
          });
        const kept = {
          parent,
          then: "seam.receive",
          reader: null,
          starting: {
            by: actsFor(tend.caller),
            at: tend.world.clock.now(),
            once: "crashed",
          },
          receiving: [],
          waiting: [item("a")],
          answered: [],
          told: [],
          shown: [],
        };
        await tend.store.put(
          `assigned/${parent}/shelf`,
          kept as unknown as Json,
        );
        return done("crashed", "shelf");
      },
    },
  },
  listens: [],
  base: false,
  supervises: null,
  words: {},
  publishes: {},
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const CRASH = {
  ...reading,
  tools: { ...reading.tools, ...CRASHES.tools },
} as unknown as typeof reading;

describe("a start that crashed between taking the claim and keeping its Reader", () => {
  const crashed = async (started: boolean) => {
    received.length = 0;
    const g = garden({
      toolkits: [CRASH, SEAM],
      roles: [
        role("reader", ["reading.waiting", "reading.answer"]),
        role("lead", ["seam.go", "reading.crash"]),
      ],
    });
    const lead = g.wear("lead");
    await lead.call("reading.crash", { started });
    const before = readers(g).length;
    g.clock.advance(30_000);
    const other = g.wear("lead");
    const within = doneOf(await assigned(other, [item("a")], "garden"));
    const at30 = readers(g).length;
    g.clock.advance(READ_CLAIM_MS - 30_000);
    const after = await assigned(other, [item("a")], "garden");
    const reader = readerOf(after);
    const shown = shownIds(await nextOf(g.tendOf(reader)));
    return { g, before, within, at30, reader, readers: readers(g), shown };
  };

  test("with a Reader started before the crash: nothing starts in the claim's first minute, and after it that Reader is taken up, reads what waits and is told so", async () => {
    const {
      g,
      before,
      within,
      at30,
      reader,
      readers: started,
      shown,
    } = await crashed(true);
    expect([
      before,
      within,
      at30,
      started.length,
      reader === started[0]!.tendy,
      shown,
      g.record().mails.map((one) => [one.to, one.body]),
    ]).toEqual([
      1,
      { reader: null, waiting: 1, state: { kind: "starting" } },
      1,
      1,
      true,
      ["a"],
      [[reader, moreLetter(1)]],
    ]);
  });

  test("with none started before the crash: nothing starts in the claim's first minute, and after it exactly one Reader starts and reads what waits", async () => {
    const {
      before,
      within,
      at30,
      reader,
      readers: started,
      shown,
    } = await crashed(false);
    expect([
      before,
      within,
      at30,
      started.length,
      reader === started[0]!.tendy,
      shown,
    ]).toEqual([
      0,
      { reader: null, waiting: 1, state: { kind: "starting" } },
      0,
      1,
      true,
      ["a"],
    ]);
  });
});
