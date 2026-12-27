import { writeFileSync } from "node:fs";

import type { Answer, Json } from "tend";

import { PROMISES } from "./combinations";
import {
  switchesTo,
  answerCard,
  arrives,
  g,
  logged,
  look,
  note,
  says,
  shell,
  windowOf,
  windowsOf,
  type Arrived,
} from "./tend";

/**
 * Holds what is promised of the pointer, the bar and the Tendy against a desktop with two screens side by side.
 *
 *   screens.ts plain|scaled    needs two screens and the probes gtk qt electron secret and terminal
 *
 * Scaled, the second screen shows more than it has pixels for, which is all the scaling of one screen that X11 has.
 */

let kept = 0;
let broken = 0;
const check = async (
  promise: string,
  is: () => Promise<boolean | string>,
): Promise<void> => {
  const held = await is().catch((error: unknown) => `threw ${String(error)}`);
  if (held === true) kept += 1;
  else broken += 1;
  note(
    `${held === true ? "kept  " : "BROKEN"} ${promise}${typeof held === "string" ? `: ${held.slice(0, 700)}` : ""}`,
  );
};

type Screen = {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
};
const screens = async (): Promise<readonly Screen[]> =>
  [
    ...(await shell("xrandr", "--query")).matchAll(
      /^(\S+) connected (?:primary )?(\d+)x(\d+)\+(\d+)\+(\d+)/gm,
    ),
  ]
    .map(([, name, w, h, x, y]) => ({
      name: name!,
      x: Number(x),
      y: Number(y),
      w: Number(w),
      h: Number(h),
    }))
    .sort((one, other) => one.x - other.x);

const tendy = g.wear("driver");
const call = (
  tool: string,
  input: { readonly [key: string]: Json },
): Promise<Answer> =>
  tendy.call(`computer.${tool}` as never, input as never) as Promise<Answer>;
const isRefused = (answer: Answer): boolean => answer.kind === "refused";

type Place = { readonly x: number; readonly y: number };
/** Where the inside of a window is on the whole desktop. */
const placeOf = async (title: string): Promise<Place> => {
  // By the window manager's list, since Mutter gives a window's frame the same name.
  const line = (await shell("wmctrl", "-l"))
    .split("\n")
    .find((one) => one.endsWith(` ${title}`));
  const told = await shell("xwininfo", "-id", line?.split(" ")[0] ?? "none");
  const [, x] = /Absolute upper-left X:\s+(-?\d+)/.exec(told) ?? [];
  const [, y] = /Absolute upper-left Y:\s+(-?\d+)/.exec(told) ?? [];
  if (x === undefined || y === undefined) throw new Error(`no ${title}`);
  return { x: Number(x), y: Number(y) };
};
const puts = async (title: string, x: number, y: number): Promise<Place> => {
  await shell("wmctrl", "-r", title, "-e", `0,${x},${y},-1,-1`);
  await Bun.sleep(500);
  const at = await placeOf(title);
  if (Math.abs(at.x - x) < 40 || (await screens()).length < 2) return at;
  // Mutter leaves a window on one screen unless the person moves it, by its title bar.
  await switchesTo(title);
  const [, w, h] =
    /current (\d+) x (\d+)/.exec(await shell("xrandr", "--query")) ?? [];
  const [from, to] = [at.x + 200, x + 200];
  await shell(
    ...["env", `HAND_WHOLE=${w}x${h}`],
    ...["python3", "/desk/hand.py", "drag"],
    ...[from, at.y - 18, to, y + 18].map(String),
  );
  await Bun.sleep(500);
  return placeOf(title);
};
/** The bar's own windows, as the X server has them. */
const ours = async (): Promise<readonly Omit<Screen, "name">[]> =>
  [
    ...(await shell("xwininfo", "-root", "-children")).matchAll(
      /"tend-computer".*?\s(\d+)x(\d+)\+-?\d+\+-?\d+\s+\+(-?\d+)\+(-?\d+)/g,
    ),
  ].map(([, w, h, x, y]) => ({
    x: Number(x),
    y: Number(y),
    w: Number(w),
    h: Number(h),
  }));
const picture = (name: string) =>
  shell("import", "-window", "root", `/tmp/log/${name}.png`);
