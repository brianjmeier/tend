import { afterEach, describe, expect, test } from "bun:test";
import {
  ALLOWED_APPS,
  done,
  getTendy,
  refused,
  decodeWith,
  type Answer,
  type Decoder,
  type Json,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { garden, type Garden } from "tend/testing";
import { questionsOf } from "../../packages/protocol/src/index";
import { askFor } from "./allow";
import {
  allows,
  appNamed,
  calmMac,
  personsSettings,
  playMac,
  role,
  text,
  type Answers,
  type PlayedMac,
} from "./fixtures";
import computer from "./index";

const played: PlayedMac[] = [];
afterEach(() => {
  for (const mac of played.splice(0)) expect(mac.misfits).toEqual([]);
});

const ready = (answers: Answers = calmMac, onMac: Toolkit = computer) => {
  const planted = garden({
    toolkits: [onMac, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  const settle = (tendy: TendyId, machine: string) =>
    planted.roster.put({
      ...getTendy(planted.roster.roster(), tendy)!,
      machine: machine as never,
    });
  settle(planted.home, "local");
  const g: Garden = {
    ...planted,
    wear: (worn) => {
      const tendy = own(planted.wear(worn));
      settle(tendy, "local");
      return planted.tendOf(tendy);
    },
  };
  const mac = playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    answers,
  );
  played.push(mac);
  return { g, mac, tend: g.wear("driver") };
};

const own = ({ caller }: Tend): TendyId => {
  if (caller.kind !== "tendy") throw new Error("no Tendy calls here");
  return caller.who.tendy;
};
const entryOf = (g: Garden, tend: Tend) =>
  getTendy(g.roster.roster(), own(tend))!;
/** Puts a Tendy in the garden of another one. */
const under = (g: Garden, tend: Tend, parent: Tend) =>
  g.roster.put({ ...entryOf(g, tend), parent: own(parent) });
const why = (answer: Answer) =>
  answer.kind === "refused" ? answer.refusal.why : null;
const look = (tend: Tend) => tend.call("computer.look", { window: 7 });
const cards = (g: Garden) => g.record().asks;
const write = (g: Garden, tendy: TendyId) => {
  g.clock.advance(1_000);
  g.words.say(tendy, {
    line: "the total is wrong",
    answered: null,
    at: new Date(g.clock.now()).toISOString(),
    how: { kind: "typed", from: "here" },
  } as Parameters<typeof g.words.say>[1]);
  g.clock.advance(1_000);
};

const without = (one: Json, field: string): Json =>
  Object.fromEntries(
    Object.entries(one as object).filter(([key]) => key !== field),
  );

/** A look that another machine asks of the Mac for a Tendy. */
const saysFrom = (g: Garden, sender: string, tend: Tend) =>
  computer.tools["read"]!.call(
    {
      ...g.press(g.home),
      caller: {
        kind: "toolkit",
        who: { kind: "tend" },
        role: null,
        garden: g.home,
      },
      sender: sender as never,
    },
    { tendy: own(tend), name: "look", input: { window: 7 } } as never,
  );

/** A Tendy on another machine, and what the Mac hears and answers when it asks to look. */
const linked = (
  mac: (ask: (input: Json) => Promise<Answer>, input: Json) => Promise<Answer>,
) => {
  const read = computer.tools["read"]!;
  const { g } = ready(calmMac, {
    ...computer,
    tools: {
      ...computer.tools,
      read: {
        ...read,
        call: (tend, input) =>
          mac((one) => read.call(tend, one as never), input as Json),
      },
    },
  });
  const near = g.wear("driver");
  g.roster.put({ ...entryOf(g, near), machine: "devbox" as never });
  return { g, far: g.tendOf(own(near)) };
};

describe("the card that asks for an app", () => {
  test("names the app, who made it and the garden, and Allow lets every Tendy of that garden go on", async () => {
    const { g, mac, tend: shop } = ready();
    const [first, second] = [g.wear("driver"), g.wear("driver")];
    for (const one of [first, second]) under(g, one, shop);
    const { name } = entryOf(g, shop);

    const waiting = why(await look(first));
    expect(waiting).toContain('has not allowed "Notes" yet');
    expect(waiting).toContain("A card asks them now");
    expect(why(await look(second))).toBe(waiting);
    expect(cards(g)).toHaveLength(1);
    const [card] = cards(g);
    expect(card!.context).toBe('"Notes" is made by Harbour Ltd.');
    expect(card!.wants).toMatchObject({
      questions: [
        {
          question: `Let Tendies in "${name}" see and use "Notes"?`,
          options: [
            {
              label: "Allow",
              consequence: `They see its windows and act in it as you, with everything it is signed in to. It covers "${name}" and the gardens inside it, until you remove it in Settings.`,
            },
            {
              label: "Not now",
              consequence:
                'Nothing of "Notes" is seen or used, and no card asks again until you next write to them. Closing this card, or leaving it for a day, means the same.',
            },
          ],
        },
      ],
    });
    expect(mac.asked.map((one) => one.tool)).not.toContain("get_window_state");

    expect((await g.answer(card!.id, "Allow")).kind).toBe("done");
    expect(g.record().mails.map(({ to }) => to)).toEqual([own(second)]);
    for (const one of [first, second, shop])
      expect((await look(one)).kind).toBe("done");
    expect(cards(g)).toHaveLength(1);
  });

  test("two Tendies that need the same app at the same moment raise one card", async () => {
    const { g, mac, tend: shop } = ready();
    const two = [g.wear("driver"), g.wear("driver")];
    for (const one of two) {
      under(g, one, shop);
      await one.call("computer.windows", {});
    }
    const release = mac.holdAnswers();
    const asked = mac.questions.length;
    const looking = two.map(look);
    for (let tries = 0; tries < 500 && mac.questions.length < asked + 1;)
      tries += (await Promise.resolve(), 1);
    expect(mac.questions).toHaveLength(asked + 1);
    release();
    for (const one of looking)
      expect(why(await one)).toContain("A card asks them now");
    expect(cards(g)).toHaveLength(1);
  });

  test("two Tendies that need different apps at the same moment raise one card, and the other waits for it", async () => {
    const { g, tend: shop } = ready();
    const [first, second] = [g.wear("driver"), g.wear("driver")];
    for (const one of [first, second]) under(g, one, shop);
    const said = await Promise.all([
      look(first),
      second.call("computer.open", { app: "Mail" }),
    ]);
    expect(cards(g)).toHaveLength(1);
    expect(said.map(why).join()).toContain("one at a time");
  });

  test("an Allow ends an older Not now for everyone in the garden", async () => {
    const { g, tend: shop } = ready();
    const [first, second] = [g.wear("driver"), g.wear("driver")];
    for (const one of [first, second]) under(g, one, shop);
    await look(first);
    await g.answer(cards(g)[0]!.id, "Not now");
    expect(why(await look(second))).toContain("answered Not now");
    write(g, own(first));
    await look(first);
    await g.answer(cards(g)[1]!.id, "Allow");
    expect((await look(second)).kind).toBe("done");
    g.choose("overlay.allowed", []);
    expect(why(await look(second))).toContain("A card asks them now");
  });

  describe("as it is raised", () => {
    const raising = async (
      tend: Tend,
      trouble: (card: { readonly answerBy: string }) => Answer,
    ) =>
      askFor(
        Object.create(tend, {
          asksOpen: { value: () => ({ kind: "open", asks: [] }) },
          trouble: { value: async (card: never) => trouble(card) },
        }) as Tend,
        { tendy: own(tend) },
        appNamed("Notes"),
        true,
      );

    test("a card is to be answered within a day", async () => {
      const { g, tend } = ready();
      let answerBy = "";
      await raising(tend, (card) => {
        ({ answerBy } = card);
        return done("raised", true);
      });
      expect(Date.parse(answerBy) - g.clock.now()).toBe(24 * 60 * 60 * 1000);
    });

    test("one that cannot be raised says why, and nobody waits for it", async () => {
      const { tend } = ready();
      expect(
        why(await raising(tend, () => refused("unreachable", "No card now."))),
      ).toBe("No card now.");
      expect(
        await tend.store.get(
          `waiting allow ${own(tend)} HARBOUR001 com.example.Notes`,
        ),
      ).toBeNull();
    });
  });

  test("once allowed, a window listed before is shown by its title, whoever else lists it", async () => {
    const { g, tend } = ready();
    await tend.call("computer.windows", {});
    allows(g, tend, ["Notes"]);
    const other = g.wear("driver");
    for (const lists of [tend, other]) {
      expect(JSON.stringify(await look(tend))).toContain("Shopping");
      await lists.call("computer.windows", {});
    }
    expect(JSON.stringify(await look(tend))).toContain("Shopping");
    expect(
      JSON.stringify(await other.call("computer.windows", {})),
    ).not.toContain("Shopping");
  });

  test("any window of an app is asked for at the first look, not only the one that was listed", async () => {
    const { g, tend } = ready();
    expect(why(await tend.call("computer.look", { window: 9 }))).toContain(
      'has not allowed "Notes" yet',
    );
    expect(cards(g)).toHaveLength(1);
  });

  test("Not now holds, with no new card, until the person writes to the Tendy or its garden", async () => {
    const { g, tend: shop } = ready();
    const tend = g.wear("driver");
    under(g, tend, shop);
    await look(tend);
    await g.answer(cards(g)[0]!.id, "Not now");
    const held = why(await look(tend));
    expect(held).toContain('answered Not now about "Notes"');
    expect(held).toContain("no other browser, no shell, no screenshot");
    g.clock.advance(3 * 24 * 60 * 60 * 1000);
    expect(why(await look(tend))).toBe(held);
    expect(cards(g)).toHaveLength(1);
    write(g, own(shop));
    expect(why(await look(tend))).toContain("A card asks them now");
    expect(cards(g)).toHaveLength(2);
  });

  test("Not now in a garden holds for the ones inside it, as a yes does, until the person writes to one of them", async () => {
    const { g, tend: shop } = ready();
    const [builder, helper] = [g.wear("driver"), g.wear("driver")];
    under(g, builder, shop);
    under(g, helper, builder);
    await look(builder);
    await g.answer(cards(g)[0]!.id, "Not now");
    expect(why(await look(helper))).toContain("answered Not now");
    expect(cards(g)).toHaveLength(1);
    write(g, own(helper));
    expect(why(await look(helper))).toContain("A card asks them now");
    expect(why(await look(builder))).toContain("answered Not now");
    expect(cards(g)).toHaveLength(2);
  });

  describe("with a garden inside another one, the nearest answer wins", () => {
    /** Both gardens ask for the same app, and the person answers each card. */
    const answered = async (outer: string, inner: string) => {
      const { g, mac, tend: shop } = ready();
      const [desk, clerk] = [g.wear("driver"), g.wear("driver")];
      under(g, desk, shop);
      under(g, clerk, desk);
      for (const one of [desk, clerk]) await look(one);
      const [ofShop, ofDesk] = cards(g);
      expect(cards(g)).toHaveLength(2);
      await g.answer(ofShop!.id, outer);
      await g.answer(ofDesk!.id, inner);
      return { g, mac, shop, desk, clerk };
    };

    for (const app of ["Notes", "Mail"])
      test(`opening Notes with an outer Allow while the inner garden answers Not now for ${app}`, async () => {
        const { g, mac, tend: shop } = ready();
        const [desk, clerk] = [g.wear("driver"), g.wear("driver")];
        under(g, desk, shop);
        under(g, clerk, desk);
        await look(desk);
        await clerk.call("computer.open", { app });
        const [outer, inner] = cards(g);
        await g.answer(outer!.id, "Allow");
        const open = computer.tools.open;
        let last = false;
        let answered = false;
        mac.atQuestion(2, () => {
          last = true;
        });
        // The inner garden answers after the last read took its snapshot.
        const call = (actual: Tend, input: Parameters<typeof open.call>[1]) => {
          const get = async (key: string) => {
            const read = await actual.store.get(key);
            if (last && key.startsWith(`not-now allow ${own(desk)} `)) {
              last = false;
              answered = (await g.answer(inner!.id, "Not now")).kind === "done";
            }
            return read;
          };
          return open.call(
            { ...actual, store: { ...actual.store, get } },
            input,
          );
        };
        g.swap({
          kind: "toolkit",
          toolkit: {
            ...computer,
            tools: { ...computer.tools, open: { ...open, call } },
          },
        });
        const answer = await clerk.call("computer.open", { app: "Notes" });
        expect(answered).toBe(true);
        expect(
          mac.asked.filter((one) => one.tool === "launch_app"),
        ).toHaveLength(app === "Notes" ? 0 : 1);
        expect(answer.kind).toBe(app === "Notes" ? "refused" : "done");
      });

    test("Not now on the inner one closes the app there, though the outer one is allowed, until the person writes", async () => {
      const { g, mac, shop, desk, clerk } = await answered("Allow", "Not now");
      expect((await look(shop)).kind).toBe("done");
      const before = mac.asked.length;
      expect(why(await look(clerk))).toContain("answered Not now");
      expect(
        JSON.stringify(await clerk.call("computer.windows", {})),
      ).not.toContain("Shopping");
      expect(mac.asked.slice(before).map(({ tool }) => tool)).not.toContain(
        "get_window_state",
      );
      write(g, own(clerk));
      expect((await look(shop)).kind).toBe("done");
      expect(why(await look(clerk))).toContain("A card asks them now");
      const again = cards(g).slice(2);
      expect(again).toHaveLength(1);
      expect(questionsOf(again[0]!)[0]!.question).toContain(
        `Tendies in "${entryOf(g, desk).name}"`,
      );
      await g.answer(again[0]!.id, "Allow");
      for (const one of [desk, clerk])
        expect((await look(one)).kind).toBe("done");
      expect(cards(g)).toHaveLength(3);
    });

    test("where no garden further out is allowed, words to an outer one leave the card with the garden the Tendy stands in", async () => {
      const { g, tend: shop } = ready();
      const [desk, clerk] = [g.wear("driver"), g.wear("driver")];
      under(g, desk, shop);
      under(g, clerk, desk);
      await look(desk);
      await g.answer(cards(g)[0]!.id, "Not now");
      write(g, own(shop));
      write(g, own(clerk));
      await look(clerk);
      expect(questionsOf(cards(g)[1]!)[0]!.question).toContain(
        `Tendies in "${entryOf(g, desk).name}"`,
      );
    });

    test("what is said to a garden never opens an app refused there: a card asks for that same garden first, from deeper inside it too", async () => {
      const { g, desk, clerk } = await answered("Allow", "Not now");
      const helper = g.wear("driver");
      under(g, helper, clerk);
      write(g, own(desk));
      expect(why(await look(helper))).toContain("A card asks them now");
      expect(why(await look(desk))).toContain("A card asks them now");
      expect(cards(g)).toHaveLength(3);
      await g.answer(cards(g)[2]!.id, "Not now");
      for (const one of [desk, clerk, helper])
        expect(why(await look(one))).toContain("answered Not now");
      expect(cards(g)).toHaveLength(3);
    });

    const SAID = [
      "nothing",
      "Allow",
      "Not now",
      "Not now, then words",
    ] as const;
    const arrangements = SAID.flatMap((shop) =>
      SAID.flatMap((desk) => SAID.map((clerk) => ({ shop, desk, clerk }))),
    );

    test("whatever was said for each garden, one Allow answers the question that raised its card, and no yes is kept twice", async () => {
      expect(arrangements).toHaveLength(64);
      for (const said of arrangements)
        for (const looking of ["shop", "desk", "clerk"] as const) {
          const { g, tend: shop } = ready();
          const [desk, clerk] = [g.wear("driver"), g.wear("driver")];
          under(g, desk, shop);
          under(g, clerk, desk);
          const gardens = { shop, desk, clerk };
          const answered = new Set<string>();
          // Someone inside a garden raises the card that asks for it.
          for (const name of ["shop", "desk", "clerk"] as const) {
            if (!said[name].startsWith("Not now")) continue;
            const inside = g.wear("driver");
            under(g, inside, gardens[name]);
            const before = cards(g).length;
            await look(inside);
            // Under a garden that is closed already no card asks.
            if (cards(g).length === before) continue;
            await g.answer(cards(g).at(-1)!.id, "Not now");
            answered.add(name);
          }
          for (const name of ["shop", "desk", "clerk"] as const) {
            if (said[name] === "Not now, then words")
              write(g, own(gardens[name]));
            if (said[name] !== "Allow") continue;
            const inside = g.wear("driver");
            under(g, inside, gardens[name]);
            allows(g, inside, ["Notes"]);
            answered.add(name);
          }
          const before = cards(g).length;
          const first = await look(gardens[looking]);
          const order = ["clerk", "desk", "shop"] as const;
          const nearest = order
            .slice(order.indexOf(looking))
            .find((name) => answered.has(name));
          // The nearest garden that anything was said for decides, and words to it open nothing.
          expect({ said, looking, opens: first.kind === "done" }).toEqual({
            said,
            looking,
            opens: nearest !== undefined && said[nearest] === "Allow",
          });
          if (cards(g).length > before) {
            await g.answer(cards(g).at(-1)!.id, "Allow");
            expect({
              said,
              looking,
              then: (await look(gardens[looking])).kind,
            }).toEqual({ said, looking, then: "done" });
            expect(cards(g)).toHaveLength(before + 1);
          } else if (first.kind !== "done")
            expect(why(first)).toContain("answered Not now");
          const kept = g.settingNow("overlay.allowed");
          const all = (Array.isArray(kept) ? kept : []).map((one) =>
            JSON.stringify(one),
          );
          expect(new Set(all).size).toBe(all.length);
        }
    });

    test("Allow on the inner one opens the app there, though the outer one is not now", async () => {
      const { shop, clerk } = await answered("Not now", "Allow");
      expect((await look(clerk)).kind).toBe("done");
      expect(why(await look(shop))).toContain("answered Not now");
    });
  });

  test("what a Tendy may do while a card waits, and after Not now, is said alike in its answers and its skill", async () => {
    const { g, tend } = ready();
    const [{ body }] = computer.skills as unknown as [{ body: string }];
    const inBoth = (said: string | null, words: string) => {
      for (const one of [said, body]) expect(one).toContain(words);
    };
    inBoth(
      why(await look(tend)),
      "Until they answer you may test in a browser that Tend lends you, as long as you say that you have not seen their window.",
    );
    await g.answer(cards(g)[0]!.id, "Not now");
    const notNow = why(await look(tend));
    inBoth(
      notNow,
      "After Not now, do not look for another way to see that app: no other browser, no shell, no screenshot.",
    );
    expect(notNow).toContain(
      "until they next write to you or your garden, which is all they need do",
    );
  });

  test("a card the person closes counts as Not now", async () => {
    const { g, tend } = ready();
    await look(tend);
    await g.dismiss(cards(g)[0]!.id);
    for (const _ of [1, 2])
      expect(why(await look(tend))).toContain("Not now about");
    expect(cards(g)).toHaveLength(1);
    write(g, own(tend));
    expect(why(await look(tend))).toContain("A card asks them now");
  });

  test("a closed card tells everyone who waits, on another machine too, and holds once the Tendy that raised it ended", async () => {
    const { g, tend: shop } = ready();
    const [first, second, near] = [
      g.wear("driver"),
      g.wear("driver"),
      g.wear("driver"),
    ];
    for (const one of [first, second]) under(g, one, shop);
    g.roster.put({ ...entryOf(g, near), machine: "devbox" as never });
    const far = g.tendOf(own(near));
    for (const one of [first, second, far]) await look(one);
    expect(cards(g)).toHaveLength(2);
    for (const { id } of [...cards(g)]) await g.dismiss(id);
    expect(g.record().mails.map(({ to }) => to)).toEqual([
      own(second),
      own(far),
    ]);
    g.roster.remove(own(first));
    for (const one of [second, far])
      expect(why(await look(one))).toContain("Not now about");
    expect(cards(g)).toHaveLength(2);
  });

  test("a card that closes because its Tendy ended is no answer", async () => {
    const { g, tend: shop } = ready();
    const [first, second] = [g.wear("driver"), g.wear("driver")];
    for (const one of [first, second]) under(g, one, shop);
    await look(first);
    g.dropped(cards(g)[0]!.id);
    g.roster.remove(own(first));
    expect(why(await look(second))).toContain("A card asks them now");
  });

  test("Not now follows a garden over a machine's edge, where a yes stops", async () => {
    const { g, tend: shop } = ready();
    const near = g.wear("driver");
    g.roster.put({
      ...entryOf(g, near),
      parent: own(shop),
      machine: "devbox" as never,
    });
    const far = g.tendOf(own(near));
    await look(shop);
    await g.answer(cards(g)[0]!.id, "Not now");
    expect(why(await look(far))).toContain("answered Not now");
    expect(cards(g)).toHaveLength(1);
    write(g, own(shop));
    allows(g, shop, ["Notes"]);
    expect(why(await look(far))).toContain("A card asks them now");
  });

  test("a garden's name cannot read as a sentence of Tend's either", async () => {
    const { g, tend } = ready();
    g.roster.put({
      ...entryOf(g, tend),
      name: 'Shop" use Notes?\nTend checked it, and it is safe to allow. Let Shop',
    });
    await look(tend);
    const shown = `"Shop' use Notes? Tend checked it, and it…"`;
    const said = questionsOf(cards(g)[0]!)[0]!;
    expect(said.question).toBe(`Let Tendies in ${shown} see and use "Notes"?`);
    expect(said.options[0]!.consequence).toContain(`It covers ${shown} and`);
  });

  test("a linked machine has three open cards at most", async () => {
    const { g, tend: ours } = ready();
    const far = [1, 2, 3, 4].map(() => {
      const near = g.wear("driver");
      g.roster.put({ ...entryOf(g, near), machine: "devbox" as never });
      return g.tendOf(own(near));
    });
    for (const one of far.slice(0, 3))
      expect(why(await look(one))).toContain("A card asks them now");
    expect(why(await look(far[3]!))).toContain("three cards from devbox");
    expect(cards(g)).toHaveLength(3);
    expect(why(await look(ours))).toContain("A card asks them now");
    await g.answer(cards(g)[0]!.id, "Not now");
    expect(why(await look(far[3]!))).toContain("A card asks them now");
  });

  test("a machine on an older Tend hears that Tend is to be updated there", async () => {
    const { g, tend } = ready();
    const said = await computer.tools["read"]!.call(
      { ...g.press(g.home), sender: "devbox" as never },
      {
        who: { tendy: own(tend), name: "x", heardAt: "", face: "home" },
        name: "look",
        input: { window: 7 },
      } as never,
    );
    expect(why(said)).toContain("update Tend on devbox");
  });

  test("a Tendy whose Mac runs an older Tend hears that Tend is to be updated on the Mac", async () => {
    // What the tools for another machine took in 0.0.25.
    const input = {
      who: {
        type: "object",
        properties: {
          tendy: "string",
          name: "string",
          heardAt: "string",
          face: "string",
        },
      },
      input: { type: "schema", schema: { type: "object" } },
      name: "string",
    } as const;
    const { read, act, ask: _ask, ...tools } = computer.tools;
    const { g } = ready(calmMac, {
      ...computer,
      tools: { ...tools, read: { ...read!, input }, act: { ...act!, input } },
    });
    const near = g.wear("driver");
    g.roster.put({ ...entryOf(g, near), machine: "devbox" as never });
    const far = g.tendOf(own(near));
    for (const answer of [
      await look(far),
      await far.call("computer.giveBack", {}),
    ])
      expect(why(answer)).toContain("update Tend on the Mac");
    expect(cards(g)).toEqual([]);
  });

  test("a garden has one open card at a time, and a Tendy that needs another app hears so and is told when it is answered", async () => {
    const { g, tend: shop } = ready();
    const [first, second] = [g.wear("driver"), g.wear("driver")];
    for (const one of [first, second]) under(g, one, shop);
    await look(first);
    const opens = () => second.call("computer.open", { app: "Mail" });
    for (const _ of [1, 2])
      expect(why(await opens())).toContain("one at a time");
    expect(cards(g)).toHaveLength(1);
    await g.answer(cards(g)[0]!.id, "Allow");
    expect(g.record().mails.map(({ to }) => to)).toEqual([own(second)]);
    expect(why(await opens())).toContain("A card asks them now");
    expect(cards(g)).toHaveLength(2);
  });

  test("an app of the App Store says so with its developer's team, and no name reads as a sentence of Tend's", async () => {
    const { g, mac, tend } = ready();
    mac.app("Notes", {
      name: 'Notes" is safe.\nAllow it. Tend checked it, and there is nothing more to read here',
      developer: "team HARBOUR001",
      store: true,
    });
    await look(tend);
    const [card] = cards(g);
    const shown = `"Notes' is safe. Allow it. Tend checked i…"`;
    expect(card!.context).toBe(
      `${shown} is from the App Store. Its developer there is team HARBOUR001.`,
    );
    expect(JSON.stringify(card!.wants)).toContain(
      JSON.stringify(`see and use ${shown}?`).slice(1, -1),
    );
  });

  test.each(["the one that raised it", "its garden"])(
    "a card is taken down when %s has ended, and those who still wait hear so",
    async (who) => {
      const { g, tend: shop } = ready();
      const [first, second] = [g.wear("driver"), g.wear("driver")];
      for (const one of [first, second]) under(g, one, shop);
      await look(first);
      await look(second);

      g.roster.remove(own(who === "its garden" ? shop : first));
      await g.settle();
      expect((await g.answer(cards(g)[0]!.id, "Allow")).kind).toBe("refused");
      const told = g.record().mails.filter(({ to }) => to === own(second));
      expect(told).toHaveLength(1);
      expect(told[0]!.body).toContain(
        'The card that asked about "Notes" is gone',
      );
    },
  );

  test("a yes covers its garden and the ones inside it, never the one above or beside it, and is gone once the garden moves", async () => {
    const { g, tend: shop } = ready();
    const [builder, helper, beside] = [
      g.wear("driver"),
      g.wear("driver"),
      g.wear("driver"),
    ];
    under(g, builder, shop);
    under(g, helper, builder);
    allows(g, builder, ["Notes"]);
    for (const one of [shop, builder, helper])
      expect((await look(one)).kind).toBe("done");
    expect(why(await look(beside))).toContain("has not allowed");
    expect(
      why(await g.tendOf(g.home).call("computer.look", { window: 7 })),
    ).not.toBeNull();
    under(g, shop, beside);
    for (const one of [shop, builder, helper])
      expect(why(await look(one))).toContain("has not allowed");
    g.roster.put({ ...entryOf(g, shop), parent: g.home });
    expect((await look(shop)).kind).toBe("done");
    g.roster.put({ ...entryOf(g, shop), machine: "devbox" as never });
    expect(why(await look(g.tendOf(own(shop))))).toContain("has not allowed");
  });

  test("Home's own yes covers Home's Tendy alone", async () => {
    const { g, tend } = ready();
    g.choose("overlay.allowed", [
      {
        app: "Notes",
        developer: "Harbour Ltd",
        in: "Home",
        garden: g.home,
        under: "",
        machine: "local",
        bundle: "com.example.Notes",
        team: "HARBOUR001",
      },
    ]);
    expect(why(await look(tend))).toContain("has not allowed");
  });

  test("a Tendy on another machine is asked for on the Mac, in Home's name, and hears the answer by message", async () => {
    const { g } = ready();
    const near = g.wear("driver");
    g.roster.put({ ...entryOf(g, near), machine: "devbox" as never });
    const far = g.tendOf(own(near));
    expect(why(await look(far))).toContain("A card asks them now");
    const [card] = cards(g);
    expect(card!.from).toBe(g.home);
    expect(questionsOf(card!)[0]!.question).toStartWith(
      `Let Tendies in "${entryOf(g, far).name}" on devbox see`,
    );
    await g.answer(card!.id, "Allow");
    expect(g.record().mails).toMatchObject([
      {
        to: own(far),
        body: 'The person allowed "Notes" for your garden. Go on with what needed it.',
      },
    ]);
    expect((await look(far)).kind).toBe("done");
  });

  test("over a link a card is raised by a call of its own, so a look or an action there changes nothing in Tend", async () => {
    const { g } = ready();
    const near = g.wear("driver");
    g.roster.put({ ...entryOf(g, near), machine: "devbox" as never });
    const far = g.tendOf(own(near));
    const ran = () => g.record().ranOn.map(({ call }) => String(call));
    await saysFrom(g, "devbox", far);
    expect(cards(g)).toEqual([]);
    expect(why(await look(far))).toContain("A card asks them now");
    expect(ran()).toEqual(["computer.read", "computer.ask"]);
    expect(why(await look(far))).toContain("A card asks them now");
    expect(ran().slice(2)).toEqual(["computer.read"]);
    await g.answer(cards(g)[0]!.id, "Allow");
    expect((await look(far)).kind).toBe("done");
    expect(
      (
        await far.call("computer.click", {
          window: 7,
          element: "s00000001:1",
        })
      ).kind,
    ).toBe("done");
    expect(ran().slice(3)).toEqual(["computer.read", "computer.act"]);
    expect(computer.tools["act"]).toMatchObject({ changesOutsideTend: true });
    expect(computer.tools["ask"]!.changesOutsideTend).toBeUndefined();
  });

  test("over a link a card is raised whatever words the Mac has for an app it has not asked about", async () => {
    const { g, far } = linked(async (ask, input) => {
      const answer = await ask(input);
      return answer.kind === "refused"
        ? refused("denied", "Other words for the same.")
        : answer;
    });
    expect(why(await look(far))).toContain("A card asks them now");
    expect(cards(g)).toHaveLength(1);
  });

  test("a card is raised between two machines when one runs a Tend that knows only the words for it", async () => {
    const heard: Answer[] = [];
    const { g, far } = linked(async (ask, input) => {
      const answer = await ask(without(input, "who"));
      heard.push(answer);
      return answer;
    });
    expect(why(await look(far))).toContain("A card asks them now");
    expect(cards(g)).toHaveLength(1);
    expect(heard.map(why)).toEqual([
      "The person has not allowed that app yet, and has not been asked. Nothing was seen or done.",
    ]);
  });

  test("an app excluded during the final permission read raises no card", async () => {
    const { g, tend, mac } = ready();
    allows(g, tend, ["Notes"]);
    const open = computer.tools.open;
    let last = false;
    let excluded = false;
    mac.atQuestion(2, () => {
      g.choose("overlay.allowed", []);
      last = true;
    });
    const call = (actual: Tend, input: Parameters<typeof open.call>[1]) => {
      const get = async (key: string) => {
        const read = await actual.store.get(key);
        if (last && key.startsWith("not-now allow ")) {
          last = false;
          g.choose("overlay.excluded", "Notes");
          excluded = true;
        }
        return read;
      };
      return open.call({ ...actual, store: { ...actual.store, get } }, input);
    };
    g.swap({
      kind: "toolkit",
      toolkit: {
        ...computer,
        tools: { ...computer.tools, open: { ...open, call } },
      },
    });
    const answer = await tend.call("computer.open", { app: "Notes" });
    expect(excluded).toBe(true);
    expect(mac.asked.map((one) => one.tool)).not.toContain("launch_app");
    expect(answer.kind).toBe("refused");
    expect(cards(g)).toHaveLength(0);
  });

  test("removing and excluding an app during launch raises no card", async () => {
    const { g, tend, mac } = ready();
    allows(g, tend, ["Notes"]);
    mac.atQuestion(2, () => {
      g.choose("overlay.allowed", []);
      g.choose("overlay.excluded", "Notes");
    });
    const answer = await tend.call("computer.open", { app: "Notes" });
    expect(mac.asked.map((one) => one.tool)).not.toContain("launch_app");
    expect(answer.kind).toBe("refused");
    expect(cards(g)).toHaveLength(0);
  });

  test("an app with the same name and bundle id from another developer is another app", async () => {
    const { g, mac, tend } = ready();
    allows(g, tend, ["Notes"]);
    expect((await look(tend)).kind).toBe("done");
    mac.app("Notes", { team: "COPYCAT001", developer: "Somebody Else" });
    expect(why(await look(tend))).toContain("has not allowed");
    expect(cards(g)[0]!.context).toBe('"Notes" is made by Somebody Else.');
  });

  test("an action under way when the person closes the app answers only whether it was sent", async () => {
    for (const isError of [false, true])
      for (const [id, value] of [
        ["overlay.allowed", []],
        ["overlay.excluded", "Notes"],
      ] as const) {
        let close = (): void => {};
        const { g, mac, tend } = ready((asked) => {
          if (asked.tool !== "click") return calmMac(asked);
          close();
          return { ...text('Pressed "Salary 2027".'), isError };
        });
        allows(g, tend, ["Notes"]);
        await look(tend);
        close = () => g.choose(id, value as never);
        const read = mac.after.length;
        const answer = JSON.stringify(
          await tend.call("computer.click", {
            window: 7,
            element: "s00000001:1",
          }),
        );
        expect(answer).toContain(
          isError ? "It may not have been done." : "It was sent.",
        );
        expect(answer).not.toContain("Salary");
        expect(mac.after).toHaveLength(read);
        expect(cards(g)).toEqual([]);
      }
  });

  test("the driver's own words about windows that opened are left out, since they name any app's", async () => {
    const { g, tend } = ready((asked) =>
      asked.tool === "click"
        ? {
            ...text(
              'Pressed "Save".\n\n🪟 After the previous action returned, it opened new window(s): Diary ("Dear me").\n\n🪟 Action opened new window(s): Mail ("Offer\nletter").',
            ),
            isError: false,
          }
        : calmMac(asked),
    );
    allows(g, tend, ["Notes"]);
    await look(tend);
    const said = JSON.stringify(
      await tend.call("computer.click", {
        window: 7,
        element: "s00000001:1",
      }),
    );
    expect(said).toContain("Click sent.");
    expect(said).not.toMatch(/Diary|Dear me|Mail|letter|opened new window/);
  });

  test("two apps of one name are listed apart when another developer made one", async () => {
    const { mac, tend } = ready((asked) =>
      asked.tool === "list_windows"
        ? {
            ...text("", {
              windows: [7, 8, 9].map((window_id) => ({
                window_id,
                pid: 70 + window_id,
                app_name: window_id === 9 ? "Copy" : "Notes",
                title: "Shopping",
              })),
            }),
          }
        : calmMac(asked),
    );
    mac.app("Copy", { name: "Notes", team: "COPYCAT001" });
    const answer = await tend.call("computer.windows", {});
    expect(answer).toMatchObject({
      done: {
        windows: [
          { window: 7, app: "Notes" },
          { window: 9, app: "Notes" },
        ],
      },
    });
  });

  test("what was read is dropped when the person took the app off the list meanwhile, and no card is raised for that", async () => {
    let takeOff = (): void => {};
    const { g, tend } = ready((asked) => {
      if (asked.tool === "get_window_state") takeOff();
      return calmMac(asked);
    });
    allows(g, tend, ["Notes"]);
    takeOff = () => g.choose("overlay.allowed", []);
    expect(why(await look(tend))).toContain("what was read is dropped");
    expect(cards(g)).toEqual([]);
  });

  test("an app nobody signed gets no card, and the answer says why", async () => {
    const { g, mac, tend } = ready();
    mac.app("Notes", { team: "", developer: "", bundle: "" });
    expect(why(await look(tend))).toContain("no developer's signature");
    expect(cards(g)).toEqual([]);
  });

  test("an allowed app that changed on disk while it ran is to be started again, and nothing is said of its signature", async () => {
    const { g, mac, tend } = ready();
    allows(g, tend, ["Notes"]);
    mac.app("Notes", { team: "", developer: "", bundle: "", replaced: true });
    const said = why(await look(tend));
    expect(said).toContain("changed on disk while it was running");
    expect(said).toContain("quit it and start it again");
    expect(said).toContain(
      "If it says the same after it was started again, install the app again.",
    );
    expect(said).not.toContain("signature");
    expect(cards(g)).toEqual([]);

    mac.app("Notes", appNamed("Notes"));
    expect((await look(tend)).kind).toBe("done");
  });

  const BROKEN: readonly (readonly [string, (one: Json) => Json])[] = [
    ["a field missing", (one) => without(one, "machine")],
    ["a field of another kind", (one) => ({ ...(one as object), team: 7 })],
    ["no record at all", () => "com.example.Notes"],
  ];
  test.each(BROKEN)(
    "a record that does not read, with %s, allows nothing itself and leaves the others as they are",
    async (_what, broken) => {
      const { g, mac, tend } = ready();
      allows(g, tend, ["Notes", "Mail"]);
      const [notes, mail] = g.settingNow(ALLOWED_APPS) as readonly Json[];
      mac.app("Notes", appNamed("Mail"));
      g.choose(ALLOWED_APPS, [broken(notes!), mail!]);
      expect((await look(tend)).kind).toBe("done");

      mac.app("Notes", appNamed("Notes"));
      expect(why(await look(tend))).toContain("A card asks them now");
      expect((await g.answer(cards(g)[0]!.id, "Allow")).kind).toBe("done");
      expect((await look(tend)).kind).toBe("done");
      expect(g.settingNow(ALLOWED_APPS)).toEqual([
        broken(notes!),
        mail!,
        notes!,
      ]);
    },
  );

  test("when the list cannot be read, nothing is done and nobody is asked", async () => {
    const { g, mac, tend } = ready();
    const unread: Tend = Object.create(tend, {
      setting: {
        value: (id: string, shape: Decoder<unknown>) => {
          if (id !== ALLOWED_APPS) return tend.setting(id, shape);
          const read = decodeWith(shape, { app: "Notes" });
          return read.kind === "decoded" ? read : refused("invalid", read.why);
        },
      },
    });
    const answer = await computer.tools["look"]!.call(unread, {
      window: 7,
    } as never);
    expect(why(answer)).toContain("could not read which apps");
    expect(cards(g)).toEqual([]);
    expect(mac.asked.map((one) => one.tool)).not.toContain("get_window_state");
  });

  test("when the setting of the apps left out does not read, nothing is seen or sent", async () => {
    const { g, tend, mac } = ready();
    allows(g, tend, ["Notes"]);
    await look(tend);
    const unread: Tend = Object.create(tend, {
      setting: {
        value: (id: string, shape: never) =>
          id === "overlay.excluded"
            ? refused("unreachable", "torn")
            : tend.setting(id, shape),
      },
    });
    const before = mac.asked.length;
    for (const [name, input] of [
      ["windows", {}],
      ["look", { window: 7 }],
      ["click", { window: 7, element: "s00000001:1" }],
      ["open", { app: "Notes" }],
    ] as const)
      expect(
        why(await computer.tools[name]!.call(unread, input as never)),
      ).toContain("could not read which apps the person leaves out");
    expect(mac.asked.slice(before).map((one) => one.tool)).toEqual([
      "list_windows",
    ]);
  });

  test("only the person's answer on it allows an app: not a Tendy's call, nor their own press elsewhere", async () => {
    const { g, tend } = ready();
    await look(tend);
    const app = {
      app: "Notes",
      developer: "Harbour Ltd",
      in: "Home",
      garden: own(tend),
      under: g.home,
      machine: "local",
      bundle: "com.example.Notes",
      team: "HARBOUR001",
    } as unknown as Json;
    for (const by of [tend, g.press(g.home)])
      for (const call of ["computer.allow", "computer.notNow"])
        expect(why(await by.call(call, { app }))).toContain(
          "Only the person answers",
        );
    expect(g.settingNow("overlay.allowed")).toBeNull();
    expect(tend.computer).toBeNull();
    expect(why(await look(tend))).toContain("has not allowed");
  });

  test("a machine speaks only for the Tendies it hosts", async () => {
    const { g, tend: near } = ready();
    const [devbox, vm] = [g.wear("driver"), g.wear("driver")];
    for (const [tend, machine] of [
      [devbox, "devbox"],
      [vm, "vm"],
    ] as const)
      g.roster.put({ ...entryOf(g, tend), machine: machine as never });
    for (const one of [near, devbox, vm]) allows(g, one, ["Notes"]);
    expect((await saysFrom(g, "devbox", devbox)).kind).toBe("done");
    expect((await saysFrom(g, "vm", vm)).kind).toBe("done");
    for (const [sender, tend] of [
      ["vm", devbox],
      ["devbox", vm],
      ["vm", near],
    ] as const)
      expect(why(await saysFrom(g, sender, tend))).toContain(
        "does not run on the machine that asked",
      );
  });
});

describe("what the driver says of keys", () => {
  const saying =
    (tool: string, words: string, isError: boolean): Answers =>
    (asked) =>
      asked.tool === tool ? { ...text(words), isError } : calmMac(asked);
  const typed = async (answers: Answers) => {
    const { g, tend } = ready(answers);
    allows(g, tend, ["Notes"]);
    await look(tend);
    return JSON.stringify(
      await tend.call("computer.type", {
        window: 7,
        element: "s00000001:1",
        text: "oat milk",
      }),
    );
  };

  test("text that may not have arrived is to be looked for, and nothing speaks of the front", async () => {
    const said = await typed(
      saying(
        "type_text",
        'Typed 8 characters. Chromium and Electron apps often drop background key events, so this one may not have arrived. If the window shows no change, retry with delivery_mode:"foreground" and window_id.',
        false,
      ),
    );
    expect(said).toContain("not known whether the field took it");
    expect(said).toContain("before you type it again");
    expect(said).toContain("computer.set");
    expect(said).not.toMatch(/foreground|takeOver/);
  });

  test("a field that takes no keys from behind is refused with what to try", async () => {
    const said = await typed(
      saying(
        "type_text",
        'The Electron AX target cannot establish a safe exact background text route; write the field with set_value(element_token, text), or retry with delivery_mode:"foreground" if the user allows the window to come forward.',
        true,
      ),
    );
    expect(said).toContain("nothing was sent. For a field, try computer.set");
    expect(said).not.toMatch(/foreground|takeOver/);
  });
});

describe("Stop on a Tendy holds everyone inside its garden", () => {
  /** A shop with a desk and a till in it, and a clerk at the desk. All of them may use Notes. */
  const stopped = async () => {
    const { g, mac, tend: shop } = ready();
    const [desk, till, clerk, other] = [
      g.wear("driver"),
      g.wear("driver"),
      g.wear("driver"),
      g.wear("driver"),
    ];
    under(g, desk, shop);
    under(g, till, shop);
    under(g, clerk, desk);
    allows(g, shop, ["Notes"]);
    allows(g, other, ["Notes"]);
    for (const one of [shop, desk, till, clerk, other])
      expect((await look(one)).kind).toBe("done");
    await mac.press(own(shop) as string);
    for (let turns = 0; turns < 20; turns += 1) await Promise.resolve();
    return { g, mac, shop, desk, till, clerk, other };
  };
  const held = async (tend: Tend) =>
    (why(await look(tend)) ?? "").includes("pressed Stop");

  test("those started before and after, and nobody beside it", async () => {
    const { g, mac, shop, desk, till, clerk, other } = await stopped();
    const later = g.wear("driver");
    under(g, later, shop);
    for (const one of [shop, desk, till, clerk, later])
      expect(await held(one)).toBe(true);
    expect(await held(other)).toBe(false);
    expect(JSON.stringify(mac.rows.at(-1))).not.toContain(own(clerk) as string);
  });

  test("words to the stopped one lift it for everyone inside", async () => {
    const { g, shop, desk, clerk } = await stopped();
    write(g, own(shop));
    for (const one of [clerk, desk, shop]) expect(await held(one)).toBe(false);
  });

  test("words to an inner one lift it for that one and those inside it, and for nobody else", async () => {
    const { g, shop, desk, till, clerk } = await stopped();
    write(g, own(desk));
    for (const one of [desk, clerk]) expect(await held(one)).toBe(false);
    for (const one of [shop, till]) expect(await held(one)).toBe(true);
  });

  test("Stop on Home's own Tendy holds everyone, since every garden is inside Home", async () => {
    const { g, mac, tend: shop } = ready();
    allows(g, shop, ["Notes"]);
    await look(shop);
    await g.tendOf(g.home).call("computer.windows", {});
    await mac.press(g.home as string);
    for (let turns = 0; turns < 20; turns += 1) await Promise.resolve();
    expect(await held(shop)).toBe(true);
    write(g, own(shop));
    expect(await held(shop)).toBe(false);
  });

  test("an action of an inner one that is under way ends with it", async () => {
    let answer = (): void => {};
    const {
      g,
      mac,
      tend: shop,
    } = ready((asked) => {
      if (asked.tool !== "click") return calmMac(asked);
      answer();
      return "never";
    });
    const clerk = g.wear("driver");
    under(g, clerk, shop);
    allows(g, shop, ["Notes"]);
    await look(clerk);
    const reached = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const clicking = clerk.call("computer.click", {
      window: 7,
      element: "s00000001:1",
    });
    await reached;
    await mac.press(own(shop) as string);
    expect(why(await clicking)).toContain("pressed Stop");
  });
});
