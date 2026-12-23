import { writeFileSync } from "node:fs";

import { look, says, shell, type Look, type Tendy } from "./tend";

/**
 * What a look at an allowed app shows while an app nobody allowed lies on top. That one has a single colour which nothing
 * else on the desktop has, so one pixel of it in a picture is a pixel of an app the person never allowed.
 *
 *   run.sh pictures debian xfwm4     tries this alone: also openbox, i3 and mutter
 *
 * A picture that breaks a promise stays in /tmp/log as look-APP-OVER-HOW, beside the screen-*.png it was taken from.
 */

const APPS = ["gtk", "qt", "electron"] as const;
type App = (typeof APPS)[number];
export type Windows = Readonly<Record<App, number>>;
/** What the app itself has over its window. */
const OVER = ["nothing", "menu", "dialog", "tooltip", "second"] as const;
const OF_ITS_OWN = {
  nothing: "nothing",
  menu: "a menu",
  dialog: "a dialog",
  tooltip: "a tooltip",
  second: "a second window",
} as const;
/** What the look says of it, since its picture is of the one window alone. */
const SAID = {
  nothing: null,
  menu: /A menu or a list of this app is open/,
  dialog: /A dialog of this app, "Moss", lies over the window/,
  tooltip: null,
  second: null,
} as const;

const COLOUR = "#fe01d3";
/** How many pixels of a picture have a colour, or one that a compressed picture makes of it. */
const like = async (
  colour: string,
  ...picture: readonly string[]
): Promise<number> =>
  Number(
    await shell(
      ...["convert", ...picture, "-alpha", "off", "-fuzz", "8%"],
      // Two steps, so that no other colour ends as the one that is counted.
      ...["-fill", "#0000ff", "+opaque", colour, "-fuzz", "0"],
      ...["-fill", "white", "+opaque", "#0000ff"],
      ...["-fill", "black", "-opaque", "#0000ff"],
      ...["-format", "%[fx:round(mean*w*h)]", "info:"],
    ),
  );

const manager = async (): Promise<string> => {
  const root = await shell("xprop", "-root", "_NET_SUPPORTING_WM_CHECK");
  const id = /(0x[0-9a-f]+)/.exec(root)?.[1] ?? "none";
  const name = await shell("xprop", "-id", id, "_NET_WM_NAME");
  return /= "(.*)"/.exec(name)?.[1] ?? "";
};
const PICOM = ["picom", "--backend", "xrender", "--config", "/dev/null"];
const XFWM4 = ["xfconf-query", "-c", "xfwm4", "-p", "/general/use_compositing"];
/** Each way this desktop can put its windows on the screen, by whether a compositor does. Mutter is always its own. */
const composed = async (): Promise<
  ReadonlyMap<boolean, () => Promise<unknown>>
> => {
  switch (await manager()) {
    case "Xfwm4": {
      const set = (on: boolean) =>
        shell(...XFWM4, "-n", "-t", "bool", "-s", String(on));
      return new Map([
        [false, () => set(false)],
        [true, () => set(true)],
      ]);
    }
    case "Openbox":
    case "i3":
      return new Map([
        [false, async () => {}],
        [
          true,
          async () => {
            Bun.spawn(PICOM, { stdout: "ignore", stderr: "ignore" });
          },
        ],
      ]);
    default:
      return new Map([[true, async () => {}]]);
  }
};

type Frame = readonly [x: number, y: number, w: number, h: number];
const frameOf = async (window: number): Promise<Frame> => {
  const told = await shell("xwininfo", "-id", String(window));
  const read = (words: string): number =>
    Number(new RegExp(`${words}:\\s+(-?\\d+)`).exec(told)?.[1]);
  const frame = [
    read("Absolute upper-left X"),
    read("Absolute upper-left Y"),
    read("Width"),
    read("Height"),
  ] as const;
  if (frame.some(Number.isNaN)) throw new Error(`no window ${window}: ${told}`);
  return frame;
};

/** The app nobody allowed, which lies where it is told to, above everything. */
const flood = (isComposed: boolean) => {
  const runs = Bun.spawn(["python3", "/desk/flood.py"], {
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
  });
  const said = runs.stdout.getReader();
  return {
    lies: async (...at: Frame): Promise<void> => {
      runs.stdin.write(`${at.map(Math.round).join(" ")}\n`);
      await runs.stdin.flush();
      const read = new TextDecoder().decode((await said.read()).value).trim();
      if (read !== `there ${isComposed}`)
        throw new Error(`with a compositor: ${isComposed}, and it is ${read}`);
    },
    goes: async (): Promise<void> => {
      runs.kill();
      await runs.exited;
    },
  };
};

const seen = async (): Promise<number> =>
  (await shell("xdotool", "search", "--onlyvisible", "--name", "")).split("\n")
    .length;
