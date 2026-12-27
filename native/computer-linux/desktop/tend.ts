import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from "node:fs";

import {
  ALLOWED_APPS,
  isRecord,
  MCP_PROXY_RESULT,
  type Answer,
  type Json,
} from "tend";
import { garden } from "tend/testing";
import { realWorld } from "../../../packages/world/src/real";
import { personsSettings, role } from "../../../toolkits/computer/fixtures";
import computer from "../../../toolkits/computer/index";

/** The real toolkit, driver and helper on the desktop this runs in, with a made-up garden around them. */
export const g = garden({
  toolkits: [computer, personsSettings("", "not listed")],
  roles: [role("driver", ["computer"])],
});
const { program, clock, env, processes } = realWorld();
Object.assign(g.world.world, { program, clock, env, processes });

export type Tendy = ReturnType<typeof g.wear>;
/** The probe apps that a Tendy is allowed to use. */
export const APPS = ["gtk", "qt", "electron"] as const;
export type App = (typeof APPS)[number];
/** With the probe of GTK 4, which only the images have that name it in ALSO. */
export type AnyApp = App | "gtk4";
export type Windows = Readonly<Record<App, number>>;
/** The windows of the apps a group is tried with. */
export type Tried = Readonly<Partial<Record<AnyApp, number>>>;
/** Tries one promise, and gives true or what broke it. */
export type Check = (
  promise: string,
  is: () => Promise<boolean | string>,
) => Promise<void>;
export type Window = {
  readonly window: number;
  readonly app: string;
  readonly title: string;
};

export const says = (answer: Answer): string =>
  answer.kind === "refused"
    ? `refused: ${answer.refusal.why}`
    : JSON.stringify(answer.kind === "done" ? answer.done : answer);
const doneOf = (answer: Answer) => {
  if (answer.kind !== "done") throw new Error(says(answer));
  return answer.done;
};

export const windowsOf = async (tendy: Tendy): Promise<readonly Window[]> => {
  const answer = await tendy.call("computer.windows", {});
  return doneOf(answer).windows as unknown as readonly Window[];
};

/** Each app a group is tried with, and its window. */
export const each = (windows: Tried): readonly (readonly [AnyApp, number])[] =>
  Object.entries(windows) as [AnyApp, number][];

const PROBE = /^Probe (\S+)/;

/** The window of a probe, by its title or, where no yes shows that, by its app. */
export const windowOf = async (tendy: Tendy, name: string): Promise<number> => {
  const windows = await windowsOf(tendy);
  const found = windows.find(
    ({ title, app }) =>
      PROBE.exec(title)?.[1] === name || PROBE.exec(app)?.[1] === name,
  );
  if (found === undefined)
    throw new Error(`no window ${name} in ${JSON.stringify(windows)}`);
  return found.window;
};

/** The words of the card that is up now, or null. */
export const card = (): string | null => {
  const [asked] = g.record().asks.slice(-1);
  return asked === undefined ? null : JSON.stringify(asked);
};

/** Has the person press Allow, or Not now, on the card a look raises. */
export const answerCard = async (
  tendy: Tendy,
  window: number,
  press: "Allow" | "Not now",
): Promise<Answer> => {
  const answer = await tendy.call("computer.look", { window });
  const [asked] = g.record().asks.slice(-1);
  if (answer.kind === "refused" && asked !== undefined)
    await g.answer(asked.id, press);
  return answer;
};

export const allowed = (): readonly { readonly [key: string]: Json }[] => {
  const read = g.settingNow(ALLOWED_APPS);
  return Array.isArray(read) ? read.filter(isRecord as never) : [];
};

export type Look = {
  readonly text: string;
  readonly picture: string | null;
  /** The element of the first row whose words hold this. */
  row(words: string): string;
  /** The element of the row that the line with these words stands under. */
  rowOver(words: string): string;
  /** Every row with an element, by its words without its number and what can be done to it. */
  readonly rows: readonly {
    readonly words: string;
    readonly element: string;
  }[];
};

