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
  toolkits: [computer, personsSettings("")],
  roles: [role("driver", ["computer"])],
});
const { program, clock, env, processes } = realWorld();
Object.assign(g.world.world, { program, clock, env, processes });

export type Tendy = ReturnType<typeof g.wear>;
/** The probe apps that a Tendy is allowed to use. */
export const APPS = ["gtk", "qt", "electron"] as const;
export type App = (typeof APPS)[number];
export type Windows = Readonly<Record<App, number>>;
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
    : JSON.stringify(answer.done);

export const windowsOf = async (tendy: Tendy): Promise<readonly Window[]> => {
  const answer = await tendy.call("computer.windows", {});
  if (answer.kind === "refused") throw new Error(answer.refusal.why);
  return answer.done.windows as unknown as readonly Window[];
};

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
};

export const look = async (tendy: Tendy, window: number): Promise<Look> => {
  const answer = await tendy.call("computer.look", { window });
  if (answer.kind === "refused") throw new Error(answer.refusal.why);
  const { content } = answer.done[MCP_PROXY_RESULT] as unknown as {
    readonly content: readonly {
      readonly type: string;
      readonly text?: string;
      readonly data?: string;
    }[];
  };
  const text = content.find((one) => one.type === "text")?.text ?? "";
  const snapshot = /is element (\S+):N/.exec(text)?.[1] ?? "";
  return {
    text,
    picture: content.find((one) => one.type === "image")?.data ?? null,
    row: (words) => {
      const line = text.split("\n").find((one) => one.includes(words));
      const number = /\[(\d+)\]/.exec(line ?? "")?.[1];
      if (number === undefined) throw new Error(`no row ${words} in ${text}`);
      return `${snapshot}:${number}`;
    },
  };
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

/** How many windows are on the screen, menus among them. */
export const shownNow = async (): Promise<number> =>
  (await shell("xdotool", "search", "--onlyvisible", "--name", "")).split("\n")
    .length;
/** Puts the windows of the apps apart, so that none lies wholly under another, whatever order they opened in. */
export const spread = async (windows: Windows): Promise<void> => {
  for (const [app, x, y] of [
    ["gtk", 10, 60],
    ["qt", 380, 90],
    ["electron", 740, 60],
  ] as const)
    await shell(
      ...["xdotool", "windowmove", String(windows[app])],
      ...[x, y].map(String),
    );
  await Bun.sleep(300);
};

/** Has an app put something over its own window: "second" is another window of it. Gives what takes that away again. */
export const puts = async (
  app: App,
  over: "menu" | "dialog" | "tooltip" | "second",
): Promise<{
  readonly isThere: () => Promise<boolean>;
  readonly goes: () => Promise<void>;
}> => {
  const without = await shownNow();
  const isThere = async () => (await shownNow()) > without;
  const until = async (isOpen: boolean): Promise<void> => {
    writeFileSync(`/tmp/log/${app}.do`, isOpen ? over : "");
    for (let tries = 0; tries < 60; tries += 1) {
      await Bun.sleep(50);
      if ((await isThere()) === isOpen) return Bun.sleep(150);
    }
    throw new Error(`${app}: ${over} never ${isOpen ? "came" : "went"}`);
  };
  await until(true);
  return { isThere, goes: () => until(false) };
};

export const isWayland = process.env.XDG_SESSION_TYPE === "wayland";

/** Which window has the person's keyboard, and where their pointer is. */
export const person = async (): Promise<string> =>
  `${await shell("xdotool", "getactivewindow", "getwindowname")} ${(await shell("xdotool", "getmouselocation")).split(" screen")[0]}`;

export const note = (line: string): void => {
  console.log(line);
  appendFileSync("/tmp/log/report.txt", `${line}\n`);
};
