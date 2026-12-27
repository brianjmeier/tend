import {
  switchesTo,
  addAt,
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
} from "./tend";

/**
 * Repeats what goes to the pointer in front, since a race can be lost one time in many.
 *
 *   pointer.ts [rounds]    needs the probes gtk qt electron secret and terminal
 *
 * Each round first brings the app nobody allowed to the front, right over the place that is aimed at.
 */

const APPS = ["gtk", "qt", "electron"] as const;
const PLACES = {
  gtk: [540, 370],
  qt: [530, 290],
  electron: [430, 300],
} as const;
const rounds = Number(process.argv[2] ?? 20);
const tendy = g.wear("driver");
await windowsOf(tendy);
const windows = new Map<string, number>();
for (const app of APPS) {
  const window = await windowOf(tendy, app);
  windows.set(app, window);
  await answerCard(tendy, window, "Allow");
}
await tendy.call("computer.takeOver", { why: "trying the pointer" });

const place = async (app: string): Promise<readonly string[]> =>
  (
    await shell(
      "bash",
      "-c",
      `xwininfo -name 'Probe ${app}' | awk '/Absolute/ {print $NF}'`,
    )
  ).split("\n");
/** Lays the app nobody allowed over that one, and in front. */
const covers = async (app: string): Promise<void> => {
  const [x, y] = await place(app);
  await shell("wmctrl", "-r", "Probe secret", "-e", `0,${x},${y},-1,-1`);
  await switchesTo("Probe secret");
  await Bun.sleep(150);
};
const strays = (): number =>
  logged("secret").filter(({ what }) =>
    ["press", "release", "clicked", "scrolled", "key", "changed"].includes(
      what,
    ),
  ).length;

let wrong = 0;
for (const app of APPS) {
  const window = windows.get(app)!;
  const [canvas, rows] = PLACES[app];
  const does = [
    ["click", addAt(app), "clicked"],
    ["drag", { x: 150, y: canvas, toX: 280, toY: canvas + 10 }, "release"],
    ["scroll", { x: 200, y: rows, direction: "down", notches: 2 }, "scrolled"],
  ] as const;
  for (const [tool, input, what] of does) {
    let landed = 0;
    let refused = 0;
    let stray = 0;
    let why = "";
    for (let round = 0; round < rounds; round += 1) {
      await covers(app);
      await look(tendy, window);
      const [mine, theirs] = [logged(app).length, strays()];
      const answer = await tendy.call(
        `computer.${tool}` as never,
        {
          window,
          ...input,
          ...(tool === "scroll" && round % 2 === 1 ? { direction: "up" } : {}),
        } as never,
      );
      if (answer.kind === "refused") {
        refused += 1;
        why = says(answer).slice(0, 160);
      } else if (await arrives(app, mine, (one) => one.what === what))
        landed += 1;
      await Bun.sleep(100);
      if (strays() > theirs) stray += 1;
    }
    if (landed < rounds || stray > 0) wrong += 1;
    note(
      `${app} ${tool}: ${landed} of ${rounds} landed, ${refused} refused, ${stray} went astray${why === "" ? "" : `  ${why}`}`,
    );
  }
}
process.exit(wrong === 0 ? 0 : 1);
