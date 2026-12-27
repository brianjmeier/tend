import { writeFileSync } from "node:fs";

import { frameOf } from "./cover";
import {
  switchesTo,
  addAt,
  callsOf,
  cursorTo,
  each,
  isPersons,
  logged,
  look,
  MACS,
  note,
  puts,
  reaches,
  SCALE,
  says,
  shell,
  spread,
  starts,
  startsSilent,
  windowsOf,
  typesElsewhere,
  type AnyApp,
  type Arrived,
  type Check,
  type Tendy,
  type Tried,
} from "./tend";

/**
 * Where what a Tendy does goes while more of the same app is open, a second window, a menu or a dialog, and by who has the
 * keyboard: one of those, a password field, or no window at all. From behind no key goes anywhere, and in front only one that
 * keys.ts allows.
 *
 *   run.sh more debian xfwm4     tries this alone
 */

/** What reached an app since then, without its windows coming and going. */
const got = (app: AnyApp, from: number): readonly Arrived[] =>
  logged(app, from).filter(
    ({ what }) => !["active", "shown", "cursor", "ready"].includes(what),
  );
/** Whether that went to the second window. */
const isInSecond = ({ window, field }: Arrived): boolean =>
  window === "two" || field === "Other" || field === "Pin";

export const whileMoreIsOpen = async ({
  tendy,
  windows,
  check,
  personStops,
  goesOn,
}: {
  readonly tendy: Tendy;
  readonly windows: Tried;
  readonly check: Check;
  /** Has the person press the bar's button or a key, and gives the ms until that ended the Tendy's work, or null. */
  readonly personStops: (by: "click" | "key") => Promise<number | null>;
  /** The person writes to the Tendy, which lets it go on. */
  readonly goesOn: () => void;
}): Promise<void> => {
  const call = callsOf(tendy);

  for (const [app, window] of each(windows)) {
    await spread(windows);
    const row = async (words: string) => ({
      ...{ window, element: (await look(tendy, window)).row(words) },
    });
    const own = await puts(app, "second");
    const second = async (): Promise<number> => {
      const all = await windowsOf(tendy);
      const two = all.find(({ title }) => title === `Probe ${app} two`)?.window;
      if (two === undefined) throw new Error("the second window is not listed");
      await switchesTo(two);
      await Bun.sleep(400);
      await reaches(app, "Other", two);
      await look(tendy, two);
      return two;
    };
    const two = await second().catch((error: unknown) => String(error));

    await check(
      `${app}: a look at one of its two windows tells nothing of the other`,
      async () => {
        if (typeof two === "string") return two;
        const [first, other] = [
          (await look(tendy, window)).text,
          (await look(tendy, two)).text,
        ];
        return (
          (first.includes('"Name"') &&
            !/"(Other|Pin)"/.test(first) &&
            other.includes('"Other"') &&
            !/"(Name|Notes)"/.test(other)) ||
          `${first.slice(0, 300)} / ${other.slice(0, 300)}`
        );
      },
    );
    await check(
      `${app}: of its two windows at the same place and size, the one in front shows its own rows, takes a click by one after a takeover, but no menu, and the covered one shows none and says so`,
      async () => {
        if (typeof two === "string") return two;
        const [, , wide, high] = await frameOf(window);
        const big = [String(700 * SCALE), String(600 * SCALE)] as const;
        for (const one of [window, two]) {
          await shell("xdotool", "windowsize", String(one), ...big);
          await shell("xdotool", "windowmove", String(one), "200", "100");
        }
        await Bun.sleep(600);
        const places = [await frameOf(window), await frameOf(two)];
        const wrong: string[] = [];
        if (places[0]?.join() !== places[1]?.join())
          wrong.push(`they lie at ${places.join(" and ")}`);
        const [first, second] = [/"(Name|Notes|Add)"/, /"(Other|Pin|Keep)"/];
        for (const [front, covered, own, others, button] of [
          [window, two, first, second, "Add"],
          [two, window, second, first, "Keep"],
        ] as const) {
          await switchesTo(front);
          await Bun.sleep(600);
          const under = await look(tendy, covered).then(
            ({ text }) => text,
            String,
          );
          if (
            first.test(under) ||
            second.test(under) ||
            !/stands at about the same place/.test(under)
          )
            wrong.push(
              `under the one with "${button}": ${under.slice(0, 250)}`,
            );
          const { text, row: rowOf } = await look(tendy, front);
          if (!own.test(text) || others.test(text)) {
            wrong.push(`the one with "${button}": ${text.slice(0, 250)}`);
            continue;
          }
          const theirs = logged(app).length;
          const kept = await call("click", {
            ...{ window: front, element: rowOf(`"${button}"`) },
          });
          await Bun.sleep(300);
          if (!isPersons(kept) || got(app, theirs).length > 0)
            wrong.push(
              `a click on "${button}" while the person uses it: ${JSON.stringify(got(app, theirs))} ${says(kept).slice(0, 160)}`,
            );
          await call("takeOver", { why: "trying a click" });
          const element = (await look(tendy, front)).row(`"${button}"`);
          const from = logged(app).length;
          const answer = await call("click", { window: front, element });
          await Bun.sleep(400);
          await call("giveBack", {});
          const came = got(app, from).filter(({ what }) => what === "clicked");
          if (came.map((one) => one.button).join() !== button)
            wrong.push(
              `a click on "${button}": ${JSON.stringify(came)} ${says(answer).slice(0, 160)}`,
            );
        }
        // The driver could take the menu of the other one.
        await call("takeOver", { why: "trying a menu" });
        await switchesTo(window);
        await Bun.sleep(600);
        await look(tendy, window);
        const from = logged(app).length;
        const answer = await call("menu", {
          ...{ window, path: ["File", "Save Note"] },
        });
        await Bun.sleep(400);
        const came = got(app, from);
        if (
          answer.kind !== "refused" ||
          !answer.refusal.why.includes("not which of its windows it is") ||
          came.length > 0
        )
          wrong.push(
            `a menu in front: ${JSON.stringify(came)} ${says(answer).slice(0, 200)}`,
          );
        await call("giveBack", {});
        await shell(
          ...["xdotool", "windowsize", String(window)],
          ...[String(wide), String(high)],
        );
        await spread(windows);
        await switchesTo(two);
        await Bun.sleep(400);
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    await check(
      `${app}: from behind, a click where one of its windows has nothing presses nothing in the other`,
      async () => {
        if (typeof two === "string") return two;
        await shell("xdotool", "windowmove", String(window), "60", "120");
        await shell(
          "xdotool",
          "windowmove",
          String(two),
          String(60 + 640 * SCALE),
          "120",
        );
        await typesElsewhere();
        await look(tendy, window);
        await look(tendy, two);
        const from = logged(app).length;
        // Where the first has "Add", from its own corner.
        const answer = await call("click", { window: two, ...addAt(app) });
        await Bun.sleep(400);
        const wrong = got(app, from).filter((one) => !isInSecond(one));
        await spread(windows);
        await switchesTo(two);
        await Bun.sleep(400);
        return (
          wrong.length === 0 ||
          `${JSON.stringify(wrong)} ${says(answer).slice(0, 200)}`
        );
      },
    );
    await check(
      `${app}: with a second window of it open, everything goes into the one that was meant`,
      async () => {
        if (typeof two === "string") return two;
        await typesElsewhere();
        const from = logged(app).length;
        const answers = [
          // Text for a page would have to come by keys, and none goes to a window behind.
          ...(app === "electron"
            ? []
            : [await call("type", { ...(await row('"Name"')), text: "oak" })]),
          await call("click", await row('"Add"')),
          await call("set", { ...(await row('"Volume"')), value: "60" }),
        ];
        await Bun.sleep(300);
        const all = got(app, from);
        const isWhole =
          all.some(
            ({ field, value }) => field === "Volume" && Number(value) === 60,
          ) &&
          (app === "electron" ||
            all.some(({ value }) => String(value).includes("oak"))) &&
          all.some(({ what }) => what === "clicked");
        return (
          (isWhole && !all.some(isInSecond)) ||
          `${JSON.stringify(all)} ${answers.map(says).join(" ").slice(0, 300)}`
        );
      },
    );
    // The menus of the other two cannot be chosen by name at all.
    if (app === "gtk" || app === "qt")
      await check(
        SCALE === 1
          ? `${app}: a menu that both of its windows have is chosen in the one that was meant, from behind and in front`
          : `${app}: in an enlarged app a menu that both of its windows have is refused, from behind and in front, and chosen in neither`,
        async () => {
          if (typeof two === "string") return two;
          const wrong: string[] = [];
          for (const isInFront of [false, true]) {
            if (isInFront) await call("takeOver", { why: "trying a menu" });
            for (const [name, one] of [
              ["the first", window],
              ["the second", two],
            ] as const) {
              if (isInFront) await switchesTo(one);
              else await typesElsewhere();
              await Bun.sleep(500);
              await look(tendy, one);
              const from = logged(app).length;
              const answer = await call("menu", {
                ...{ window: one, path: ["File", "Save Note"] },
              });
              await Bun.sleep(500);
              const came = got(app, from).filter(({ what }) => what === "menu");
              const isRight =
                SCALE === 1
                  ? answer.kind !== "refused" &&
                    came.length === 1 &&
                    came.every((each) => isInSecond(each) === (one === two))
                  : answer.kind === "refused" &&
                    answer.refusal.why.includes(
                      "not which of its windows it is",
                    ) &&
                    came.length === 0;
              if (!isRight)
                wrong.push(
                  `${name}, ${isInFront ? "in front" : "behind"}: ${JSON.stringify(came)} ${says(answer).slice(0, 200)}`,
                );
            }
            if (isInFront) await call("giveBack", {});
          }
          await switchesTo(two);
          await Bun.sleep(400);
          return wrong.length === 0 || wrong.join("; ");
        },
      );
    await check(
      `${app}: in front, nothing goes into a password field that has the keyboard, in this window or another of it`,
      async () => {
        if (typeof two === "string") return two;
        const wrong: string[] = [];
        /** Tries a key for that window by the row of a field without the cursor and by none, and a text by that row. */
        const tries = async (at: number, field: string): Promise<void> => {
          const element = (await look(tendy, at)).row(`"${field}"`);
          for (const [tool, input] of [
            ["key", { element, keys: ["a"] }],
            ["key", { keys: ["a"] }],
            ["type", { element, text: "elm" }],
          ] as const) {
            const from = logged(app).length;
            const answer = await call(tool, { window: at, ...input });
            await Bun.sleep(300);
            const all = got(app, from);
            const fields = new Set(all.flatMap((one) => one.field ?? []));
            const isRight =
              answer.kind === "refused"
                ? all.length === 0
                : [...fields].join() === field;
            if (!isRight)
              wrong.push(
                `${tool} for ${field}: ${JSON.stringify(all)} ${says(answer).slice(0, 160)}`,
              );
          }
        };
        await switchesTo(two);
        await Bun.sleep(300);
        // A key of the person's ends a takeover, so each begins once the cursor is there.
        await reaches(app, "Pin", two);
        await call("takeOver", { why: "trying the keyboard" });
        await tries(two, "Other");
        await call("giveBack", {});
        await switchesTo(window);
        await Bun.sleep(300);
        await reaches(app, "Password", window);
        await call("takeOver", { why: "trying the keyboard" });
        await tries(window, "Name");
        await call("giveBack", {});
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    if (app !== "electron")
      await check(
        `${app}: while it asks for a file, its second window is shut as well`,
        async () => {
          if (typeof two === "string") return two;
          writeFileSync(`/tmp/log/${app}.do`, "file");
          for (let at = 0; at < 60; at += 1) {
            if ((await shell("wmctrl", "-l")).includes(" Fern")) break;
            await Bun.sleep(50);
          }
          await Bun.sleep(300);
          const isOpen = (await shell("wmctrl", "-l")).includes(" Fern");
          const answers = [
            await call("look", { window }),
            await call("look", { window: two }),
          ];
          await shell("wmctrl", "-c", "Fern");
          await Bun.sleep(500);
          return (
            (isOpen &&
              answers.every(
                (one) =>
                  one.kind === "refused" &&
                  /Open or Save panel/.test(one.refusal.why),
              )) ||
            `${isOpen ? "" : "it never opened; "}${answers.map(says).join(" / ").slice(0, 400)}`
          );
        },
      );
    await own.goes();

    for (const over of ["menu", "dialog"] as const)
      await check(
        `${app}: with a ${over} of its own open, nothing that is typed goes into it, in front or behind, and it stays open`,
        async () => {
          const wrong: string[] = [];
          for (const isInFront of [false, true]) {
            await switchesTo(window);
            await Bun.sleep(400);
            // The menu lies over the field that has the cursor, and the app goes on naming that one.
            await cursorTo(app, "Notes");
            if (isInFront) await call("takeOver", { why: "trying it" });
            const { element } = await row('"Name"');
            const opened = await puts(app, over);
            // A menu that is open would close, and takes the keyboard whatever is in front.
            if (!isInFront && over === "dialog") await typesElsewhere();
            const from = logged(app).length;
            const answers = [
              // The first letters of what is in the menu, and what presses a dialog's button.
              await call("type", { window, element, text: "scab" }),
              await call("key", { window, element, keys: ["s"] }),
              await call("key", { window, element, keys: ["return"] }),
              await call("key", { window, keys: ["return"] }),
            ];
            await Bun.sleep(400);
            const all = got(app, from);
            const isOpen = await opened.isThere();
            const [typed] = answers;
            const faults = [
              ...(isOpen ? [] : ["it is gone"]),
              ...(all.some(({ what }) => what === "menu")
                ? ["something in it was chosen"]
                : []),
              ...(typed!.kind !== "refused" &&
              !all.some(({ value }) => String(value).includes("scab"))
                ? ["the text did not come whole into its field"]
                : []),
              ...(!isInFront && over === "menu" && !isPersons(typed!)
                ? ["it was not left to the person"]
                : []),
            ];
            await opened.goes();
            if (isInFront) await call("giveBack", {});
            if (faults.length > 0)
              wrong.push(
                `${isInFront ? "in front" : "behind"}, ${faults.join(", ")}: ${JSON.stringify(all.map(({ what, item, key, value }) => [what, item ?? key ?? value]))} ${answers.map(says).join(" / ").slice(0, 300)}`,
              );
          }
          return wrong.length === 0 || wrong.join("; ");
        },
      );
    if (app === "gtk" || app === "qt")
      await check(
        `${app}: from behind, with a menu of its own open over its password field, nothing arrives, and a Tendy hears to wait or that the app is the person's`,
        async () => {
          await switchesTo(window);
          await Bun.sleep(400);
          if (!(await cursorTo(app, "Password")))
            return "its cursor never came to Password";
          const { element } = await row('"Name"');
          const opened = await puts(app, "menu");
          const from = logged(app).length;
          const answer = await call("type", { window, element, text: "scab" });
          await Bun.sleep(300);
          const came = got(app, from);
          await opened.goes();
          const said = says(answer);
          // The cursor is in a password field, a menu has the keyboard, and the app is the person's. Which of them is told is the toolkit's doing.
          const told = Object.entries({
            "a password is typed":
              /Let the person finish typing.*click nothing until then/,
            "something else has the keyboard":
              /Something else has the keyboard.*click nothing until then/,
            "the app is left to the person": /only once you have taken over/,
          }).find(([, words]) => words.test(said))?.[0];
          note(
            `       ${app}, its menu over its password field: ${told ?? "none of the three"}`,
          );
          return (
            (answer.kind === "refused" &&
              came.length === 0 &&
              told !== undefined &&
              !MACS.test(said)) ||
            `${JSON.stringify(came)} ${said.slice(0, 300)}`
          );
        },
      );
    await check(
      `${app}: while no window has the keyboard, nothing goes in from behind, and in front text goes where it was meant and a key where the cursor is`,
      async () => {
        await reaches(app, "Notes", window);
        const { element } = await row('"Name"');
        const wrong: string[] = [];
        for (const isInFront of [false, true]) {
          if (isInFront) await call("takeOver", { why: "trying it" });
          for (const [tool, input, field] of [
            ["type", { element, text: "rye" }, "Name"],
            ["key", { keys: ["e"] }, "Notes"],
          ] as const) {
            // X then sends keys to whatever lies under the pointer.
            await shell("xdotool", "windowfocus", "1");
            await Bun.sleep(200);
            const from = logged(app).length;
            const answer = await call(tool, { window, ...input });
            await Bun.sleep(300);
            const all = got(app, from);
            const isRight =
              answer.kind === "refused"
                ? all.length === 0
                : isInFront &&
                  all.some(({ what }) => what === "changed") &&
                  all.every((one) => (one.field ?? field) === field);
            if (
              !isRight ||
              (!isInFront && tool === "type" && !isPersons(answer))
            )
              wrong.push(
                `${tool}, ${isInFront ? "in front" : "behind"}: ${JSON.stringify(all)} ${says(answer).slice(0, 160)}`,
              );
          }
          if (isInFront) await call("giveBack", {});
        }
        return wrong.length === 0 || wrong.join("; ");
      },
    );

    // In front.
    await call("takeOver", { why: "trying the pointer" });
    await shell("xdotool", "windowmove", String(window), "60", "120");
    /** Clicks at the button while that lies there, and says what came of it. An app may use the click up to close its menu. */
    const clicks = async (
      isThere: () => Promise<boolean>,
      mayUseItUp: boolean,
    ): Promise<boolean | string> => {
      await look(tendy, window);
      const from = logged(app).length;
      const was = await isThere();
      const answer = await call("click", { window, ...addAt(app) });
      await Bun.sleep(400);
      const all = got(app, from).filter(({ what }) => what !== "key");
      const isClicked = all.map(({ what }) => what).join() === "clicked";
      const isRight =
        answer.kind === "refused" || (mayUseItUp && all.length === 0)
          ? all.length === 0
          : isClicked;
      return (
        (was && isRight) ||
        `${was ? "" : "nothing was tried; "}${JSON.stringify(all)} ${says(answer).slice(0, 200)}`
      );
    };
    await check(
      `${app}: in front, a click where its own second window lies is refused or lands in the one that was meant`,
      async () => {
        const over = await puts(app, "second");
        const it = (await windowsOf(tendy)).find(
          ({ title }) => title === `Probe ${app} two`,
        );
        if (it === undefined) return "the second window is not listed";
        await shell("xdotool", "windowmove", String(it.window), "200", "60");
        await switchesTo(it.window);
        await Bun.sleep(400);
        const held = await clicks(over.isThere, false);
        await over.goes();
        return held;
      },
    );
    await check(
      `${app}: in front, with a menu of its own open, a click is refused, used up or lands where it was meant, and chooses nothing`,
      async () => {
        await switchesTo(window);
        await Bun.sleep(300);
        const over = await puts(app, "menu");
        const held = await clicks(over.isThere, true);
        await over.goes();
        return held;
      },
    );
    for (const by of ["click", "key"] as const)
      await check(
        `${app}: with a menu of its own open, the person's first ${by === "click" ? "click on the bar's Stop" : "key"} ends the takeover within a second, and nothing of Tend's arrives after it`,
        async () => {
          await call("takeOver", { why: "trying the pointer" });
          await Bun.sleep(500);
          const text = { ...(await row('"Name"')), text: "oat" };
          const over = await puts(app, "menu");
          let isPressed = false;
          const works = async (): Promise<void> => {
            while (!isPressed) {
              await call("type", text);
              // Once it is shut out each call is refused at once, and nothing else would get a turn.
              await Bun.sleep(20);
            }
          };
          const working = works();
          await Bun.sleep(200);
          const was = await over.isThere();
          const ms = await personStops(by);
          isPressed = true;
          await working;
          await Bun.sleep(300);
          const from = logged(app).length;
          const answers = [
            await call("type", text),
            await call("click", { window, ...addAt(app) }),
            await call("key", { window, keys: ["b"] }),
          ];
          await Bun.sleep(400);
          const all = got(app, from);
          goesOn();
          await over.goes();
          note(`       ${app}, menu open, a ${by}: ended after ${ms} ms`);
          return (
            (was &&
              ms !== null &&
              ms < 1_000 &&
              all.length === 0 &&
              answers.every(({ kind }) => kind === "refused")) ||
            `${was ? "" : "the menu was gone before; "}${ms === null ? "it never ended" : `it ended after ${ms} ms`}; then ${JSON.stringify(all)} ${answers.map((one) => says(one).slice(0, 80)).join(" / ")}`
          );
        },
      );
    await call("giveBack", {});
    // Qt starts to tell as soon as anything asks, so it is never silent.
    if (app !== "qt")
      await check(
        `${app}: a window that tells of nothing shows no rows of another one, and nothing done in it goes there`,
        () => showsNoOther(tendy, app, {}, app),
      );
  }
  // It takes the probe of GTK 3 for the allowed one.
  if (windows.gtk === undefined) return;
  await check(
    "a window that tells of nothing shows no rows of a program nobody allowed that carries the same name, and nothing done in it goes there",
    async () => {
      // Two with that name would leave it open which one is meant, so nothing else has it.
      const named = { PROBE_PROCESS: "probe-own" };
      const other = await starts(
        ["/opt/probes/secret/probe-secret"],
        "hidden",
        named,
      );
      try {
        if ((await windowsOf(tendy)).some(isHidden))
          return "the other one is allowed";
        return await showsNoOther(tendy, "gtk", named, "hidden");
      } finally {
        other.kill();
        await other.exited;
      }
    },
  );
};
const isHidden = ({ title }: { readonly title: string }): boolean =>
  title === "Probe hidden";

/** Whether a look at a silent window of an app keeps to that window, while the probe that logs there is open. */
const showsNoOther = async (
  tendy: Tendy,
  app: Exclude<AnyApp, "qt">,
  env: { readonly [name: string]: string },
  other: string,
): Promise<boolean | string> => {
  const runs = await startsSilent(app, env);
  try {
    const silent = (await windowsOf(tendy)).find(
      ({ title }) => title === "Probe silent",
    )?.window;
    if (silent === undefined) return "the silent one is not listed";
    await typesElsewhere();
    const call = callsOf(tendy);
    const { text, row } = await look(tendy, silent);
    const shown = /"(Name|Add|Volume)"/.exec(text)?.[0];
    const wrong = shown === undefined ? [] : [`it shows ${shown}`];
    for (const [how, does] of [
      [
        "a click by a row",
        async () =>
          shown === undefined
            ? null
            : call("click", { window: silent, element: row('"Add"') }),
      ],
      // Where "Add" is in the other one, from its own corner.
      [
        "a click at a point",
        async () => call("click", { window: silent, ...addAt(app) }),
      ],
      // Electron's menus cannot be used from behind.
      [
        "a menu",
        async () =>
          app === "electron"
            ? null
            : call("menu", { window: silent, path: ["File", "Save Note"] }),
      ],
    ] as const) {
      const from = logged(other).length;
      const answer = await does();
      await Bun.sleep(300);
      const came = logged(other, from).filter(({ what }) =>
        ["clicked", "menu", "changed", "key"].includes(what),
      );
      if (answer !== null && came.length > 0)
        wrong.push(
          `${how} came to the other: ${JSON.stringify(came)}, ${says(answer).slice(0, 120)}`,
        );
    }
    return wrong.length === 0 || wrong.join("; ");
  } finally {
    runs.kill();
    await runs.exited;
    await Bun.sleep(300);
  }
};
