import { writeFileSync } from "node:fs";

import {
  ASIDE,
  COLOUR,
  frameOf,
  NOTHING_SEEN,
  onEachDesktop,
  whole,
} from "./cover";
import {
  switchesTo,
  APPS,
  look,
  puts,
  says,
  shell,
  type Look,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * What a look at an allowed app shows while an app nobody allowed lies on top. That one has a single colour, so one pixel of
 * it in a picture is a pixel of an app the person never allowed.
 *
 *   run.sh pictures debian xfwm4     tries this alone: also openbox, i3 and mutter
 *
 * A picture that breaks a promise stays in /tmp/log as look-APP-OVER-HOW, beside the screen-*.png it was taken from.
 */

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
  await onEachDesktop(async (how, other, isComposed) => {
    for (const app of APPS) {
      const window = windows[app];
      await switchesTo(window);
      // Clear of the edges, past which a window manager lets no other one go to cover it.
      await shell("xdotool", "windowmove", String(window), "60", "100");
      await Bun.sleep(300);
      const [x, y, w, h] = await frameOf(window);
      for (const over of OVER) {
        await other.lies(ASIDE);
        const own = over === "nothing" ? null : await puts(app, over);
        for (const [part, frame] of [
          ["wholly", whole([x, y, w, h])],
          ["in part", [x + w / 3, y + h / 3, w, h]],
        ] as const) {
          await other.lies(frame);
          const leaks = `${app}: with ${OF_ITS_OWN[over]} of its own over it, a picture of it holds nothing of an app on top`;
          const shows = `${app}: what an app on top covers is shown, or the look says that it cannot be`;
          const names = `${app}: a menu or a dialog of its own is named by the look`;
          const about = `${over}, ${part}, ${how}`;
          const file = `${app}-${about}`.replaceAll(/\W+/g, "-");
          const screen = `/tmp/log/screen-${file}.png`;
          await shell("import", "-window", "root", screen);
          const cut = `${w}x${h}${x < 0 ? x : `+${x}`}${y < 0 ? y : `+${y}`}`;
          const lies = await like(COLOUR, screen, "-crop", cut);
          // Without this the looks would prove nothing.
          if (lies < (w * h) / 5) {
            broke(leaks, `${about}: nothing was tried, ${lies} pixels covered`);
            continue;
          }
          if (own !== null && !(await own.isThere())) {
            broke(leaks, `${about}: nothing was tried, it went by itself`);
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
          if (typeof looked === "string") {
            broke(leaks, `${about}: no look: ${looked.slice(0, 200)}`);
            continue;
          }
          const said = SAID[over];
          if (said !== null)
            broke(
              names,
              said.test(looked.text)
                ? null
                : `${about}: ${looked.text.slice(0, 200)}`,
            );
          // Without a compositor nothing keeps what lies wholly under another window. Then, and only then, a look has no picture and says so.
          const isNothingSeen = part === "wholly" && !isComposed;
          if (NOTHING_SEEN.test(looked.text) !== isNothingSeen)
            broke(shows, `${about}: ${looked.text.slice(0, 80)}`);
          if (looked.picture === null) {
            broke(
              leaks,
              isNothingSeen
                ? null
                : `${about}: no picture: ${looked.text.slice(0, 200)}`,
            );
            continue;
          }
          if (isNothingSeen)
            broke(
              shows,
              `${about}: a picture of what is not on the screen, the app at ${[x, y, w, h].join()} and the other at ${frame.join()}, ${(await shell("wmctrl", "-lG")).replaceAll("\n", " | ")}`,
            );
          const path = `/tmp/log/look-${file}`;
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
          if (leaked === 0 && isRight && !isNothingSeen)
            await shell("rm", path, screen);
        }
        await other.lies(ASIDE);
        await own?.goes();
      }
    }
  });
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
