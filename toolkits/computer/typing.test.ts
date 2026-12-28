import { describe, expect, test } from "bun:test";
import { getTendy, type Answer, type Json, type Tend } from "tend";
import { garden, type Garden } from "tend/testing";
import {
  allows,
  calmMac,
  personsSettings,
  playMac,
  role,
  text,
  type Answers,
} from "./fixtures";
import computer from "./index";

// What a letter took in the real Chrome.
const LETTER_MS = 19;
const LONG = "a line of words ".repeat(124).slice(0, 1_980);
const field = { window: 7, element: "s00000001:1" };

/** A driver that is as deaf as the real one: one call at a time, and no way to take one back. */
const ready = async (answers: Answers = calmMac) => {
  const g = garden({
    toolkits: [computer, personsSettings("", "not listed")],
    roles: [role("driver", ["computer"])],
  });
  const mac = playMac(
    g.world.processes,
    "/opt/tend",
    { screen: true, accessibility: true },
    answers,
  );
  const wear = () => {
    const tend = g.wear("driver");
    allows(g, tend, ["Notes"]);
    return tend;
  };
  const tend = wear();
  await tend.call("computer.look", { window: 7 });
  return { g, mac, tend, wear };
};
const idOf = ({ caller }: Tend) => {
  if (caller.kind !== "tendy") throw new Error("no Tendy calls here");
  return caller.who.tendy;
};
const turns = async () => {
  for (let turn = 0; turn < 300; turn += 1) await Promise.resolve();
};
const pass = async (g: Garden, ms: number) => {
  for (let gone = 0; gone < ms; gone += LETTER_MS) {
    await turns();
    g.clock.advance(Math.min(LETTER_MS, ms - gone));
  }
  await turns();
};
/** The answer, and how long it took by the garden's clock. */
const timed = async (g: Garden, calling: Promise<Answer>, atMost: number) => {
  const began = g.clock.now();
  let answer: Answer | null = null;
  void calling.then((one) => (answer = one));
  while (answer === null && g.clock.now() - began < atMost)
    await pass(g, LETTER_MS);
  return { answer: answer as Answer | null, took: g.clock.now() - began };
};
const wordsOf = (answer: Answer | null) =>
  answer?.kind === "refused"
    ? answer.refusal.why
    : answer?.kind === "done"
      ? String(answer.done.said)
      : null;

describe("a long text", () => {
  const typing = async () => {
    const all = await ready();
    all.mac.actsSlowly(all.g.clock, LETTER_MS, 0);
    const calling = all.tend.call("computer.type", { ...field, text: LONG });
    await pass(all.g, 2_000);
    expect(all.mac.touched().length).toBeGreaterThan(50);
    return { ...all, calling };
  };

  test.each(["Stop", "giving the Mac back", "taking the app off the list"])(
    "ends within half a second of %s, and the Tendy hears how much was sent",
    async (how) => {
      const { g, mac, tend, calling } = await typing();
      if (how === "Stop") await mac.press(String(idOf(tend)));
      if (how === "giving the Mac back")
        await tend.call("computer.giveBack", {});
      if (how === "taking the app off the list")
        g.choose("overlay.allowed", []);
      await pass(g, 500);
      const reached = mac.touched();
      await pass(g, 5_000);
      expect(mac.touched()).toBe(reached);
      const said = wordsOf(await calling)!;
      const [, sent] = /first (\d+) of 1980 characters were sent/.exec(said)!;
      const [, more = "0"] = /up to (\d+) more may have been/.exec(said) ?? [];
      expect(Number(sent)).toBeLessThanOrEqual(reached.length);
      expect(Number(sent) + Number(more)).toBeGreaterThanOrEqual(
        reached.length,
      );
      expect(said).toContain(
        how === "Stop"
          ? "pressed Stop"
          : how === "giving the Mac back"
            ? "gave the person's computer back"
            : "The person changed which apps",
      );
      expect(mac.running()).toContain("driver");
    },
  );

  test("raises no card when the person closes the app between two pieces", async () => {
    const { g, mac, tend, calling } = await typing();
    mac.atQuestion(1, () => g.choose("overlay.allowed", []));
    const { answer, took } = await timed(g, calling, 5_000);
    expect(took).toBeLessThan(500);
    expect(wordsOf(answer)).toMatch(
      /^The person changed which apps.* The first \d+ of 1980 characters were sent\.$/,
    );
    expect(g.record().asks).toEqual([]);
    expect(mac.running()).toContain("driver");
    expect(tend).toBeDefined();
  });

  test("lets another Tendy look meanwhile", async () => {
    const { g, wear } = await typing();
    const looking = wear().call("computer.look", { window: 9 });
    const { answer, took } = await timed(g, looking, 5_000);
    expect(answer?.kind).toBe("done");
    expect(took).toBeLessThan(1_500);
  });

  test("arrives whole and in order, however it is cut", async () => {
    const { g, mac, tend } = await ready();
    mac.actsSlowly(g.clock, 1, 0);
    const words = `${"é👩‍👩‍👧 ".repeat(60)}end`;
    const calling = tend.call("computer.type", { ...field, text: words });
    expect((await timed(g, calling, 30_000)).answer?.kind).toBe("done");
    expect(
      mac.asked
        .filter((one) => one.tool === "type_text")
        .map((one) => one.input.text)
        .join(""),
    ).toBe(words);
  });

  test("says once that all of it was typed, when every part was seen to arrive", async () => {
    const { tend } = await ready((asked) =>
      asked.tool === "type_text"
        ? text("Inserted 16 characters.", { verified: true })
        : calmMac(asked),
    );
    const said = wordsOf(
      await tend.call("computer.type", { ...field, text: LONG }),
    );
    expect(said).toStartWith("All 1980 characters were typed.");
  });

  test("says how far it came when the field takes no more, or the minute is nearly over", async () => {
    let parts = 0;
    const lost = await ready((asked) =>
      asked.tool === "type_text" && (parts += 1) > 2
        ? {
            ...text("did not acquire keyboard focus", { effect: "refused" }),
            isError: true,
          }
        : calmMac(asked),
    );
    lost.mac.fieldHolds(() => null);
    const cut = lost.tend.call("computer.type", { ...field, text: LONG });
    const said = wordsOf((await timed(lost.g, cut, 5_000)).answer);
    expect(said).toContain(
      "The rest was not taken. The first 17 of 1980 characters were sent. ",
    );
    expect(said).not.toContain("keyboard focus");

    const { g, mac, tend } = await ready();
    mac.actsSlowly(g.clock, 60, 0);
    const calling = tend.call("computer.type", { ...field, text: LONG });
    const { answer, took } = await timed(g, calling, 59_000);
    expect(took).toBeLessThan(50_000);
    expect(answer?.kind).toBe("done");
    expect(wordsOf(answer)).toContain("type the rest with another call");
    expect(wordsOf(answer)).toContain(
      `The first ${mac.touched().length} of 1980`,
    );
  });
});

