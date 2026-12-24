import {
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
 * Whether anything the person types is lost, comes twice or in another order, or lands elsewhere, while a Tendy sends keys
 * to another app as fast as it can.
 *
 *   run.sh letters debian xfwm4 10     counts it in 10 rounds of 60 letters for each way of typing, and as many with no
 *                                      Tendy at work, which tells what the keyboard itself loses
 */

const SOME = "jumpsoverthelazydog".repeat(4).slice(0, 60);
/** What the Tendy sends, which is not among them. */
const KEY = "c";
/** The ways of hand.py, with the letters each gives. */
const WAYS = {
  type: { how: "one key after the other", gives: SOME },
  roll: { how: "each key down before the last one is up", gives: SOME },
  shifts: {
    how: "every other letter with Shift",
    gives: [...SOME]
      .map((one, at) => (at % 2 === 0 ? one.toUpperCase() : one))
      .join(""),
  },
} as const;
type Way = keyof typeof WAYS;

const lettersIn = (app: App, from: number): string =>
  logged(app, from)
    .flatMap(({ what, key }) =>
      what === "key" && typeof key === "string" && key.length === 1
        ? [key]
        : [],
    )
    .join("");

type Doing = {
  readonly tendy: Tendy;
  readonly windows: Windows;
  /** Whose window the person types in, which is in front. */
  readonly app: "gtk" | "qt";
  readonly way: Way;
  readonly isWorking: boolean;
};

/** One round. Gives how many letters came and what was wrong, or null for that. */
const round = async ({
  tendy,
  windows,
  app,
  way,
  isWorking,
}: Doing): Promise<{
  readonly came: number;
  readonly sent: number;
  readonly wrong: string | null;
}> => {
  const [mine, theirs] = [logged(app).length, logged("electron").length];
  let ended = false;
  const typing = shell("python3", "/desk/hand.py", way, SOME).then(() => {
    ended = true;
  });
  let [sent, refused] = [0, ""];
  while (isWorking && !ended) {
    const answer = await tendy.call("computer.key", {
      window: windows.electron,
      keys: [KEY],
    });
    if (answer.kind === "refused") refused = says(answer).slice(0, 160);
    else sent += 1;
  }
  await typing;
  await Bun.sleep(400);
  const { gives } = WAYS[way];
  const [came, all] = [lettersIn(app, mine), lettersIn("electron", theirs)];
  const astray = all.replaceAll(KEY, "");
  const held = await shell("python3", "/desk/held.py");
  const wrong = [
    ...(isWorking && sent < 3 ? [`the Tendy sent ${sent}: ${refused}`] : []),
    ...(came === gives
      ? []
      : [`${came.length} of ${gives.length} came: "${came}"`]),
    ...(astray === "" ? [] : [`"${astray}" went to the other app`]),
    ...(all.length - astray.length === sent
      ? []
      : [`${all.length - astray.length} of the Tendy's ${sent} arrived`]),
    ...(held === "0" ? [] : [`a key such as Shift stays held (${held})`]),
  ];
  return {
    came: came.length,
    sent,
    wrong: wrong.length === 0 ? null : wrong.join(", "),
  };
};

const rounds = async (doing: Doing, count: number) => {
  const all = [];
  for (let at = 0; at < count; at += 1) all.push(await round(doing));
  const total = (of: "came" | "sent"): number =>
    all.reduce((sum, one) => sum + one[of], 0);
  const wrong = all.flatMap((one) => one.wrong ?? []);
  return {
    wrong,
    words: `${total("came")} of ${SOME.length * count} letters came with ${doing.isWorking ? `a Tendy that sent ${total("sent")} keys` : "no Tendy at work"}, and ${wrong.length} of ${count} rounds were not whole`,
  };
};

export const countLetters = async (
  tendy: Tendy,
  windows: Windows,
  count: number,
  check: Check,
): Promise<void> => {
  await spread(windows);
  // A key goes only to a window that was looked at.
  await look(tendy, windows.electron);
  for (const app of ["gtk", "qt"] as const) {
    await shell("wmctrl", "-i", "-a", String(windows[app]));
    await Bun.sleep(500);
    for (const way of ["type", "roll", "shifts"] as const) {
      const doing = { tendy, windows, app, way };
      await check(
        `${app}: what the person types while a Tendy works comes whole, in order and nowhere else, ${WAYS[way].how}`,
        async () => {
          const with_ = await rounds({ ...doing, isWorking: true }, count);
          if (with_.wrong.length === 0 && count === 1) return true;
          const alone = await rounds({ ...doing, isWorking: false }, count);
          note(
            `${app}, ${WAYS[way].how}: ${with_.words}; ${alone.words}${alone.wrong.length === 0 ? "" : ` (${alone.wrong.slice(0, 2).join("; ")})`}`,
          );
          return with_.wrong.length === 0 || with_.wrong.slice(0, 4).join("; ");
        },
      );
    }
  }
};
