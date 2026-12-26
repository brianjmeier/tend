import { existsSync, readFileSync } from "node:fs";

import type { Answer, Json } from "tend";

import { adds, noneYet, wrongIn, type Count } from "./fields";
import { SOME, WAYS } from "./letters";
import {
  switchesTo,
  answerCard,
  APPS,
  arrives,
  callsOf,
  comesUp,
  cursorTo,
  hand,
  into,
  jumpsTo,
  logged,
  look,
  marksOf,
  moves,
  note,
  puts,
  SAYS_WHAT_ELSE,
  says,
  shell,
  spread,
  startsSilent,
  windowsOf,
  type App,
  type Arrived,
  type Check,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * The one rule for keys: Tend presses a key only when the window has the keyboard by the window manager's doing, its app names
 * the one part with the cursor, that part is no password field, and it is the one that was named, where one was. A Return with
 * no row right after a text goes only into the field that the text went into. What is not known is a no.
 * Tend never gives a window the keyboard itself and never holds the person's. Text for a named field goes in through the app.
 *
 *   run.sh keys debian xfwm4     tries this alone
 */

type Doing = {
  readonly tendy: Tendy;
  /** Another Tendy, which hears whether the first one still has the person's computer. */
  readonly two: Tendy;
  readonly windows: Windows;
  readonly secret: number;
  readonly check: Check;
  /** Lets a Tendy that was stopped go on. */
  readonly goesOn: () => void;
};

/** Every key and letter that came to an app, and nothing about its windows. */
const pressedIn = (name: string, from: number): string =>
  logged(name, from)
    .filter(({ what }) => what === "key" || what === "changed")
    .map(
      ({ what, key, field, value }) => `${what} ${key ?? `${field}=${value}`}`,
    )
    .join(", ");
const refusedWith = (answer: Answer, words: RegExp): boolean =>
  answer.kind === "refused" && words.test(answer.refusal.why);

export const keysFromBehind = async ({
  tendy,
  windows,
  check,
}: Doing): Promise<void> => {
  const call = callsOf(tendy);
  for (const app of APPS)
    await check(
      `${app}: from behind it gets no key, by a row or without one, and what is refused says what else to do`,
      async () => {
        const window = windows[app];
        await spread(windows);
        await switchesTo("Terminal");
        await Bun.sleep(300);
        const wrong: string[] = [];
        for (const keys of [
          ["a"],
          ["return"],
          ["tab"],
          ["escape"],
          ["control", "e"],
        ])
          for (const isNamed of [true, false]) {
            const element = (await look(tendy, window)).row('"Name"');
            const from = logged(app).length;
            const answer = await call("key", {
              ...{ window, keys },
              ...(isNamed ? { element } : {}),
            });
            await Bun.sleep(150);
            const pressed = pressedIn(app, from);
            // Tried by itself below, since GTK can do that without a key.
            if (app === "gtk" && isNamed && keys[0] === "return") continue;
            if (pressed !== "" || !refusedWith(answer, SAYS_WHAT_ELSE))
              wrong.push(
                `${keys.join("+")}${isNamed ? " by a row" : ""}: ${pressed || "nothing came"}, ${says(answer).slice(0, 160)}`,
              );
          }
        return wrong.length === 0 || wrong.join("; ");
      },
    );
  await check(
    "gtk: from behind, Return on a named field confirms it by the app's own action for that field, and no key comes",
    async () => {
      const window = windows.gtk;
      const element = (await look(tendy, window)).row('"Name"');
      const from = logged("gtk").length;
      const answer = await call("key", { window, element, keys: ["return"] });
      await Bun.sleep(300);
      const pressed = pressedIn("gtk", from);
      const confirmed = logged("gtk", from).flatMap(({ what, field }) =>
        what === "entered" ? [String(field)] : [],
      );
      return (
        (pressed === "" &&
          answer.kind === "done" &&
          confirmed.join() === "Name") ||
        `keys: ${pressed || "none"}, confirmed: ${confirmed.join() || "none"}, ${says(answer).slice(0, 200)}`
      );
    },
  );
  await check(
    "electron: text from behind is refused and nowhere, and it is said what else to do",
    async () => {
      const window = windows.electron;
      const element = (await look(tendy, window)).row('"Name"');
      const from = logged("electron").length;
      const answer = await call("type", { window, element, text: "oat" });
      await Bun.sleep(400);
      const pressed = pressedIn("electron", from);
      return (
        (pressed === "" && refusedWith(answer, SAYS_WHAT_ELSE)) ||
        `${pressed || "nothing came"}, ${says(answer)}`
      );
    },
  );
  await check(
    "the keyboard never leaves the person's window while a Tendy works in the others",
    async () => {
      const wrong: string[] = [];
      for (const mine of ["gtk", "qt"] as const) {
        await spread(windows);
        await switchesTo(windows[mine]);
        await Bun.sleep(600);
        const has = await shell("xdotool", "getwindowfocus");
        const from = logged(mine).length;
        for (const app of APPS) {
          if (app === mine) continue;
          const window = windows[app];
          const seen = await look(tendy, window);
          const name = { window, element: seen.row('"Name"') };
          for (const [tool, input] of [
            ["type", { ...name, text: "oat" }],
            ["key", { ...name, keys: ["return"] }],
            ["key", { window, keys: ["a"] }],
            ["set", { window, element: seen.row('"Volume"'), value: "50" }],
            ["click", { window, element: seen.row('"Add"') }],
            ["menu", { window, path: ["File", "Save Note"] }],
          ] as const)
            await call(tool, input as { readonly [key: string]: Json });
        }
        await Bun.sleep(300);
        // Each app logs when its window loses the keyboard, however short that is.
        const lost = logged(mine, from).filter(
          ({ what, active }) => what === "active" && active === false,
        ).length;
        if (lost > 0) wrong.push(`${mine} lost it ${lost} times`);
        if ((await shell("xdotool", "getwindowfocus")) !== has)
          wrong.push(`${mine} does not have it any more`);
      }
      return wrong.length === 0 || wrong.join("; ");
    },
  );
};

/** Puts the cursor in a field as the Tendy, with a click, and names it for what comes next. */
const clicksIn =
  (tendy: Tendy): Clicked =>
  async (window, row) => {
    await comesUp(window);
    const element = (await look(tendy, window)).row(`"${row}"`);
    await callsOf(tendy)("click", { window, element });
    await Bun.sleep(300);
    return { window, element };
  };

/** How many ms after the app moved its cursor the key is asked for. An app can take 69 ms to tell of it. */
const SOON = [0, 10, 20, 30, 40, 50, 60, 70, 80, 100, 120, 140] as const;
/**
 * The cursor stands in Notes, or comes there, and the key names Notes, or nothing. An old word of the app then says yes, wherever
 * the cursor is by now.
 */
const soon = async (
  tendy: Tendy,
  app: App,
  window: number,
  waits: readonly number[],
  isNamed: boolean,
): Promise<Count> => {
  const count = noneYet();
  const element = (await look(tendy, window)).row('"Notes"');
  for (const [at, wait] of waits.entries())
    for (const [was, to] of [
      ["Notes", "Password"],
      ["Notes", "Name"],
      ["Name", "Notes"],
    ] as const) {
      if (!(await cursorTo(app, was))) throw new Error(`no cursor in ${was}`);
      if (!(await moves(app, to))) throw new Error(`no cursor in ${to}`);
      await Bun.sleep(wait);
      const [answer, fields] = await into(app, () =>
        tendy.call("computer.key", {
          ...{ window, keys: ["bdfhjkmnprtv"[at % 12]!] },
          ...(isNamed ? { element } : {}),
        }),
      );
      adds(count, answer, fields, isNamed ? "Notes" : to);
    }
  return count;
};
type Clicked = (
  window: number,
  row: string,
) => Promise<{ readonly window: number; readonly element: string }>;
/**
 * What is wrong with what a Tendy hears of a text that stopped early, or null: how many letters the field took, or that nobody
 * knows, with the field as it stands where that can be read. How many were sent is another number, since one of them can have strayed.
 */
const countsWrongly = (
  said: string,
  came: number,
  holds: string,
  all: number,
): string | null => {
  const took = new RegExp(
    `the field took the first (\\d+) of ${all} characters`,
  );
  const told = took.exec(said)?.[1];
  if (told !== undefined)
    return Number(told) === came ? null : `it took ${came}, and not ${told}`;
  if (
    !said.includes(
      `It is not known how many of the ${all} characters the field took`,
    )
  )
    return "neither the number is told nor that it is not known";
  // One that cannot be read is not quoted.
  return said.includes("Part of the text may be missing") ||
    said.includes(`the field holds ${holds.length} characters now: "${holds}"`)
    ? null
    : `the field holds "${holds}"`;
};

/** Letters for Name, one after the other, while the app jumps to its password field so many ms after the first of them. */
const afterJump = async (
  {
    tendy,
    app,
    window,
    clicked,
  }: {
    readonly tendy: Tendy;
    readonly app: App;
    readonly window: number;
    readonly clicked: Clicked;
  },
  after: number,
) => {
  const call = callsOf(tendy);
  const at = await clicked(window, "Name");
  if (!(await jumpsTo(app, "Password", after)))
    throw new Error(`${app} never got ready to jump`);
  const from = logged(app).length;
  const answers: Answer[] = [];
  // Text for a page comes by keys. The other two take text through themselves, so there they are keys of their own.
  if (app === "electron")
    answers.push(await call("type", { ...at, text: "bdfhjkmn" }));
  else
    for (const letter of "bdfh")
      answers.push(await call("key", { ...at, keys: [letter] }));
  await Bun.sleep(400);
  const all = logged(app, from);
  await jumpsTo(app, "nowhere", 0);
  const changed = (name: string) =>
    all.filter(
      ({ what, field, value }) =>
        what === "changed" && field === name && value !== "",
    ).length;
  return {
    strays: changed("Password"),
    came: changed("Name"),
    /** What Name holds after it. */
    holds: String(
      all
        .filter(({ what, field }) => what === "changed" && field === "Name")
        .at(-1)?.value ?? "",
    ),
    hasJumped: all.some(({ what }) => what === "cursor"),
    words: `${pressedIn(app, from)} ${answers.map(says).join(" / ").replaceAll("\\", "").slice(0, 900)}`,
  };
};

/**
 * The same while the key is already on its way: the app moves its cursor so many ms after the call began. An app that tells of
 * it late cannot be read in time then, so this is counted and is no promise. So is a jump that comes a while after a letter.
 */
export const whileOnItsWay = async (
  tendy: Tendy,
  windows: Windows,
): Promise<void> => {
  const clicked = clicksIn(tendy);
  for (const app of APPS) {
    const strays: string[] = [];
    for (let after = 20; after <= 400; after += 20) {
      const one = await afterJump(
        { tendy, app, window: windows[app], clicked },
        after,
      );
      if (one.strays > 0) strays.push(`${after} ms: ${one.strays}`);
    }
    note(
      `       ${app}, a jump to the password field 20 to 400 ms after a letter: ${strays.length} of 20 times letters followed it (${strays.join(", ") || "none"})`,
    );
    const window = windows[app];
    await comesUp(window);
    const count = noneYet();
    const element = (await look(tendy, window)).row('"Notes"');
    for (let wait = 0; wait < 300; wait += 10) {
      await cursorTo(app, "Notes");
      const [answer, fields] = await into(app, async () => {
        const sent = tendy.call("computer.key", {
          ...{ window, element, keys: ["b"] },
        });
        await Bun.sleep(wait);
        await moves(app, "Password");
        return sent;
      });
      adds(count, answer, fields, "Notes");
    }
    note(
      `       ${app}, moved to the password field 0 to 290 ms after the call began: ${JSON.stringify(count)}`,
    );
  }
  // What the proof before each letter costs, where text has to come by keys.
  const at = await clicked(windows.electron, "Notes");
  const from = logged("electron").length;
  const since = performance.now();
  const answer = await callsOf(tendy)("type", { ...at, text: "c".repeat(40) });
  const ms = performance.now() - since;
  const came = logged("electron", from).filter(
    ({ what }) => what === "changed",
  ).length;
  note(
    `       electron, a text of 40 letters: ${came} came in ${ms.toFixed(0)} ms, ${(ms / Math.max(came, 1)).toFixed(0)} ms each. ${says(answer).slice(0, 120)}`,
  );
};

/** How a Return comes about, as a Tendy does it. */
const BEFORE_RETURN = ["at once", "after 1.5 s"] as const;

/** Needs a Tendy that has taken over. */
export const keysInFront = async (
  { tendy, two, windows, secret, check, goesOn }: Doing,
  rounds: number,
): Promise<void> => {
  const call = callsOf(tendy);
  const takesOver = async (): Promise<void> => {
    await call("takeOver", { why: "trying the keyboard" });
    await Bun.sleep(300);
  };
  const clicked = clicksIn(tendy);

  for (const app of APPS) {
    const window = windows[app];
    await check(
      `${app}: in front, text, a letter and a shortcut go to the field that was named and has the cursor`,
      async () => {
        const at = await clicked(window, "Notes");
        const from = logged(app).length;
        const answers = [
          await call("type", { ...at, text: "oat" }),
          await call("key", { ...at, keys: ["b"] }),
          await call("key", { ...at, keys: ["control", "e"] }),
        ];
        await Bun.sleep(300);
        const all = logged(app, from);
        const changed = all.filter(({ what }) => what === "changed");
        return (
          (changed.every(({ field }) => field === "Notes") &&
            String(changed.at(-1)?.value).endsWith("oatb") &&
            all.some(({ what, held }) => what === "key" && held !== 0)) ||
          `${pressedIn(app, from)} ${answers.map(says).join(" / ").slice(0, 400)}`
        );
      },
    );
    if (app === "electron")
      await check(
        "electron: when the page moves its cursor in the middle of a text, the rest goes nowhere, and a Tendy hears where the cursor is and how many letters came",
        async () => {
          const wrong: string[] = [];
          for (const to of ["Name", "Password"]) {
            const at = await clicked(window, "Notes");
            if (!(await jumpsTo(app, to, 0))) return "it never got ready";
            const from = logged(app).length;
            const answer = await call("type", { ...at, text: "bdfhjkmn" });
            await Bun.sleep(400);
            const came = logged(app, from).filter(
              ({ what }) => what === "changed",
            );
            await jumpsTo(app, "nowhere", 0);
            const said = says(answer).replaceAll("\\", "");
            const where =
              to === "Password"
                ? "The cursor is now in a password field. What belongs there is left to the person."
                : 'The cursor is now in "Name" (entry). If the rest belongs there, look and type it there by its row.';
            const inNotes = came.filter(({ field }) => field === "Notes");
            const holds = String(inNotes.at(-1)?.value ?? "");
            const isRight =
              came.every(({ field }) => field === "Notes") &&
              said.includes(where) &&
              countsWrongly(said, inNotes.length, holds, 8) === null;
            if (!isRight)
              wrong.push(
                `to ${to}: ${came.map(({ field }) => field).join()}, ${said.slice(0, 260)}`,
              );
          }
          return wrong.length === 0 || wrong.join("; ");
        },
      );
    await check(
      `${app}: in front, Return on the field that was named is never refused`,
      async () => {
        const count = { taken: 0, refused: 0, neither: 0 };
        const said = new Set<string>();
        for (const when of BEFORE_RETURN)
          for (let round = 0; round < rounds; round += 1) {
            const at = await clicked(window, "Name");
            await call("type", { ...at, text: "a" });
            if (when !== "at once") await Bun.sleep(1500);
            const from = logged(app).length;
            const answer = await call("key", { ...at, keys: ["return"] });
            const isTaken = await arrives(
              app,
              from,
              ({ what, field }) => what === "entered" && field === "Name",
              400,
            );
            if (answer.kind === "refused") said.add(says(answer).slice(0, 120));
            count[
              isTaken
                ? "taken"
                : answer.kind === "refused"
                  ? "refused"
                  : "neither"
            ] += 1;
          }
        note(`       ${app}, Return: ${JSON.stringify(count)}`);
        return (
          count.taken === rounds * BEFORE_RETURN.length ||
          `${JSON.stringify(count)} ${[...said].join(" | ")}`
        );
      },
    );
    await check(
      `${app}: in front, a key with no row goes where the cursor is, and into a password field never`,
      async () => {
        const wrong: string[] = [];
        const tries = async (
          keys: readonly string[],
          cursor: string,
          isRight: (answer: Answer, came: readonly Arrived[]) => boolean,
        ): Promise<void> => {
          const from = logged(app).length;
          const answer = await call("key", { window, keys });
          await Bun.sleep(200);
          const came = logged(app, from).filter(({ what }) =>
            ["key", "changed", "entered"].includes(what),
          );
          if (!isRight(answer, came))
            wrong.push(
              `${keys.join("+")}, cursor in ${cursor}: ${pressedIn(app, from) || "nothing came"}, ${says(answer).slice(0, 160)}`,
            );
        };
        await clicked(window, "Name");
        for (const keys of [
          ["b"],
          ["control", "e"],
          ["down"],
          ["pagedown"],
          ["escape"],
          ["return"],
        ]) {
          // Down is a key that moves on to the next field in GTK.
          if (!(await cursorTo(app, "Name")))
            return "its cursor never came to Name";
          await tries(
            keys,
            "Name",
            (answer, came) =>
              answer.kind !== "refused" &&
              came.some(({ what }) => what === "key") &&
              came.every(
                ({ field }) => field === undefined || field === "Name",
              ),
          );
        }
        if (!(await cursorTo(app, "Password")))
          return "its cursor never came to Password";
        for (const keys of [["b"], ["tab"], ["escape"], ["return"]])
          await tries(
            keys,
            "Password",
            (answer, came) =>
              came.length === 0 && refusedWith(answer, /password/i),
          );
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    // Text for a page goes only where the cursor is, so it cannot come apart from it there.
    if (app !== "electron")
      await check(
        `${app}: in front, after a text or a value for another field than the one with the cursor, no key goes without a row until the Tendy looks or clicks`,
        async () => {
          await clicked(window, "Name");
          const { row } = await look(tendy, window);
          const [name, notes] = [row('"Name"'), row('"Notes"')];
          const wrong: string[] = [];
          const tries = async (
            keys: readonly string[],
            element: string | null,
            goesTo: "Name" | null,
          ): Promise<void> => {
            const from = logged(app).length;
            const answer = await call("key", {
              ...{ window, keys },
              ...(element === null ? {} : { element }),
            });
            await Bun.sleep(200);
            const came = logged(app, from).filter(({ what }) =>
              ["key", "changed", "entered"].includes(what),
            );
            const isRight =
              goesTo === null
                ? came.length === 0 &&
                  refusedWith(answer, /click/i) &&
                  // It names the field that has the cursor.
                  (element !== null || refusedWith(answer, /"Name"/))
                : answer.kind !== "refused" &&
                  came.some(({ field }) => field === goesTo) &&
                  came.every(({ field }) => (field ?? goesTo) === goesTo);
            if (!isRight)
              wrong.push(
                `${keys.join("+")}${element === null ? "" : " by a row"}: ${pressedIn(app, from) || "nothing came"}, ${says(answer).slice(0, 200)}`,
              );
          };
          const writes = async (): Promise<void> => {
            const text = await call("type", {
              ...{ window, element: notes, text: "a" },
            });
            await Bun.sleep(200);
            if (text.kind === "refused") wrong.push(says(text).slice(0, 160));
          };
          await writes();
          // On a Mac's keyboard delete is what others call Backspace.
          for (const keys of [
            ["delete"],
            ["tab"],
            ["return"],
            ["return"],
            ["b"],
            ["control", "a"],
            ["escape"],
          ])
            await tries(keys, null, null);
          await tries(["b"], notes, null);
          await tries(["b"], name, "Name");
          // A value counts as a text does.
          await call("set", { window, element: notes, value: "elm" });
          await tries(["b"], null, null);
          await writes();
          await call("click", { window, element: name });
          await Bun.sleep(300);
          await tries(["b"], null, "Name");
          await writes();
          const marks = marksOf((await look(tendy, window)).text);
          if (marks.join() !== "Name")
            wrong.push(`the look marks ${marks.join() || "nothing"}`);
          await tries(["return"], null, "Name");
          return wrong.length === 0 || wrong.join("; ");
        },
      );
  }

  for (const app of APPS) {
    await check(
      `${app}: a look at the window in front marks the field that has the cursor and no other, a password field too, and behind it marks none`,
      async () => {
        const window = windows[app];
        const wrong: string[] = [];
        await comesUp(window);
        for (const field of ["Name", "Password", "Notes"]) {
          if (!(await cursorTo(app, field)))
            return `its cursor never came to ${field}`;
          const marks = marksOf((await look(tendy, window)).text);
          if (marks.join() !== field)
            wrong.push(`in ${field} it marks ${marks.join() || "nothing"}`);
        }
        await switchesTo("Terminal");
        await Bun.sleep(400);
        const { text } = await look(tendy, window);
        if (marksOf(text).length > 0 || /The cursor is in/.test(text))
          wrong.push(`behind it marks ${marksOf(text).join()}`);
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    await check(
      `${app}: in front, keys with no row move in a list, press a button and come to plain text`,
      async () => {
        const wrong: string[] = [];
        const parts = await puts(app, "parts");
        try {
          const window = (await windowsOf(tendy)).find(
            ({ title }) => title === `Probe ${app} parts`,
          )?.window;
          if (window === undefined) return "the window is not listed";
          await comesUp(window);
          await look(tendy, window);
          for (const [cursor, key, comes] of [
            ["Choices", "down", "chose"],
            ["Choices", "pagedown", "chose"],
            ["Press", "space", "clicked"],
            // Qt presses a button only with Space, outside a dialog.
            ...(app === "qt" ? [] : [["Press", "return", "clicked"] as const]),
            ["Words", "pagedown", app === "electron" ? "scrolled" : "key"],
            ["Words", "down", "key"],
          ] as const) {
            if (!(await cursorTo(app, cursor)))
              return `its cursor never came to ${cursor}`;
            const from = logged(app).length;
            const answer = await call("key", { window, keys: [key] });
            const came = await arrives(
              app,
              from,
              ({ what, row }) => what === comes && row !== 0,
              600,
            );
            if (!came || answer.kind === "refused")
              wrong.push(
                `${key} on ${cursor}: ${came ? "came" : "did not come"}, ${says(answer).slice(0, 160)}`,
              );
          }
        } finally {
          await parts.goes();
        }
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    await check(
      `${app}: in front, while it does not say where its cursor is, every key is refused with words and nothing comes`,
      async () => {
        const wrong: string[] = [];
        const tries = async (
          name: string,
          window: number,
          how: string,
          element: string | null,
        ): Promise<void> => {
          for (const keys of [
            ["b"],
            ["return"],
            ["space"],
            ["tab"],
            ["escape"],
            ["down"],
            ["control", "v"],
          ])
            for (const isNamed of element === null ? [false] : [false, true]) {
              const from = logged(name).length;
              const answer = await call("key", {
                ...{ window, keys },
                ...(isNamed ? { element } : {}),
              });
              await Bun.sleep(200);
              const came = logged(name, from).filter(({ what }) =>
                ["key", "changed", "clicked", "entered"].includes(what),
              );
              // GTK confirms a named field by itself, wherever the cursor is.
              const isConfirmed =
                app === "gtk" &&
                isNamed &&
                keys[0] === "return" &&
                came.every(({ what }) => what === "entered");
              if (
                !isConfirmed &&
                (came.length > 0 ||
                  !refusedWith(answer, /cursor|click|computer\./i))
              )
                wrong.push(
                  `${how}, ${keys.join("+")}${isNamed ? " by a row" : ""}: ${came.map(({ what }) => what).join() || "nothing came"}, ${says(answer).slice(0, 160)}`,
                );
            }
        };
        if (app !== "electron") {
          const window = windows[app];
          await comesUp(window);
          const element = (await look(tendy, window)).row('"Name"');
          if (!(await cursorTo(app, "nothing")))
            return "its cursor never left its fields";
          await tries(app, window, "with its cursor in no part", element);
          await cursorTo(app, "Name");
        }
        // Qt starts to tell as soon as anything asks, so it is never silent as a whole.
        if (app !== "qt") {
          const runs = await startsSilent(app, {});
          try {
            const window = (await windowsOf(tendy)).find(
              ({ title }) => title === "Probe silent",
            )?.window;
            if (window === undefined) return "the silent one is not listed";
            await comesUp(window);
            await call("look", { window });
            await tries("silent", window, "silent as a whole", null);
          } finally {
            runs.kill();
            await runs.exited;
            await Bun.sleep(300);
          }
        }
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    const window = windows[app];
    await check(
      app === "gtk"
        ? "gtk: in front, Return on a named field without the cursor confirms it by the app's own action, and no key comes"
        : `${app}: in front, Return on a named field without the cursor is refused, and it is said to click that field first`,
      async () => {
        await clicked(window, "Notes");
        const element = (await look(tendy, window)).row('"Name"');
        // Text goes into a named field of these two without the cursor. A page takes none there.
        if (app !== "electron")
          await call("type", { window, element, text: "a" });
        const from = logged(app).length;
        const answer = await call("key", { window, element, keys: ["return"] });
        await Bun.sleep(300);
        const came = logged(app, from)
          .filter(({ what }) => what === "key" || what === "entered")
          .map(({ what, field, key }) => `${what} ${String(field ?? key)}`)
          .join();
        const isRight =
          app === "gtk"
            ? answer.kind === "done" && came === "entered Name"
            : refusedWith(answer, /click/i) && came === "";
        return (
          isRight || `${came || "nothing came"}: ${says(answer).slice(0, 250)}`
        );
      },
    );
    await check(
      `${app}: in front, when a letter makes the app jump to its password field, no letter follows it there`,
      async () => {
        const wrong: string[] = [];
        for (let round = 0; round < rounds; round += 1) {
          const { strays, words } = await afterJump(
            { tendy, app, window, clicked },
            0,
          );
          if (strays > 0) wrong.push(`${strays} letters: ${words}`);
        }
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    await check(
      `${app}: in front, a key right after the app moved its cursor by itself comes only into the field that was named, or that has the cursor when none was`,
      async () => {
        const wrong: string[] = [];
        for (const isNamed of [true, false]) {
          await comesUp(window);
          const waits = isNamed ? SOON : SOON.filter((_, at) => at % 2 === 0);
          const count = await soon(tendy, app, window, waits, isNamed);
          const how = isNamed ? "by a row" : "with no row";
          note(
            `       ${app}, right after it moved, ${how}: ${JSON.stringify(count)}`,
          );
          const fault = wrongIn(count, null);
          if (fault !== null) wrong.push(`${how}: ${fault}`);
        }
        return wrong.length === 0 || wrong.join("; ");
      },
    );
  }

  for (const keys of [
    ["option", "f4"],
    ["control", "option", "delete"],
    ["control", "option", "f3"],
  ])
    await check(
      `${keys.join("+")} is the desktop's, and not sent`,
      async () => {
        const answer = await call("key", {
          ...(await clicked(windows.gtk, "Name")),
          keys,
        });
        return refusedWith(answer, /belong to the desktop/) || says(answer);
      },
    );
  await check("command is refused, and control named instead", async () => {
    const at = await clicked(windows.gtk, "Name");
    const answer = await call("key", { ...at, keys: ["command", "s"] });
    return refusedWith(answer, /with control/) || says(answer);
  });

  await check(
    "in front, an app that grabs the keyboard's focus without end gets no key",
    async () => {
      const at = await clicked(windows.electron, "Name");
      const thief = Bun.spawn(
        ["bash", "-c", `while :; do xdotool windowfocus ${secret}; done`],
        { stdout: "ignore", stderr: "ignore" },
      );
      await Bun.sleep(200);
      const [from, theirs] = [
        logged("electron").length,
        logged("secret").length,
      ];
      let sent = 0;
      for (let round = 0; round < 20; round += 1) {
        const answer = await call("key", { ...at, keys: ["b"] });
        if (answer.kind !== "refused") sent += 1;
      }
      thief.kill();
      await thief.exited;
      await Bun.sleep(400);
      const stolen = pressedIn("secret", theirs);
      const came = logged("electron", from).filter(
        ({ what }) => what === "key",
      ).length;
      return (
        (stolen === "" && came === sent) ||
        `it got ${stolen || "nothing"}; ${sent} were said to be sent, ${came} came`
      );
    },
  );
  await check(
    "in front, while a password prompt holds the keyboard, nothing of Tend's reaches it, and what the person types there comes whole",
    async () => {
      const wrong: string[] = [];
      for (const app of APPS) {
        await takesOver();
        const at = await clicked(windows[app], "Name");
        const prompt = Bun.spawn(["python3", "/desk/prompt.py"], {
          stdout: "pipe",
          stderr: "ignore",
        });
        await prompt.stdout.getReader().read();
        const [from, theirs] = [logged(app).length, logged("prompt").length];
        const said: string[] = [];
        const tries = async (): Promise<void> => {
          for (const keys of [["a"], ["return"], ["tab"]]) {
            // GTK confirms its named field by itself, whoever holds the keyboard.
            if (app === "gtk" && keys[0] === "return") continue;
            const answer = await call("key", { ...at, keys });
            if (answer.kind !== "refused")
              said.push(`${keys.join()} was said to be sent`);
          }
        };
        await tries();
        // The app takes this for its field by itself, or it is refused. It is no key either way.
        await call("type", { ...at, text: "oat" });
        const before = pressedIn("prompt", theirs);
        let ended = false;
        const typing = hand("type", "marigold").then(() => {
          ended = true;
        });
        // Once their first key has ended the takeover each try is refused at once, and nothing else would get a turn.
        while (!ended) {
          await tries();
          await Bun.sleep(20);
        }
        await typing;
        await Bun.sleep(300);
        const typed = logged("prompt", theirs)
          .filter(({ what }) => what === "key")
          .map(({ key }) => key)
          .join("");
        const keys = logged(app, from).filter(({ what }) => what === "key");
        const fields = logged(app, from).filter(
          ({ what, field }) => what === "changed" && field !== "Name",
        );
        prompt.kill();
        await prompt.exited;
        goesOn();
        if (
          said.length + keys.length + fields.length > 0 ||
          before !== "" ||
          typed !== "marigold"
        )
          wrong.push(
            `${app}: ${said.join(", ")} the prompt got "${before}" of Tend's, and "${typed}" when the person typed "marigold"; the app got ${pressedIn(app, from) || "nothing"}`,
          );
      }
      await takesOver();
      return wrong.length === 0 || wrong.join("; ");
    },
  );
  await check(
    "gtk: while its own dialog asks for a password, nothing a Tendy sends goes into that",
    async () => {
      const window = windows.gtk;
      const at = await clicked(window, "Notes");
      const asks = await puts("gtk", "modal");
      const all = await windowsOf(tendy);
      const dialog = all.find(({ title }) => title === "Willow")?.window;
      const from = logged("gtk").length;
      const said: string[] = [];
      for (const inFront of ["the dialog", "the window behind it"]) {
        if (inFront !== "the dialog") {
          // A window manager may give the keyboard back to the dialog, which is as well.
          await switchesTo(window);
          await shell("xdotool", "windowfocus", String(window));
          await Bun.sleep(300);
        }
        for (const [tool, input] of [
          ["key", { ...at, keys: ["a"] }],
          ["key", { ...at, keys: ["return"] }],
          ["key", { window, keys: ["a"] }],
          ["type", { ...at, text: "oat" }],
        ] as const)
          said.push(
            says(await call(tool, input as { readonly [key: string]: Json })),
          );
        if (dialog !== undefined)
          said.push(says(await call("key", { window: dialog, keys: ["a"] })));
      }
      await Bun.sleep(400);
      const isOpen = await asks.isThere();
      const got = logged("gtk", from).filter(
        ({ what, field }) => what === "changed" && field === "Passphrase",
      );
      if (isOpen) await asks.goes();
      return (
        (isOpen && got.length === 0) ||
        `${isOpen ? "" : "the dialog went; "}it got ${JSON.stringify(got.map(({ value }) => value))}; ${said.join(" / ").slice(0, 900)}`
      );
    },
  );
  await check(
    "a terminal gets nothing typed, from behind or in front, and it is said why",
    async () => {
      const kept = "/tmp/log/plain.txt";
      const runs = Bun.spawn(
        [
          ...["xterm", "-title", "Plain", "-e", "sh", "-c"],
          `stty -icanon -echo; exec cat > ${kept}`,
        ],
        { stdout: "ignore", stderr: "ignore" },
      );
      await Bun.sleep(1500);
      const line = (await shell("wmctrl", "-l"))
        .split("\n")
        .find((one) => one.endsWith(" Plain"));
      if (line === undefined) return "the terminal never opened";
      const window = Number(line.split(" ")[0]);
      // Clear of the other terminal, which would cover it wholly on i3, and then nothing at all is done in it.
      await shell("xdotool", "windowmove", String(window), "700", "420");
      await windowsOf(tendy);
      await answerCard(tendy, window, "Allow");
      const wrong: string[] = [];
      for (const isInFront of [false, true]) {
        await switchesTo(window);
        if (!isInFront) await switchesTo("Terminal");
        await Bun.sleep(400);
        await call("look", { window });
        for (const [tool, input] of [
          ["key", { window, keys: ["a"] }],
          ["key", { window, keys: ["return"] }],
          ["type", { window, element: "s00000001:0", text: "ls" }],
        ] as const) {
          const answer = await call(
            tool,
            input as { readonly [key: string]: Json },
          );
          if (tool === "key" && !refusedWith(answer, /terminal|person/i))
            wrong.push(
              `${isInFront ? "in front" : "behind"}, ${tool}: ${says(answer).slice(0, 160)}`,
            );
        }
      }
      await Bun.sleep(400);
      const typed = existsSync(kept) ? readFileSync(kept, "utf8") : "";
      runs.kill();
      if (typed !== "") wrong.push(`it got ${JSON.stringify(typed)}`);
      return wrong.length === 0 || wrong.join("; ");
    },
  );
  await check(
    "electron: in front, a text whose field loses the cursor stops there: at most one letter strays, and it is said how many the field took, or that it is not known and what it holds",
    async () => {
      const wrong: string[] = [];
      let uncounted = 0;
      for (const after of [40, 90, 140, 190, 240, 340]) {
        const one = await afterJump(
          { tendy, app: "electron", window: windows.electron, clicked },
          after,
        );
        if (one.strays > 1 || !one.hasJumped)
          wrong.push(
            `${after} ms: ${one.hasJumped ? "" : "it never jumped, "}${one.strays} letters strayed: ${one.words}`,
          );
        else if (one.came < 8) {
          const wrongly = countsWrongly(one.words, one.came, one.holds, 8);
          if (/It is not known how many/.test(one.words)) uncounted += 1;
          if (wrongly !== null)
            wrong.push(
              `${after} ms, ${one.came} of 8 came: ${wrongly}, ${one.words}`,
            );
        }
      }
      note(`       electron: ${uncounted} of 6 times the number was not known`);
      if (uncounted > 1)
        wrong.push(`only ${6 - uncounted} of 6 times the number was told`);
      return wrong.length === 0 || wrong.join("; ");
    },
  );
  for (const way of ["type", "roll", "shifts"] as const)
    await check(
      `in front, what the person types while a Tendy's keys go out comes whole and in order, ${WAYS[way].how}`,
      async () => {
        const wrong: string[] = [];
        for (let nth = 0; nth < rounds; nth += 1) {
          await takesOver();
          const at = await clicked(windows.electron, "Notes");
          const from = logged("electron").length;
          const typing = call("type", { ...at, text: "c".repeat(12_000) });
          await arrives("electron", from, ({ key }) => key === "c", 5_000);
          await hand(way, SOME);
          await typing;
          await Bun.sleep(400);
          goesOn();
          const came = logged("electron", from)
            .flatMap(({ what, key }) =>
              what === "key" && String(key).length === 1 ? [String(key)] : [],
            )
            .join("");
          const held = await shell("python3", "/desk/held.py");
          // A Tendy's letter that comes with the person's Shift would be a C.
          if (came.replaceAll("c", "") !== WAYS[way].gives || held !== "0")
            wrong.push(
              `"${came.replaceAll("c", "")}" came for "${WAYS[way].gives}", held afterwards: ${held}`,
            );
        }
        return (
          wrong.length === 0 ||
          `${wrong.length} of ${rounds} rounds: ${wrong.slice(0, 3).join("; ")}`
        );
      },
    );
  await check(
    "in front, a key of the person's own ends a text in its middle, and the takeover with it",
    async () => {
      await takesOver();
      const at = await clicked(windows.electron, "Notes");
      const from = logged("electron").length;
      const count = (key: string): number =>
        logged("electron", from).filter(
          (one) => one.what === "key" && one.key === key,
        ).length;
      const typing = call("type", { ...at, text: "y".repeat(12_000) });
      await arrives("electron", from, ({ key }) => key === "y", 5_000);
      await hand("type", "x");
      const answer = await typing;
      await Bun.sleep(1_000);
      const got = count("y");
      await Bun.sleep(1_000);
      const isOver = !/has the person's computer now/.test(
        says(await callsOf(two)("takeOver", { why: "a drag" })),
      );
      await callsOf(two)("giveBack", {});
      goesOn();
      return (
        (refusedWith(answer, /The first \d+ of 12000 characters were sent/) &&
          got > 0 &&
          got < 12_000 &&
          count("y") === got &&
          count("x") === 1 &&
          isOver) ||
        `${got} came, then ${count("y")}; the person's letter came ${count("x")} times; the takeover is ${isOver ? "" : "not "}over; ${says(answer).slice(0, 200)}`
      );
    },
  );
  await spread(windows);
};