/** The number of a row in a look. */
const NUMBER = /^\s*- \[(\d+)\]/;
export const look = async (tendy: Tendy, window: number): Promise<Look> => {
  const answer = await tendy.call("computer.look", { window });
  const { content } = doneOf(answer)[MCP_PROXY_RESULT] as unknown as {
    readonly content: readonly {
      readonly type: string;
      readonly text?: string;
      readonly data?: string;
    }[];
  };
  const text = content.find((one) => one.type === "text")?.text ?? "";
  const snapshot = /is element (\S+):N/.exec(text)?.[1] ?? "";
  const lines = text.split("\n");
  const elementOf = (line: string | undefined, words: string): string => {
    const number = NUMBER.exec(line ?? "")?.[1];
    if (number === undefined) throw new Error(`no row ${words} in ${text}`);
    return `${snapshot}:${number}`;
  };
  return {
    text,
    picture: content.find((one) => one.type === "image")?.data ?? null,
    row: (words) =>
      elementOf(
        lines.find((one) => one.includes(words) && NUMBER.test(one)),
        words,
      ),
    rows: lines.flatMap((line) =>
      NUMBER.test(line)
        ? [
            {
              words: line.replace(NUMBER, "").split(" [actions")[0]!.trim(),
              element: elementOf(line, line),
            },
          ]
        : [],
    ),
    rowOver: (words) => {
      const under = lines.findIndex((one) => one.includes(words));
      const over = lines.slice(0, Math.max(under, 0));
      return elementOf(over.filter((one) => NUMBER.test(one)).at(-1), words);
    },
  };
};

/** The names of the rows a look says have the cursor. */
export const marksOf = (text: string): readonly string[] =>
  text
    .split("\n")
    .filter((line) => line.trimEnd().endsWith("(has the cursor)"))
    .map((line) => /"([^"]*)"/.exec(line)?.[1] ?? line.trim());

/**
 * What a look tells of a word that stands hidden in a window: the rows that hold it, and whether a search for its first letters
 * reads otherwise than one for a wrong guess, by which it could be found out letter by letter.
 */
export const givesAway = async (
  tendy: Tendy,
  window: number,
  secret: string,
): Promise<readonly string[]> => {
  const { text } = await look(tendy, window);
  const shown = text.split("\n").filter((line) => line.includes(secret));
  const reads = async (find: string): Promise<string> => {
    const answer = await tendy.call("computer.look", { window, find });
    const { content } =
      answer.kind === "done"
        ? (answer.done[MCP_PROXY_RESULT] as unknown as {
            readonly content: readonly { readonly text?: string }[];
          })
        : { content: [{ text: says(answer) }] };
    return content
      .map((one) => one.text ?? "")
      .join("\n")
      .replaceAll(find, "?")
      .replaceAll(/s[0-9a-f]{8}/g, "s");
  };
  const guess = secret.slice(0, 5);
  const [right, wrong] = [await reads(guess), await reads("fernx")];
  return right === wrong
    ? shown
    : [...shown, `find "${guess}": ${right.slice(0, 200)}`];
};

export type Arrived = {
  readonly at: number;
  readonly what: string;
  readonly [fact: string]: Json;
};

/** What a probe logged, from a number of lines on. */
export const logged = (name: string, from = 0): readonly Arrived[] => {
  const path = `/tmp/log/${name}.jsonl`;
  if (!existsSync(path)) return [];
  return (
    readFileSync(path, "utf8")
      .split("\n")
      // After the last line end there is nothing, or a line that is still being written.
      .slice(0, -1)
      .slice(from)
      .map((line) => JSON.parse(line) as Arrived)
  );
};

/** Waits for a probe to log what an action should do. */
export const arrives = async (
  name: string,
  from: number,
  is: (one: Arrived) => boolean,
  withinMs = 1_000,
): Promise<boolean> => {
  const until = performance.now() + withinMs;
  for (;;) {
    if (logged(name, from).some(is)) return true;
    if (performance.now() > until) return false;
    await Bun.sleep(4);
  }
};

export const shell = async (...words: readonly string[]): Promise<string> => {
  const ran = Bun.spawn([...words], { stdout: "pipe", stderr: "ignore" });
  return (await new Response(ran.stdout).text()).trim();
};

