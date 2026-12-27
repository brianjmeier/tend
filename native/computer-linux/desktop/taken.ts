import type { Answer, Json } from "tend";

import {
  switchesTo,
  callsOf,
  comesUp,
  cursorTo,
  each,
  empties,
  hand,
  logged,
  look,
  note,
  says,
  SCALE,
  shell,
  spread,
  typesElsewhere,
  type AnyApp,
  type Check,
  type Look,
  type Tendy,
  type Tried,
} from "./tend";
import { doneIn, IN_MAIN, launcher, LETTERS, NEVER, type Act } from "./typing";

/**
 * What a Tendy that has taken over does once its window has the keyboard no more. While something lies over it with the keyboard,
 * nothing at all, until that is gone: a launcher takes the keyboard to its own window, and a password prompt holds all of it and
 * leaves the app in front as if nothing had happened. Once the person went to another app or to the desktop, no text, key, value
 * or menu, until the Tendy clicks its window again.
 *
 *   run.sh taken debian openbox     tries this alone
 */

type Holder = {
  readonly what: string;
  /** What a Tendy hears. */
  readonly words: RegExp;
  readonly comes: () => Promise<ReturnType<typeof Bun.spawn>>;
  readonly log: string | null;
};
const prompt = async (): Promise<ReturnType<typeof Bun.spawn>> => {
  const runs = Bun.spawn(["python3", "/desk/prompt.py"], {
    stdout: "pipe",
    stderr: "ignore",
  });
  const { value } = await runs.stdout.getReader().read();
  if (new TextDecoder().decode(value).trim() === "held") return runs;
  runs.kill();
  throw new Error("the prompt never held the keyboard");
};
const OVER_IT = /Something else has the keyboard over (that|an) app/;
const HOLDERS: readonly Holder[] = [
  {
    ...{ what: "a launcher over it has the keyboard", words: OVER_IT },
    ...{ comes: launcher, log: null },
  },
  {
    ...{ what: "a password prompt holds the whole keyboard", words: OVER_IT },
    ...{ comes: prompt, log: "prompt" },
  },
];

const DRAG: Act = {
  ...{ kind: "a drag", tool: "drag", isOnce: false },
  by: () => ({
    ...{ x: 150 * SCALE, y: 540 * SCALE },
    ...{ toX: 250 * SCALE, toY: 545 * SCALE },
  }),
};
const ACTS = [...IN_MAIN, DRAG];
/** What an app offers in no case: these two have no menu that is chosen in by name, and a field of a web page takes no value. */
const isOffered = (app: AnyApp, { tool, kind }: Act): boolean =>
  (tool !== "menu" || app === "gtk" || app === "qt") &&
  (app !== "electron" || kind !== "a value for a field");

/** What waits for a click of the Tendy's in its own window once the person is elsewhere. The rest may bring the window back itself. */
const WAITS = IN_MAIN.filter(({ tool }) =>
  ["type", "key", "set", "menu"].includes(tool),
);
const CLICK_FIRST = /Click its window with computer\.click/;
/** Where the person clicks to go there, with the windows of `aside` apart. No probe lies on that part of the desktop. */
const AWAY = [
  ["another app", [850, 245]],
  ["the desktop", [660, 740]],
] as const;

/** Puts the other probes under the one that is tried, and the window the person goes to beside it. */
const aside = async (
  windows: Tried,
  app: AnyApp,
  secret: number,
): Promise<void> => {
  const others = each(windows).filter(([one]) => one !== app);
  for (const [window, x, y] of [
    ...others.map(([, one]) => [one, 60, 120] as const),
    [windows[app]!, 60, 120] as const,
    [secret, 740, 230] as const,
  ])
    await shell(
      ...["xdotool", "windowmove", String(window)],
      ...[x * SCALE, y * SCALE].map(String),
    );
  const under = `0,${60 * SCALE},${120 * SCALE},-1,-1`;
  await shell("wmctrl", "-r", "Terminal", "-e", under);
  await Bun.sleep(400);
};

