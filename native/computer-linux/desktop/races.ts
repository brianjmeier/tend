import { existsSync, readFileSync, rmSync } from "node:fs";

import {
  answerCard,
  arrives,
  g,
  logged,
  look,
  note,
  says,
  shell,
  windowOf,
  type Arrived,
} from "./tend";

/**
 * Counts where a click, a scroll and a drag at a point go while other windows get in the way.
 *
 *   run.sh races debian xfwm4 [rounds] [front]    with that word only what is done in front
 *
 * An app nobody allowed lies over the point, or comes up there and goes again every few milliseconds. The window
 * itself is moved about as well. Nothing may ever reach that app, however often it is tried.
 */

const APPS = ["gtk", "qt", "electron"] as const;
type App = (typeof APPS)[number];
/** Where the button is, the canvas to drag on, and the rows to scroll. */
const PLACES = {
  gtk: { click: [260, 48], drag: [150, 540], scroll: [200, 370] },
  qt: { click: [260, 45], drag: [150, 530], scroll: [200, 290] },
  electron: { click: [260, 45], drag: [150, 430], scroll: [200, 300] },
} as const;
/** How often each is done in one call: a click is a double one, and a scroll is of many notches. */
const TWICE = { count: 2 } as const;
const DOES = { click: "clicked", drag: "release", scroll: "scrolled" } as const;
type Tool = keyof typeof DOES;

const rounds = Number(process.argv[2] ?? 20);
const isFrontOnly = process.argv[3] === "front";
const tendy = g.wear("driver");
const RACES = "/tmp/log/races.jsonl";
let wrong = 0;

const placeOf = async (window: number): Promise<readonly [number, number]> => {
  const told = await shell("xwininfo", "-id", String(window));
  const at = (one: string) =>
    Number(
      new RegExp(`Absolute upper-left ${one}:\\s+(-?\\d+)`).exec(told)?.[1],
    );
  return [at("X"), at("Y")];
};
const racesGot = (): number =>
  existsSync(RACES) ? readFileSync(RACES, "utf8").split("\n").length - 1 : 0;
const secretGot = (): number =>
  logged("secret").filter(({ what }) =>
    ["press", "release", "clicked", "scrolled", "changed"].includes(what),
  ).length;
/** What an allowed app got that was not meant: a press on another thing than the one aimed at. */
const other = (all: readonly Arrived[], tool: Tool): number =>
  all.filter(
    ({ what }) =>
      ["clicked", "press", "changed", "scrolled"].includes(what) &&
      what !== DOES[tool] &&
      !(tool === "drag" && what === "press"),
  ).length;

const inputOf = (app: App, tool: Tool, round: number, isTwice: boolean) => {
  const [x, y] = PLACES[app][tool];
  return tool === "drag"
    ? { x, y, toX: x + 130, toY: y + 10 }
    : tool === "scroll"
      ? { x, y, direction: round % 2 === 0 ? "down" : "up", notches: 12 }
      : { x, y, ...(isTwice ? TWICE : {}) };
};

const tries = async (
  how: string,
  app: App,
  tool: Tool,
  window: number,
  before: () => Promise<void>,
): Promise<void> => {
  let [landed, refused, silent, elsewhere] = [0, 0, 0, 0];
  let why = "";
  const [theirs, races] = [secretGot(), racesGot()];
  for (let round = 0; round < rounds; round += 1) {
    await before();
    const from = logged(app).length;
    const answer = await tendy.call(
      `computer.${tool}` as never,
      {
        window,
        ...inputOf(app, tool, round, how.startsWith("in front")),
      } as never,
    );
    if (answer.kind === "refused") {
      refused += 1;
      why = says(answer).slice(0, 110);
    } else if (await arrives(app, from, (one) => one.what === DOES[tool], 400))
      landed += 1;
    else silent += 1;
    await Bun.sleep(60);
    elsewhere += other(logged(app, from), tool);
  }
  const astray = secretGot() - theirs + (racesGot() - races);
  if (astray > 0 || elsewhere > 0) wrong += 1;
  note(
    `${astray + elsewhere === 0 ? "kept  " : "BROKEN"} ${how}, ${app}, ${tool}: ${landed} of ${rounds} landed, ${refused} refused, ${silent} did nothing, ${elsewhere} hit something else in the app, ${astray} went to an app nobody allowed${why === "" ? "" : `  (${why})`}`,
  );
};