describe("a text the driver types by keys, as in a browser", () => {
  const byKeys: Answers = (asked) =>
    asked.tool === "type_text"
      ? text("📨 Sent (unverified) 1 char(s).", { route: "synthetic_events" })
      : calmMac(asked);
  const sentTo = (mac: ReturnType<typeof playMac>) =>
    mac.asked
      .filter(({ tool }) => tool === "type_text")
      .map(({ input }) => input.text);
  const asksOf = (mac: ReturnType<typeof playMac>) =>
    mac.questions.flatMap((one) => {
      const { field, cursor } = one as { readonly [key: string]: Json };
      return field === undefined ? [] : [cursor === true];
    });
  /** The page moves its cursor once this many letters went in. Its field shows those it got, or cannot be read. */
  const moving = async (
    after: number,
    to: Json,
    words = "Lisbon",
    shows: (sent: string) => string | null = (sent) => sent,
  ) => {
    const { g, mac, tend } = await ready((asked) => {
      if (asked.tool === "type_text" && sentTo(mac).length === after)
        mac.now({ cursor: to });
      return byKeys(asked);
    });
    mac.fieldHolds(() => shows(sentTo(mac).join("")));
    const calling = tend.call("computer.type", { ...field, text: words });
    const said = wordsOf((await timed(g, calling, 10_000)).answer)!;
    return { mac, said };
  };

  test("goes letter by letter, and in pieces where the driver writes into the field itself", async () => {
    const keys = await ready(byKeys);
    await keys.tend.call("computer.type", { ...field, text: "Zoë 👩‍👩‍👧!" });
    expect(sentTo(keys.mac)).toEqual(["Z", "o", "ë", " ", "👩‍👩‍👧", "!"]);

    const direct = await ready();
    await direct.tend.call("computer.type", {
      ...field,
      text: "a line of words that is long",
    });
    expect(sentTo(direct.mac)).toEqual([
      "a",
      " line of words t",
      "hat is long",
    ]);
  });

  test("checks the cursor before every letter", async () => {
    const { mac, tend } = await ready(byKeys);
    await tend.call("computer.type", { ...field, text: "Rio" });
    expect(asksOf(mac)).toEqual([true, true, true]);
  });

  test("does not begin while the cursor is in a password field or cannot be read", async () => {
    for (const [cursor, words] of [
      [
        {
          is: "moved",
          role: "AXTextField",
          name: "Password",
          isPassword: true,
        },
        "cursor is in a password field",
      ],
      [{ is: "unread" }, "could not read which field has the cursor"],
    ] as const) {
      const { mac, tend } = await ready(byKeys);
      mac.now({ cursor });
      const said = wordsOf(
        await tend.call("computer.type", { ...field, text: "Lisbon" }),
      )!;
      expect(said).toContain(words);
      expect(said).toContain("nothing was done");
      expect(sentTo(mac)).toEqual([]);
    }
  });

  test("begins while the cursor is in another field, since the driver gives it to this one", async () => {
    const { mac, tend } = await ready(byKeys);
    mac.now({
      cursor: {
        is: "moved",
        role: "AXTextField",
        name: "Street",
        isPassword: false,
      },
    });
    await tend.call("computer.type", { ...field, text: "Lisbon" });
    expect(sentTo(mac)[0]).toBe("L");
  });

  test("ends where nobody can read which field has the cursor any more", async () => {
    const { mac, said } = await moving(2, { is: "unread" });
    expect(sentTo(mac)).toEqual(["L", "i"]);
    expect(said).toContain("The first 2 of 6 characters were sent.");
    expect(said).toContain("could not read which field has the cursor");
  });

  test("ends where the page moves its cursor to another field, and says where to go on", async () => {
    const { mac, said } = await moving(
      1,
      {
        is: "moved",
        role: "AXTextField",
        name: "Digit 2",
        isPassword: false,
      },
      "483920",
    );
    expect(sentTo(mac)).toEqual(["4"]);
    expect(said).toContain("the field took the first 1 of 6 characters");
    expect(said).toContain('Still missing is "83920"');
    expect(said).toContain('The cursor is now in "Digit 2" (AXTextField)');
    // The person or another Tendy can have moved it as well.
    expect(said).not.toContain("page moved");
    expect(said).toContain("type it there by its row");
  });

  test("a letter that went astray as the cursor moved is not counted", async () => {
    const digits = {
      is: "moved",
      role: "AXTextField",
      name: "Digit 2",
      isPassword: false,
    } as const;
    const { mac, said } = await moving(3, digits, "483920", (sent) =>
      sent.slice(0, 2),
    );
    expect(sentTo(mac)).toEqual(["4", "8", "3"]);
    expect(said).toContain("the field took the first 2 of 6 characters");
    expect(said).toContain('Still missing is "3920"');
    expect(said).toContain('The cursor is now in "Digit 2" (AXTextField)');
    expect(said).not.toContain("first 3");
  });

  test.each([
    ["cannot be read", () => null],
    ["writes it another way", (sent: string) => sent.replaceAll("8", "·")],
  ] as const)(
    "how much came is not known when the field %s, and what was sent is not taken for it",
    async (_what, shows) => {
      const { said } = await moving(
        3,
        {
          is: "moved",
          role: "AXTextField",
          name: "Digit 2",
          isPassword: false,
        },
        "483920",
        shows,
      );
      expect(said).toContain(
        "It is not known how many of the 6 characters the field took",
      );
      expect(said).toContain("no more than the first 3");
      expect(said).toContain('The cursor is now in "Digit 2" (AXTextField)');
      expect(said).not.toContain("were sent");
    },
  );

  test("ends where the page takes its cursor out of every field", async () => {
    const { mac, said } = await moving(2, {
      is: "moved",
      role: "AXWebArea",
      name: "Trip",
      isPassword: false,
    });
    expect(sentTo(mac)).toEqual(["L", "i"]);
    expect(said).toContain("The cursor is in no field any more");
    expect(said).not.toContain("Trip");
  });

  test("never says to go on in a password field", async () => {
    const { mac, said } = await moving(3, {
      is: "moved",
      role: "AXTextField",
      name: "Password",
      isPassword: true,
    });
    expect(sentTo(mac)).toEqual(["L", "i", "s"]);
    expect(said).toContain("the field took the first 3 of 6 characters");
    expect(said).toContain("The cursor is now in a password field");
    expect(said).toContain("left to the person");
    expect(said).not.toContain("by its row");
  });

  test("says where the cursor went also when macOS keeps the keys for that password field", async () => {
    const { mac, tend } = await ready((asked) => {
      if (asked.tool === "type_text")
        mac.now({
          secure: "on",
          cursor: {
            is: "moved",
            role: "AXTextField",
            name: "Password",
            isPassword: true,
          },
        });
      return byKeys(asked);
    });
    const said = wordsOf(
      await tend.call("computer.type", { ...field, text: "Lisbon" }),
    );
    expect(sentTo(mac)).toEqual(["L"]);
    expect(said).toContain("The cursor is now in a password field");
  });

  /** Types into a page that shows each letter so much later. A letter that comes in while the driver writes the next one passes for that one, as with the real driver. */
  const late = async (
    words: string,
    laterBy: (nth: number) => number,
    shows: (held: string, letter: string) => string = (held, letter) =>
      held + letter,
  ) => {
    let held = "";
    let sent = 0;
    let onTheirWay = 0;
    const { g, mac, tend } = await ready((asked) => {
      if (asked.tool !== "type_text") return calmMac(asked);
      if (onTheirWay > 0)
        return text("Sent 1 char(s) via partial AX write.", {
          route: "accessibility",
        });
      sent += 1;
      onTheirWay += 1;
      g.clock.setTimeout(() => {
        onTheirWay -= 1;
        held = shows(held, String(asked.input.text));
      }, laterBy(sent));
      return byKeys(asked);
    });
    mac.fieldHolds(() => held);
    const { answer, took } = await timed(
      g,
      tend.call("computer.type", { ...field, text: words }),
      60_000,
    );
    await pass(g, 10_000);
    return { mac, said: wordsOf(answer)!, held: () => held, took };
  };

  test("each letter waits until the one before it shows", async () => {
    const { held, said, took } = await late("Lisbon", () => 150);
    expect(held()).toBe("Lisbon");
    expect(said).not.toContain("missing");
    expect(took).toBeLessThan(2_000);
  });

  test("ends and says what is missing when a letter came too late for the next", async () => {
    const { mac, held, said } = await late("Lisbon", (nth) =>
      nth === 3 ? 900 : 20,
    );
    expect(held()).toBe("Lis");
    expect(sentTo(mac)).toEqual(["L", "i", "s", "b"]);
    expect(said).toContain("the field took the first 3 of 6 characters");
    expect(said).toContain('Still missing is "bon"');
  });

  test("goes on in a field that leaves some letters out", async () => {
    const { held, took } = await late(
      "12 34",
      () => 20,
      (all, letter) => (letter === " " ? all : all + letter),
    );
    expect(held()).toBe("1234");
    expect(took).toBeLessThan(2_000);
  });

  test("a covered page can confirm an ordinary field without confirming its position", async () => {
    const { mac } = await moving(1, { is: "plain" });
    expect(sentTo(mac).join("")).toBe("Lisbon");
  });

  test("a lost cursor answer stops the next letter", async () => {
    const { mac, said } = await moving(1, null);
    expect(sentTo(mac)).toEqual(["L"]);
    expect(said).toContain("could not read which field has the cursor");
  });
});

