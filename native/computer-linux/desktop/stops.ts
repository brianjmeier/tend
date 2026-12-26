import type { Json } from "tend";

import {
  callsOf,
  comesUp,
  hand,
  logged,
  look,
  note,
  puts,
  says,
  SCALE,
  windowsOf,
  type App,
  type Check,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * Whether anything of a Tendy's still comes once the person pressed Escape. The helper has to find out first where a row is, which
 * takes longest for one that a page tells by its name alone, and Stop can come in the middle of that.
 *
 *   run.sh stops debian openbox     tries this alone
 */

const ESCAPE = "0xff1b";
/** What the probes call it. Qt gives the letter that it stands for. */
const HEARD = /^(esc(ape)?|\u001b)$/i;
/** What a step under way may still bring, in seconds: the app hears of a key and of what is done to it in two ways. */
const LATE = 0.05;
/** How many ms before the call the hand is sent for, as it needs a while to come. */
const HAND = 150;

type Deed = {
  readonly app: App;
  readonly kind: string;
  readonly tool: string;
  /** How many ms lie between two moments at which Escape is pressed, and how many of those there are. */
  readonly every: number;
  readonly times: number;
  readonly brings: string;
  readonly row: RegExp | null;
  readonly more: { readonly [name: string]: Json };
};
const TEXT = "the harbour is full of boats and all of them have a letter";
const LIST = { x: 200 * SCALE, y: 370 * SCALE, direction: "down", notches: 10 };
const DEEDS: readonly Deed[] = [
  {
    ...({ app: "electron", kind: "a click", tool: "click" } as const),
    ...{ every: 45, times: 14, brings: "clicked", more: {} },
    row: /"Open bare tab"/,
  },
  ...(["gtk", "qt"] as const).flatMap((app): readonly Deed[] => [
    {
      ...{ app, kind: "a click", tool: "click", every: 20, times: 10 },
      ...{ brings: "clicked", more: {}, row: /"Add"/ },
    },
    {
      ...{ app, kind: "a text", tool: "type", every: 30, times: 10 },
      ...{ brings: "changed", more: { text: TEXT }, row: /"Name"/ },
    },
    {
      ...{ app, kind: "a scroll", tool: "scroll", every: 20, times: 10 },
      ...{ brings: "scrolled", more: LIST, row: null },
    },
  ]),
];

export const nothingAfterStop = async ({
  tendy,
  windows,
  goesOn,
  check,
}: {
  readonly tendy: Tendy;
  readonly windows: Windows;
  /** The person says that the Tendy may go on. */
  readonly goesOn: () => void;
  readonly check: Check;
}): Promise<void> => {
  const call = callsOf(tendy);
  for (const { app, kind, tool, every, times, brings, row, more } of DEEDS)
    await check(
      `${app}: once the person pressed Escape, nothing more of ${kind} in front comes, whenever they pressed it`,
      async () => {
        const wrong: string[] = [];
        const tally = { before: 0, never: 0, after: 0, unheard: 0 };
        for (let nth = 0; nth < times; nth += 1) {
          await call("takeOver", { why: "trying Stop" });
          const opened = app === "electron" ? await puts(app, "bare") : null;
          const window =
            opened === null
              ? windows[app]
              : (await windowsOf(tendy)).find(
                  ({ title }) => title === `Probe ${app} bare`,
                )!.window;
          await comesUp(window);
          await Bun.sleep(300);
          const { rows } = await look(tendy, window);
          const element = rows.find(({ words }) => row?.test(words))?.element;
          if (row !== null && element === undefined) return "no such row";
          const from = logged(app).length;
          const pressing = hand(
            ...["wait", String((nth * every) / 1000), "key", ESCAPE],
          );
          await Bun.sleep(HAND);
          const answer = await call(tool, {
            ...{ window, ...more },
            ...(element === undefined ? {} : { element }),
          });
          await pressing;
          await Bun.sleep(500);
          const all = logged(app, from);
          const escape = all.find(
            ({ what, key }) => what === "key" && HEARD.test(String(key)),
          );
          const came = all.filter(({ what }) => what === brings);
          const late = came.filter(({ at }) => at > Number(escape?.at) + LATE);
          if (escape === undefined) tally.unheard += 1;
          else if (late.length > 0) tally.after += 1;
          else tally[came.length > 0 ? "before" : "never"] += 1;
          if (late.length > 0)
            wrong.push(
              `Escape some ${nth * every} ms after the call: ${late.length} came up to ${Math.round((late.at(-1)!.at - escape!.at) * 1000)} ms after it, ${says(answer).slice(0, 120)}`,
            );
          await opened?.goes();
          goesOn();
          await Bun.sleep(100);
        }
        note(
          `       ${app}, ${kind}: ${tally.never} times it never came, ${tally.before} times it was done or cut before Escape, ${tally.after} times it went on after it, and ${tally.unheard} times the app heard no Escape`,
        );
        if (tally.unheard > times / 3) wrong.push("the app hears no Escape");
        return wrong.length === 0 || wrong.slice(0, 5).join("; ");
      },
    );
};
