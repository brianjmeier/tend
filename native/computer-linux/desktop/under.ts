import type { Answer, Json } from "tend";

import { ASIDE, frameOf, NOTHING_SEEN, onEachDesktop, whole } from "./cover";
import {
  APPS,
  arrives,
  callsOf,
  logged,
  look,
  says,
  shell,
  spread,
  type App,
  type Check,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * What a Tendy that has taken over does to a window that lies wholly under another app's. Where nothing of it is seen, the
 * first click, drag or scroll only brings it to the front: it presses nothing and asks for a new look, by which the next one
 * lands. Where a compositor keeps its picture, the first one lands.
 *
 *   run.sh under debian openbox     tries this alone
 */

type Does = {
  readonly tool: string;
  readonly by: (
    row: (words: string) => string,
    app: App,
  ) => { readonly [key: string]: Json };
  readonly lands: string;
};
const scrolledTo = (app: App): number =>
  Number(
    logged(app)
      .filter(({ what }) => what === "scrolled")
      .at(-1)?.to ?? 0,
  );
const doesIn = (canvas: number, rows: number): readonly Does[] => [
  {
    tool: "click",
    by: (row) => ({ element: row('"Add"') }),
    lands: "clicked",
  },
  {
    tool: "drag",
    by: () => ({ x: 150, y: canvas, toX: 280, toY: canvas + 10 }),
    lands: "release",
  },
  {
    tool: "scroll",
    // Away from the end the list is at.
    by: (_, app) => ({
      ...{ x: 200, y: rows, notches: 2 },
      direction: scrolledTo(app) < 100 ? "down" : "up",
    }),
    lands: "scrolled",
  },
];
const PLACES: Readonly<Record<App, readonly Does[]>> = {
  gtk: doesIn(540, 370),
  qt: doesIn(530, 290),
  electron: doesIn(430, 300),
};
const PRESSED = ["clicked", "press", "release", "scrolled", "changed"];

/** Needs a Tendy that has taken over. */
export const fromUnder = async ({
  tendy,
  windows,
  secret,
  check,
}: {
  readonly tendy: Tendy;
  readonly windows: Windows;
  readonly secret: number;
  readonly check: Check;
}): Promise<void> => {
  const call = callsOf(tendy);
  const wrong = new Map<App, string[]>(APPS.map((app) => [app, []]));
  const pressed = (app: string, from: number): string =>
    logged(app, from)
      .filter(({ what }) => PRESSED.includes(what))
      .map(({ what }) => what)
      .join();
  /** An app nobody allowed takes that place, in front, as a window like any other. */
  const lays = async (
    x: number,
    y: number,
    w: number,
    h: number,
  ): Promise<void> => {
    await shell(
      ...["wmctrl", "-i", "-r", String(secret)],
      ...["-e", `0,${x},${y},${w},${h}`],
    );
    await shell("xdotool", "windowactivate", "--sync", String(secret));
    await Bun.sleep(700);
  };

  await onEachDesktop(async (how, cover, isComposed) => {
    // The cover reports whether this desktop really has a compositor.
    await cover.lies(ASIDE);
    for (const app of APPS) {
      const window = windows[app];
      for (const { tool, by, lands } of PLACES[app]) {
        const say = (words: string): void => {
          wrong.get(app)!.push(`${how}, ${tool}: ${words}`);
        };
        const act = async (): Promise<
          readonly [Answer, string, isSeen: boolean]
        > => {
          const seen = await look(tendy, window);
          const from = logged(app).length;
          const answer = await call(tool, { window, ...by(seen.row, app) });
          await arrives(app, from, ({ what }) => what === lands, 600);
          const isSeen = seen.picture !== null && !NOTHING_SEEN.test(seen.text);
          return [answer, pressed(app, from), isSeen];
        };
        await spread(windows);
        await shell("xdotool", "windowmove", String(window), "120", "160");
        await Bun.sleep(300);
        const [x, y, w, h] = whole(await frameOf(window));
        await lays(x, y, w, h);
        const [theirs, front] = [logged("secret").length, String(window)];
        const [answer, got, isSeen] = await act();
        const now = await shell("xdotool", "getactivewindow");
        if (isSeen !== isComposed)
          say(`it was ${isSeen ? "seen" : "not seen"} under the other window`);
        if (now !== front) say("it did not come to the front");
        if (isComposed && !got.split(",").includes(lands))
          say(`it got ${got || "nothing"}: ${says(answer).slice(0, 160)}`);
        if (!isComposed) {
          if (got !== "") say(`it got ${got} before anybody saw it`);
          if (!/look/i.test(says(answer)))
            say(`nothing asks for a look: ${says(answer).slice(0, 160)}`);
          await Bun.sleep(400);
          const [after, then, isSeenNow] = await act();
          if (!isSeenNow || !then.split(",").includes(lands))
            say(
              `after a new look it got ${then || "nothing"}: ${says(after).slice(0, 160)}`,
            );
        }
        const strays = pressed("secret", theirs);
        if (strays !== "") say(`the other app got ${strays}`);
      }
    }
  });
  await lays(760, 200, 520, 560);
  await spread(windows);
  for (const [app, broke] of wrong)
    await check(
      `${app}: in front, a window that lay wholly under another comes up, gets nothing before it was seen, and then what was meant`,
      async () => broke.length === 0 || broke.join("; "),
    );
};