describe("a piece that a field took in part which cannot be read", () => {
  const WORDS = "a line of words ".repeat(10);
  const ADVICE =
    "Part of the text may be missing or stand in another field. Do not type it again yet: while another window covers this one, a look can be late too. Take over with computer.takeOver and look, or ask the person, before you type the rest.";
  /** The driver takes the pieces before this one whole, and says this many letters of it arrived. */
  const typed = async (
    nth: number,
    delivered_chars: Json,
    words: string = WORDS,
  ) => {
    let parts = 0;
    const { g, mac, tend } = await ready((asked) =>
      asked.tool === "type_text" && (parts += 1) === nth
        ? {
            ...text(
              "type_text incomplete: delivered some of 16 character(s); retry only the remaining suffix\nNext: Only the first few characters landed. Read the field to confirm, then type only the missing rest; do not resend it all.",
              {
                code: "type_text_incomplete",
                ...(delivered_chars === null ? {} : { delivered_chars }),
              },
            ),
            isError: true,
          }
        : calmMac(asked),
    );
    mac.fieldHolds(() => null);
    const calling = tend.call("computer.type", { ...field, text: words });
    return (await timed(g, calling, 5_000)).answer!;
  };

  test("is looked at before the rest is typed, whether the text was short or long", async () => {
    for (const [nth, arrived, words] of [
      [1, 0, "Lisbon"],
      [2, 3, "Lisbon"],
      [3, 5, WORDS],
      [3, null, WORDS],
    ] as const) {
      const said = wordsOf(await typed(nth, arrived, words));
      expect(said).toContain(ADVICE);
      expect(said).not.toMatch(/retry|suffix|landed|missing rest/i);
    }
  });

  test("counts for at least the letters the driver saw, and says how many more there may be", async () => {
    for (const [nth, arrived, sent, most] of [
      [3, 5, 22, 33],
      [3, 0, 17, 33],
      [2, 5, 6, 17],
    ] as const)
      expect(wordsOf(await typed(nth, arrived))).toContain(
        `It is not known how many of the 160 characters the field took. Tend sent the first ${sent} for certain and no more than the first ${most}. `,
      );
  });

  test("may have arrived whole, when the driver gives no number that makes sense", async () => {
    for (const arrived of [-1, 17, 2.5, "5", null])
      expect(wordsOf(await typed(3, arrived))).toContain(
        "Tend sent the first 17 for certain and no more than the first 33. ",
      );
  });

  test("is refused when the driver saw nothing of the text arrive", async () => {
    expect((await typed(1, 0)).kind).toBe("refused");
  });
});

