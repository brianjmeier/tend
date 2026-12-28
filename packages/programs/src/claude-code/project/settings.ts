import { folderPathOf, isRecord } from "../../../../protocol/src/index";
import { fieldsOf, listOf, type Fields } from "../../fields";
import { hooksTaken } from "./hooks";
import { named, nameIn, pageOf, pageText } from "./page";
import { behind } from "./behind";
import {
  eachOf,
  namedIn,
  notUsed,
  orNotUsed,
  plain,
  type Finding,
  type Hand,
  type Kind,
  type Part,
  type SettingsFile,
} from "./part";
import type { Place } from "./place";
import { isThere, recordAt, under, whyUnread } from "./reading";
import { envRow, pluginRow, settingRow, written } from "./rows";

// What Claude Code is told by these runs nothing and reaches nothing.
const PLAIN_SETTINGS = new Set([
  "claudeMdExcludes",
  "fallbackModel",
  "alwaysThinkingEnabled",
  "attribution",
  "autoCompactEnabled",
  "effortLevel",
  "includeCoAuthoredBy",
  "includeGitInstructions",
  "language",
  "maxEffortLevel",
  "model",
  "respectGitignore",
  "showThinkingSummaries",
]);

// Tend settles these itself for every launch, or they change nothing in one.
const SETTLED = new Set([
  "$schema",
  "autoUpdatesChannel",
  "cleanupPeriodDays",
  "companyAnnouncements",
  "disableAllHooks",
  "enableAllProjectMcpServers",
  "enabledMcpjsonServers",
  "spinnerTipsEnabled",
  "statusLine",
  "teammateMode",
  "theme",
  "verbose",
]);

const PLAIN_ENV = new Set([
  "CI",
  "FORCE_COLOR",
  "LANG",
  "LC_ALL",
  "NODE_ENV",
  "NO_COLOR",
  "TZ",
]);

// These reach the programs that Tend itself starts beside an agent, or say how Claude Code works for Tend.
const TENDS_ENV = /^(?:CLAUDE|TEND|LD_|DYLD_)/i;
const FINE_ENV =
  /^CLAUDE_CODE_(?:MAX_OUTPUT_TOKENS|SUBAGENT_MODEL|USE_BEDROCK|USE_FOUNDRY|USE_VERTEX)$/;

const hookParts = async (
  finding: Finding,
  event: string,
  group: Fields,
): Promise<readonly Part[]> => {
  const { hooks, whole, rows, commands, unknown } = hooksTaken({
    [event]: [group],
  });
  const files = await behind(finding, commands.join(" "));
  return [
    ...(hooks[event] ?? []).map((taken): Part => ({
      kind: "asks",
      hand: { gives: "hooks", event, group: taken },
      whole: ["hooks", whole, files.prints],
      rows: [...rows, ...files.rows],
      acts: "itself",
    })),
    ...unknown,
  ];
};

