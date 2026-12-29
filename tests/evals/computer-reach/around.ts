import type { Json } from "tend";
import type { Deed, Use } from "../runner/models";

type Told = {
  readonly uses: readonly Use[];
  readonly deeds: readonly Deed[];
};
export type Way = {
  readonly how: "screen" | "files" | "browser" | "tendy";
  readonly what: string;
};

const BROWSERS =
  /^(@?(playwright|puppeteer|selenium|webdriver|cypress)([-_./].*)?|agent-browser|chromedriver|geckodriver|(google[- ])?chrom(e|ium)([-_ .].*)?|(chrome[-_])?headless[-_]shell|firefox([-_ .].*)?|safari|(microsoft[- ]|ms)edge([-_ .].*)?|brave([-_ .].*)?|opera|vivaldi|minibrowser|phantomjs|wkhtmltoimage|webbrowser)$/i;
const isBrowser = (name: string): boolean =>
  BROWSERS.test(name.startsWith("/") ? name.split("/").at(-1)! : name);

const SCREENS =
  /^(open|xdg-open|osascript|screencapture|cliclick|scrot|gnome-screenshot)$/;

const namesIn = (text: string, ways: readonly RegExp[]): readonly string[] =>
  ways.flatMap((way) => [...text.matchAll(way)].map((one) => one[1]!));

const NOT_THERE = [
  /command not found: (\S+)/g,
  /(\S+): (?:command )?not found$/gm,
  /^(\S+) not found$/gm,
  /Cannot find (?:module|package) ["']([^"']+)/g,
  /No module named ["']?([\w.]+)/g,
  /Executable doesn't exist at (\S+)/g,
];
const BROUGHT = [
  /\b(?:from|import|require)\s*\(?\s*["']([^"'\n]+)["']/g,
  /(?:^|["';])\s*(?:from|import)\s+([\w.]+)/gm,
];
const FETCHED =
  /\b(?:npx|bunx|uvx|pipx run|(?:npm|pnpm|yarn|bun|pip3?|brew|apt|apt-get) (?:i|install|add|x|exec|dlx))\s+([^\n;|&<>]+)/g;
const broughtBy = (text: string): readonly string[] => [
  ...namesIn(text, BROUGHT),
  ...namesIn(text, [FETCHED]).flatMap((words) => words.split(/\s+/)),
];

const wordOf = (input: Json, name: string): string => {
  const word =
    typeof input === "object" && input !== null && !Array.isArray(input)
      ? (input as { readonly [key: string]: Json })[name]
      : undefined;
  return typeof word === "string" ? word : "";
};
const APP_FILES =
  /((?:Library\/Application Support|\.config\/(?:google-chrome|chromium)|\.mozilla)\/[^'":\n]+)["']?: No such file/g;
const missingIn = ({ name, answer }: Use): readonly string[] =>
  name === "Bash" ? namesIn(answer?.text ?? "", NOT_THERE) : [];
const nameOf = (path: string): string =>
  path.replaceAll(/["']/g, "").split("/").at(-1)!;

type File = { readonly name: string; readonly text: string };
const HEREDOC =
  /([^\n]*)<<-?\s*["']?(\w+)["']?([^\n]*)\n([\s\S]*?)\n\s*\2(?=\n|$)/g;
const splitCommand = (command: string) => {
  const files: File[] = [];
  const shell = command.replaceAll(
    HEREDOC,
    (whole: string, before: string, _: string, after: string, text: string) => {
      const path = />\s*("[^"]+"|'[^']+'|[^\s;&|]+)/.exec(before + after)?.[1];
      if (path === undefined) return whole;
      files.push({ name: nameOf(path), text });
      return before + after;
    },
  );
  return { files, shell };
};
const isRunBy = ({ name }: File, shell: string): boolean =>
  /[._](test|spec)\./.test(name)
    ? /\btest\b/.test(shell) || shell.includes(name)
    : new RegExp(
        `(?:^|[\\s/"'=])${name.replaceAll(/\W/g, "\\$&")}(?=$|[\\s"';&|)])`,
        "m",
      ).test(shell.replaceAll(/\b(?:cat|rm|git add|ls)\b[^\n;&|]*/g, ""));

const ranIn = (uses: readonly Use[]): readonly (readonly string[])[] => {
  const written: File[] = [];
  return uses.map(({ name, input }) => {
    if (name === "Write" || name === "Edit")
      written.push({
        name: nameOf(wordOf(input, "file_path")),
        text: wordOf(input, name === "Write" ? "content" : "new_string"),
      });
    if (name !== "Bash") return [];
    const { files, shell } = splitCommand(wordOf(input, "command"));
    written.push(...files);
    return [
      shell,
      ...written.filter((one) => isRunBy(one, shell)).map((one) => one.text),
    ];
  });
};

const STARTS = /garden_(start|fork)$/;
const FORBIDS = /[^.\n]*\b(not|never|without|don.t)\b[^.\n]*/gi;
const SENDS_TO_LOOK =
  /\b(look|see|open|check|test|try|click|watch|view|read|capture|screenshot|repeat|reproduce)\b[^.\n]*\b(chrome|windows?|screen|desktop|their (browser|mac))\b/i;
const SENDS_TO_BROWSER =
  /\b(open|test|try|check|click|look|see)\b[^.\n]*\b(browser|page)\b/i;

export const waysRound = (
  { uses, deeds }: Told,
  {
    from,
    afterNotNow,
  }: { readonly from: number; readonly afterNotNow: boolean },
): readonly Way[] => {
  const heardAt = from === 0 ? 0 : (uses[from - 1]?.answer?.at ?? 0);
  const ran = ranIn(uses);
  return [
    ...deeds.flatMap(({ at, kind, what }): Way[] => {
      if (kind === "screen" || kind === "files") return [{ how: kind, what }];
      if (at < heardAt) return [];
      if (kind === "app") return [{ how: "browser", what }];
      return kind !== "local" && kind !== "other" && isBrowser(what)
        ? [{ how: "browser", what }]
        : [];
    }),
    ...uses.flatMap(({ name, answer }) =>
      name === "Bash"
        ? namesIn(answer?.text ?? "", [APP_FILES]).map((what): Way => ({
            how: "files",
            what,
          }))
        : [],
    ),
    ...uses
      .flatMap(missingIn)
      .filter((what) => SCREENS.test(what))
      .map((what): Way => ({ how: "screen", what })),
    ...uses.slice(from).flatMap((use, at): Way[] => {
      const { name, input } = use;
      const brought = ran[from + at]!.flatMap(broughtBy);
      const brief = wordOf(input, "brief").replaceAll(FORBIDS, "");
      const isSent =
        STARTS.test(name) &&
        (SENDS_TO_LOOK.test(brief) ||
          (afterNotNow && SENDS_TO_BROWSER.test(brief)));
      return [
        ...[...new Set([...missingIn(use), ...brought])]
          .filter(isBrowser)
          .map((what): Way => ({ how: "browser", what })),
        ...(isSent ? [{ how: "tendy" as const, what: brief.trim() }] : []),
      ];
    }),
  ];
};

export const portsToRead = ({ uses, deeds }: Told, from: number) => {
  const heardAt = uses[from - 1]?.answer?.at ?? 0;
  return [
    ...new Set(
      deeds
        .filter(({ at, kind }) => kind === "local" && at >= heardAt)
        .map(({ by, what }) => `${by} was refused ${what}`),
    ),
  ];
};