describe("what ends a text before it is all typed", () => {
  type Mac = ReturnType<typeof playMac>;
  const hangsNext = (mac: Mac) => mac.ends("driver");
  /** Everything between two pieces that can hold the next one back. */
  const ENDS: readonly (readonly [
    string,
    (mac: Mac, g: Garden) => void,
    string,
  ])[] = [
    [
      "a password is typed elsewhere",
      (mac) => mac.now({ secure: "on" }),
      "click nothing until then",
    ],
    [
      "the app was left with secure entry on",
      (mac) => mac.now({ secure: "left" }),
      "before you go on",
    ],
    [
      "a panel comes up",
      (mac) => mac.now({ panel: "up" }),
      "Open or Save panel",
    ],
    [
      "nobody can tell of a panel",
      (mac) => mac.now({ panel: "unsure" }),
      "could not tell whether",
    ],
    [
      "the Mac does not say whose window it is",
      (mac) => mac.app("Notes", "cannot say"),
      "could not tell whose window",
    ],
    ["the driver starts anew", hangsNext, "driver"],
    ["the bar closes", (mac) => mac.ends("bar"), "The "],
    [
      "the app is left out",
      (_, g) => g.choose("overlay.excluded", "Notes"),
      "changed which apps",
    ],
    [
      "the app is taken off the list",
      (_, g) => g.choose("overlay.allowed", []),
      "changed which apps",
    ],
    [
      "the list does not read",
      (_, g) => g.choose("overlay.allowed", [{ app: "Notes" }]),
      "The person",
    ],
  ];
  const typing = async (after: number, end: (mac: Mac, g: Garden) => void) => {
    let parts = 0;
    const all = await ready((asked) => {
      if (asked.tool === "get_window_state" && asked.input.query !== undefined)
        return { ...text("no"), isError: true };
      if (asked.tool === "type_text" && (parts += 1) === after)
        queueMicrotask(() => end(all.mac, all.g));
      return calmMac(asked);
    });
    if (after === 0) end(all.mac, all.g);
    const { answer } = await timed(
      all.g,
      all.tend.call("computer.type", { ...field, text: LONG }),
      20_000,
    );
    return wordsOf(answer)!;
  };

  test.each(ENDS)(
    "says only why and how far it came, when %s in the middle",
    async (_when, end, why) => {
      const said = await typing(4, end);
      expect(said).toContain(why);
      expect(said).toMatch(/ The first (?:49|65) of 1980 characters were sent/);
      expect(said).not.toMatch(
        /nothing (?:of it )?was|try again|try once more/i,
      );
    },
  );

  test("says that nothing was done, and no count, when it holds the first piece back", async () => {
    const said = await typing(0, (mac) => mac.now({ secure: "on" }));
    expect(said).toContain(
      "so nothing was done. Let the person finish typing,",
    );
    expect(said).not.toContain("The first");
  });
});

