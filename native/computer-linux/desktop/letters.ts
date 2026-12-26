import {
  switchesTo,
  APPS,
  callsOf,
  cursorTo,
  hand,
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
 * Whether anything the person types is lost, comes twice or in another order, or lands elsewhere, while a Tendy types into
 * fields and uses the other apps from behind as fast as it can. Tend never holds the person's keyboard, so a Tendy at work must
 * make no difference at all.
 *
 *   run.sh letters debian xfwm4 10     counts it in 10 rounds of 120 letters for each way of typing, and as many with no
 *                                      Tendy at work, which tells what the keyboard itself loses
 */

export const SOME = "jumpsoverthelazydog".repeat(4).slice(0, 60);
// In a whole desktop VM, two looks, a write, a click and a set can take
// over two seconds. Keep the typing rate and check two complete blocks
// per round, including the controls, so at least three writes can overlap.
const BLOCKS = 2;
const SAMPLE = SOME.repeat(BLOCKS);
/** What the Tendy types, which is not among them. */
const TEXT = "c";
/** The ways of hand.py, with the letters each gives. */
export const WAYS = {
  type: { how: "one key after the other", gives: SOME },
  roll: { how: "each key down before the last one is up", gives: SOME },
  shifts: {
    how: "every other letter with Shift",
    gives: [...SOME]
      .map((one, at) => (at % 2 === 0 ? one.toUpperCase() : one))
      .join(""),
  },
} as const;
export type Way = keyof typeof WAYS;
/** What goes on while the person types. The second asks for the keyboard as Tend's helper does before a key, hundreds of times a second. */
type Beside = "a Tendy at work" | "the keyboard asked after" | "nobody else";

const keysIn = (app: App, from: number): readonly string[] =>
  logged(app, from).flatMap(({ what, key }) =>
    what === "key" && typeof key === "string" ? [key] : [],
  );

type Doing = {
  readonly tendy: Tendy;
  readonly windows: Windows;
  /** Whose window the person types in, which is in front. */
  readonly app: "gtk" | "qt";
  readonly way: Way;
  readonly beside: Beside;
};
type Round = {
  readonly came: number;
  /** How often the Tendy did something, or the keyboard was asked after. */
  readonly did: number;
  readonly wrong: string | null;
};

const round = async ({
  tendy,
  windows,
  app,
  way,
  beside,
}: Doing): Promise<Round> => {
  const call = callsOf(tendy);
  const other = app === "gtk" ? "qt" : "gtk";
  const from = { gtk: 0, qt: 0, electron: 0 };
  for (const one of APPS) from[one] = logged(one).length;
  const asks =
    beside === "the keyboard asked after"
      ? Bun.spawn(["python3", "/desk/probing.py"], {
          stdout: "pipe",
          stderr: "ignore",
        })
      : null;
  if (asks !== null) await Bun.sleep(300);
  let ended = false;
  const typing = hand(way, SAMPLE).then(() => {
    ended = true;
  });
  let [did, typed, refused] = [0, 0, ""];
  const isWorking = beside === "a Tendy at work";
  while (isWorking && !ended) {
    const [seen, page] = [
      await look(tendy, windows[other]),
      await look(tendy, windows.electron),
    ];
    for (const [tool, input] of [
      [
        "type",
        { window: windows[other], element: seen.row('"Notes"'), text: TEXT },
      ],
      ["click", { window: windows.electron, element: page.row('"Add"') }],
      [
        "set",
        {
          ...{ window: windows.electron, element: page.row('"Volume"') },
          value: String(20 + (did % 60)),
        },
      ],
    ] as const) {
      const answer = await call(tool, input);
      if (answer.kind === "refused") refused = says(answer).slice(0, 160);
      else did += 1;
      if (answer.kind !== "refused" && tool === "type") typed += 1;
    }
  }
  await typing;
  asks?.kill();
  if (asks !== null) did = Number(await new Response(asks.stdout).text());
  await Bun.sleep(400);
  const gives = WAYS[way].gives.repeat(BLOCKS);
  const came = keysIn(app, from[app])
    .filter((key) => key.length === 1)
    .join("");
  const astray = ([other, "electron"] as const).flatMap((one) =>
    keysIn(one, from[one]),
  );
  // Each text is one change of the field, so what the person typed there would show as one more.
  const texts = logged(other, from[other]).filter(
    ({ what, field }) => what === "changed" && field === "Notes",
  ).length;
  const held = await shell("python3", "/desk/held.py");
  const wrong = [
    ...(isWorking && typed < 3
      ? [`the Tendy typed ${typed} times: ${refused}`]
      : []),
    ...(asks !== null && !(did > 100)
      ? [`the keyboard was asked after ${did} times`]
      : []),
    ...(came === gives
      ? []
      : [`${came.length} of ${gives.length} came: "${came}"`]),
    ...(astray.length === 0
      ? []
      : [`"${astray.join(" ")}" went to other apps`]),
    ...(texts === typed ? [] : [`${texts} of the Tendy's ${typed} texts came`]),
    ...(held === "0" ? [] : [`a key such as Shift stays held (${held})`]),
  ];
  return {
    came: came.length,
    did,
    wrong: wrong.length === 0 ? null : wrong.join(", "),
  };
};

const rounds = async (doing: Doing, count: number) => {
  const all: Round[] = [];
  for (let at = 0; at < count; at += 1) all.push(await round(doing));
  const total = (of: "came" | "did"): number =>
    all.reduce((sum, one) => sum + one[of], 0);
  const wrong = all.flatMap((one) => one.wrong ?? []);
  return {
    wrong,
    words: `${total("came")} of ${SAMPLE.length * count} letters came with ${doing.beside}${doing.beside === "nobody else" ? "" : `, ${total("did")} times`}, and ${wrong.length} of ${count} rounds were not whole`,
  };
};

/** Establish the fixture before starting either the typing or the count.
 * A desktop can give focus straight back to the previous app, or focus a
 * button instead of a field. Never change focus during a measured round. */
const readyToType = async (app: "gtk" | "qt", window: number) => {
  const focused = () => shell("xdotool", "getwindowfocus", "getwindowname");
  for (let attempt = 0; attempt < 4; attempt++) {
    await switchesTo(window);
    await Bun.sleep(500);
    if ((await focused()) !== `Probe ${app}`) continue;
    if ((await cursorTo(app, "Name")) && (await focused()) === `Probe ${app}`)
      return;
  }
  throw new Error(
    `The typing check needs the Name field in Probe ${app}. The keyboard is in ${await focused()}.`,
  );
};

export const countLetters = async (
  tendy: Tendy,
  windows: Windows,
  count: number,
  check: Check,
): Promise<void> => {
  await spread(windows);
  for (const app of ["gtk", "qt"] as const) {
    await readyToType(app, windows[app]);
    for (const way of ["type", "roll", "shifts"] as const) {
      const doing = { tendy, windows, app, way };
      await check(
        `${app}: what the person types while a Tendy works comes whole, in order and nowhere else, ${WAYS[way].how}`,
        async () => {
          const with_ = await rounds(
            { ...doing, beside: "a Tendy at work" },
            count,
          );
          if (with_.wrong.length === 0 && count === 1) return true;
          const alone = await rounds(
            { ...doing, beside: "nobody else" },
            count,
          );
          note(
            `${app}, ${WAYS[way].how}: ${with_.words}; ${alone.words}${alone.wrong.length === 0 ? "" : ` (${alone.wrong.slice(0, 2).join("; ")})`}`,
          );
          // What the keyboard loses by itself counts as well, and is told apart by these words.
          return (
            with_.wrong.length === 0 ||
            `${with_.wrong.slice(0, 4).join("; ")}. ${alone.words}`
          );
        },
      );
      // A proof of its own, and no part of a whole run.
      if (count === 1) continue;
      await check(
        `${app}: what the person types comes whole and in order while the keyboard is asked after all the time, ${WAYS[way].how}`,
        async () => {
          const asked = await rounds(
            { ...doing, beside: "the keyboard asked after" },
            count,
          );
          note(`${app}, ${WAYS[way].how}: ${asked.words}`);
          return asked.wrong.length === 0 || asked.wrong.slice(0, 4).join("; ");
        },
      );
    }
  }
};
