import { parentsOf } from "../../mcp";
import { pageOf, type PageField } from "./page";
import { eachOf, namedIn, orNotUsed, plain, type Kind } from "./part";
import { isThere, under } from "./reading";
import { written } from "./rows";

const RULES_NAMED = 40;

const pathsIn = (fields: readonly PageField[]): string | null => {
  const field = fields.find(
    (one) => one.name === "paths" || one.name === "globs",
  );
  const paths = field?.text
    .slice(field.text.indexOf(":") + 1)
    .replaceAll(/\n[^\S\n]*-[^\S\n]*/g, ", ")
    .replaceAll(/["'[\]]/g, "")
    .replaceAll(/\s+/g, " ")
    .replace(/^[,\s]+/, "")
    .trim();
  return paths === undefined || paths === "" ? null : paths;
};

/** Rules that are for some files only, which an agent is told of and reads for itself. */
export const rules: Kind = async (finding) => {
  const { place, reading } = finding;
  const lines: string[] = [];
  const failed = await eachOf(finding.levels, async (folder) => {
    const home = under(folder, ".claude/rules");
    return orNotUsed(written(namedIn(place, home)), async () => {
      for (const at of await reading.tree(home)) {
        if (!at.endsWith(".md")) continue;
        const paths = pathsIn(
          pageOf((await reading.text(under(home, at))) ?? "").fields,
        );
        if (paths !== null)
          lines.push(`- for files matching ${paths}, read ${under(home, at)}`);
      }
      return [];
    });
  });
  if (lines.length === 0) return failed;
  const more = lines.length - RULES_NAMED;
  return [
    ...failed,
    plain({
      gives: "words",
      text: [
        "These rules are for some files only. Read a rule before you work on a file it is for:",
        ...lines.slice(0, RULES_NAMED),
        ...(more > 0
          ? [
              `- and ${more} more in ${under(place.root, ".claude/rules")} that are not named here. The head of each says which files it is for, so look there before you work on a file.`,
            ]
          : []),
      ].join("\n"),
    }),
  ];
};

const LOCAL = "CLAUDE.local.md";

/** The words for an agent that Claude Code no longer finds by itself. Those of the folder an agent starts in it reads, once it is told of them. */
export const localWords: Kind = (finding) =>
  eachOf(finding.levels, (folder) => {
    const path = under(folder, LOCAL);
    return orNotUsed(written(namedIn(finding.place, path)), async () => {
      const text = await finding.reading.text(path);
      if (text === null) return [];
      return [
        plain({
          gives: "words",
          text:
            folder === finding.place.cwd && !/\s/.test(path)
              ? `@${path}`
              : `From ${path}:\n\n${text}`,
        }),
      ];
    });
  });

/** The folders above the one an agent starts in whose words it reads too. */
export const above: Kind = (finding) =>
  eachOf(parentsOf(finding.place.cwd).slice(0, -1), (folder) =>
    orNotUsed(`The words in ${written(folder)}`, async () => {
      const words = [
        "CLAUDE.md",
        ...(finding.isPersons(folder)
          ? []
          : [".claude/CLAUDE.md", ".claude/rules"]),
      ];
      for (const one of words)
        if (await isThere(finding.world.files, under(folder, one)))
          return [plain({ gives: "folder", path: folder })];
      return [];
    }),
  );

const SENTENCE =
  "Some folders here have instructions of their own. Before you work in a folder, look for a CLAUDE.md, a CLAUDE.local.md and a .claude/rules folder in it and in the folders above it, and read them.";

/** Words in the folders below, which an agent looks up where it works. */
export const below: Kind = async ({ git }) => {
  const held = (await git).below;
  return held === null || held.some((path) => !path.endsWith("/SKILL.md"))
    ? [plain({ gives: "words", text: SENTENCE })]
    : [];
};
