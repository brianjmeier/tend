import type { Answer } from "tend";

import {
  callsOf,
  hand,
  look,
  note,
  says,
  shell,
  type Check,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * Where the bar and its buttons are, whatever it says. A hand on its way to Stop has to find it, also when the words change on the way.
 *
 *   run.sh bar debian openbox     tries this alone
 */

type Button = {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
  /** Whether it is the one that takes the computer back. */
  readonly isBack: boolean;
};
type Bar = {
  readonly frame: string;
  readonly buttons: readonly Button[];
};
/** The colours of the two buttons. That of Stop lets a little through of the bar and of what is under it. */
const KINDS = [
  { isBack: false, colour: [55, 64, 59] },
  { isBack: true, colour: [135, 223, 185] },
] as const;

/** The bar as the X server and a picture of the screen have it now. */
const barNow = async (): Promise<Bar> => {
  const all = [
    ...(await shell("xwininfo", "-root", "-children")).matchAll(
      /"tend-computer".*?\s(\d+)x(\d+)\+-?\d+\+-?\d+\s+\+(-?\d+)\+(-?\d+)/g,
    ),
  ].map((found) => found.slice(1).map(Number) as [number, ...number[]]);
  // The bar always uses GDK_SCALE=1 so its coordinates are X server pixels, even for scaled apps.
  const [w, h, x, y] =
    all.find(([wide, high]) => wide > 250 && high! > 20 && high! < 200) ?? [];
  if (w === undefined)
    throw new Error(
      `no bar, only ${all.map((one) => one.join()).join(" ") || "nothing"}`,
    );
  await shell("import", "-window", "root", "/tmp/log/bar.png");
  const told = await shell(
    ...["convert", "/tmp/log/bar.png", "-crop", `${w}x${h}+${x}+${y}`],
    ...["+repage", "-depth", "8", "txt:-"],
  );
  const kinds = new Map<string, boolean>();
  for (const [, at, ...colour] of told.matchAll(
    /^(\d+,\d+): \((\d+),(\d+),(\d+)/gm,
  )) {
    const kind = KINDS.find((one) =>
      one.colour.every((part, nth) => Math.abs(part - Number(colour[nth])) < 8),
    );
    if (kind !== undefined) kinds.set(at!, kind.isBack);
  }
  // The bar has an 8 px inset. Read the flat edge inside the button's
  // 9 px corner radius and 12 px padding. At the curve the same edge
  // blends differently for Stop and Take it back.
  const column = w - 18;
  const buttons: Button[] = [];
  for (let top = 0; top < h!; top += 1) {
    const isBack = kinds.get(`${column},${top}`);
    if (isBack === undefined) continue;
    let bottom = top;
    while (kinds.get(`${column},${bottom + 1}`) === isBack) bottom += 1;
    // Above the words, where the button is of one colour.
    const row = top + 5;
    let [left, right] = [column, column];
    while (kinds.get(`${left - 1},${row}`) === isBack) left -= 1;
    while (kinds.get(`${right + 1},${row}`) === isBack) right += 1;
    // Extend past the curves at mid-height, clear of the label on both sides.
    const middle = Math.floor((top + bottom) / 2);
    while (kinds.get(`${left - 1},${middle}`) === isBack) left -= 1;
    while (kinds.get(`${right + 1},${middle}`) === isBack) right += 1;
    if (bottom - top > 12)
      buttons.push({
        ...{ left: left + x!, right: right + x!, isBack },
        ...{ top: top + y!, bottom: bottom + y! },
      });
    top = bottom;
  }
  return { frame: `${w}x${h} at ${x},${y}`, buttons };
};
const placeOf = ({ left, right, top, bottom }: Button): string =>
  `${left} to ${right}, ${top} to ${bottom}`;

export const barStays = async ({
  one,
  two,
  windows,
  goesOn,
  check,
}: {
  readonly one: Tendy;
  readonly two: Tendy;
  readonly windows: Windows;
  /** The person says that a Tendy they stopped may go on. */
  readonly goesOn: (tendy: Tendy) => void;
  readonly check: Check;
}): Promise<void> => {
  const [call, calls] = [callsOf(one), callsOf(two)];
  /** What a Tendy does from behind, with words of every length on the bar. */
  const steps: readonly (readonly [string, () => Promise<unknown>])[] = [
    ["the windows", () => call("windows", {})],
    ["a look", () => look(one, windows.gtk)],
    ["a look at another", () => look(one, windows.electron)],
    [
      "a value",
      async () =>
        call("set", {
          window: windows.gtk,
          element: (await look(one, windows.gtk)).row('"Volume"'),
          value: "30",
        }),
    ],
    ["the windows again", () => call("windows", {})],
  ];
  /** Lets the second one leave the bar, which keeps a Tendy for some seconds. */
  const alone = async (): Promise<void> => {
    await calls("giveBack", {});
    await Bun.sleep(5_000);
  };
  await check(
    "the bar and its buttons stay where they are, whatever it says, with one Tendy and with two",
    async () => {
      const wrong: string[] = [];
      await alone();
      await call("windows", {});
      await Bun.sleep(300);
      const first = await barNow();
      const [stop] = first.buttons;
      if (first.buttons.length !== 1 || stop === undefined || stop.isBack)
        return `at first: ${JSON.stringify(first)}`;
      for (const [what, does] of steps) {
        await does();
        await Bun.sleep(150);
        const now = await barNow();
        if (
          now.frame !== first.frame ||
          now.buttons.map(placeOf).join() !== placeOf(stop)
        )
          wrong.push(
            `after ${what}: ${now.frame}, ${now.buttons.map(placeOf).join(" and ")}`,
          );
      }
      for (const why of [
        "a",
        "filling in the delivery address of the order that was placed yesterday evening, for the third time",
      ]) {
        await call("takeOver", { why });
        await Bun.sleep(400);
        const now = await barNow();
        const [back] = now.buttons;
        const holdsStop =
          back !== undefined &&
          back.isBack &&
          back.left <= stop.left &&
          back.right === stop.right &&
          back.top === stop.top &&
          back.bottom === stop.bottom;
        if (now.frame !== first.frame || !holdsStop)
          wrong.push(
            `after a takeover: ${now.frame}, ${now.buttons.map(placeOf).join(" and ")}`,
          );
        await call("giveBack", {});
        await Bun.sleep(300);
      }
      await call("windows", {});
      await calls("windows", {});
      await Bun.sleep(300);
      const both = await barNow();
      const [upper, lower] = both.buttons;
      if (
        both.buttons.length !== 2 ||
        placeOf(upper!) !== placeOf(stop) ||
        lower!.left !== stop.left ||
        lower!.right !== stop.right ||
        lower!.top <= stop.bottom
      )
        wrong.push(
          `with two: ${both.frame}, ${both.buttons.map(placeOf).join(" and ")}`,
        );
      note(
        `       the bar is ${first.frame}, and Stop is ${placeOf(stop)}. With two it is ${both.frame}`,
      );
      return (
        wrong.length === 0 ||
        `it was ${first.frame}, ${placeOf(stop)}; ${wrong.join("; ")}`
      );
    },
  );
  await check(
    "a press on Stop counts while the words on the bar change without a pause",
    async () => {
      const wrong: string[] = [];
      await alone();
      for (let round = 1; round <= 8; round += 1) {
        const heard = says(await call("windows", {})).slice(0, 160);
        await Bun.sleep(300);
        const [stop] = (
          await barNow().catch((error: unknown) => {
            throw new Error(
              `round ${round}: ${String(error)}, and the Tendy heard ${heard}`,
            );
          })
        ).buttons;
        if (stop === undefined) return `round ${round}: no button`;
        const at = [stop.left + stop.right, stop.top + stop.bottom];
        const began = performance.now();
        const pressing = hand(
          "click",
          ...at.map((sum) => String(Math.round(sum / 2))),
        );
        let ms: number | null = null;
        for (
          let nth = 0;
          ms === null && performance.now() - began < 2_000;
          nth += 1
        ) {
          const answer: Answer = await (nth % 2 === 0
            ? call("windows", {})
            : call("look", { window: windows.gtk }));
          if (/pressed Stop/.test(says(answer)))
            ms = Math.round(performance.now() - began);
        }
        await pressing;
        if (ms === null || ms > 1_000)
          wrong.push(`round ${round}: ${ms ?? "never"} ms`);
        goesOn(one);
        await Bun.sleep(200);
      }
      return wrong.length === 0 || wrong.join("; ");
    },
  );
};