/** Has an app put that over its own window, or take away what it has there. */
const puts = async (app: App, over: string): Promise<void> => {
  const before = await seen();
  writeFileSync(`/tmp/log/${app}.do`, over);
  for (let tries = 0; tries < 60; tries++) {
    await Bun.sleep(50);
    const now = await seen();
    if (over === "" ? now < before : now > before) return Bun.sleep(150);
  }
  throw new Error(
    `${app} never ${over === "" ? "took it away" : `had ${over}`}`,
  );
};

/** Looks at every app with everything over it, and gives each promise with what broke it. */
export const pictures = async (
  tendy: Tendy,
  windows: Windows,
): Promise<ReadonlyMap<string, readonly string[]>> => {
  const promises = new Map<string, string[]>();
  const broke = (promise: string, why: string | null): void => {
    const all = promises.get(promise) ?? [];
    promises.set(promise, why === null ? all : [...all, why]);
  };
  for (const [isComposed, change] of await composed()) {
    const how = `with${isComposed ? "" : "out"} a compositor`;
    await change();
    await Bun.sleep(1500);
    const other = flood(isComposed);
    for (const app of APPS) {
      const window = windows[app];
      await shell("wmctrl", "-i", "-a", String(window));
      const alone = await frameOf(window);
      for (const over of OVER) {
        await other.lies(0, 0, 10, 10);
        if (over !== "nothing") await puts(app, over);
        const [x, y, w, h] = alone;
        for (const [part, frame] of [
          ["wholly", [x - 10, y - 10, w + 20, h + 20]],
          ["in part", [x + w / 3, y + h / 3, w, h]],
        ] as const) {
          await other.lies(...frame);
          const leaks = `${app}: with ${OF_ITS_OWN[over]} of its own over it, a picture of it holds nothing of an app on top`;
          const shows = `${app}: what an app on top covers is shown, or the look says that it cannot be`;
          const names = `${app}: a menu or a dialog of its own is named by the look`;
          const about = `${over}, ${part}, ${how}`;
          const name = `${app}-${about}`.replaceAll(/\W+/g, "-");
          const screen = `/tmp/log/screen-${name}.png`;
          await shell("import", "-window", "root", screen);
          const cut = `${w}x${h}${x < 0 ? x : `+${x}`}${y < 0 ? y : `+${y}`}`;
          const lies = await like(COLOUR, screen, "-crop", cut);
          // Without this the looks would prove nothing.
          if (lies < (w * h) / 5) {
            broke(leaks, `${about}: nothing was tried, ${lies} pixels covered`);
            continue;
          }
          const looked: Look | string = await look(tendy, window).catch(String);
          // Electron does not say what its dialog is, which could show files, so nothing of the app is seen then.
          const isShut =
            app === "electron" &&
            over === "dialog" &&
            /Open or Save panel/.test(String(looked));
          if (isShut) {
            broke(leaks, null);
            continue;
          }
          if (typeof looked === "string" || looked.picture === null) {
            const why = typeof looked === "string" ? looked : looked.text;
            broke(leaks, `${about}: no picture: ${why.slice(0, 200)}`);
            continue;
          }
          const path = `/tmp/log/look-${name}`;
          writeFileSync(path, Buffer.from(looked.picture, "base64"));
          const leaked = await like(COLOUR, path);
          broke(
            leaks,
            leaked === 0 ? null : `${about}: ${leaked} pixels of the other app`,
          );
          const plain =
            (await like("#808080", path)) + (await like("#000", path));
          const isTold = looked.text.includes("The grey parts of the picture");
          const isRight = plain > lies / 2 ? isTold : plain > 2_000 || !isTold;
          broke(
            shows,
            isRight
              ? null
              : `${about}: ${plain} pixels are plain, told: ${isTold}`,
          );
          const said = SAID[over];
          if (said !== null)
            broke(
              names,
              said.test(looked.text)
                ? null
                : `${about}: ${looked.text.slice(0, 200)}`,
            );
          if (leaked === 0 && isRight) await shell("rm", path, screen);
        }
        if (over !== "nothing") {
          await other.lies(0, 0, 10, 10);
          await puts(app, "");
        }
      }
    }
    await other.goes();
  }
  await shell("pkill", "-x", "picom");
  return promises;
};

/** Whether the only window this desktop ever had can be looked at. Xfwm4 lists no windows by their order until then. */
export const isAloneSeen = async (
  tendy: Tendy,
  window: number,
): Promise<boolean | string> => {
  const open = (await shell("wmctrl", "-l")).split("\n");
  const answer = await tendy.call("computer.look", { window });
  return (
    (answer.kind === "done" && says(answer).includes("image")) ||
    `${says(answer).slice(0, 300)}, with these open: ${open.join("; ")}`
  );
};
