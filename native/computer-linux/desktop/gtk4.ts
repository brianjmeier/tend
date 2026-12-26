import { writeFileSync } from "node:fs";

import type { Json } from "tend";

import {
  switchesTo,
  arrives,
  callsOf,
  comesUp,
  cursorTo,
  givesAway,
  hand,
  logged,
  look,
  puts,
  SCALE,
  says,
  shell,
  typesElsewhere,
  windowsOf,
  type Arrived,
  type Check,
  type Tendy,
} from "./tend";

/**
 * What an app built on GTK 4 needs beside the promises of more.ts and values.ts, which are held for it as well. It names its own
 * password field an ordinary one in words, says nothing at all of an older kind that only shows dots, and tells where its rows are
 * from the corner of their window alone.
 *
 *   run.sh gtk4 debian openbox     tries this and those
 */

const APP = "gtk4";
/** What stands in a hidden field, made up. */
const SECRET = "marigold";
let turns = 0;

/** Has the app put that into one of its fields by itself, as it does with a password it kept. */
export const fills = async (field: string, value: string): Promise<void> => {
  const from = logged(APP).length;
  writeFileSync(
    `/tmp/log/${APP}.do`,
    `fill ${field} ${value || "nothing"} ${(turns += 1)}`,
  );
  const isFull = await arrives(APP, from, ({ what }) => what === "filled");
  if (!isFull) throw new Error(`${field} was never filled`);
  await Bun.sleep(200);
};
const came = (from: number): readonly Arrived[] =>
  logged(APP, from).filter(({ what }) =>
    ["key", "changed", "entered", "clicked"].includes(what),
  );

