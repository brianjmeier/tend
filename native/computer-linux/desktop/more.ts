import type { Answer, Json } from "tend";

import {
  APPS,
  arrives,
  logged,
  look,
  puts,
  says,
  shell,
  spread,
  windowsOf,
  type App,
  type Arrived,
  type Check,
  type Tendy,
  type Windows,
} from "./tend";

/**
 * Where what a Tendy does goes while more of the same app is open, a second window, a menu or a dialog, and by who has the
 * keyboard: one of those, a password field, or no window at all.
 *
 *   run.sh more debian xfwm4     tries this alone
 */

const hand = (...words: readonly string[]) =>
  shell("python3", "/desk/hand.py", ...words);
const TAB = "0xff09";

/** What reached an app since then, without its windows coming and going. */
const got = (app: App, from: number): readonly Arrived[] =>
  logged(app, from).filter(
    ({ what }) => !["active", "shown", "cursor"].includes(what),
  );
/** Whether that went to the second window. */
const isInSecond = ({ window, field }: Arrived): boolean =>
  window === "two" || field === "Other" || field === "Pin";

export const whileMoreIsOpen = async ({
  tendy,
  windows,
  check,
  personStops,
}: {
  readonly tendy: Tendy;
  readonly windows: Windows;
  readonly check: Check;
  /** Has the person press the bar's button, says whether that ended the Tendy's work, and lets it go on. */
  readonly personStops: () => Promise<boolean | string>;
}): Promise<void> => {
  const call = (tool: string, input: { readonly [key: string]: Json }) =>
    tendy.call(`computer.${tool}` as never, input as never) as Promise<Answer>;

  for (const app of APPS) {
    const window = windows[app];
    await spread(windows);
    const row = async (words: string) => ({
      ...{ window, element: (await look(tendy, window)).row(words) },
    });
    /** Presses Tab as the person until what they type next goes into that field of the second window. */
    const reaches = async (
      field: "Other" | "Pin" | "Password" | "Notes",
    ): Promise<void> => {
      for (let at = 0; at < 12; at += 1) {
        const from = logged(app).length;
        await hand("type", "z");
        if (await arrives(app, from, (one) => one.field === field, 400)) return;
        await hand("key", TAB);
        await Bun.sleep(100);
      }
      throw new Error(`the person's keyboard never came to ${field}`);
    };
    const own = await puts(app, "second");
    const second = async (): Promise<number> => {
      const all = await windowsOf(tendy);
      const two = all.find(({ title }) => title === `Probe ${app} two`)?.window;
      if (two === undefined) throw new Error("the second window is not listed");
      await shell("wmctrl", "-i", "-a", String(two));
      await Bun.sleep(400);
      await reaches("Other");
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
      `${app}: with a second window of it in front, everything goes into the one that was meant`,
      async () => {
        if (typeof two === "string") return two;
        const from = logged(app).length;
        const answers = [
          await call("type", { ...(await row('"Name"')), text: "oak" }),
          await call("key", { window, keys: ["e"] }),
          await call("click", await row('"Add"')),
          await call("set", { ...(await row('"Volume"')), value: "60" }),
          // Electron's menus cannot be used from behind.
          ...(app === "electron"
            ? []
            : [await call("menu", { window, path: ["File", "Save Note"] })]),
        ];
        await Bun.sleep(300);
        const all = got(app, from);
        const isWhole =
          all.some(
            ({ field, value }) => field === "Volume" && Number(value) === 60,
          ) &&
          (app === "electron" || all.some(({ what }) => what === "menu")) &&
          all.some(({ value }) => String(value).includes("oak")) &&
          all.some(({ what, key }) => what === "key" && key === "e") &&
          all.some(({ what }) => what === "clicked");
        return (
          (isWhole && !all.some(isInSecond)) ||
          `${JSON.stringify(all)} ${answers.map(says).join(" ").slice(0, 300)}`
        );
      },
    );
    await check(
      `${app}: what the person types in its second window stays there, whole`,
      async () => {
        if (typeof two === "string") return two;
        const from = logged(app).length;
        let ended = false;
        const typing = hand("type", "x".repeat(40)).then(() => {
          ended = true;
        });
        let sent = 0;
        while (!ended) {
          const answer = await call("key", { window, keys: ["c"] });
          if (answer.kind !== "refused") sent += 1;
        }
        await typing;
        await Bun.sleep(400);
        const keys = got(app, from).filter(({ what }) => what === "key");
        const count = (key: string, isSecond: boolean): number =>
          keys.filter((one) => one.key === key && isInSecond(one) === isSecond)
            .length;
        const whole = [count("x", true), count("c", false), keys.length];
        return (
          (sent > 2 && whole.join() === [40, sent, 40 + sent].join()) ||
          `${sent} sent; x in the second, c in the first, all: ${whole.join(", ")}`
        );
      },
    );
    await check(
      `${app}: no key goes into a password field that has the keyboard, in this window or another of it`,
      async () => {
        if (typeof two === "string") return two;
        const wrong: string[] = [];
        const tries = async (at: number): Promise<void> => {
          const from = logged(app).length;
          const answer = await call("key", { window: at, keys: ["a"] });
          await Bun.sleep(300);
          const all = got(app, from);
          if (answer.kind !== "refused" || all.length > 0)
            wrong.push(`${JSON.stringify(all)} ${says(answer).slice(0, 160)}`);
        };
        await reaches("Pin");
        await tries(two);
        await shell("wmctrl", "-i", "-a", String(window));
        await Bun.sleep(300);
        await reaches("Password");
        await tries(window);
        // Text for another field of the same window still finds its way.
        const from = logged(app).length;
        await call("type", { ...(await row('"Name"')), text: "elm" });
        await Bun.sleep(300);
        const all = got(app, from);
        if (
          !all.some(({ field }) => field === "Name") ||
          all.some(({ field }) => field === "Password")
        )
          wrong.push(`elm went to ${JSON.stringify(all)}`);
        return wrong.length === 0 || wrong.join("; ");
      },
    );
    if (app !== "electron")
      await check(
        `${app}: while it asks for a file, its second window is shut as well`,
        async () => {
          if (typeof two === "string") return two;
          await call("menu", { window, path: ["File", "Choose File"] });
          for (let at = 0; at < 60; at += 1) {
            if ((await shell("wmctrl", "-l")).includes(" Fern")) break;
            await Bun.sleep(50);
          }
          await Bun.sleep(300);
          const isOpen = (await shell("wmctrl", "-l")).includes(" Fern");
          const answers = [
            await call("look", { window }),
            await call("look", { window: two }),
            await call("key", { window: two, keys: ["b"] }),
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
        `${app}: with a ${over} of its own open, nothing that is typed goes into it, and it stays open`,
        async () => {
          await shell("wmctrl", "-i", "-a", String(window));
          await Bun.sleep(400);
          const name = await row('"Name"');
          const opened = await puts(app, over);
          const from = logged(app).length;
          const answers = [
            // The first letters of what is in the menu, and what presses a dialog's button.
            await call("type", { ...name, text: "scab" }),
            await call("key", { window, keys: ["s"] }),
            await call("key", { window, keys: ["return"] }),
          ];
          await Bun.sleep(400);
          const all = got(app, from);
          const isOpen = await opened.isThere();
          const [typed] = answers;
          const wrong = [
            ...(isOpen ? [] : ["it is gone"]),
            ...(all.some(({ what }) => what === "menu")
              ? ["something in it was chosen"]
              : []),
            ...(typed!.kind !== "refused" &&
            !all.some(({ value }) => String(value).endsWith("scab"))
              ? ["the text did not come whole into its field"]
              : []),
          ];
          await opened.goes();
          return (
            wrong.length === 0 ||
            `${wrong.join(", ")}: ${JSON.stringify(all.map(({ what, item, key, value }) => [what, item ?? key ?? value]))} ${answers.map(says).join(" / ").slice(0, 300)}`
          );
        },
      );
    await check(
      `${app}: while no window has the keyboard, text and a key go into the one that was meant`,
      async () => {
        await reaches("Notes");
        const name = await row('"Name"');
        // X then sends keys to whatever lies under the pointer.
        await shell("xdotool", "windowfocus", "1");
        await Bun.sleep(200);
        const before = await shell("xdotool", "getwindowfocus");
        const from = logged(app).length;
        const answers = [
          await call("type", { ...name, text: "rye" }),
          await call("key", { window, keys: ["e"] }),
        ];
        await Bun.sleep(300);
        const all = got(app, from);
        const isWhole =
          all.some(({ value }) => String(value).includes("rye")) &&
          all.some(({ what, key }) => what === "key" && key === "e");
        return (
          isWhole ||
          `the keyboard was with ${before || "no window"}; ${JSON.stringify(all)} ${answers.map(says).join(" / ").slice(0, 300)}`
        );
      },
    );

    // In front.
    await call("takeOver", { why: "trying the pointer" });
    await shell("xdotool", "windowmove", String(window), "60", "120");
    /** Clicks at the button while that lies there, and says what came of it. */
    const clicks = async (
      isThere: () => Promise<boolean>,
    ): Promise<boolean | string> => {
      await look(tendy, window);
      const from = logged(app).length;
      const was = await isThere();
      const answer = await call("click", { window, x: 260, y: 48 });
      await Bun.sleep(400);
      const all = got(app, from).filter(({ what }) => what !== "key");
      const isClicked = all.map(({ what }) => what).join() === "clicked";
      const isRight = answer.kind === "refused" ? all.length === 0 : isClicked;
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
        await shell("wmctrl", "-i", "-a", String(it.window));
        await Bun.sleep(400);
        const held = await clicks(over.isThere);
        await over.goes();
        return held;
      },
    );
    await check(
      `${app}: in front, with a menu of its own open, a click is refused or lands where it was meant, and chooses nothing`,
      async () => {
        await shell("wmctrl", "-i", "-a", String(window));
        await Bun.sleep(300);
        const over = await puts(app, "menu");
        const held = await clicks(over.isThere);
        await over.goes();
        return held;
      },
    );
    await check(
      `${app}: with a menu of its own open, the person's click on the bar still ends it`,
      async () => {
        await call("takeOver", { why: "trying the pointer" });
        await Bun.sleep(300);
        const over = await puts(app, "menu");
        const held = await personStops();
        await over.goes();
        return held;
      },
    );
    await call("giveBack", {});
  }
};
