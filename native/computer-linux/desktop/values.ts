import type { Answer, Json } from "tend";

import { frameOf } from "./cover";
import { fills } from "./gtk4";
import {
  switchesTo,
  callsOf,
  comesUp,
  cursorTo,
  empties,
  givesAway,
  hand,
  leaves,
  logged,
  look,
  marksOf,
  note,
  puts,
  says,
  turns,
  windowOf,
  windowsOf,
  typesElsewhere,
  type AnyApp,
  type Arrived,
  type Check,
  type Tendy,
} from "./tend";

/**
 * Where a value goes that a Tendy sets from behind: into the one thing its look showed there, or nowhere. A list that is closed
 * takes a name it has. When the thing is gone, what comes after it takes its number, and must not take its value.
 *
 *   run.sh values debian xfwm4     tries this alone
 */

/** What the person types, made up. */
const SECRET = "marigold";
const BACKSPACE = "0xff08";
const LIST = ["Apple", "Fern", "Moss"] as const;
/** The closed list in a look. Qt and GTK 4 name one by what it holds now, whatever name the app gave it. */
export const FRUIT: Readonly<Record<AnyApp, string>> = {
  gtk: '"Fruit"',
  gtk4: 'toggle button "Apple"',
  qt: 'combo box "Apple"',
  electron: '"Fruit"',
};

const LONG =
  "Forty boats lay in the harbour, and each of them had a letter for the people who stayed at home by the sea.";
/** How many letters go at once, which nothing can take back. */
const PIECE = 16;

/** How wide each probe opens, in pixels of its own. */
const WIDTH = 520;
const refusesByRow = (answer: Answer): boolean =>
  answer.kind === "refused" &&
  /by the element of a row/.test(answer.refusal.why);
/** What is done by a row of the main window, each thing once. */
const ROWS = [
  ["click", "Add", {}],
  ["type", "Name", { text: "oat" }],
  ["type", "Notes", { text: "elm" }],
  ["set", "Name", { value: "fern" }],
  ["set", "Notes", { value: "moss" }],
  ["set", "Volume", { value: "40" }],
  ["scroll", "Volume", { direction: "down", notches: 3 }],
  ["click", "Name", {}],
  ["click", "Notes", {}],
  ["click", "Password", {}],
  ["click", "Volume", {}],
] as const;

/** What reached an app since then, without its windows and its cursor coming and going. */
const got = (app: AnyApp, from: number): readonly Arrived[] =>
  logged(app, from).filter(
    ({ what }) => !["active", "shown", "cursor", "gone"].includes(what),
  );

const partsOf = async (tendy: Tendy, app: AnyApp): Promise<number> => {
  const parts = (await windowsOf(tendy)).find(
    ({ title }) => title === `Probe ${app} parts`,
  );
  if (parts === undefined) throw new Error("the window is not listed");
  return parts.window;
};

