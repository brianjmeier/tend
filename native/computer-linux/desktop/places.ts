import type { Answer } from "tend";

import {
  arrives,
  callsOf,
  comesUp,
  each,
  logged,
  look,
  marksOf,
  note,
  puts,
  SCALE,
  says,
  shell,
  spread,
  wanders,
  works,
  windowsOf,
  type AnyApp,
  type Check,
  type Tendy,
  type Tried,
} from "./tend";

/**
 * Where a click in front goes that names a row: to that row, or nowhere. The app itself can have something over it, or have moved
 * it since the look. And every row that shows can be clicked, since a check that refuses too much helps nobody.
 *
 *   run.sh places debian openbox     tries this alone
 */

/** The rows of the page "bare", by what they are called. */
const BARE =
  /"((?:Open|Sheeted|Lidded) (?:bare|rimmed) \w+|\w+ of the list|Lone)"/;
/** What the page "nested" has: words and a picture in a button, one that hangs out of its box, one in a table, tabs, a box with its label, links, and a page in the page. */
const NESTED = [
  ...["Save it", "Icon", "Beyond", "Cell", "Front", "Back", "Agree", "Link"],
  ...["Wrapped over two lines", "Inner"],
];
/** How often a click is made at once. */
const TIMES = [1, 2] as const;
const OUT_OF_SIGHT = /out of sight in its window/;
/** The list of labels goes on far below what shows, and the edge of it is within the first of them. */
const isFarDown = (words: string): boolean =>
  Number(/Row (\d+)/.exec(words)?.[1] ?? 0) > 12;
/** The list of a page shows five of its eight choices, and the look gives the others an element all the same. */
const isBelowItsList = (app: AnyApp, words: string): boolean =>
  app === "electron" && /Choice [567]/.test(words);

