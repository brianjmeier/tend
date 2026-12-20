import { SPROUT } from "../toolkits/garden/voice";

const MARKERS = [
  SPROUT,
  "🌿",
  "🍃",
  "🍂",
  "🍁",
  "☘",
  "༄",
  "Tendy here.",
  "Tendy here,",
  "Tendy:",
  "Tendy's done here",
  "Tendy read `",
  "Bye for now",
];
const writesToGitHub = (source: string): boolean =>
  /\.(rest|restWrite)\(\s*"(POST|PATCH|PUT)"/.test(source) ||
  /\.graphqlWrite\(/.test(source) ||
  (/\.graphql\(/.test(source) && /\bmutation\b/.test(source));
const speaks = (source: string): boolean =>
  /from "(\.\.\/)+garden\/voice"/.test(source);
const NOT_CODES_WORDS: { readonly [path: string]: string } = {
  "toolkits/github/client.ts": "the client sends what its callers hand it",
  "toolkits/pr/open.ts":
    "a pull request's title and description are the Tendy's own words",
  "toolkits/pr/nudge.ts":
    "the ask is exactly the person's setting, which the review bot reads",
};

export const voiceProblems = (
  sources: ReadonlyMap<string, string>,
): string[] => {
  const problems: string[] = [];
  for (const [path, text] of sources) {
    if (
      !/^(tests\/own\/)?toolkits\/.*\.ts$/.test(path) ||
      path.endsWith(".test.ts") ||
      path.endsWith("fixtures.ts")
    )
      continue;
    if (path !== "toolkits/garden/voice.ts") {
      for (const marker of MARKERS)
        if (text.includes(marker)) problems.push(`${path}: ${marker}`);
    }
    if (writesToGitHub(text)) {
      if (!speaks(text) && NOT_CODES_WORDS[path] === undefined)
        problems.push(`${path}: writes to GitHub without the shared voice`);
    } else if (NOT_CODES_WORDS[path] !== undefined)
      problems.push(`${path}: no longer needs a voice exception`);
  }
  return problems;
};