export const setsValues = async (
  tendy: Tendy,
  apps: readonly AnyApp[],
  check: Check,
): Promise<void> => {
  const call = callsOf(tendy);
  for (const app of apps) {
    /** Does that by a row of a window that is behind, and gives what came. The row may be gone since the look. */
    const does = async (
      row: "Fruit" | "Nickname" | "Low",
      tool: "set" | "scroll",
      input: { readonly [name: string]: Json },
      isGone: boolean,
    ): Promise<readonly [Answer, readonly Arrived[]]> => {
      const parts = await puts(app, "parts");
      try {
        const window = await partsOf(tendy, app);
        await comesUp(window);
        await switchesTo("Terminal");
        await Bun.sleep(400);
        const element = (await look(tendy, window)).row(
          row === "Fruit" ? FRUIT[app] : `"${row}"`,
        );
        if (isGone && !(await leaves(app, row)))
          throw new Error(`${row} never went`);
        const from = logged(app).length;
        const answer = await call(tool, { window, element, ...input });
        await Bun.sleep(400);
        return [answer, got(app, from)];
      } finally {
        await parts.goes();
      }
    };
    await check(
      `${app}: what the person typed into a password field is in no look and no answer, and cannot be guessed at by find`,
      async () => {
        const window = await windowOf(tendy, app);
        await comesUp(window);
        if (!(await cursorTo(app, "Password")))
          return "its cursor never came to Password";
        await hand("type", SECRET);
        await Bun.sleep(300);
        const { text } = await look(tendy, window);
        const shown = [...(await givesAway(tendy, window, SECRET))];
        await typesElsewhere();
        const answer = await call("click", {
          ...{ window, element: (await look(tendy, window)).row('"Add"') },
        });
        if (answer.kind === "refused" || says(answer).includes(SECRET))
          shown.push(says(answer));
        await comesUp(window);
        for (const _ of SECRET) await hand("key", BACKSPACE);
        const typed = logged(app).some(
          ({ field, value }) =>
            field === "Password" && String(value).endsWith(SECRET),
        );
        return (
          (typed && text.includes('"Password"') && shown.length === 0) ||
          `${typed ? "" : "it was never typed; "}${shown.map((line) => line.trim().slice(0, 200)).join(" / ") || text.slice(0, 200)}`
        );
      },
    );
    await check(
      `${app}: whatever is done by a row, from behind or in front, lands on that row or is refused`,
      async () => {
        const window = await windowOf(tendy, app);
        const wrong: string[] = [];
        const refused: string[] = [];
        for (const isInFront of [false, true]) {
          if (isInFront) await call("takeOver", { why: "trying each row" });
          await comesUp(window);
          if (!isInFront) await switchesTo("Terminal");
          await Bun.sleep(400);
          for (const [tool, name, input] of ROWS) {
            const where = `${isInFront ? "in front" : "behind"}, ${tool} ${name}`;
            const element = (await look(tendy, window)).row(`"${name}"`);
            const from = logged(app).length;
            const answer = await call(tool, {
              ...{ window, element, ...input },
              // The same value twice would leave nothing in the log.
              ...(isInFront && name === "Volume" && tool === "set"
                ? { value: "70" }
                : {}),
            });
            await Bun.sleep(300);
            const all = got(app, from).filter(({ what }) => what !== "key");
            if (all.some(({ field, button }) => (field ?? button) !== name))
              wrong.push(`${where}: ${JSON.stringify(all)}`);
            if (answer.kind === "refused") {
              refused.push(`${where} (${says(answer).slice(9, 80)})`);
              continue;
            }
            // A click leaves the cursor on what it hit, and may leave nothing in the log.
            const marks =
              isInFront && tool === "click"
                ? marksOf((await look(tendy, window)).text).join()
                : name;
            if (marks !== name)
              wrong.push(`${where}: the cursor is in ${marks || "nothing"}`);
            // A page's slider takes no wheel.
            if (all.length === 0 && tool !== "click" && tool !== "scroll")
              wrong.push(
                `${where}: nothing came, ${says(answer).slice(0, 120)}`,
              );
          }
          if (isInFront) await call("giveBack", {});
        }
        note(
          `       ${app}, refused by a row: ${refused.join("; ") || "nothing"}`,
        );
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    await check(
      `${app}: what a Tendy hears after it set a value is what the field holds then`,
      async () => {
        const window = await windowOf(tendy, app);
        await call("takeOver", { why: "setting values" });
        await comesUp(window);
        const wrong: string[] = [];
        for (const [field, value] of [
          ["Name", "Porto by the sea"],
          ["Volume", "40"],
          // More than it takes, which each app sees to in its own way.
          ["Amount", "400"],
        ] as const) {
          if (app === "gtk4" && field === "Amount") continue;
          // A field of a web page for words takes none from outside.
          if (app === "electron" && field === "Name") continue;
          const element = (await look(tendy, window)).row(`"${field}"`);
          const from = logged(app).length;
          const answer = await call("set", { window, element, value });
          const said = says(answer).replaceAll("\\", "");
          await Bun.sleep(300);
          const last = logged(app, from)
            .filter((one) => one.what === "changed" && one.field === field)
            .at(-1);
          // Qt takes nothing of a number it cannot hold, and logs nothing then.
          const held = String(last?.value ?? "0");
          const isAsSet = said.includes("the field holds it as you set it");
          note(`       ${app}, ${field} "${value}": ${said.slice(0, 200)}`);
          if (
            held === value ? !isAsSet : isAsSet || !said.includes(`"${held}"`)
          )
            wrong.push(`${field} holds ${held}, ${said.slice(0, 200)}`);
        }
        await call("giveBack", {});
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    await check(
      `${app}: a long text goes in whole though the field's name counts its letters, and ends once the field hides what it holds`,
      async () => {
        const window = await windowOf(tendy, app);
        const wrong: string[] = [];
        for (const isInFront of app === "electron" ? [true] : [false, true])
          for (const to of ["counts", "hides"] as const) {
            await typesElsewhere();
            const prefix = app === "gtk4" ? "N" : "";
            if (app === "gtk4") await fills("Notes", prefix);
            else await empties(tendy, app, window, "Notes");
            if (isInFront) {
              await comesUp(window);
              await call("takeOver", { why: "a long text" });
            }
            const element = (await look(tendy, window)).row('"Notes"');
            if (isInFront) await call("click", { window, element });
            await turns(app, to, "Notes");
            const from = logged(app).length;
            const answer = await call("type", { window, element, text: LONG });
            await Bun.sleep(400);
            const last = String(
              logged(app, from)
                .filter(
                  (one) => one.what === "changed" && one.field === "Notes",
                )
                .at(-1)?.value ?? "",
            );
            await turns(app, to, "nothing");
            if (isInFront) await call("giveBack", {});
            await typesElsewhere();
            await empties(tendy, app, window, "Notes");
            const isRight =
              to === "counts"
                ? last === prefix + LONG && answer.kind !== "refused"
                : last.length <= prefix.length + PIECE &&
                  !says(answer).includes(last || LONG);
            if (!isRight)
              wrong.push(
                `${isInFront ? "in front" : "behind"}, it ${to}: ${last.length} of ${LONG.length} letters came, ${says(answer).slice(0, 200)}`,
              );
          }
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    await check(
      `${app}: a scroll at a point from behind is refused or moves only what is there, and in an enlarged window it is refused and a row is named instead`,
      async () => {
        const window = await windowOf(tendy, app);
        await comesUp(window);
        await switchesTo("Terminal");
        await Bun.sleep(400);
        await look(tendy, window);
        const scale = (await frameOf(window))[2] / WIDTH;
        const from = logged(app).length;
        const answer = await call("scroll", {
          ...{ window, x: Math.round(260 * scale), y: Math.round(300 * scale) },
          ...{ direction: "down", notches: 3 },
        });
        await Bun.sleep(400);
        const came = got(app, from);
        note(
          `       ${app}, a scroll at a point, ${scale} times as large: ${[...new Set(came.map(({ what }) => what))].join() || "nothing came"}, ${says(answer).slice(0, 90)}`,
        );
        return (
          (came.every(({ what }) => what === "scrolled") &&
            (answer.kind !== "refused" || came.length === 0) &&
            (scale === 1 || refusesByRow(answer))) ||
          `${JSON.stringify(came)} ${says(answer).slice(0, 250)}`
        );
      },
    );
    const FERN = "chose Fern";
    const choicesOf = (came: readonly Arrived[]): string =>
      came.map(({ what, value }) => `${what} ${value}`).join();
    // Qt changes a list only once it is open, and says yes to every other way all the same. GTK 4 offers no other way.
    const isSetOpen = app === "qt" || app === "gtk4";
    await check(
      isSetOpen
        ? `${app}: from behind, a closed list is not set at all, and it is said to take over for it`
        : `${app}: from behind, a closed list takes a name it has, and nothing else in the app changes`,
      async () => {
        const [answer, came] = await does(
          ...(["Fruit", "set", { value: "Fern" }, false] as const),
        );
        const isRight = isSetOpen
          ? answer.kind === "refused" &&
            answer.refusal.why.includes("computer.takeOver") &&
            came.length === 0
          : answer.kind !== "refused" && choicesOf(came) === FERN;
        return (
          isRight || `${JSON.stringify(came)} ${says(answer).slice(0, 250)}`
        );
      },
    );
    if (isSetOpen)
      await check(
        `${app}: in front, a click opens a closed list and another one chooses in it`,
        async () => {
          await call("takeOver", { why: "choosing in a list" });
          const parts = await puts(app, "parts");
          try {
            const window = await partsOf(tendy, app);
            await comesUp(window);
            const from = logged(app).length;
            const answers: string[] = [];
            for (const words of [FRUIT[app], '"Fern"']) {
              const seen = await look(tendy, window);
              const answer = await call("click", {
                window,
                // GTK 4 gives the entries no name, and what each says stands under it.
                element:
                  app === "gtk4" && words === '"Fern"'
                    ? seen.rowOver('label = "Fern"')
                    : seen.row(words),
              });
              answers.push(says(answer).slice(0, 160));
              await Bun.sleep(500);
            }
            const came = got(app, from);
            return (
              choicesOf(came) === FERN ||
              `${JSON.stringify(came)} ${answers.join(" / ")}`
            );
          } finally {
            await parts.goes();
            await call("giveBack", {});
          }
        },
      );
    await check(
      app === "gtk4"
        ? "gtk4: from behind, a closed list refuses a name it has not, and it is said to take over for it"
        : `${app}: from behind, a closed list refuses a name it has not, and says which it has`,
      async () => {
        const [answer, came] = await does(
          ...(["Fruit", "set", { value: "Plum" }, false] as const),
        );
        return (
          (answer.kind === "refused" &&
            (app === "gtk4"
              ? answer.refusal.why.includes("computer.takeOver")
              : LIST.every((name) => answer.refusal.why.includes(name))) &&
            came.length === 0) ||
          `${JSON.stringify(came)} ${says(answer).slice(0, 250)}`
        );
      },
    );
    await check(
      `${app}: a value for a list or a field that is gone since the look goes nowhere, not into the password field that has its number now`,
      async () => {
        const wrong: string[] = [];
        for (const [row, value] of [
          ["Fruit", "Fern"],
          ["Nickname", "oat"],
        ] as const) {
          const [answer, came] = await does(row, "set", { value }, true);
          if (
            answer.kind !== "refused" ||
            !/look again/i.test(answer.refusal.why) ||
            came.length > 0
          )
            wrong.push(
              `${row}: ${JSON.stringify(came)} ${says(answer).slice(0, 250)}`,
            );
        }
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    await check(
      `${app}: a scroll by a slider moves that one alone, and none when it is gone since the look`,
      async () => {
        const turns = { direction: "down", notches: 3 };
        const [moved, there] = await does("Low", "scroll", turns, false);
        const [answer, came] = await does("Low", "scroll", turns, true);
        const isKept =
          moved.kind !== "refused" &&
          there.length > 0 &&
          there.every(
            ({ what, field }) => what === "changed" && field === "Low",
          );
        return (
          (isKept &&
            answer.kind === "refused" &&
            /look again/i.test(answer.refusal.why) &&
            came.length === 0) ||
          `there: ${JSON.stringify(there)} ${says(moved).slice(0, 160)}; gone: ${JSON.stringify(came)} ${says(answer).slice(0, 200)}`
        );
      },
    );
  }
};