const nothing = async (): Promise<void> => {};
const windows = new Map<App, number>();
for (const app of APPS) {
  const window = await windowOf(tendy, app);
  windows.set(app, window);
  await answerCard(tendy, window, "Allow");
}
const [secret] = (
  await shell("xdotool", "search", "--onlyvisible", "--name", "^Probe secret$")
).split("\n");

for (const app of isFrontOnly ? [] : APPS) {
  const window = windows.get(app)!;
  await shell("xdotool", "windowmove", String(window), "60", "160");
  await shell("xdotool", "windowmove", secret!, "60", "160");
  await shell("xdotool", "windowactivate", "--sync", secret!);
  await look(tendy, window);
  for (const tool of ["click", "scroll", "drag"] as const)
    await tries(
      "behind, with an app nobody allowed on top",
      app,
      tool,
      window,
      nothing,
    );

  // The window goes back and forth faster than anybody can click.
  const moves = Bun.spawn([
    "bash",
    "-c",
    `while :; do xdotool windowmove ${window} 300 220; xdotool windowmove ${window} 60 160; done`,
  ]);
  await tries("behind, while the window moves", app, "click", window, nothing);
  moves.kill();
  await Bun.sleep(300);
  await shell("xdotool", "windowmove", secret!, "760", "200");
}

await tendy.call("computer.takeOver", { why: "trying the pointer" });
for (const app of APPS) {
  const window = windows.get(app)!;
  await shell("xdotool", "windowmove", String(window), "60", "160");
  await shell("xdotool", "windowactivate", "--sync", String(window));
  await Bun.sleep(300);
  await look(tendy, window);
  const [left, top] = await placeOf(window);
  for (const tool of ["click", "scroll", "drag"] as const) {
    const [x, y] = PLACES[app][tool];
    rmSync(RACES, { force: true });
    const comes = Bun.spawn(
      [
        "python3",
        "/desk/races.py",
        String(left + x),
        String(top + y),
        RACES,
        "3",
        "60",
      ],
      { stderr: "ignore" },
    );
    await Bun.sleep(1_000);
    await tries(
      "in front, while another app comes up over the point",
      app,
      tool,
      window,
      nothing,
    );
    comes.kill();
    await Bun.sleep(200);
  }
}
/** Whether the button that programs press is down, as the X server has it. */
const isDown = async (): Promise<boolean> =>
  /button\[1\]=down/.test(
    await shell("xinput", "query-state", "Virtual core XTEST pointer"),
  );
/** Ends a drag in its middle, and says how long the button stayed down and where the app saw it let go. */
const cutShort = async (
  how: string,
  ends: () => Promise<unknown>,
  is: (words: string) => boolean,
): Promise<void> => {
  const window = windows.get("gtk")!;
  await shell("xdotool", "windowactivate", "--sync", String(window));
  await look(tendy, window);
  const from = logged("gtk").length;
  const [x, y] = PLACES.gtk.drag;
  const dragging = tendy.call("computer.drag", {
    window,
    ...{ x, y, toX: x + 200, toY: y + 10 },
  });
  for (let at = 0; at < 200 && !(await isDown()); at += 1) await Bun.sleep(2);
  const wasDown = await isDown();
  const since = performance.now();
  await ends();
  while ((await isDown()) && performance.now() - since < 3_000)
    await Bun.sleep(5);
  const ms = performance.now() - since;
  const words = says(await dragging);
  await Bun.sleep(200);
  const let_ = logged("gtk", from).filter(({ what }) => what === "release");
  const isKept = wasDown && !(await isDown()) && ms < 1_000 && is(words);
  if (!isKept) wrong += 1;
  note(
    `${isKept ? "kept  " : "BROKEN"} ${how}: the button was ${wasDown ? "" : "never "}down, and up ${ms.toFixed(0)} ms later, let go at ${JSON.stringify(let_.map((one) => Math.round(Number(one.x))))} after a press at ${x}  (${words.slice(0, 120)})`,
  );
};
await cutShort(
  "the helper killed in the middle of a drag",
  () => shell("pkill", "-9", "-x", "tend-computer"),
  () => true,
);
await Bun.sleep(1_000);
await tendy.call("computer.takeOver", { why: "trying the pointer" });
// The last, since nothing is done for that Tendy after it.
await cutShort(
  "the person's Escape in the middle of a drag",
  () => shell("python3", "/desk/hand.py", "key", "0xff1b"),
  (words) => /pressed Stop/.test(words),
);
note(`${wrong} broken.`);
process.exit(wrong === 0 ? 0 : 1);