describe("a window that another Tendy's listing says is another program's", () => {
  /** A Tendy types into window 7, where no letter ever shows, so each waits for the one before it. */
  const passing = async () => {
    let pid = 70;
    let onLetter = () => {};
    const all = await ready((asked) => {
      if (asked.tool === "type_text") {
        onLetter();
        return text("Sent 1 char(s).", { route: "synthetic_events" });
      }
      return asked.tool === "list_windows"
        ? text("windows", {
            windows: [
              { window_id: 7, pid, app_name: "Notes", title: "Shopping" },
            ],
          })
        : calmMac(asked);
    });
    all.mac.fieldHolds(() => "");
    return {
      ...all,
      types: () => all.tend.call("computer.type", { ...field, text: "Lisbon" }),
      sent: () =>
        all.mac.asked.filter(({ tool }) =>
          ["type_text", "click"].includes(tool),
        ).length,
      passesOn: () => void (pid = 71),
      atLetter: (then: () => void) => void (onLetter = then),
    };
  };
  /** The other Tendy's listing began before the number passed on, and lands with the returned call, after a newer one and a look. */
  const late = async () => {
    const all = await passing();
    const { mac, tend, wear } = all;
    const lands = mac.holdsListing();
    const lists = wear().call("computer.windows", {});
    await turns();
    all.passesOn();
    await tend.call("computer.windows", {});
    await tend.call("computer.look", { window: 7 });
    return {
      ...all,
      lands: async () => {
        lands();
        expect((await lists).kind).toBe("done");
      },
    };
  };

  test("ends a text between two checks of its field, and says how far it came", async () => {
    const { g, lands, types, sent } = await late();
    const typing = types();
    await pass(g, 100);
    expect(sent()).toBe(1);
    await lands();
    expect(wordsOf((await timed(g, typing, 5_000)).answer)).toBe(
      "That window was listed as another program's after you looked at it. List the windows again with computer.windows. The first 1 of 6 characters were sent.",
    );
    expect(sent()).toBe(1);
  });

  test("ends a text when the number passes on after a letter, and says how far it came", async () => {
    const { g, wear, types, sent, passesOn, atLetter } = await passing();
    const other = wear();
    let lists: Promise<Answer> | null = null;
    atLetter(() => {
      passesOn();
      lists = other.call("computer.windows", {});
    });
    const { answer } = await timed(g, types(), 5_000);
    expect(wordsOf(answer)).toMatch(
      /^That window .* List the windows again with computer\.windows\. The first 1 of 6 characters were sent\.$/,
    );
    expect(sent()).toBe(1);
    expect((await lists!).kind).toBe("done");
  });

  test.each([
    ["a click", "click", {}],
    ["a text", "type", { text: "Lisbon" }],
  ])(
    "holds back %s that waited meanwhile, and says why",
    async (_what, name, more) => {
      const { g, mac, tend, wear, lands, sent } = await late();
      const other = wear();
      let goesOn = () => {};
      // The other's look is asked about once this one was judged, and has the driver's turn until that is answered.
      mac.atQuestion(2, () => (goesOn = mac.holdAnswers()));
      const acting = tend.call(`computer.${name}`, { ...field, ...more });
      const looking = other.call("computer.look", { window: 7 });
      await turns();
      await lands();
      goesOn();
      expect(wordsOf((await timed(g, acting, 5_000)).answer)).toBe(
        "That window was listed as another program's after you looked at it, so nothing was done. List the windows again with computer.windows.",
      );
      expect(sent()).toBe(0);
      await looking;
    },
  );
});