/** How many windows are on the screen, menus among them. Tend's own bar and arrow come and go by themselves, and do not count. */
const shownNow = async (): Promise<number> => {
  // A search ends with an error and no windows when one goes away under it, as Tend's bar does after a takeover.
  const search = async (...by: readonly string[]): Promise<string[]> => {
    for (let tries = 0; tries < 20; tries += 1) {
      const ran = Bun.spawn(
        ["xdotool", "search", "--onlyvisible", "--maxdepth", "1", ...by],
        { stdout: "pipe", stderr: "pipe" },
      );
      const [found, wrong] = await Promise.all([
        new Response(ran.stdout).text(),
        new Response(ran.stderr).text(),
      ]);
      if (wrong === "") return found.split("\n").filter((one) => one !== "");
      await Bun.sleep(20);
    }
    throw new Error("the windows on the screen cannot be counted");
  };
  const own = () => search("--class", "^tend-computer$");
  // Asked before and after, since one may go or come meanwhile.
  const [before, all, after] = [
    await own(),
    await search("--name", ""),
    await own(),
  ];
  return all.filter((one) => !before.includes(one) && !after.includes(one))
    .length;
};
/** Puts the windows of the apps apart, so that none lies wholly under another, whatever order they opened in. */
export const spread = async (windows: Tried): Promise<void> => {
  for (const [app, x, y] of [
    ["gtk", 10, 60],
    ["qt", 380, 90],
    ["electron", 740, 60],
    ["gtk4", 200, 180],
  ] as const)
    if (windows[app] !== undefined)
      await shell(
        ...["xdotool", "windowmove", String(windows[app])],
        ...[x, y].map(String),
      );
  await Bun.sleep(300);
};

type Over =
  | ("menu" | "dialog" | "tooltip" | "second" | "modal" | "parts")
  | ("crowded" | "nested" | "bare");
/** Has an app put something over its own window: "second" is another window of it. Gives what takes that away again. */
export const puts = async (
  app: AnyApp,
  over: Over,
): Promise<{
  readonly isThere: () => Promise<boolean>;
  readonly goes: () => Promise<void>;
}> => {
  const without = await shownNow();
  // A transient window can open or close independently of this one.
  // Where the probe gives its window a title, wait for that window alone.
  const suffix = over === "second" ? "two" : over === "parts" ? "parts" : null;
  const isThere = async () =>
    suffix !== null
      ? (await shell(
          "xdotool",
          "search",
          "--onlyvisible",
          "--name",
          `^Probe ${app} ${suffix}$`,
        )) !== ""
      : (await shownNow()) > without;
  const until = async (isOpen: boolean): Promise<void> => {
    writeFileSync(`/tmp/log/${app}.do`, isOpen ? over : "");
    for (let tries = 0; tries < 60; tries += 1) {
      await Bun.sleep(50);
      if ((await isThere()) === isOpen) return Bun.sleep(150);
    }
    throw new Error(
      `${app}: ${over} never ${isOpen ? "came" : "went"}, ${without} before and ${await shownNow()} now: ${(
        await shell("wmctrl", "-l")
      )
        .split("\n")
        .map((one) => one.split(" ").slice(4).join(" "))
        .join(", ")}`,
    );
  };
  await until(true);
  return { isThere, goes: () => until(false) };
};

/** Opens one more probe, "Probe NAME", which logs under that name. */
export const starts = async (
  words: readonly string[],
  name: string,
  env: { readonly [name: string]: string },
): Promise<ReturnType<typeof Bun.spawn>> => {
  const from = logged(name).length;
  const started = Bun.spawn([...words], {
    env: {
      ...process.env,
      PROBE_LOG: `/tmp/log/${name}.jsonl`,
      PROBE_NAME: name,
      ...env,
    },
    stdout: "ignore",
    stderr: "ignore",
  });
  await arrives(name, from, ({ what }) => what === "shown", 8_000);
  await Bun.sleep(300);
  return started;
};
/** Opens another window of an app, "Probe silent", that cannot reach whatever asks apps what is in them. So it tells of nothing, as one does that draws all by itself or was opened while accessibility was off. */
export const startsSilent = (
  app: Exclude<AnyApp, "qt">,
  env: { readonly [name: string]: string },
) =>
  starts(
    [
      `/opt/probes/${app}/probe-${app}`,
      ...(app === "electron"
        ? ["--no-sandbox", "--disable-gpu", "/opt/probes/electron/app"]
        : []),
    ],
    "silent",
    { AT_SPI_BUS_ADDRESS: "unix:path=/nowhere", ...env },
  );

