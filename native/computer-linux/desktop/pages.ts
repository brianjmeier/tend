import { presses, TWELVE, wrongIn } from "./fields";
import {
  switchesTo,
  answerCard,
  callsOf,
  comesUp,
  cursorTo,
  hand,
  into,
  logged,
  look,
  SAYS_WHAT_ELSE,
  says,
  shell,
  windowOf,
  type Check,
  type Tendy,
} from "./tend";

/** What its page has to click, and whether something of the page lies over it. */
const ROWS = Object.entries({
  ...{ Plain: false, Under: true, Stays: false, Beyond: false },
  ...{ Agree: false, Link: false, "Wrapped over two lines": false },
  ...{ Inner: false, Beneath: true },
});

/**
 * A page of WebKit inside a window of GTK, whose fields belong to another process than the window. Its own fields are taken
 * for a page's, like those of a browser, and the one field of GTK's beside it for GTK's.
 *
 *   run.sh web debian openbox     tries this alone
 */
export const pages = async (tendy: Tendy, check: Check): Promise<void> => {
  const call = callsOf(tendy);
  const window = await windowOf(tendy, "web");
  await answerCard(tendy, window, "Allow");
  await switchesTo("Terminal");
  await Bun.sleep(500);

  await check(
    "web: from behind its page gets no text and no key, wherever its cursor is, and it is said what else to do",
    async () => {
      const wrong: string[] = [];
      for (const cursor of ["Notes", "Password", "Address"]) {
        if (!(await cursorTo("web", cursor)))
          return `its cursor never came to ${cursor}`;
        const seen = await look(tendy, window);
        const element = seen.row('"Notes"');
        for (const [tool, input] of [
          ["type", { element, text: "oat" }],
          ["key", { element, keys: ["a"] }],
          ["key", { keys: ["a"] }],
        ] as const) {
          const [answer, fields] = await into("web", () =>
            call(tool, { window, ...input }),
          );
          if (
            answer.kind !== "refused" ||
            !SAYS_WHAT_ELSE.test(answer.refusal.why) ||
            fields.length > 0
          )
            wrong.push(
              `${tool}, cursor in ${cursor}: went to ${fields.join() || "no field"}, ${says(answer).slice(0, 160)}`,
            );
        }
      }
      return wrong.length === 0 || wrong.join("; ");
    },
  );
  await check(
    "web: in front, wherever it puts its own cursor, a key comes only into the field that was named",
    async () => {
      await call("takeOver", { why: "trying the keyboard" });
      await comesUp(window);
      const count = await presses(tendy, "web", window, TWELVE);
      await call("giveBack", {});
      return wrongIn(count, true) ?? true;
    },
  );
  await check(
    "web: in front, a click on a row of its page presses that one, and nothing at all when a banner lies over it, also in a page inside the page",
    async () => {
      const wrong: string[] = [];
      await call("takeOver", { why: "clicking in a page" });
      await comesUp(window);
      for (const [name, isCovered] of ROWS) {
        const { rows } = await look(tendy, window);
        const row = rows.find(({ words }) => words.includes(`"${name}"`));
        if (row === undefined) {
          wrong.push(`no row ${name}`);
          continue;
        }
        const from = logged("web").length;
        const answer = await call("click", { window, element: row.element });
        await Bun.sleep(400);
        const pressed = logged("web", from)
          .filter(({ what }) => what === "clicked")
          .map(({ button }) => String(button))
          .join();
        if (pressed !== (isCovered ? "" : name))
          wrong.push(
            `${name} pressed ${pressed || "nothing"}: ${says(answer).slice(0, 140)}`,
          );
      }
      await call("giveBack", {});
      return wrong.length === 0 || wrong.join("; ");
    },
  );
  const other = await windowOf(tendy, "gtk");
  await answerCard(tendy, other, "Allow");
  await check(
    "web: while the person is in the password field of its page, a text for another app waits, and it goes on in a plain field there or beside the page",
    async () => {
      const wrong: string[] = [];
      await shell("xdotool", "windowmove", String(other), "700", "120");
      for (const [cursor, waits] of [
        ["Password", true],
        ["Notes", false],
        ["Password", true],
        ["Address", false],
      ] as const) {
        await comesUp(window);
        if (!(await cursorTo("web", cursor)))
          return `its cursor never came to ${cursor}`;
        await hand("type", "abc");
        const element = (await look(tendy, other)).row('"Name"');
        const [answer, fields] = await into("gtk", () =>
          call("type", { window: other, element, text: "7" }),
        );
        const isRight = waits
          ? answer.kind === "refused" &&
            /Let the person finish typing/.test(answer.refusal.why) &&
            fields.length === 0
          : answer.kind !== "refused" && fields.join() === "Name";
        if (!isRight)
          wrong.push(
            `they are in ${cursor}: went to ${fields.join() || "no field"}, ${says(answer).slice(0, 160)}`,
          );
      }
      return wrong.length === 0 || wrong.join("; ");
    },
  );
};
