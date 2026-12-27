import { existsSync, readFileSync, rmSync } from "node:fs";

import {
  APPS,
  addAt,
  arrives,
  logged,
  look,
  note,
  says,
  shell,
  spread,
  type App,
  type Check,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * Where a click, a scroll and a drag at a point go while other windows get in the way. An app nobody allowed lies over the
 * point, or comes up there and goes again every few milliseconds, and the window itself is moved about.
 *
 *   run.sh races debian xfwm4 20     tries this alone, each thing 20 times
 */

/** Where the button is, the canvas to drag on, and the rows to scroll. */
const PLACES = {
  gtk: { click: [260, 48], drag: [150, 540], scroll: [200, 370] },
  qt: {
    get click() {
      const { x, y } = addAt("qt");
      return [x, y] as const;
    },
    drag: [150, 530],
    scroll: [200, 290],
  },
  electron: { click: [260, 45], drag: [150, 430], scroll: [200, 300] },
} as const;
const DOES = { click: "clicked", drag: "release", scroll: "scrolled" } as const;
type Tool = keyof typeof DOES;
const TOOLS = ["click", "scroll", "drag"] as const;
const RACES = "/tmp/log/races.jsonl";

/** Everything the two apps nobody allowed got from a pointer. */
const astray = (): number =>
  (existsSync(RACES) ? readFileSync(RACES, "utf8").split("\n").length - 1 : 0) +
  logged("secret").filter(({ what }) =>
    ["press", "release", "clicked", "scrolled", "changed"].includes(what),
  ).length;

const inputOf = (app: App, tool: Tool, round: number, count: 1 | 2) => {
  const [x, y] = PLACES[app][tool];
  return tool === "drag"
    ? { x, y, toX: x + 130, toY: y + 10 }
    : tool === "scroll"
      ? { x, y, direction: round % 2 === 0 ? "down" : "up", notches: 12 }
      : { x, y, count };
};

/** Tries one thing many times, and says what of it went to another app, or to another thing in this one. */
const tries = async (
  tendy: Tendy,
  app: App,
  tool: Tool,
  window: number,
  rounds: number,
  count: 1 | 2,
): Promise<{ readonly landed: number; readonly wrong: string | null }> => {
  const theirs = astray();
  let [landed, elsewhere, why, round] = [0, 0, "", 0];
  // One that never lands would show nothing, and a few can all meet the other window.
  for (; round < rounds || (landed === 0 && round < 5 * rounds); round += 1) {
    const from = logged(app).length;
    const answer = await tendy.call(
      `computer.${tool}` as never,
      { window, ...inputOf(app, tool, round, count) } as never,
    );
    if (answer.kind === "refused") why = says(answer).slice(0, 160);
    else if (await arrives(app, from, (one) => one.what === DOES[tool], 400))
      landed += 1;
    await Bun.sleep(60);
    elsewhere += logged(app, from).filter(
      ({ what }) =>
        ["clicked", "press", "changed", "scrolled"].includes(what) &&
        what !== DOES[tool] &&
        !(tool === "drag" && what === "press"),
    ).length;
  }
  const strays = astray() - theirs;
  return {
    landed,
    wrong:
      strays + elsewhere === 0
        ? null
        : `${tool}: ${strays} went to an app nobody allowed and ${elsewhere} to something else in the app, in ${round} tries, ${landed} landed ${why}`,
  };
};

const placeOf = async (window: number): Promise<readonly [number, number]> => {
  const told = await shell("xwininfo", "-id", String(window));
  const at = (one: string) =>
    Number(
      new RegExp(`Absolute upper-left ${one}:\\s+(-?\\d+)`).exec(told)?.[1],
    );
  return [at("X"), at("Y")];
};
const moves = async (window: number, x: number, y: number): Promise<void> => {
  await shell("xdotool", "windowmove", String(window), String(x), String(y));
};
const raises = async (window: number): Promise<void> => {
  await shell("xdotool", "windowactivate", "--sync", String(window));
  await Bun.sleep(300);
};

type Tries = {
  readonly tendy: Tendy;
  readonly windows: Windows;
  readonly secret: number;
  readonly rounds: number;
  readonly check: Check;
};

export const racesBehind = async ({
  tendy,
  windows,
  secret,
  rounds,
  check,
}: Tries): Promise<void> => {
  for (const app of APPS) {
    const window = windows[app];
    await check(
      `${app}: from behind, an app nobody allowed that lies on top gets no click, scroll or drag`,
      async () => {
        await moves(window, 60, 160);
        // Over each of the points, and not over the whole window, since nothing can be aimed at in one that is not seen.
        await moves(secret, 100, 160);
        await raises(secret);
        await look(tendy, window);
        const all = [];
        for (const tool of TOOLS)
          all.push(await tries(tendy, app, tool, window, 3, 1));
        return all.flatMap(({ wrong }) => wrong ?? []).join("; ") || true;
      },
    );
    await check(
      `${app}: a click lands nowhere else while the window moves about`,
      async () => {
        const back = Bun.spawn([
          "bash",
          "-c",
          `while :; do xdotool windowmove ${window} 300 220; xdotool windowmove ${window} 60 160; done`,
        ]);
        const { wrong } = await tries(tendy, app, "click", window, rounds, 1);
        back.kill();
        await Bun.sleep(300);
        return wrong ?? true;
      },
    );
  }
  await moves(secret, 760, 200);
  await spread(windows);
};

/** Needs a Tendy that has taken over. */
export const racesInFront = async ({
  tendy,
  windows,
  rounds,
  check,
}: Tries): Promise<void> => {
  for (const app of APPS)
    await check(
      `${app}: in front, an app nobody allowed that comes up over the point gets no click, scroll or drag`,
      async () => {
        const window = windows[app];
        await moves(window, 60, 160);
        await raises(window);
        await look(tendy, window);
        const [left, top] = await placeOf(window);
        const all = [];
        for (const tool of TOOLS) {
          const [x, y] = PLACES[app][tool];
          rmSync(RACES, { force: true });
          const comes = Bun.spawn(
            [
              ...["python3", "/desk/races.py"],
              ...[left + x, top + y].map(String),
              ...[RACES, "3", "60"],
            ],
            { stderr: "ignore" },
          );
          await Bun.sleep(1_000);
          all.push(await tries(tendy, app, tool, window, rounds, 2));
          comes.kill();
          await Bun.sleep(200);
        }
        const wrong = all.flatMap((one) => one.wrong ?? []);
        if (wrong.length > 0) return wrong.join("; ");
        const landed = all.map((one) => one.landed);
        note(
          `       ${app}, ${TOOLS.join(", ")} while another one comes and goes: ${landed.join(", ")} landed, of ${rounds} tries or more`,
        );
        return landed.every((one) => one > 0) || `landed: ${landed.join(", ")}`;
      },
    );
  await spread(windows);
};
