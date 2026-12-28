import { hexOf, nameOf } from "../../../../world/src/index";
import { hooksTaken } from "./hooks";
import { headOf, headRead, pageOf, runsIn } from "./page";
import { behind } from "./behind";
import {
  eachOf,
  namedIn,
  notUsed,
  orNotUsed,
  plain,
  unknownIn,
  type Copy,
  type Finding,
  type Hand,
  type Kind,
  type Part,
} from "./part";
import { isThere, under } from "./reading";
import { pageRow, withinIt, written } from "./rows";

const PAGE_FIELDS = new Set([
  "agent",
  "allowed-tools",
  "argument-hint",
  "arguments",
  "background",
  "compatibility",
  "context",
  "description",
  "disable-model-invocation",
  "disallowed-tools",
  "effort",
  "license",
  "metadata",
  "model",
  "omitClaudeMd",
  "paths",
  "shell",
  "user-invocable",
  "version",
  "when_to_use",
]);

type Found = {
  readonly who: string;
  readonly name: string;
  readonly otherwise: string;
  readonly was: string | null;
  /** Where its page stands, and the folder that comes along, if any. */
  readonly page: string;
  readonly folder: string | null;
};

const PAGE = "SKILL.md";

/** The files of a skill that runs something by itself, exactly as they are now. */
const copiesOf = async (
  { reading, world: { files } }: Finding,
  folder: string | null,
): Promise<readonly Copy[]> => {
  const copies: Copy[] = [];
  for (const at of folder === null ? [] : await reading.tree(folder)) {
    const from = under(folder ?? "", at);
    const bytes = await reading.bytes(from);
    if (bytes !== null)
      copies.push({ at, bytes, isProgram: await files.isProgram(from) });
  }
  return copies;
};

/** Says where its files are, since it is started from a copy, and what they lead to is only there. */
const inItsPlace = async (
  { reading }: Finding,
  folder: string | null,
  body: string,
): Promise<string> =>
  folder === null || (await reading.names(folder)).length < 2
    ? body
    : `The files of this skill are in ${folder}. Read and run them there, not in the base directory named above.\n\n${body}`;

/** A skill, or a command, which is a skill of one page. */
const skillParts = (finding: Finding, found: Found): Promise<readonly Part[]> =>
  orNotUsed(found.who, async () => {
    const { reading, world, place } = finding;
    const { who, name, otherwise, was, page, folder } = found;
    const { fields, body } = pageOf((await reading.text(page)) ?? "");
    const isKnown = (one: string): boolean =>
      one === "name" || one === "hooks" || PAGE_FIELDS.has(one);
    const kept = fields.filter((one) => one.name !== null && isKnown(one.name));
    const inline = runsIn(body);
    const head = headRead(kept.filter((one) => one.name === "hooks"));
    const hooks = hooksTaken(head?.hooks);
    const rows = [
      ...inline.map((one) => pageRow(who, one)),
      ...hooks.rows.map((row) => withinIt(who, row)),
    ];
    const copies = rows.length === 0 ? [] : await copiesOf(finding, folder);
    const told = await inItsPlace(finding, folder, body);
    const hand: Hand = {
      gives: "skill",
      name,
      otherwise,
      was,
      fields: [
        ...kept.filter((one) => one.name !== "hooks"),
        ...(hooks.rows.length === 0
          ? []
          : [{ name: "hooks", text: `hooks: ${JSON.stringify(hooks.hooks)}` }]),
      ],
      body: told,
      folder,
      copies,
    };
    const left = [
      ...hooks.unknown,
      ...(head === null ? [notUsed(who, "Its hooks cannot be read")] : []),
      ...unknownIn(who, fields, isKnown),
    ];
    if (rows.length === 0) return [plain(hand), ...left];
    const prints: (readonly [string, string])[] = [];
    for (const { at, bytes } of copies)
      prints.push([at, hexOf(await world.crypto.digest(bytes))]);
    const files = await behind(
      finding,
      [...inline, ...hooks.commands].join(" "),
    );
    return [
      {
        kind: "asks",
        hand,
        whole: [
          "skill",
          namedIn(place, page),
          headOf(kept),
          body,
          prints,
          files.prints,
        ],
        rows: [...rows, ...files.rows.map((row) => withinIt(who, row))],
        acts: "used",
      },
      ...left,
    ];
  });

const plainName = (words: string): string =>
  words.replaceAll(/[^A-Za-z0-9_.-]+/g, "-").replace(/^\.+/, "-");

const skillAt = ({ place }: Finding, folder: string, at: string): Found => {
  const name = nameOf(at);
  const from = namedIn(place, folder);
  return {
    who: `The skill ${written(from === "" ? name : `${from}:${name}`)}`,
    name: plainName(name),
    otherwise: plainName(from === "" ? `project-${name}` : `${from}-${name}`),
    was: null,
    page: under(at, PAGE),
    folder: at,
  };
};

const SKILL_BELOW = /^(.+)\/\.claude\/skills\/([^/]+)\/SKILL\.md$/;

/** Those of the folders an agent starts in, the nearest first, and then those of the folders below. */
export const skills: Kind = async (finding) => {
  const { place, reading, world } = finding;
  const near = await eachOf([...finding.levels].reverse(), (folder) => {
    const home = under(folder, ".claude/skills");
    return orNotUsed(written(namedIn(place, home)), async () =>
      eachOf(await reading.names(home), async (name) =>
        (await isThere(world.files, under(home, `${name}/${PAGE}`)))
          ? skillParts(finding, skillAt(finding, folder, under(home, name)))
          : [],
      ),
    );
  });
  const lower = await eachOf((await finding.git).below ?? [], async (path) => {
    const [, folder, name] = SKILL_BELOW.exec(path) ?? [];
    if (folder === undefined || name === undefined) return [];
    const at = under(place.cwd, folder);
    return skillParts(
      finding,
      skillAt(finding, at, under(at, `.claude/skills/${name}`)),
    );
  });
  return [...near, ...lower];
};

/** A command is handed over as a skill of one page, with a dash where its name had a folder. */
export const commands: Kind = (finding) =>
  eachOf([...finding.levels].reverse(), (folder) => {
    const home = under(folder, ".claude/commands");
    return orNotUsed(written(namedIn(finding.place, home)), async () =>
      eachOf(
        (await finding.reading.tree(home)).filter((at) => at.endsWith(".md")),
        async (at) => {
          const called = at.slice(0, -".md".length);
          const name = plainName(called);
          const was =
            name === called ? null : `/${called.replaceAll("/", ":")}`;
          const parts = await skillParts(finding, {
            who: `The command ${written(name)}`,
            name,
            otherwise: `project-${name}`,
            was,
            page: under(home, at),
            folder: null,
          });
          const given = parts.find((one) => "hand" in one);
          return given === undefined || was === null
            ? parts
            : [
                ...parts,
                {
                  kind: "renamed",
                  renamed: {
                    from: was,
                    to: `/${name}`,
                    asks: given.kind === "asks",
                  },
                },
              ];
        },
      ),
    );
  });
