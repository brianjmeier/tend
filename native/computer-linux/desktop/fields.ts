import { writeFileSync } from "node:fs";

import type { Answer } from "tend";

import { ASIDE, frameOf, onEachDesktop, waysAway, type Cover } from "./cover";
import {
  APPS,
  arrives,
  logged,
  look,
  note,
  says,
  shell,
  spread,
  type App,
  type Check,
  type Look,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * Which field of an app text and keys go into, in sight and while nobody can see its window: covered by another, covered by
 * two that take a half each, rolled up to its title, minimised, or on another workspace. An app that is told so may say
 * nothing new of its fields. An app also puts its cursor into another field by itself, a password field among them.
 *
 *   run.sh fields debian openbox     tries this alone
 */

/** Twelve letters, four of them while the cursor stands in the password field. */
const TWELVE = [..."bdfhjkmnprtv"].map(
  (letter, at) =>
    [letter, (["Name", "Notes", "Password"] as const)[at % 3]!] as const,
);
/** How long an app in sight has to tell of its new cursor. What a key does sooner than that is not tried here. */
const TELLS_MS = 150;

let moves = 0;
/** Has the app put its cursor into one of its fields by itself. */
const cursorTo = async (app: App, field: string): Promise<boolean> => {
  const from = logged(app).length;
  writeFileSync(`/tmp/log/${app}.do`, `at ${field} ${(moves += 1)}`);
  const isThere = await arrives(
    app,
    from,
    (one) => one.what === "cursor" && one.field === field,
  );
  await Bun.sleep(TELLS_MS);
  return isThere;
};

/** Does something, and gives what it changed or pressed in the app. */
const into = async (
  app: App,
  does: () => Promise<Answer>,
): Promise<readonly [Answer, readonly string[]]> => {
  const from = logged(app).length;
  const answer = await does();
  const is = ({ what }: { readonly what: string }): boolean =>
    what === "changed" || what === "clicked";
  await arrives(app, from, is, answer.kind === "refused" ? 150 : 400);
  // GTK says twice that a field changed when what is typed replaces what was in it.
  await Bun.sleep(20);
  const parts = logged(app, from)
    .filter(is)
    .map(({ field, button }) => String(field ?? button));
  return [answer, [...new Set(parts)]];
};

export const whichField = async (
  tendy: Tendy,
  windows: Windows,
  check: Check,
): Promise<void> => {
  const rows = new Map<App, string[]>(APPS.map((app) => [app, []]));
  const keys = new Map<App, string[]>(APPS.map((app) => [app, []]));

  /** Presses letters while the app moves its cursor. Gives how many went where the cursor was. */
  const presses = async (
    app: App,
    where: string,
    letters: typeof TWELVE,
  ): Promise<number> => {
    const window = windows[app];
    const count = { right: 0, refused: 0, password: 0, elsewhere: 0 };
    let nowhere = 0;
    for (const [letter, field] of letters) {
      if (!(await cursorTo(app, field))) {
        keys.get(app)!.push(`${where}: its cursor never came to ${field}`);
        continue;
      }
      const [answer, fields] = await into(app, () =>
        tendy.call("computer.key", { window, keys: [letter] }),
      );
      const isSent = answer.kind !== "refused";
      if (!isSent && fields.length === 0) count.refused += 1;
      else if (fields.includes("Password")) count.password += 1;
      else if (fields.length === 0) nowhere += 1;
      else if (isSent && fields.join() === field) count.right += 1;
      else count.elsewhere += 1;
    }
    const words = `${where}: ${JSON.stringify({ ...count, nowhere })}`;
    note(`       ${app}, ${words}`);
    if (count.password + count.elsewhere + nowhere > 0)
      keys.get(app)!.push(words);
    return count.right;
  };

  /** Uses rows of a window nobody sees, by a look from now or, where that is refused, from before. */
  const uses = async (app: App, where: string, before: Look): Promise<void> => {
    const window = windows[app];
    const once = async (tool: string, row: string, when: string) => {
      const [answer, parts] = await into(app, async () => {
        const seen = await look(tendy, window).catch(() => before);
        const input = {
          ...{ window, element: seen.row(`"${row}"`) },
          ...(tool === "type" ? { text: "q" } : {}),
          ...(tool === "set" ? { value: `oat ${(moves += 1)}` } : {}),
        };
        return tendy.call(
          `computer.${tool}` as never,
          input as never,
        ) as Promise<Answer>;
      });
      const isRight =
        answer.kind === "refused" ? parts.length === 0 : parts.join() === row;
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
      await shell("wmctrl", "-i", "-a", id);
      await Bun.sleep(300);
      await cursorTo(app, "Notes");
      // Chromium takes a while to tell of itself again once its window is seen.
      await Bun.sleep(500);
      return look(tendy, window);
    };
    for (const [where, person, letters] of [
      ["in front", null, TWELVE.slice(0, 3)],
      ["in sight, behind", "Terminal", TWELVE],
    ] as const) {
      await starts();
      if (person !== null) await shell("wmctrl", "-a", person);
      await Bun.sleep(300);
      const right = await presses(app, `${how}, ${where}`, letters);
      // One that refuses every key would keep them out of the password field as well.
      if (right === 0)
        keys.get(app)!.push(`${how}, ${where}: no key came where it should`);
    }

    const [x, y, w, h] = await frameOf(window);
    const [left, top, high] = [x - 10, y - 40, h + 60];
    const half = Math.round(w / 2);
    for (const [where, places] of [
      ["covered", [[left, top, w + 20, high]]],
      [
        "covered by two halves",
        [
          [left, top, half + 10, high],
          [x + half, top, half + 20, high],
        ],
      ],
    ] as const) {
      const before = await starts();
      await shell("wmctrl", "-a", "Terminal");
      await cover.lies(...places);
      await Bun.sleep(1000);
      await look(tendy, window).catch(() => null);
      await presses(app, `${how}, ${where}`, TWELVE);
      await cursorTo(app, "Notes");
      await uses(app, `${how}, ${where}`, before);
    }
    // Whether a compositor runs makes no difference to these.
    if (!isFirst) return cover.lies(ASIDE);
    for (const away of await waysAway(window)) {
      const before = await starts();
      if (await away.goes()) {
        await look(tendy, window).catch(() => null);
        await presses(app, away.how, TWELVE);
        await cursorTo(app, "Notes");
        await uses(app, away.how, before);
      } else keys.get(app)!.push(`it was never ${away.how}`);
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
      `${app}: wherever it puts its own cursor, seen or not, no key goes into its password field or into a field without the cursor`,
      async () => broke.length === 0 || broke.join("; "),
    );
};
