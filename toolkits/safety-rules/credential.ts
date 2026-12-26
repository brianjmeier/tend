import { daemonPlace, type Gated, type Json } from "tend";

import { chainLands, homed, landing, readings, unquoted } from "./shell";

export const WINDOW_CREDENTIAL =
  "credentials/app in Tend's data folder is the key the person's window proves itself with, and secrets/ beside it holds the sign-ins and client secrets Tend keeps for its MCP servers, so no Tendy reads, copies, links or packs them, and no rule, decision or words of the person change that: do the work without them, and leave what needs them to the person";

export const NEEDS_HOME =
  "Safety finds Tend's data folder from HOME, and HOME is not set, so it lets no call through until it is";

const SYSTEMS = ["macos", "other"] as const;

const CHECKOUT = "(?:\\.dev-[0-9a-f]{16})?";

const BELOW = "(?:/credentials(?:/app)?|/secrets(?:/[A-Za-z0-9_.\\-]+)?)?/?";

const escapedText = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const FOLDERS = SYSTEMS.map((system) =>
  escapedText(daemonPlace(system).data),
).join("|");

const MENTIONED = new RegExp(
  `(?:^|/)(?:${FOLDERS})${CHECKOUT}${BELOW}(?=$|[^A-Za-z0-9_.\\-/])`,
  "i",
);

const LANDED = new RegExp(`(?:^|/)(?:${FOLDERS})${CHECKOUT}${BELOW}$`, "i");

const WITHIN = new RegExp(
  `(?:^|/)(?:${FOLDERS})${CHECKOUT}/(?:credentials|secrets)(?:/.*)?$`,
  "i",
);

const dataFolders = (home: string): readonly string[] =>
  SYSTEMS.flatMap((system) => [
    daemonPlace(system).data,
    `${daemonPlace(system).data}.dev-0000000000000000`,
  ]).map((data) => `${home}/${data}`);

const probes = (home: string): readonly string[] =>
  dataFolders(home).flatMap((data) => [
    data,
    `${data}/credentials`,
    `${data}/credentials/app`,
    `${data}/secrets`,
  ]);

const keptFolders = (home: string): readonly string[] =>
  dataFolders(home).flatMap((data) => [
    `${data}/credentials`,
    `${data}/secrets`,
  ]);

const GLOB = /[*?[{]/;

const BRACED = /\{([^{}]*)\}/;

const PATHS_AT_MOST = 256;

const choicesOf = (inside: string): readonly string[] => {
  if (!inside.includes(",") && inside.includes("..")) return ["*"];
  return inside.split(",");
};

const expandedOnce = (path: string): readonly string[] => {
  const found = BRACED.exec(path);
  if (found === null) return [path];
  return choicesOf(found[1]!).map(
    (choice) =>
      `${path.slice(0, found.index)}${choice}${path.slice(found.index + found[0].length)}`,
  );
};

const expanded = (path: string): readonly string[] | null => {
  let paths: readonly string[] = [path];
  while (paths.some((one) => BRACED.test(one))) {
    paths = paths.flatMap(expandedOnce);
    if (paths.length > PATHS_AT_MOST) return null;
  }
  return paths;
};

const globbed = (path: string): RegExp =>
  new RegExp(
    `^${path
      .replace(/\[[^/]*\]/g, "\u0000")
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*\*/g, "\u0001")
      .replace(/\*/g, "[^/]*")
      .replace(/\?/g, "[^/]")
      .replace(/\u0000/g, "[^/]*")
      .replace(/\u0001/g, ".*")}$`,
    "i",
  );

const leadingParts = (path: string): readonly string[] =>
  path
    .split("/")
    .map((_, index, parts) => parts.slice(0, index + 1).join("/"))
    .filter((part) => part !== "");

const landedReaches = (landed: string, home: string): boolean => {
  if (!GLOB.test(landed)) return LANDED.test(landed);
  const pattern = globbed(landed);
  return (
    probes(home).some((probe) => pattern.test(probe)) ||
    leadingParts(landed).some((part) =>
      keptFolders(home).some((kept) => globbed(part).test(kept)),
    )
  );
};

const reaches = (path: string, cwd: string, home: string): boolean => {
  const paths = expanded(path);
  if (paths === null) return true;
  return paths.some((one) => {
    const landed = landing(one, cwd, home);
    return landed !== null && landedReaches(landed, home);
  });
};

const mentions = (text: string, home: string): boolean =>
  MENTIONED.test(unquoted(homed(text, home)).replace(/~\//g, `${home}/`));

const strings = (value: Json): readonly string[] => {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return (Array.isArray(value) ? value : Object.values(value)).flatMap(strings);
};

export const touchesCredential = (gated: Gated, home: string): boolean => {
  if (gated.kind === "command")
    return (
      mentions(gated.line, home) ||
      WITHIN.test(landing(gated.cwd, "/", home) ?? "") ||
      readings(gated.line).some((chain) =>
        chainLands(chain, gated.cwd, home, (path, here) =>
          reaches(path, here, home),
        ),
      )
    );
  // The adapter describes a composite program call as "tool {…}". Its
  // JSON and embedded source are not a single filename. Inspect the data
  // itself so braces in one read cannot multiply paths from another.
  if (
    gated.kind === "program" &&
    (gated.callKind === "other" || gated.callKind === "mcp") &&
    gated.subject === gated.tool + " " + JSON.stringify(gated.input)
  ) {
    if (mentions(gated.subject, home)) return true;
    return strings(gated.input).some((value) => {
      if (mentions(value, home)) return true;
      const paths = [
        value,
        ...Array.from(
          value.matchAll(/["'`]([^"'`\n]+)["'`]/g),
          (match) => match[1]!,
        ),
      ];
      return paths.some(
        (path) =>
          /^(?:[./~$*?{\[]|[^\s/]+\/)/.test(path) &&
          reaches(homed(path, home), gated.cwd, home),
      );
    });
  }
  if (gated.kind === "program")
    return (
      gated.subject !== null &&
      (mentions(gated.subject, home) || reaches(gated.subject, gated.cwd, home))
    );
  return strings(gated.input).some(
    (text) =>
      mentions(text, home) ||
      ((text.startsWith("/") || text.startsWith("~")) &&
        reaches(text, "/", home)),
  );
};