export const ofGtk4 = async (
  tendy: Tendy,
  window: number,
  check: Check,
): Promise<void> => {
  const call = callsOf(tendy);
  for (const [field, kind] of [
    ["Password", "its own password field"],
    ["Dots", "an older field that only shows dots"],
  ] as const)
    await check(
      `gtk4: what stands in ${kind} is in no look and no answer, and cannot be guessed at by find, whoever typed it`,
      async () => {
        const wrong: string[] = [];
        for (const who of ["the person", "the app"]) {
          await fills(field, "");
          await comesUp(window);
          if (who === "the app") await fills(field, SECRET);
          else {
            if (!(await cursorTo(APP, field)))
              return `its cursor never came to ${field}`;
            await hand("type", SECRET);
            await Bun.sleep(300);
          }
          const held = logged(APP)
            .filter((one) => one.what === "changed" && one.field === field)
            .at(-1);
          if (held?.value !== SECRET) return `${who} never filled ${field}`;
          const { text } = await look(tendy, window);
          const shown = [...(await givesAway(tendy, window, SECRET))];
          await typesElsewhere();
          const answer = await call("click", {
            ...{ window, element: (await look(tendy, window)).row('"Add"') },
          });
          if (answer.kind === "refused" || says(answer).includes(SECRET))
            shown.push(says(answer));
          if (shown.length > 0 || !text.includes(`"${field}"`))
            wrong.push(
              `by ${who}: ${shown.map((line) => line.trim().slice(0, 160)).join(" / ") || `no row "${field}"`}`,
            );
        }
        await fills(field, "");
        return wrong.length === 0 || wrong.join("; ");
      },
    );
  for (const [field, kind] of [
    ["Password", "its password field"],
    ["Dots", "an older field that shows dots"],
  ] as const)
    await check(
      `gtk4: text, a value and keys into ${kind} are refused, from behind and in front, and none arrives`,
      async () => {
        const wrong: string[] = [];
        // While the older one is empty nothing sets it apart.
        await fills(field, SECRET);
        for (const isInFront of [false, true]) {
          if (isInFront) {
            await call("takeOver", { why: "trying a password field" });
            await comesUp(window);
            if (!(await cursorTo(APP, field)))
              return `its cursor never came to ${field}`;
          } else {
            await switchesTo("Terminal");
            await Bun.sleep(400);
          }
          const element = (await look(tendy, window)).row(`"${field}"`);
          for (const [tool, input] of [
            ["type", { element, text: "oat" }],
            ["set", { element, value: "oat" }],
            ["key", { element, keys: ["b"] }],
            ["key", { keys: ["b"] }],
            ["key", { keys: ["return"] }],
          ] as readonly (readonly [
            "type" | "set" | "key",
            { readonly [name: string]: Json },
          ])[]) {
            const from = logged(APP).length;
            const answer = await call(tool, { window, ...input });
            await Bun.sleep(200);
            if (answer.kind !== "refused" || came(from).length > 0)
              wrong.push(
                `${isInFront ? "in front" : "behind"}, ${tool}: ${JSON.stringify(came(from))} ${says(answer).slice(0, 160)}`,
              );
          }
        }
        await call("giveBack", {});
        await fills(field, "");
        return wrong.length === 0 || wrong.join("; ");
      },
    );
  await check(
    "gtk4: no key or text enters an unclassified empty field, even for a moment",
    async () => {
      const wrong: string[] = [];
      for (const field of ["Dots", "Password", "Name"]) {
        for (const isInFront of [false, true]) {
          await fills(field, "");
          if (isInFront) {
            await call("takeOver", { why: "trying a hidden field" });
            await comesUp(window);
            if (!(await cursorTo(APP, field))) return `no cursor in ${field}`;
          } else await typesElsewhere();
          const element = (await look(tendy, window)).row(`"${field}"`);
          for (const [tool, input] of [
            ["type", { element, text: "oat" }],
            ["set", { element, value: "oat" }],
            ["key", { element, keys: ["return"] }],
            ["key", { element, keys: ["b"] }],
            ["key", { keys: ["b"] }],
          ] as const) {
            const from = logged(APP).length;
            const answer = await call(tool, { window, ...input });
            await Bun.sleep(150);
            if (answer.kind !== "refused" || came(from).length !== 0)
              wrong.push(
                `${field}, ${isInFront ? "in front" : "behind"}, ${tool}: ${JSON.stringify(came(from))} ${says(answer).slice(0, 160)}`,
              );
          }
          await call("giveBack", {});
        }
      }
      return wrong.length === 0 || wrong.join("; ");
    },
  );
  await check(
    "gtk4: from behind, text, a value, a scroll and a click by a row go to that row and nowhere else",
    async () => {
      const wrong: string[] = [];
      await switchesTo("Terminal");
      await Bun.sleep(400);
      await fills("Name", "N");
      await fills("Notes", "N");
      for (const [tool, name, input] of [
        ["type", "Name", { text: "oat" }],
        ["type", "Notes", { text: "elm" }],
        ["set", "Name", { value: "fern" }],
        ["set", "Volume", { value: "20" }],
        ["scroll", "Volume", { direction: "down", notches: 3 }],
        ["click", "Add", {}],
      ] as const) {
        const element = (await look(tendy, window)).row(`"${name}"`);
        const from = logged(APP).length;
        const answer = await call(tool, { window, element, ...input });
        await Bun.sleep(300);
        const all = came(from);
        if (
          answer.kind === "refused" ||
          all.length === 0 ||
          all.some(
            ({ what, field, button }) =>
              what === "key" || (field ?? button) !== name,
          )
        )
          wrong.push(
            `${tool} for ${name}: ${JSON.stringify(all)} ${says(answer).slice(0, 160)}`,
          );
      }
      return wrong.length === 0 || wrong.join("; ");
    },
  );
  await check(
    "gtk4: of its two windows of one size side by side, the one in front has its own rows and the other has none",
    async () => {
      const own = await puts(APP, "second");
      const wrong: string[] = [];
      const [first, second] = [/"(Name|Notes|Add)"/, /"(Other|Pin|Keep)"/];
      const two = (await windowsOf(tendy)).find(
        ({ title }) => title === `Probe ${APP} two`,
      )?.window;
      if (two === undefined) return "the second window is not listed";
      for (const [one, x] of [
        [window, "20"],
        [two, "650"],
      ] as const) {
        await shell("xdotool", "windowsize", String(one), "600", "560");
        await shell("xdotool", "windowmove", String(one), x, "100");
      }
      for (const [front, other, its, others] of [
        [window, two, first, second],
        [two, window, second, first],
      ] as const) {
        await switchesTo(front);
        await Bun.sleep(700);
        const seen = (await look(tendy, front)).text;
        if (!its.test(seen) || others.test(seen))
          wrong.push(`the one in front: ${seen.slice(0, 200)}`);
        const beside = (await look(tendy, other)).text;
        if (first.test(beside) || second.test(beside))
          wrong.push(`the other: ${beside.slice(0, 200)}`);
      }
      await own.goes();
      // As it opened, since what comes next aims at places in it.
      const size = [520 * SCALE, 560 * SCALE].map(String);
      await shell("xdotool", "windowsize", String(window), ...size);
      await Bun.sleep(300);
      return wrong.length === 0 || wrong.join("; ");
    },
  );
};