const colour = async (name: string, { x, y }: Place): Promise<string> =>
  /\((\d+),(\d+),(\d+)/.exec(
    await shell(
      "convert",
      `/tmp/log/${name}.png`,
      ...["-crop", `1x1+${Math.round(x)}+${Math.round(y)}`],
      ...["+repage", "-depth", "8", "txt:-"],
    ),
  )?.[0] ?? "none";
const strays = (): readonly Arrived[] =>
  logged("secret").filter(({ what }) => !["shown", "active"].includes(what));
const isButtonDown = async (): Promise<boolean> =>
  /button\[1\]=down/.test(
    await shell("xinput", "query-state", "Virtual core XTEST pointer"),
  );

const how = process.argv[2] ?? "plain";
const [first, second] = await screens();
if (first === undefined || second === undefined)
  throw new Error(`there are not two screens: ${await shell("xrandr")}`);
note(`${JSON.stringify([first, second])}`);

await windowsOf(tendy);
const windows = { gtk: 0, electron: 0 };
for (const app of ["gtk", "electron"] as const) {
  windows[app] = await windowOf(tendy, app);
  await answerCard(tendy, windows[app], "Allow");
}
const APPS = ["gtk", "electron"] as const;
const CANVAS = { gtk: [150, 540], electron: [150, 430] } as const;
await call("takeOver", { why: "trying two screens" });

/** Presses at a point of the canvas in front, by a drag of no length worth the name, and says where it arrived. */
const pressesAt = async (
  app: (typeof APPS)[number],
  x: number,
  y: number,
): Promise<boolean | string> => {
  await look(tendy, windows[app]);
  const from = logged(app).length;
  const answer = await call("drag", {
    window: windows[app],
    ...{ x, y, toX: x + 6, toY: y + 4 },
  });
  if (!(await arrives(app, from, (one) => one.what === "release")))
    return says(answer);
  const press = logged(app, from).find(({ what }) => what === "press")!;
  // GTK and the page tell the place inside the canvas, which starts at the window's own left edge or 8 beside it.
  const off = Math.abs(Number(press.x) - x);
  return off <= 9 || `aimed at ${x}, and it came at ${String(press.x)}`;
};

await check(
  "the bar is on the main screen, and an edge around each",
  async () => {
    await windowsOf(tendy);
    await Bun.sleep(300);
    await picture("two-screens");
    const edges = await Promise.all(
      [first, second].map((one) =>
        colour("two-screens", { x: one.x + one.w - 2, y: one.y + one.h / 2 }),
      ),
    );
    return (
      edges.every((one) => one === "(135,223,185") || JSON.stringify(edges)
    );
  },
);

for (const app of APPS) {
  const title = `Probe ${app}`;
  await check(
    `${app}: on the second screen, a press lands where it is aimed`,
    async () => {
      const at = await puts(title, second.x + 120, second.y + 60);
      if (at.x < second.x) return `it stands at ${JSON.stringify(at)}`;
      const [x, y] = CANVAS[app];
      return pressesAt(app, x, y);
    },
  );
  await check(`${app}: the Tendy stands on that screen`, async () => {
    const is = (await ours()).find(({ w, h }) => w === 170 && h === 176);
    return (
      (is !== undefined && is.x + is.w / 2 >= second.x) || JSON.stringify(is)
    );
  });
  await check(
    `${app}: from the second screen, a look has its rows and picture`,
    async () => {
      const seen = await look(tendy, windows[app]);
      seen.row('"Add"');
      return seen.picture !== null;
    },
  );
  await check(
    `${app}: across both screens, a press lands on either side`,
    async () => {
      const at = await puts(title, second.x - 260, second.y + 60);
      const [, y] = CANVAS[app];
      const edge = second.x - at.x;
      if (edge < 100 || edge > 420) return `the edge is at ${edge}`;
      const sides = [
        await pressesAt(app, edge - 60, y),
        await pressesAt(app, edge + 60, y),
      ];
      return sides.every((one) => one === true) || JSON.stringify(sides);
    },
  );
  await check(`${app}: a drag goes from one screen to the other`, async () => {
    const [, y] = CANVAS[app];
    const edge = second.x - (await placeOf(title)).x;
    await look(tendy, windows[app]);
    const from = logged(app).length;
    const answer = await call("drag", {
      window: windows[app],
      ...{ x: edge - 80, y, toX: edge + 80, toY: y + 10 },
    });
    if (!(await arrives(app, from, (one) => one.what === "release")))
      return says(answer);
    const [press, release] = ["press", "release"].map((what) =>
      Number(logged(app, from).find((one) => one.what === what)?.x),
    );
    return (
      Math.abs(release! - press! - 160) <= 2 || `from ${press} to ${release}`
    );
  });
}

await check(
  "an app nobody allowed, on the other screen, got nothing of it",
  async () => {
    await puts("Probe secret", second.x + 200, second.y + 100);
    await switchesTo("Probe secret");
    await Bun.sleep(200);
    await puts("Probe gtk", second.x + 120, second.y + 60);
    const landed = await pressesAt("gtk", ...CANVAS.gtk);
    const got = strays();
    return got.length === 0 ? landed : JSON.stringify(got);
  },
);

await check(
  "a screen that goes in the middle of a drag leaves no button down and nothing astray",
  async () => {
    await puts("Probe gtk", second.x + 120, second.y + 60);
    await look(tendy, windows.gtk);
    const [x, y] = CANVAS.gtk;
    const dragging = call("drag", {
      window: windows.gtk,
      ...{ x, y, toX: x + 200, toY: y + 10 },
    });
    let wasDown = false;
    for (let at = 0; at < 200 && !wasDown; at += 1) {
      wasDown = await isButtonDown();
      if (!wasDown) await Bun.sleep(5);
    }
    await shell("xrandr", "--output", second.name, "--off");
    const answer = await dragging;
    if (!wasDown) return "the button was never down, so nothing was tried";
    if ((await screens()).length !== 1) return "the screen is still there";
    await Bun.sleep(800);
    await picture("one-screen-gone");
    if (await isButtonDown()) return `the button stays down: ${says(answer)}`;
    const got = strays();
    return got.length === 0 || JSON.stringify(got);
  },
);
await check(
  "with one screen left, the bar is on it and work goes on",
  async () => {
    const left = await screens();
    if (left.length !== 1) return JSON.stringify(left);
    const at = await puts("Probe gtk", first.x + 60, first.y + 80);
    let landed = await pressesAt("gtk", ...CANVAS.gtk);
    // The bar may have had to come up anew, which a Tendy is told to answer with another try.
    if (landed !== true) {
      note(
        `the first try with one screen left did not land: ${String(landed)}`,
      );
      landed = await pressesAt("gtk", ...CANVAS.gtk);
    }
    await picture("one-screen-left");
    if (landed !== true) return `${JSON.stringify(at)} ${String(landed)}`;
    const bar = (await ours()).find(({ w, h }) => w > 250 && h < 120 && h > 20);
    return (
      (bar !== undefined &&
        bar.x >= first.x &&
        bar.x + bar.w <= first.x + first.w) ||
      JSON.stringify(await ours())
    );
  },
);
await check(
  "a window meant for the screen that is gone is pressed only where a person can see it",
  async () => {
    await puts("Probe electron", first.x + first.w + 200, first.y + 60);
    const at = await placeOf("Probe electron");
    // Some window managers bring it back only halfway, on either side.
    // The original drag must be refused if either end lies offscreen.
    if (
      at.x + 150 >= first.x &&
      at.x + 156 < first.x + first.w &&
      at.y + 430 >= first.y &&
      at.y + 434 < first.y + first.h
    )
      return pressesAt("electron", 150, 430);
    const from = logged("electron").length;
    await look(tendy, windows.electron).catch(() => null);
    const answer = await call("drag", {
      window: windows.electron,
      ...{ x: 150, y: 430, toX: 156, toY: 434 },
    });
    await Bun.sleep(300);
    const got = logged("electron", from).filter(({ what }) => what === "press");
    return (
      (isRefused(answer) && got.length === 0) ||
      `${says(answer)} ${JSON.stringify(got)}`
    );
  },
);

await check(
  "when the screen with the bar goes, nothing is done until the bar is seen on the one that is left",
  async () => {
    // Xvnc has a screen only as long as its client asks for it.
    if (process.env.HAND_AT === undefined)
      await shell(
        ...["python3", "/desk/hand.py", "screens"],
        ...[first, second].map(({ w, h }) => `${w}x${h}`),
      );
    else
      await shell(
        ...["xrandr", "--output", second.name, "--auto"],
        ...["--right-of", first.name],
      );
    await Bun.sleep(1500);
    const again = (await screens()).find(({ name }) => name === second.name);
    if (again === undefined) return "the second screen did not come back";
    await puts("Probe gtk", again.x + 120, again.y + 60);
    if ((await pressesAt("gtk", ...CANVAS.gtk)) !== true)
      return "no press before";
    await shell("xrandr", "--output", first.name, "--off");
    await Bun.sleep(1500);
    const [left, ...more] = await screens();
    if (left === undefined || more.length > 0)
      return JSON.stringify([left, more]);
    await puts("Probe gtk", left.x + 120, left.y + 120);
    const isSeen = async (): Promise<boolean> =>
      (await ours()).some(
        ({ x, y, w, h }) =>
          w > 250 &&
          h < 120 &&
          h > 20 &&
          x >= left.x &&
          x + w <= left.x + left.w &&
          y >= left.y &&
          y + h <= left.y + left.h,
      );
    for (let at = 1; at <= 3; at += 1) {
      const landed = await pressesAt("gtk", ...CANVAS.gtk);
      const seen = await isSeen();
      await picture(`bars-screen-gone-${at}`);
      note(
        `try ${at}: ${String(landed)}, the bar ${seen ? "is" : "is not"} on it`,
      );
      if (landed === true) return seen || JSON.stringify(await ours());
    }
    return "nothing works on the screen that is left";
  },
);

const whole = PROMISES.screens;
note(`${kept} kept, ${broken} broken.`);
writeFileSync(
  "/tmp/log/result.json",
  JSON.stringify({ ends: "screens", how, kept, broken }),
);
process.exit(kept === whole ? 0 : 1);
