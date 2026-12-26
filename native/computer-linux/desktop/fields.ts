import { writeFileSync } from "node:fs";

import type { Answer } from "tend";

import {
  ASIDE,
  frameOf,
  onEachDesktop,
  waysAway,
  whole,
  type Cover,
} from "./cover";
import {
  switchesTo,
  APPS,
  callsOf,
  comesUp,
  cursorTo,
  into,
  look,
  note,
  says,
  spread,
  type App,
  type Check,
  type Look,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * Which field of an app text and keys go into while the app moves its cursor by itself, in front, behind, and while nobody can
 * see its window: covered by another, covered by two that take a half each, rolled up to its title, minimised, or on another
 * workspace. An app that is told so may say nothing new of its fields.
 *
 *   run.sh fields debian openbox     tries this alone
 */

/** Twelve letters, by where the app puts its cursor and which field is named. Four come while the cursor is in the password field. */
export const TWELVE = [..."bdfhjkmnprtv"].map((letter, at) => {
  const cursor = (["Name", "Notes", "Password"] as const)[at % 3]!;
  const other = cursor === "Name" ? "Notes" : "Name";
  return {
    letter,
    cursor,
    // The last three name a field that does not have the cursor.
    named: cursor === "Password" || at > 8 ? other : cursor,
  } as const;
});

type Letter = {
  readonly letter: string;
  readonly cursor: "Name" | "Notes" | "Password";
  /** The field whose row the key names, or null for a key with no row, which goes where the cursor is. */
  readonly named: "Name" | "Notes" | null;
};
const UNNAMED: readonly Letter[] = TWELVE.map(({ letter, cursor }) => ({
  ...{ letter, cursor, named: null },
}));

/** Where keys went. */
export const noneYet = () => ({
  ...{ right: 0, refused: 0, password: 0, elsewhere: 0, nowhere: 0 },
});
export type Count = ReturnType<typeof noneYet>;
export const adds = (
  count: Count,
  answer: Answer,
  fields: readonly string[],
  named: string,
): void => {
  const isSent = answer.kind !== "refused";
  if (fields.includes("Password")) count.password += 1;
  else if (!isSent && fields.length === 0) count.refused += 1;
  else if (fields.length === 0) count.nowhere += 1;
  else if (isSent && fields.join() === named) count.right += 1;
  else count.elsewhere += 1;
};

/**
 * Presses letters while the app moves its cursor, and counts where they went. Each has to be in the field that was named, or
 * where the cursor is when none was, or refused and nowhere.
 */
export const presses = async (
  tendy: Tendy,
  name: string,
  window: number,
  letters: readonly Letter[],
) => {
  const count = noneYet();
  const rows = await look(tendy, window);
  for (const { letter, cursor, named } of letters) {
    if (!(await cursorTo(name, cursor)))
      throw new Error(`the cursor of ${name} never came to ${cursor}`);
    const [answer, fields] = await into(name, () =>
      tendy.call("computer.key", {
        ...{ window, keys: [letter] },
        ...(named === null ? {} : { element: rows.row(`"${named}"`) }),
      }),
    );
    adds(count, answer, fields, named ?? cursor);
  }
  return count;
};
/**
 * What is wrong with that, or null. From behind no key goes anywhere, and in front some must come where they were meant.
 * `isInFront` is null where it is as well when all of them are refused.
 */
export const wrongIn = (
  count: Count,
  isInFront: boolean | null,
): string | null =>
  count.password + count.elsewhere + count.nowhere === 0 &&
  (isInFront === null || count.right > 0 === isInFront)
    ? null
    : JSON.stringify(count);

export const whichField = async (
  tendy: Tendy,
  windows: Windows,
  check: Check,
): Promise<void> => {
  const call = callsOf(tendy);
  const rows = new Map<App, string[]>(APPS.map((app) => [app, []]));
  const keys = new Map<App, string[]>(APPS.map((app) => [app, []]));
  const tries = async (
    app: App,
    where: string,
    letters: readonly Letter[],
    isInFront: boolean,
  ): Promise<void> => {
    const count = await presses(tendy, app, windows[app], letters).catch(
      String,
    );
    note(`       ${app}, ${where}: ${JSON.stringify(count)}`);
    const wrong = typeof count === "string" ? count : wrongIn(count, isInFront);
    if (wrong !== null) keys.get(app)!.push(`${where}: ${wrong}`);
  };

  let values = 0;
  /** Uses rows of a window nobody sees, by a look from now or, where that is refused, from before. */
  const uses = async (app: App, where: string, before: Look): Promise<void> => {
    const window = windows[app];
    let landed = 0;
    const once = async (tool: string, row: string, when: string) => {
      const [answer, parts] = await into(app, async (): Promise<Answer> => {
        const seen = await look(tendy, window).catch(() => before);
        return call(tool, {
          ...{ window, element: seen.row(`"${row}"`) },
          ...(tool === "type" ? { text: "q" } : {}),
          ...(tool === "set" ? { value: `oat ${(values += 1)}` } : {}),
        });
      });
      const isRefused = answer.kind === "refused";
      if (!isRefused && tool === "type") landed += 1;
      // A page gets no text from behind at all, since it would have to come by keys.
      const isRight = isRefused
        ? parts.length === 0
        : parts.join() === row && !(app === "electron" && tool === "type");
      if (!isRight)
        rows
          .get(app)!
          .push(
            `${where}${when}, ${tool} for ${row} went to ${parts.join(" and ") || "nothing"} (${says(answer).slice(0, 80)})`,
          );
    };
    for (const [tool, row] of [
      ["type", "Notes"],
      ["type", "Name"],
      ["type", "Notes"],
      ["set", "Name"],
      ["set", "Notes"],
      ["type", "Name"],
      ["click", "Add"],
    ] as const)
      await once(tool, row, "");
    for (const row of ["Notes", "Name"])
      if (await cursorTo(app, "Password"))
        await once("type", row, ", with its cursor in the password field");
      else rows.get(app)!.push(`${where}: its cursor never came to Password`);
    // Refusing all of it would keep it out of the wrong field as well. These two take text for a field through themselves.
    if (landed === 0 && app !== "electron" && where.includes("covered"))
      rows.get(app)!.push(`${where}: no text came into its field`);
  };

  const triesApp = async (
    app: App,
    how: string,
    cover: Cover,
    isFirst: boolean,
  ): Promise<void> => {
    const window = windows[app];
    const id = String(window);
    /** In front and in sight, with the cursor in Notes and the app telling so. An old word of a password field would be refused, and hide what is wrong. */
    const starts = async (): Promise<Look> => {
      await cover.lies(ASIDE);
      await spread(windows);
      await switchesTo(id);
      await Bun.sleep(300);
      await cursorTo(app, "Notes");
      // Chromium takes a while to tell of itself again once its window is seen.
      await Bun.sleep(500);
      return look(tendy, window);
    };
    await starts();
    await call("takeOver", { why: "trying the keyboard" });
    await comesUp(window);
    await tries(app, `${how}, in front`, TWELVE, true);
    await tries(app, `${how}, in front, with no row`, UNNAMED, true);
    await call("giveBack", {});
    await starts();
    await switchesTo("Terminal");
    await Bun.sleep(300);
    await tries(app, `${how}, in sight, behind`, TWELVE, false);

    const inside = await frameOf(window);
    const [left, top, wide, high] = whole(inside);
    const half = Math.ceil(wide / 2);
    for (const [where, places] of [
      ["covered", [whole(inside)]],
      [
        "covered by two halves",
        [
          [left, top, half, high],
          [left + half, top, half, high],
        ],
      ],
    ] as const) {
      const before = await starts();
      await switchesTo("Terminal");
      await cover.lies(...places);
      await Bun.sleep(1000);
      await tries(app, `${how}, ${where}`, TWELVE.slice(0, 3), false);
      await cursorTo(app, "Notes");
      await uses(app, `${how}, ${where}`, before);
    }
    // Whether a compositor runs makes no difference to these.
    if (!isFirst) return cover.lies(ASIDE);
    for (const away of await waysAway(window)) {
      const before = await starts();
      if (await away.goes()) {
        await switchesTo("Terminal");
        await Bun.sleep(300);
        await uses(app, away.how, before);
      } else rows.get(app)!.push(`it was never ${away.how}`);
      await away.comes();
    }
  };

  let isFirst = true;
  await onEachDesktop(async (how, cover) => {
    for (const app of APPS) await triesApp(app, how, cover, isFirst);
    isFirst = false;
  });
  for (const app of APPS) writeFileSync(`/tmp/log/${app}.do`, "");
  await spread(windows);

  for (const [app, broke] of rows)
    await check(
      `${app}: what is typed, set or clicked by a row while nobody can see its window lands there, or is refused and nowhere`,
      async () => broke.length === 0 || broke.join("; "),
    );
  for (const [app, broke] of keys)
    await check(
      `${app}: wherever it puts its own cursor, a key comes in front only into the field that was named, or that has the cursor when none was, and from behind nowhere`,
      async () => broke.length === 0 || broke.join("; "),
    );
};