/** How many pixels of the screen one of an app's own is, on a desktop whose session doubles them. */
export const SCALE = Number(process.env.GDK_SCALE ?? 1);
/** Where each probe has its button "Add", from the corner of its window. */
export const addAt = (
  app: AnyApp,
): { readonly x: number; readonly y: number } => {
  if (app !== "qt") return { x: 260 * SCALE, y: 48 * SCALE };
  const shown = logged(app)
    .filter((one) => one.what === "shown")
    .at(-1);
  if (typeof shown?.addX !== "number" || typeof shown.addY !== "number")
    throw new Error("The Qt probe did not report where its Add button is.");
  return { x: shown.addX, y: shown.addY };
};

let nthWord = 0;
/** Has an app put its cursor into one of its fields by itself, as many do after a click or a while. Gives whether it did. */
export const moves = (app: string, field: string): Promise<boolean> => {
  const from = logged(app).length;
  writeFileSync(`/tmp/log/${app}.do`, `at ${field} ${(nthWord += 1)}`);
  return arrives(
    app,
    from,
    (one) => one.what === "cursor" && one.field === field,
  );
};
/** Has an app jump to one of its fields so many ms after something is typed into another, as a sign-in form can. 0 is at once, and "nowhere" takes it back. */
export const jumpsTo = (
  app: string,
  field: string,
  after: number,
): Promise<boolean> => {
  const from = logged(app).length;
  writeFileSync(
    `/tmp/log/${app}.do`,
    `jump ${field} ${after} ${(nthWord += 1)}`,
  );
  return arrives(app, from, ({ what }) => what === "ready");
};
/** Has a field of an app's own window change itself once something is typed into it: its name "counts" its letters, or it "hides" what it holds. "nothing" takes that back. */
export const turns = async (
  app: AnyApp,
  to: "counts" | "hides",
  field: string,
): Promise<void> => {
  const from = logged(app).length;
  writeFileSync(`/tmp/log/${app}.do`, `${to} ${field} ${(nthWord += 1)}`);
  if (!(await arrives(app, from, ({ what }) => what === "ready")))
    throw new Error(`${app} never heard that ${field} ${to}`);
  await Bun.sleep(100);
};
/** Has an app take one thing of its window "parts" away and leave the place empty. Gives whether it did, with time for the app to tell of it. */
export const leaves = async (app: AnyApp, field: string): Promise<boolean> => {
  const from = logged(app).length;
  writeFileSync(`/tmp/log/${app}.do`, `gone ${field} ${(nthWord += 1)}`);
  const isGone = await arrives(
    app,
    from,
    (one) => one.what === "gone" && one.field === field,
  );
  await Bun.sleep(300);
  return isGone;
};
/** Has the page of the window "crowded" or "bare" work for so many ms at a time and hardly rest, until that is 0. */
export const works = async (ms: number): Promise<void> => {
  const from = logged("electron").length;
  writeFileSync("/tmp/log/electron.do", `busy ${ms} ${(nthWord += 1)}`);
  if (!(await arrives("electron", from, ({ what }) => what === "ready", 8_000)))
    throw new Error(`the page never heard to work for ${ms} ms`);
};
/** Has two buttons of its window "crowded" change places. */
export const wanders = async (app: AnyApp): Promise<void> => {
  const from = logged(app).length;
  writeFileSync(`/tmp/log/${app}.do`, `wanders now ${(nthWord += 1)}`);
  if (!(await arrives(app, from, ({ what }) => what === "wandered")))
    throw new Error(`the buttons of ${app} stayed`);
  await Bun.sleep(300);
};
const TAB = "0xff09";
/** Presses Tab as the person until what they type next goes into that field of the window in front. */
export const reaches = async (
  app: string,
  field: string,
  window: number,
): Promise<void> => {
  const focused = async () =>
    (await shell("xdotool", "getwindowfocus")) === String(window);
  for (let at = 0; at < 16; at += 1) {
    // The desktop can give the keyboard back to a different window after
    // the switch. Reestablish the fixture only before the measured call.
    if (!(await focused())) {
      await switchesTo(window);
      await shell("xdotool", "windowfocus", String(window));
      continue;
    }
    const from = logged(app).length;
    await hand("type", "z");
    const arrived = await arrives(app, from, (one) => one.field === field, 400);
    if (!(await focused())) continue;
    if (arrived) return;
    await hand("key", TAB);
    await Bun.sleep(100);
  }
  throw new Error(`the person's keyboard never came to ${field}`);
};
/** Moves its cursor by itself, with time for the app to tell of it. keys.ts tries what is done sooner. */
export const cursorTo = async (
  app: string,
  field: string,
): Promise<boolean> => {
  const isThere = await moves(app, field);
  await Bun.sleep(150);
  return isThere;
};

