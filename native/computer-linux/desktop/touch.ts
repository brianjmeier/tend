import { readFileSync } from "node:fs";

import type { Answer } from "tend";

import {
  callsOf,
  look,
  logged,
  note,
  says,
  SCALE,
  shell,
  type Check,
  type Tendy,
} from "./tend";

/**
 * What the person does with a pen, a finger or a mouse, which a real X server tells of in three ways. Each has to stop a Tendy, and
 * each is the person's own switch, after which the keyboard stays where they brought it. Xvnc knows no finger, so this runs on
 * a server of its own, see images/touch.conf.
 *
 *   run.sh touch debian openbox     tries this alone
 */

const HANDS = ["mouse", "pen", "finger"] as const;
const person = (...words: readonly string[]): Promise<string> =>
  shell("python3", "/desk/hands.py", ...words);

const TYPED = "/tmp/log/typed.txt";
const UNDER = "/tmp/log/under.txt";
const presses = (): number =>
  (readFileSync(UNDER, "utf8").match(/ButtonPress|TouchBegin/g) ?? []).length;
/** The last window of that title, or null. */
const titled = async (title: string): Promise<number | null> => {
  const line = (await shell("wmctrl", "-l"))
    .split("\n")
    .filter((one) => one.endsWith(` ${title}`))
    .at(-1);
  return line === undefined ? null : Number(line.split(" ")[0]);
};
const placeOf = async (window: number): Promise<readonly [number, number]> => {
  const told = await shell("xdotool", "getwindowgeometry", String(window));
  const [, x, y] = /Position: (-?\d+),(-?\d+)/.exec(told) ?? [];
  return [Number(x), Number(y)];
};

export const byFinger = async ({
  tendy,
  window,
  button,
  goesOn,
  check,
}: {
  readonly tendy: Tendy;
  /** The probe qt, which opens its dialog as a window of its own. */
  readonly window: number;
  /** Where the bar's button is now. */
  readonly button: () => Promise<readonly [string, string]>;
  /** The person says that the Tendy may go on. */
  readonly goesOn: () => void;
  readonly check: Check;
}): Promise<void> => {
  const call = callsOf(tendy);
  const terminal = Bun.spawn(
    [
      ...["xterm", "-title", "Typed", "-geometry", "40x6+20+640", "-e", "sh"],
      ...["-c", `stty -icanon -echo; exec cat > ${TYPED}`],
    ],
    { stdout: "ignore", stderr: "ignore" },
  );
  await Bun.sleep(1500);
  await shell("xdotool", "windowmove", String(window), "640", "120");
  /** The person clicks into their terminal. */
  const isInTerminal = async (): Promise<string> => {
    await person("mouse", "120", "690");
    await Bun.sleep(500);
    return shell("xdotool", "getwindowfocus");
  };

  for (const by of HANDS)
    await check(
      `after a switch by ${by} to the window that a Tendy's app just opened, the keyboard stays there, and without one it goes back`,
      async () => {
        const wrong: string[] = [];
        for (const switches of [false, true]) {
          await shell("wmctrl", "-c", "Moss");
          await Bun.sleep(400);
          await look(tendy, window);
          const theirs = await isInTerminal();
          const act = call("menu", { window, path: ["File", "About"] });
          let opened: number | null = null;
          for (let tries = 0; tries < 200 && opened === null; tries += 1) {
            opened = await titled("Moss");
            await Bun.sleep(10);
          }
          if (opened === null) return "its dialog never came";
          await Bun.sleep(150);
          const [x, y] = await placeOf(opened);
          if (switches) await person(by, String(x + 30), String(y + 6));
          await act;
          await Bun.sleep(1200);
          const now = await shell("xdotool", "getwindowfocus");
          if ((now === theirs) === switches)
            wrong.push(
              `${switches ? "after it" : "without one"} ${now} has the keyboard, and the terminal is ${theirs}`,
            );
        }
        await shell("wmctrl", "-c", "Moss");
        return wrong.length === 0 || wrong.join("; ");
      },
    );

  // A window of the person's over the whole width, under the bar.
  const under = Bun.spawn(
    ["sh", "-c", `exec stdbuf -oL xev -name Under -event button > ${UNDER}`],
    { stdout: "ignore", stderr: "ignore" },
  );
  await Bun.sleep(800);
  await shell("wmctrl", "-r", "Under", "-e", "0,0,0,1280,110");
  await Bun.sleep(400);
  for (const isFront of [true, false])
    for (const by of HANDS)
      await check(
        `a ${by} on the bar's button ${isFront ? "takes the computer back" : "stops a Tendy in the background"} within a second, and the window under the bar gets nothing of it`,
        async () => {
          await isInTerminal();
          await person("mouse", "60", "60");
          const isUnder = presses();
          await isInTerminal();
          const rowOf = async (name: string): Promise<string> =>
            (await look(tendy, window)).row(`"${name}"`);
          if (isFront) {
            await call("takeOver", { why: "trying Stop" });
            await call("click", { window, element: await rowOf("Name") });
          } else {
            const element = await rowOf("Name");
            await call("type", { window, element, text: "7" });
          }
          await Bun.sleep(300);
          const before = presses();
          const at = await button();
          const began = performance.now();
          // The words on the bar change with each step, and the button moves with them. So it is pressed before anything else is asked.
          const pressing = person(by, ...at);
          if (!isFront) await pressing;
          let [ms, last]: [number | null, string] = [null, ""];
          while (ms === null && performance.now() - began < 2_500) {
            const answer: Answer = await call("windows", {});
            last = says(answer);
            if (/pressed Stop/.test(last))
              ms = Math.round(performance.now() - began);
            await Bun.sleep(20);
          }
          await pressing;
          const through = presses() - before;
          note(`       ${by}: ${ms ?? "never"} ms, with the hand's own time`);
          goesOn();
          if (ms === null) await call("giveBack", {});
          await Bun.sleep(300);
          if (isUnder === 0) return "the window under the bar hears nothing";
          return (
            (ms !== null && ms < 1_000 && through === 0) ||
            `${ms ?? "never"} ms, ${through} presses came through, ${last.slice(0, 160)}`
          );
        },
      );
  under.kill();
  await under.exited;

  await check(
    "a Tendy's click and drag arrive in what lies under the bar",
    async () => {
      const wrong: string[] = [];
      await shell("xdotool", "windowmove", String(window), "440", "-522");
      await call("takeOver", { why: "under the bar" });
      await call("click", { window, x: 200 * SCALE, y: 545 * SCALE });
      await look(tendy, window);
      for (let nth = 1; nth <= 3; nth += 1)
        for (const [tool, input] of [
          ["click", { x: 200, y: 545 }],
          ["drag", { x: 150, y: 545, toX: 250, toY: 548 }],
        ] as const) {
          const from = logged("qt").length;
          const answer = await call(tool, { window, ...input });
          await Bun.sleep(300);
          const came = logged("qt", from).map(({ what }) => what);
          if (!came.includes("press") || !came.includes("release"))
            wrong.push(
              `${tool} ${nth}: ${came.join() || "nothing came"}, ${says(answer).slice(0, 160)}`,
            );
        }
      await call("giveBack", {});
      return wrong.length === 0 || wrong.join("; ");
    },
  );
  terminal.kill();
};