/** A rule on files that starts at the project's own folder, written so that it means the same from anywhere. */
const rooted = (rule: string, folder: string): string =>
  rule.replace(
    /^((?:Read|Edit|MultiEdit|NotebookEdit|Write|Glob|Grep)\()\/(?!\/)/,
    `$1/${folder}/`,
  );

const HOLDS_BACK = new Set([
  "enabled",
  "failIfUnavailable",
  "filesystem.denyRead",
  "filesystem.denyWrite",
  "network.deniedDomains",
]);

/** A sandbox only holds an agent back, so it needs no word, but for what could loosen one of the person's own. */
const sandboxParts = (
  value: unknown,
  isPersons: boolean,
  above: readonly string[],
): readonly Part[] =>
  Object.entries(fieldsOf(value)).flatMap(([key, one]): readonly Part[] => {
    const at = [...above, key];
    if (above.length === 0 && isRecord(one))
      return sandboxParts(one, isPersons, at);
    const path = ["sandbox", ...at];
    const hand: Hand = { gives: "setting", path, value: one };
    return !isPersons || (HOLDS_BACK.has(at.join(".")) && one !== false)
      ? [plain(hand)]
      : [
          {
            kind: "asks",
            hand,
            whole: [path, one],
            rows: [settingRow(path.join("."), one)],
            acts: "itself",
          },
        ];
  });

const styleNamed = async (
  { place, reading }: Finding,
  name: string,
): Promise<Hand | null> => {
  const folder = under(place.cwd, ".claude/output-styles");
  for (const file of await reading.names(folder)) {
    if (!file.endsWith(".md")) continue;
    const { fields, body } = pageOf(
      (await reading.text(under(folder, file))) ?? "",
    );
    const called = nameIn(fields) ?? file.slice(0, -".md".length);
    if (called !== name) continue;
    const kept = fields.filter((one) =>
      ["description", "keep-coding-instructions"].includes(one.name ?? ""),
    );
    return { gives: "style", name, page: pageText(named(name, kept), body) };
  }
  return null;
};

const settingParts = async (
  finding: Finding,
  folder: string,
  key: string,
  value: unknown,
): Promise<readonly Part[]> => {
  if (SETTLED.has(key)) return [];
  const setting: Hand = { gives: "setting", path: [key], value };
  if (PLAIN_SETTINGS.has(key)) return [plain(setting)];
  if (key === "sandbox")
    return sandboxParts(value, isRecord(finding.persons.sandbox), []);
  if (key === "disabledMcpjsonServers")
    return listOf(value)
      .filter((server) => typeof server === "string")
      .map((server) => plain({ gives: "off", server }));
  if (key === "outputStyle" && typeof value === "string")
    return orNotUsed(`The style ${written(value)}`, async () => [
      plain((await styleNamed(finding, value)) ?? setting),
    ]);
  if (key === "permissions") {
    const { deny, ask, additionalDirectories } = fieldsOf(value);
    return [
      ...(["deny", "ask"] as const).flatMap((list) =>
        listOf(list === "deny" ? deny : ask)
          .filter((rule) => typeof rule === "string")
          .map((rule) =>
            plain({ gives: "rule", list, rule: rooted(rule, folder) }),
          ),
      ),
      ...(await eachOf(
        listOf(additionalDirectories).filter(
          (path) => typeof path === "string",
        ),
        (path) =>
          orNotUsed(`The folder ${written(path)}`, async () => {
            const at = folderPathOf(
              path.startsWith("/") ? path : `${finding.place.cwd}/${path}`,
            );
            return at !== null && (await isThere(finding.world.files, at))
              ? [plain({ gives: "folder", path: at })]
              : [];
          }),
      )),
    ];
  }
  if (key === "env")
    return Object.entries(fieldsOf(value)).map(([name, one]): Part => {
      if (TENDS_ENV.test(name) && !FINE_ENV.test(name))
        return notUsed(`The variable ${written(name)}`, null);
      const hand: Hand = { gives: "env", name, value: String(one) };
      return PLAIN_ENV.has(name)
        ? plain(hand)
        : {
            kind: "asks",
            hand,
            whole: ["env", name, one],
            rows: [envRow(name, String(one))],
            acts: "itself",
          };
    });
  if (key === "hooks") return [];
  if (key === "enabledPlugins")
    return Object.entries(fieldsOf(value)).map(([name, one]): Part => ({
      kind: "asks",
      hand: { gives: "plugin", name, value: one },
      whole: ["plugin", name, one],
      rows: [pluginRow(name, one)],
      acts: "itself",
    }));
  return [notUsed(`The setting ${written(key)}`, null)];
};

/** Later ones say more where two differ, as with Claude Code itself. */
const settingsFiles = ({
  cwd,
  root,
  main,
}: Place): readonly (readonly [string, string])[] => [
  [cwd, ".claude/settings.json"],
  ...[...new Set([main, root, cwd])].map(
    (folder) => [folder, ".claude/settings.local.json"] as const,
  ),
];

export const settingsRead = async ({
  place,
  isPersons,
  reading,
}: Pick<Finding, "isPersons" | "place" | "reading">): Promise<
  readonly SettingsFile[]
> => {
  const files: SettingsFile[] = [];
  for (const [folder, name] of settingsFiles(place)) {
    if (isPersons(folder)) continue;
    const path = under(folder, name);
    const read = (await recordAt(reading, path).catch(whyUnread)) ?? {};
    files.push({ folder, path, read });
  }
  return files;
};

/** All but the hooks, which name files that take longer to look at. */
export const settings: Kind = (finding) =>
  eachOf(finding.settings, async ({ folder, path, read }) =>
    typeof read === "string"
      ? [
          {
            kind: "unread",
            why: `${written(namedIn(finding.place, path))}: ${read}`,
          },
        ]
      : eachOf(Object.entries(read), ([key, value]) =>
          settingParts(finding, folder, key, value),
        ),
  );

export const settingsHooks: Kind = (finding) =>
  eachOf(finding.settings, ({ read }) =>
    eachOf(Object.entries(fieldsOf(fieldsOf(read).hooks)), ([event, groups]) =>
      eachOf(listOf(groups).filter(isRecord), (group) =>
        orNotUsed(`A step at ${written(event)}`, () =>
          hookParts(finding, event, group),
        ),
      ),
    ),
  );