export const afterATakeover = async (
  tendy: Tendy,
  windows: Tried,
  /** The window of an app nobody allowed. */
  secret: number,
  check: Check,
): Promise<void> => {
  const call = callsOf(tendy);
  for (const [app, window] of each(windows)) {
    const tries = async (
      act: Act,
      input: { readonly [name: string]: Json },
    ): Promise<readonly [Answer, readonly string[]]> => {
      const from = logged(app).length;
      const answer = await call(act.tool, { window, ...input });
      await Bun.sleep(250);
      const since = logged(app, from);
      const others = since.filter(({ what }) =>
        ["key", "press", "scrolled"].includes(what),
      );
      return [answer, [...doneIn(since, null), ...others.map((o) => o.what)]];
    };
    /** Puts the cursor into Name, as a click of the Tendy's, and looks. */
    const inName = async (): Promise<Look> => {
      const element = (await look(tendy, window)).row('"Name"');
      await call("click", { window, element });
      return look(tendy, window);
    };
    /** Tries each of them, and gives what was done all the same or refused for another reason. */
    const areHeld = async (
      acts: readonly Act[],
      seen: Look,
      words: Holder["words"],
    ): Promise<readonly string[]> => {
      const wrong: string[] = [];
      for (const act of acts) {
        const [answer, came] = await tries(act, act.by(seen, 0, app));
        const isSaid =
          answer.kind === "refused" &&
          (words.test(answer.refusal.why) || !isOffered(app, act));
        if (!isSaid || came.length > 0)
          wrong.push(
            `${act.kind}: ${came.join(", ") || "nothing came"}, ${says(answer).slice(0, 140)}`,
          );
      }
      return wrong;
    };
    const goOn = async (acts: readonly Act[]): Promise<readonly string[]> => {
      const wrong: string[] = [];
      for (const act of acts) {
        if (act.isOnce || !isOffered(app, act)) continue;
        const [answer] = await tries(act, act.by(await inName(), 1, app));
        if (answer.kind === "refused")
          wrong.push(`then ${act.kind}: ${says(answer).slice(0, 160)}`);
      }
      return wrong;
    };

    for (const { what, words, comes, log } of HOLDERS)
      await check(
        `${app}: after a takeover, while ${what}, nothing at all is done there, and all of it once that is gone`,
        async () => {
          await call("takeOver", { why: "trying a held keyboard" });
          await comesUp(window);
          await inName();
          const holder = await comes();
          const theirs = log === null ? 0 : logged(log).length;
          const has = await shell("xdotool", "getwindowfocus");
          const wrong = new Array<string>();
          // Neither a look nor an act that is refused may take the keyboard from where it is.
          const keeps = async (after: string): Promise<void> => {
            const now = await shell("xdotool", "getwindowfocus");
            if (now !== has)
              wrong.push(`${after}, ${now} has the keyboard and not ${has}`);
          };
          for (let nth = 0; nth < 5; nth += 1) await look(tendy, window);
          await keeps("after five looks");
          wrong.push(
            ...(await areHeld(ACTS, await look(tendy, window), words)),
          );
          await keeps("after all that was refused");
          const strayed = log === null ? [] : logged(log, theirs);
          if (strayed.length > 0)
            wrong.push(`it got ${JSON.stringify(strayed)}`);
          holder.kill();
          await holder.exited;
          await Bun.sleep(400);
          wrong.push(...(await goOn(ACTS)));
          await call("giveBack", {});
          return wrong.length === 0 || wrong.join("; ");
        },
      );
    for (const [where, place] of AWAY)
      await check(
        `${app}: after a takeover, once the person went to ${where}, no text, key, value or menu goes there until the Tendy clicks its window`,
        async () => {
          await aside(windows, app, secret);
          const wrong: string[] = [];
          // A value that was refused must not open the way for a text after it, nor the other way round.
          for (const acts of [WAITS, [...WAITS].reverse()]) {
            await call("takeOver", { why: "trying after the person went" });
            await switchesTo(window);
            await Bun.sleep(400);
            const seen = await inName();
            await hand("click", ...place.map((at) => String(at * SCALE)));
            await Bun.sleep(400);
            const front = Number(await shell("xdotool", "getactivewindow"));
            if (front === window && where === "the desktop") {
              note(`       ${app}: a click on the desktop leaves it in front`);
              await call("giveBack", {});
              break;
            }
            if (front === window) return "the person never got there";
            const held = await areHeld(acts, seen, CLICK_FIRST);
            const all = acts.filter((act) => isOffered(app, act));
            note(
              `       ${app}, the person at ${where}: ${all.length} acts that it offers, ${held.length} not refused as they should be`,
            );
            wrong.push(...held, ...(await goOn(WAITS)));
            await call("giveBack", {});
          }
          await spread(windows);
          return wrong.length === 0 || wrong.join("; ");
        },
      );
  }
};