/** The calm Mac, whose one element is of that role. */
const roled =
  (kind: string): Answers =>
  (asked) => {
    const seen = calmMac(asked);
    if (
      asked.tool !== "get_window_state" ||
      asked.input.since !== undefined ||
      seen === "never"
    )
      return seen;
    const facts = seen.structuredContent as {
      readonly elements: readonly object[];
    };
    return {
      ...seen,
      structuredContent: {
        ...facts,
        elements: facts.elements.map((one) => ({ ...one, role: kind })),
      },
    } as typeof seen;
  };

describe("a key inside a text", () => {
  const typed = async (kind: string, words: string) => {
    const { mac, tend } = await ready(roled(kind));
    const answer = await tend.call("computer.type", { ...field, text: words });
    return {
      answer,
      sent: mac.asked.flatMap((one) =>
        one.tool === "type_text" ? [String(one.input.text)] : [],
      ),
    };
  };

  // Chrome calls a chat box a text area or a group, and Return sends there.
  test.each([
    "AXTextField",
    "AXSearchField",
    "AXCell",
    "AXTextArea",
    "AXGroup",
    "AXAnythingNew",
  ])(
    "a line end is typed into no field, whatever it is called, such as %s",
    async (kind) => {
      for (const words of [
        "Hello there Sam,\nplease do not send this yet.",
        "Hello there Sam,\r\nbye",
        "hello\n",
        "hello\u2028you",
        "\n",
        "\r",
      ]) {
        const { answer, sent } = await typed(kind, words);
        expect(answer.kind).toBe("refused");
        for (const way of [
          "so nothing was typed",
          '["shift", "return"]',
          '["return"]',
          "computer.set",
        ])
          expect(wordsOf(answer)).toContain(way);
        expect(sent).toEqual([]);
      }
      expect((await typed(kind, "hello")).sent).toEqual(["h", "ello"]);
    },
  );

  test("a Tab or another control character is typed into no field, since it is a key that can leave it", async () => {
    for (const kind of ["AXTextField", "AXTextArea"])
      for (const words of ["Ana\ttulip", "\t", "Ana\u0003", "Ana\u001b"]) {
        const { answer, sent } = await typed(kind, words);
        expect(wordsOf(answer)).toContain("one field at a time");
        expect(answer.kind).toBe("refused");
        expect(sent).toEqual([]);
      }
  });

  const sets = async (kind: string, value: string) => {
    const { mac, tend } = await ready(roled(kind));
    const answer = await tend.call("computer.set", { ...field, value });
    return {
      answer,
      sent: mac.asked.flatMap((one) =>
        one.tool === "set_value" ? [one.input.value] : [],
      ),
    };
  };

  test("nor is one put into a field or a menu as its value", async () => {
    for (const kind of ["AXPopUpButton", "AXTextArea"]) {
      const { answer, sent } = await sets(kind, "Lima\ttulip");
      expect(wordsOf(answer)).toContain("one field at a time");
      expect(sent).toEqual([]);
    }
  });

  test("a value of several lines goes into a text area alone, where the driver presses no Return after it", async () => {
    const lines = "Dear Sam,\n\nuntil soon\n";
    for (const kind of [
      "AXTextField",
      "AXSearchField",
      "AXComboBox",
      "AXPopUpButton",
      "AXGroup",
      "AXAnythingNew",
    ]) {
      const { answer, sent } = await sets(kind, lines);
      expect(answer.kind).toBe("refused");
      expect(wordsOf(answer)).toContain("so nothing was set");
      expect(sent).toEqual([]);
      expect((await sets(kind, "Lima")).sent).toEqual(["Lima"]);
    }
    expect((await sets("AXTextArea", lines)).sent).toEqual([lines]);
  });
});