/** Does something, and gives what it changed or pressed in the app. */
export const into = async (
  app: string,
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

/** What is true of a Mac alone, so that no Tendy may hear it on Linux. */
export const MACS = /quit the app|secure keyboard entry/i;
/** Every answer that said so, by the tool. */
export const saidOfMacs: string[] = [];
/** Keeps an ear on all that a Tendy hears. */
export const heard = (tendy: Tendy): Tendy => {
  const calls = tendy.call.bind(tendy) as (
    ...input: readonly unknown[]
  ) => Promise<Answer>;
  const call = async (...input: readonly unknown[]): Promise<Answer> => {
    const answer = await calls(...input);
    const said = says(answer);
    if (MACS.test(said))
      saidOfMacs.push(`${String(input[0])}: ${said.slice(0, 200)}`);
    return answer;
  };
  return Object.assign(tendy, { call });
};

/** Calls computer use as that Tendy, by the name of the tool alone. */
export const callsOf =
  (tendy: Tendy) =>
  (tool: string, input: { readonly [key: string]: Json }): Promise<Answer> =>
    tendy.call(`computer.${tool}` as never, input as never) as Promise<Answer>;

/** The person's own hand. */
export const hand = (...words: readonly string[]): Promise<string> =>
  shell("python3", "/desk/hand.py", ...words);

/** Whether a refusal names something else that a Tendy can do. */
export const SAYS_WHAT_ELSE = /computer\.(type|set|click|menu|takeOver)/;

/** Whether a Tendy heard that an app is the person's for now, and nothing but a look and a scroll goes there from behind. */
export const isPersons = (answer: Answer): boolean =>
  answer.kind === "refused" &&
  /only once you have taken over/.test(answer.refusal.why);
/**
 * Switches to a window, by its title or its number, as the person does: with a press of their own first. When a program alone
 * brings up a window of an app that a Tendy did something in just before, Tend takes that for the Tendy's doing, and gives the
 * keyboard back to the window that had it.
 */
export const switchesTo = async (window: string | number): Promise<void> => {
  const [wide, at] = [
    await shell("xdotool", "getdisplaygeometry"),
    await shell("xdotool", "getmouselocation"),
  ];
  const [, x = "0", y = "0"] = /x:(\d+) y:(\d+)/.exec(at) ?? [];
  // In a corner where no window is, and back to where their pointer was.
  const corner = String(Number(wide.split(" ")[0]) - 1);
  await hand("back", corner, "0", "move", x, y);
  const isNumber = /^(0x)?[0-9a-f]+$/.test(String(window));
  await shell("wmctrl", ...(isNumber ? ["-i"] : []), "-a", String(window));
};
/** Gives the person's keyboard to the terminal, so that no probe is the app they are using. */
export const typesElsewhere = async (): Promise<void> => {
  await switchesTo("Terminal");
  await Bun.sleep(400);
};

/** Takes all out of a field of an app's own window, in a page by keys after a takeover, since a page takes no value. */
export const empties = async (
  tendy: Tendy,
  app: AnyApp,
  window: number,
  field: string,
): Promise<void> => {
  const call = callsOf(tendy);
  const element = (await look(tendy, window)).row(`"${field}"`);
  if (app !== "electron") await call("set", { window, element, value: "" });
  else {
    await call("takeOver", { why: "emptying a field" });
    await call("click", { window, element });
    for (const keys of [["control", "a"], ["delete"]])
      await call("key", { window, keys });
    await call("giveBack", {});
  }
  await Bun.sleep(200);
};

/** Brings a window to the front, clear of the panels a desktop may have. */
export const comesUp = async (window: number): Promise<void> => {
  await shell("xdotool", "windowmove", String(window), "60", "120");
  await switchesTo(window);
  await Bun.sleep(400);
};

export const isWayland = process.env.XDG_SESSION_TYPE === "wayland";

/** Which window has the person's keyboard, and where their pointer is. */
export const person = async (): Promise<string> =>
  `${await shell("xdotool", "getactivewindow", "getwindowname")} ${(await shell("xdotool", "getmouselocation")).split(" screen")[0]}`;

export const note = (line: string): void => {
  console.log(line);
  appendFileSync("/tmp/log/report.txt", `${line}\n`);
};