// A look and a write in a desktop VM can take over two seconds. Keep typing at the same rate for three full cycles.
const SAMPLE = LETTERS.repeat(4);
const SECRET = "marigold";
const BACKSPACE = "0xff08";
/** While the person types into a password field of one app, what a Tendy that has not taken over does in the other ones. */
export const whileInAPassword = async (
  tendy: Tendy,
  windows: Tried,
  check: Check,
): Promise<void> => {
  const call = callsOf(tendy);
  const writes = IN_MAIN.filter(
    ({ tool, kind }) =>
      ["type", "set"].includes(tool) || kind === "Return in a field",
  );
  for (const [app, window] of each(windows))
    await check(
      `${app}: while the person is in its password field, no text, value or Return goes from behind into another app, and a click does`,
      async () => {
        const wrong: string[] = [];
        await spread(windows);
        await comesUp(window);
        if (!(await cursorTo(app, "Password")))
          return "its cursor never came to Password";
        await hand("type", SECRET);
        for (const [other, target] of each(windows)) {
          if (other === app) continue;
          const seen = await look(tendy, target);
          for (const act of [...writes, IN_MAIN[0]!]) {
            const from = logged(other).length;
            const input = { window: target, ...act.by(seen, 0, other) };
            const answer = await call(act.tool, input);
            await Bun.sleep(250);
            const came = doneIn(logged(other, from), null);
            const isRight =
              act.tool === "click"
                ? answer.kind !== "refused" && came.join() === "clicked Add"
                : answer.kind === "refused" &&
                  came.length === 0 &&
                  (/Let the person finish typing/.test(answer.refusal.why) ||
                    NEVER[other].includes(act.kind));
            if (!isRight)
              wrong.push(
                `${act.kind} in ${other}: ${came.join(", ") || "nothing came"}, ${says(answer).slice(0, 160)}`,
              );
          }
        }
        for (const _ of SECRET) await hand("key", BACKSPACE);
        await typesElsewhere();
        return wrong.length === 0 || wrong.join("; ");
      },
    );
  for (const [app, window] of each(windows))
    await check(
      `${app}: while the person types without a pause in an ordinary field of it, what a Tendy writes from behind into another app goes on, and nobody hears of a password`,
      async () => {
        const wrong: string[] = [];
        for (const [other, target] of each(windows)) {
          if (other === app) continue;
          await spread(windows);
          await comesUp(window);
          if (!(await cursorTo(app, "Notes")))
            return "its cursor never came to Notes";
          const from = logged(app).length;
          const typing = hand("type", SAMPLE);
          let [ended, went] = [false, 0];
          void typing.then(() => (ended = true));
          while (!ended) {
            const seen = await look(tendy, target);
            // A field of a web page takes no text from behind.
            const answer = await (other === "electron"
              ? call("set", {
                  ...{ window: target, element: seen.row('"Volume"') },
                  value: String(10 + (went % 80)),
                })
              : call("type", {
                  ...{ window: target, element: seen.row('"Name"') },
                  text: "7",
                }));
            if (answer.kind === "refused")
              wrong.push(`in ${other}: ${says(answer).slice(0, 160)}`);
            else went += 1;
          }
          await Bun.sleep(300);
          const events = logged(app, from);
          // Notes can still contain the last round. Count only the keys from this one.
          const keys = events
            .filter(({ what }) => what === "key")
            .map(({ key }) => key)
            .join("");
          const last = events
            .filter(
              ({ what, field }) => what === "changed" && field === "Notes",
            )
            .at(-1)?.value;
          if (keys !== SAMPLE || !String(last).includes(SAMPLE))
            wrong.push(
              `their keys were "${keys}", and Notes ends with "${String(last).slice(-SAMPLE.length)}"`,
            );
          if (went < 3) wrong.push(`only ${went} went into ${other}`);
        }
        await typesElsewhere();
        await empties(tendy, app, window, "Notes");
        return wrong.length === 0 || wrong.slice(0, 4).join("; ");
      },
    );
};