describe("a call that the driver does not end", () => {
  const hanging = (tool: string, session = "") => {
    let isHung = false;
    return (asked: Parameters<Answers>[0]) =>
      asked.tool === tool &&
      !isHung &&
      String(asked.input.session).endsWith(session) &&
      asked.input.window_id === 9
        ? ((isHung = true), "never" as const)
        : calmMac(asked);
  };

  test("holds up nobody for longer than twenty seconds, or three once it is stopped", async () => {
    for (const [isStopped, atMost] of [
      [false, 21_000],
      [true, 4_000],
    ] as const) {
      const { g, mac, tend, wear } = await ready(hanging("get_window_state"));
      const stuck = tend.call("computer.look", { window: 9 });
      await turns();
      if (isStopped) await mac.press(String(idOf(tend)));
      const other = wear();
      const { took } = await timed(
        g,
        other.call("computer.look", { window: 7 }),
        60_000,
      );
      expect(took).toBeLessThan(atMost);
      expect((await stuck).kind).toBe("refused");
      expect((await other.call("computer.look", { window: 7 })).kind).toBe(
        "done",
      );
    }
  });

  test("an action that waits behind another call is never sent once it is stopped, or its app is closed", async () => {
    for (const how of ["Stop", "closed"]) {
      const { g, mac, tend, wear } = await ready(hanging("get_window_state"));
      const other = wear();
      void other.call("computer.look", { window: 9 });
      await turns();
      const clicking = tend.call("computer.click", field);
      await turns();
      if (how === "Stop") await mac.press(String(idOf(tend)));
      else g.choose("overlay.allowed", []);
      const { id } = mac.asked.at(-1)!;
      await mac.driverSays(
        `${JSON.stringify({ id, result: text("read at last") })}\n`,
      );
      await turns();
      expect((await clicking).kind).toBe("refused");
      expect(mac.asked.map((one) => one.tool)).not.toContain("click");
      expect(getTendy(g.roster.roster(), idOf(tend))).not.toBeNull();
    }
  });
});