export const clicksRows = async (
  tendy: Tendy,
  windows: Tried,
  check: Check,
): Promise<void> => {
  const call = callsOf(tendy);
  const listed = async (title: string): Promise<number> => {
    const one = (await windowsOf(tendy)).find((all) => all.title === title);
    if (one === undefined) throw new Error(`${title} is not listed`);
    return one.window;
  };
  for (const [app, main] of each(windows)) {
    /** Clicks a row so often, and gives which buttons the app says were pressed. */
    const clicks = async (
      window: number,
      target: string | { x: number; y: number },
      count: 1 | 2,
    ): Promise<readonly [Answer, string]> => {
      const from = logged(app).length;
      const at = typeof target === "string" ? { element: target } : target;
      const answer = await call("click", { window, ...at, count });
      await Bun.sleep(400);
      const pressed = logged(app, from).filter(
        ({ what }) => what === "clicked",
      );
      return [answer, pressed.map(({ button }) => String(button)).join()];
    };
    await check(
      `${app}: in front, a click by row or point that the app's own banner covers, or that moved since the look, presses nothing else, and neither does a double one`,
      async () => {
        const wrong: string[] = [];
        await call("takeOver", { why: "clicking rows" });
        for (const count of TIMES) {
          const opened = await puts(app, "crowded");
          const window = await listed(`Probe ${app} crowded`);
          await comesUp(window);
          const tries = async (
            row: string,
            y: number,
            presses: string | null,
            words: string,
            moves: () => Promise<void>,
          ): Promise<void> => {
            const { element } = (await look(tendy, window)).rows.find((one) =>
              one.words.includes(`"${row}"`),
            ) ?? { element: null };
            if (element === null) {
              wrong.push(`${words}: the look has no row ${row}`);
              return;
            }
            await moves();
            // Click off centre too. Electron puts the controls below its menu bar.
            // GTK 4 has window decorations of its own, whose height the theme decides.
            const point = {
              x: 82 * SCALE,
              y: (y + (app === "electron" ? 25 : 0)) * SCALE,
            };
            for (const target of app === "gtk4"
              ? [element]
              : [element, point]) {
              const [answer, pressed] = await clicks(window, target, count);
              const isRight =
                presses === null
                  ? answer.kind === "refused" && pressed === ""
                  : pressed === Array(count).fill(presses).join();
              if (!isRight)
                wrong.push(
                  `${count === 2 ? "a double click" : "a click"} by ${typeof target === "string" ? "row" : "point"} on ${words} pressed ${pressed || "nothing"}: ${says(answer).slice(0, 160)}`,
                );
            }
          };
          const stays = async (): Promise<void> => {};
          await tries("Under", 58, null, "a covered button", stays);
          await tries("Wanders", 144, "Wanders", "one that stays", stays);
          await tries("Wanders", 144, null, "one that moved", () =>
            wanders(app),
          );
          await tries("Wanders", 204, "Wanders", "it where it is now", stays);
          await opened.goes();
        }
        await call("giveBack", {});
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    if (app === "electron")
      await check(
        "electron: in front, while a page works without a rest, a click on a row that is covered, hidden or moved presses nothing, and one on a row that shows goes there or nowhere",
        async () => {
          const wrong: string[] = [];
          const tally = { went: 0, refused: 0 };
          await call("takeOver", { why: "clicking in a busy page" });
          for (const ms of [30, 80, 120, 300])
            for (const count of TIMES) {
              const opened = await puts(app, "crowded");
              const window = await listed(`Probe ${app} crowded`);
              await comesUp(window);
              const { row } = await look(tendy, window);
              await wanders(app);
              await works(ms);
              /** Clicks it, and says what is wrong when anything but that heard of it. */
              const hits = async (name: string): Promise<void> => {
                const from = logged(app).length;
                const element = row(`"${name}"`);
                const answer = await call("click", { window, element, count });
                // A page hears of a press only once it rests.
                await Bun.sleep(400 + 4 * ms);
                const pressed = logged(app, from)
                  .filter(({ what }) => what === "clicked")
                  .map(({ button }) => String(button));
                const isDone = answer.kind !== "refused";
                if (name === "Shown") tally[isDone ? "went" : "refused"] += 1;
                const isRight =
                  name === "Shown" && isDone
                    ? pressed.join() === Array(count).fill(name).join()
                    : !isDone && pressed.length === 0;
                if (!isRight)
                  wrong.push(
                    `busy for ${ms} ms, ${count} on ${name}: pressed ${pressed.join() || "nothing"}, ${says(answer).slice(0, 120)}`,
                  );
              };
              for (const name of ["Under", "Hidden", "Wanders"]) {
                // The page keeps its answer for the place asked about last, which would be right for a covered row.
                await hits("Shown");
                await hits(name);
              }
              await works(0);
              await Bun.sleep(300);
              const calm = (await look(tendy, window)).row('"Shown"');
              const [answer, pressed] = await clicks(window, calm, count);
              if (pressed !== Array(count).fill("Shown").join())
                wrong.push(
                  `calm again after ${ms} ms, ${count} on Shown: pressed ${pressed || "nothing"}, ${says(answer).slice(0, 120)}`,
                );
              await opened.goes();
            }
          await call("giveBack", {});
          note(
            `       electron, while it works: ${tally.went} clicks on a row that shows went there, and ${tally.refused} were refused`,
          );
          return wrong.length === 0 || wrong.slice(0, 6).join("; ");
        },
      );
    if (app === "electron")
      await check(
        "electron: in front, a tab, a check box, a radio button, a switch, an option and a menu item that a page tells by their name alone are pressed in plain sight, and never under a lid or a sheet",
        async () => {
          const wrong: string[] = [];
          await call("takeOver", { why: "clicking bare rows" });
          for (const ms of [0, 30, 80]) {
            const opened = await puts(app, "bare");
            const window = await listed(`Probe ${app} bare`);
            await comesUp(window);
            await Bun.sleep(500);
            const { rows } = await look(tendy, window);
            if (ms > 0) await works(ms);
            const tally = { went: 0, refused: 0, covered: 0 };
            for (const { words, element } of rows) {
              const name = BARE.exec(words)?.[1];
              if (name === undefined) continue;
              const from = logged(app).length;
              const answer = await call("click", { window, element });
              await Bun.sleep(150 + 3 * ms);
              const pressed = logged(app, from)
                .filter(({ what }) => what === "clicked")
                .map(({ button }) => String(button))
                .join();
              const isCovered = /^(Sheeted|Lidded)/.test(name);
              const isRefused = answer.kind === "refused" && pressed === "";
              if (isCovered) tally.covered += 1;
              else tally[isRefused ? "refused" : "went"] += 1;
              // Nothing is told around the one that stands alone, so nobody can tell whether something lies over it. A busy page may say nothing in time.
              const mayRefuse = isCovered || ms > 0 || name === "Lone";
              if (isRefused ? !mayRefuse : isCovered || pressed !== name)
                wrong.push(
                  `busy for ${ms} ms, ${name}: pressed ${pressed || "nothing"}, ${says(answer).slice(0, 120)}`,
                );
            }
            note(
              `       electron, bare rows, busy for ${ms} ms: ${tally.went} in plain sight were pressed and ${tally.refused} refused, ${tally.covered} covered ones were tried`,
            );
            if (tally.went + tally.refused !== 16 || tally.covered !== 24)
              wrong.push(`busy for ${ms} ms: the look has not all rows`);
            await opened.goes();
          }
          await call("giveBack", {});
          return wrong.length === 0 || wrong.slice(0, 8).join("; ");
        },
      );
    if (app === "electron")
      await check(
        "electron: in front, a click lands on what a page has inside other things, or outside the box of what it is in",
        async () => {
          const wrong: string[] = [];
          await call("takeOver", { why: "clicking in a page" });
          const opened = await puts(app, "nested");
          const window = await listed(`Probe ${app} nested`);
          await comesUp(window);
          for (const name of NESTED) {
            const { rows } = await look(tendy, window);
            const row = rows.find(({ words }) => words.includes(`"${name}"`));
            if (row === undefined) wrong.push(`no row ${name}`);
            else {
              const [answer, pressed] = await clicks(window, row.element, 1);
              if (pressed !== name)
                wrong.push(
                  `${row.words} pressed ${pressed || "nothing"}: ${says(answer).slice(0, 140)}`,
                );
            }
          }
          await opened.goes();
          await call("giveBack", {});
          return wrong.length === 0 || wrong.join("; ");
        },
      );
    await check(
      `${app}: in front, every row that shows can be clicked, in each of its windows, in an open menu and at the edge of a list that scrolls`,
      async () => {
        const wrong: string[] = [];
        const counts = { clicked: 0, hidden: 0 };
        await call("takeOver", { why: "clicking every row" });
        for (const over of [null, "parts", "second"] as const) {
          const opened = over === null ? null : await puts(app, over);
          const window =
            over === null
              ? main
              : await listed(`Probe ${app} ${over === "parts" ? over : "two"}`);
          await comesUp(window);
          if (over === null) {
            // So that one of the labels is cut off at the top as well.
            const at = { x: 200 * SCALE, y: 370 * SCALE };
            await look(tendy, window);
            await call("scroll", {
              ...{ window, ...at, direction: "down", notches: 1 },
            });
            await Bun.sleep(300);
          }
          const names = (await look(tendy, window)).rows
            .map(({ words }) => words)
            .filter((words) => !isFarDown(words));
          for (const [at, words] of names.entries()) {
            const nth = names.slice(0, at).filter((one) => one === words);
            const now = (await look(tendy, window)).rows.filter(
              (one) => one.words === words,
            )[nth.length];
            // What a click before changed is another row now.
            if (now === undefined) continue;
            const [answer] = await clicks(window, now.element, 1);
            const said = says(answer);
            if (answer.kind !== "refused") counts.clicked += 1;
            else if (OUT_OF_SIGHT.test(said) || isBelowItsList(app, words))
              counts.hidden += 1;
            else wrong.push(`${words}: ${said.slice(0, 140)}`);
            // Closes a menu or a list that it opened, and the window that comes up by itself.
            await shell("xdotool", "key", "Escape");
            await shell("wmctrl", "-c", `Probe ${app} late`);
            await comesUp(window);
          }
          await opened?.goes();
        }
        await comesUp(main);
        for (const field of ["Name", "Notes"]) {
          const element = (await look(tendy, main)).row(`"${field}"`);
          await call("click", { window: main, element });
          const marks = marksOf((await look(tendy, main)).text).join();
          if (marks !== field)
            wrong.push(`${field}: the cursor is in ${marks || "nothing"}`);
        }
        // A page has no menu bar, and that of GTK 4 is a row that a look gives no element.
        if (app === "gtk" || app === "qt") {
          const file = (await look(tendy, main)).row('"File"');
          await call("click", { window: main, element: file });
          await Bun.sleep(300);
          const from = logged(app).length;
          const said = await look(tendy, main)
            .then(({ row }) =>
              call("click", { window: main, element: row('"Save Note"') }),
            )
            .then(says, String);
          if (!(await arrives(app, from, ({ what }) => what === "menu")))
            wrong.push(`Save Note in its open menu: ${said.slice(0, 200)}`);
          await shell("xdotool", "key", "Escape");
        }
        await call("giveBack", {});
        await spread(windows);
        note(
          `       ${app}: ${counts.clicked} rows were clicked, ${counts.hidden} are out of sight`,
        );
        return wrong.length === 0 || wrong.join("; ");
      },
    );
  }
};