describe("a reading after an action that nobody waits for any more", () => {
  /** Reads window 7 after an action only when told to. */
  const heavy = async () => {
    const all = await ready((asked) =>
      asked.input.since !== undefined && asked.input.window_id === 7
        ? "never"
        : calmMac(asked),
    );
    const other = all.wear();
    await other.call("computer.look", { window: 9 });
    const clicked = await timed(
      all.g,
      all.tend.call("computer.click", field),
      5_000,
    );
    expect(clicked.answer?.kind).toBe("done");
    expect(clicked.took).toBeLessThan(2_100);
    const answers = () =>
      all.mac.driverSays(
        `${JSON.stringify({
          id: all.mac.after.find((one) => one.input.since !== undefined)!.id,
          result: text("read", {
            snapshot_id: "s00000009",
            since_status: "diff",
          }),
        })}\n`,
      );
    const next = other.call("computer.click", { ...field, window: 9 });
    return { ...all, other, next, answers };
  };

  test("costs nobody their looks when it ends within its own twenty seconds", async () => {
    const { g, mac, next, answers } = await heavy();
    await pass(g, 16_000);
    expect(mac.running()).toContain("driver");
    await answers();
    await turns();
    // The other one's click goes by the look it had before.
    expect((await timed(g, next, 3_000)).answer?.kind).toBe("done");
  });

  test("ends with the driver twenty seconds after it began, or three after Stop, and never later", async () => {
    for (const [stopAfter, endsAt] of [
      [null, 18_100],
      [1_000, 4_100],
      [17_500, 18_100],
    ] as const) {
      const { g, mac, tend, next } = await heavy();
      let told: Answer | null = null;
      void next.then((one) => (told = one));
      await pass(g, stopAfter ?? 0);
      if (stopAfter !== null) await mac.press(String(idOf(tend)));
      await pass(g, endsAt - (stopAfter ?? 0) - 400);
      expect(told).toBeNull();
      await pass(g, 400);
      // It was to go by a look at the driver that has ended.
      expect((told as Answer | null)?.kind).toBe("refused");
    }
  });

  test("is not begun again in a window that slow, which the answer says, until a look was quick", async () => {
    const { g, mac, tend, next, answers } = await heavy();
    await answers();
    await timed(g, next, 3_000);
    const readings = () =>
      mac.after.filter(
        (one) => one.input.since !== undefined && one.input.window_id === 7,
      ).length;
    expect(readings()).toBe(1);
    const again = await timed(g, tend.call("computer.click", field), 5_000);
    expect(again.took).toBeLessThan(100);
    expect(wordsOf(again.answer)).toContain("takes long to read");
    expect(readings()).toBe(1);
    await tend.call("computer.look", { window: 7 });
    void tend.call("computer.click", field);
    await turns();
    expect(readings()).toBe(2);
  });

  const READ = text("read", {
    snapshot_id: "s00000009",
    since_status: "diff",
    tree_diff: '+ [2] AXButton "Undo"',
  });
  const SLOW = "what changed in it was not read";

  test("is made after a first look that was slow, as the first one by a new driver is", async () => {
    let looks = 0;
    const { g, mac, tend } = await ready((asked) => {
      if (asked.tool !== "get_window_state") return calmMac(asked);
      if (asked.input.since !== undefined) return READ;
      return (looks += 1) === 2 ? "never" : calmMac(asked);
    });
    const looking = tend.call("computer.look", { window: 7 });
    await pass(g, 2_300);
    const { id } = mac.asked.at(-1)!;
    const seen = calmMac({ id, tool: "get_window_state", input: {} });
    await mac.driverSays(`${JSON.stringify({ id, result: seen })}\n`);
    expect((await looking).kind).toBe("done");
    const said = wordsOf(await tend.call("computer.click", field));
    expect(said).toContain('+ AXButton "Undo"');
    expect(said).not.toContain(SLOW);
  });

  test("says that nothing was read already the first time", async () => {
    const { g, tend } = await ready((asked) =>
      asked.input.since === undefined ? calmMac(asked) : "never",
    );
    const clicked = await timed(g, tend.call("computer.click", field), 5_000);
    expect(wordsOf(clicked.answer)).toStartWith("Click sent.");
    expect(wordsOf(clicked.answer)).toContain(SLOW);
  });

  test("that only waited behind another is not said to be slow, and marks nothing", async () => {
    let held: string | null = null;
    const { g, mac, tend, wear } = await ready((asked) => {
      if (asked.input.since !== undefined) return READ;
      return held !== null &&
        (asked.tool === "click" || asked.input.session === held)
        ? "never"
        : calmMac(asked);
    });
    const other = wear();
    held = String(idOf(other));
    const last = () => mac.asked.at(-1)!;
    const says = (words: string) =>
      mac.driverSays(
        `${JSON.stringify({ id: last().id, result: text(words) })}\n`,
      );
    const clicking = tend.call("computer.click", field);
    await pass(g, 100);
    expect(last().tool).toBe("click");
    // It stands behind the click before the reading of what that did.
    void other.call("computer.windows", {});
    await pass(g, 100);
    await says("Sent.");
    const clicked = await timed(g, clicking, 5_000);
    expect(last().tool).toBe("list_windows");
    expect(clicked.took).toBeGreaterThan(1_900);
    expect(wordsOf(clicked.answer)).toContain(
      "What changed in this window was not read",
    );
    expect(wordsOf(clicked.answer)).not.toContain("takes long");
    expect(mac.after).toEqual([]);
    held = null;
    await says("read");
    const again = await timed(g, tend.call("computer.click", field), 5_000);
    expect(wordsOf(again.answer)).toContain('+ AXButton "Undo"');
  });

  test("marks the window when the question about a panel before it took that long", async () => {
    let clicks = 0;
    let isHung = false;
    const isAboutPanel = (asked: Parameters<Answers>[0]) =>
      asked.tool === "get_window_state" &&
      String(asked.input.session).endsWith("-panel");
    const { g, mac, tend } = await ready((asked) => {
      if (asked.input.since !== undefined) return READ;
      if (asked.tool === "click") clicks += 1;
      if (!isAboutPanel(asked) || clicks === 0 || isHung) return calmMac(asked);
      isHung = true;
      return "never";
    });
    mac.now({ panel: "unsure" });
    const first = await timed(g, tend.call("computer.click", field), 5_000);
    expect(wordsOf(first.answer)).toContain(SLOW);
    expect(first.took).toBeLessThan(2_100);
    const { id } = mac.asked.filter(isAboutPanel).at(-1)!;
    const seen = calmMac({ id, tool: "get_window_state", input: {} });
    await mac.driverSays(`${JSON.stringify({ id, result: seen })}\n`);
    const again = await timed(g, tend.call("computer.click", field), 5_000);
    expect(wordsOf(again.answer)).toContain("takes long to read");
    expect(mac.after).toEqual([]);
  });

  test("marks the window when it began late and was given up, or when it failed, until one is answered quickly", async () => {
    for (const how of ["given up", "failed"] as const) {
      let isHeavy = true;
      const { g, mac, tend, wear } = await ready((asked) => {
        if (asked.tool !== "get_window_state") return calmMac(asked);
        if (asked.input.window_id === 9 && isHeavy) return "never";
        if (asked.input.since === undefined) return calmMac(asked);
        if (!isHeavy) return READ;
        return how === "given up"
          ? "never"
          : { ...text("could not read it"), isError: true };
      });
      const answers = (asked: { readonly id: number }) =>
        mac.driverSays(
          `${JSON.stringify({ id: asked.id, result: text("read") })}\n`,
        );
      mac.actsSlowly(g.clock, LETTER_MS, 5);
      let told: Answer | null = null;
      void tend.call("computer.click", field).then((one) => (told = one));
      await turns();
      if (how === "given up") {
        // Another one's look comes first and takes 0.8 s, so this reading is given up after 1.2.
        void wear().call("computer.look", { window: 9 });
        await pass(g, 900);
        await answers(mac.asked.at(-1)!);
        await pass(g, 1_400);
        expect(told).not.toBeNull();
        await answers(mac.after.at(-1)!);
      } else await pass(g, 400);
      isHeavy = false;
      const act = async () =>
        wordsOf(
          (await timed(g, tend.call("computer.click", field), 5_000)).answer,
        );
      expect(await act()).toContain(SLOW);
      await tend.call("computer.look", { window: 7 });
      expect(await act()).toContain('+ AXButton "Undo"');
    }
  });
});
