import {
  SettingId,
  type ArchivedLine,
  type ListedSetting,
  type Subject,
  type TendyId,
} from "../../protocol/src/index";
import { tendiesWords } from "./fill";
import {
  HOME_NAME,
  NEW_TENDY,
  isListed,
  roleWordsIn,
  type Data,
  type RoleOn,
  type Tendy,
} from "./index";
import { paletteQueryKey, type PaletteHistory } from "./palette-history";
import {
  compareMatches,
  exactIdentity,
  labelParts,
  searchScorer,
  type LabelPart,
  type SearchMatch,
} from "./search-match";
import type { Offer, Offered } from "./offered";
import { findableSetting, findScorer } from "./settings-find";

export const PALETTE_TITLE = "Jump to a garden, a Tendy or a setting";

export const PALETTE_PLACEHOLDER = `A Tendy's name, or ${NEW_TENDY}`;

export type PaletteRun =
  | { readonly kind: "open"; readonly subject: Subject }
  | { readonly kind: "spawn"; readonly parent: TendyId }
  | { readonly kind: "restore"; readonly tendy: TendyId; readonly name: string }
  | { readonly kind: "split" }
  | { readonly kind: "window" }
  | { readonly kind: "setting"; readonly id: SettingId }
  | { readonly kind: "move"; readonly tendy: TendyId };

export type PaletteIcon =
  | "home"
  | "sprout"
  | "archive"
  | "health"
  | "terminal"
  | "split_right"
  | "window"
  | "settings"
  | "swap";

export type PaletteRow = {
  readonly id: string;
  readonly icon: PaletteIcon;
  readonly label: string;
  readonly parts: readonly LabelPart[];
  readonly sub: string;
  readonly run: PaletteRun;
};

export type PaletteSection = {
  readonly label: string;
  readonly rows: readonly PaletteRow[];
};

export type PaletteView = {
  readonly title: string;
  readonly placeholder: string;
  readonly sections: readonly PaletteSection[];
};

export type PaletteSetting = {
  readonly listed: ListedSetting;
  readonly where: string;
};

export type PaletteWorld = {
  readonly data: Pick<Data, "machineRoles" | "tendies">;
  readonly home: Tendy;
  readonly onScreen: TendyId;
  readonly history: PaletteHistory;
  readonly archived: readonly ArchivedLine[];
  readonly now: number;
  readonly offered: Offered;
  readonly arrange: Arrange;
  readonly moves: TendyId | null;
  readonly settings: readonly PaletteSetting[];
};

export type Arrange = { readonly split: boolean; readonly window: boolean };

type Candidate = {
  readonly id: string;
  readonly icon: PaletteIcon;
  readonly label: string;
  readonly sub: string;
  readonly keywords: readonly string[];
  readonly knownBy: readonly string[];
  readonly identity: readonly string[];
  readonly run: PaletteRun;
};

type Matcher = (row: Candidate) => SearchMatch | null;

type Group = {
  readonly label: string;
  readonly rows: readonly Candidate[];
  readonly limit: number;
  readonly matchOf: Matcher;
};

type Groups = {
  readonly recent: readonly Candidate[];
  readonly actions: readonly Group[];
  readonly rest: readonly Group[];
  readonly archived: readonly Candidate[];
  readonly settings: Group;
};

type Ranked = {
  readonly match: SearchMatch;
  readonly picked: boolean;
  readonly lift: number;
};

type Section = { readonly label: string; readonly rows: readonly PaletteRow[] };

const RECENT_ROWS = 8;
const ROWS_PER_SECTION = 12;
const ARCHIVED_ROWS = 5;
const DAY = 24 * 60 * 60 * 1000;
const RECENCY_WEIGHT = 0.75;
const FREQUENCY_WEIGHT = 0.25;
const USE_HALF_LIFE = 14 * DAY;
const PICK_MEMORY = 21 * DAY;
const MOST_LIFT = 2.5;
const ACTIONS_ONLY = ">";
const ASKS_FOR_TERMINAL = /\b(term|shell)/i;

const ACTION_OFFERS = {
  spawn: "startTendies",
  archive: "readArchive",
  health: "readHealth",
} as const satisfies Readonly<Record<string, Offer>>;

const JUMPS_ONLY = "A Tendy's name";

const paletteMatcher = (query: string): Matcher => {
  const score = searchScorer(query);
  return (row) => score(row.label, row.sub, [...row.keywords, ...row.knownBy]);
};

const settingsGroup = (
  query: string,
  settings: readonly PaletteSetting[],
): Group => {
  const found = findScorer(query);
  const idOf = (one: PaletteSetting): string =>
    `setting-${one.where}-${one.listed.setting.id}`;
  const findables = new Map(
    settings.map((one) => [idOf(one), findableSetting(one.listed, "job")]),
  );
  const rows = settings.map((one): Candidate => ({
    id: idOf(one),
    icon: "settings",
    label: one.listed.setting.label,
    sub: `${one.listed.job.name} · ${one.where}`,
    keywords: [],
    knownBy: [],
    identity: [],
    run: { kind: "setting", id: one.listed.setting.id },
  }));
  return {
    label: "Settings",
    rows,
    limit: ROWS_PER_SECTION,
    matchOf: (row) => found(findables.get(row.id)!),
  };
};

const MOVE_GARDEN = "Move garden…";

const groupsOf = (
  query: string,
  {
    data,
    home,
    onScreen,
    archived,
    offered,
    arrange,
    moves,
    settings,
  }: PaletteWorld,
): Groups => {
  const isNamed = exactIdentity(query);
  const byId = new Map(data.tendies.map((tendy) => [tendy.id, tendy]));
  const roleName = (on: RoleOn): string => roleWordsIn(data, on).name;
  const placeOf = (tendy: Tendy): string =>
    tendy.parent === null || tendy.parent === home.id
      ? HOME_NAME
      : (byId.get(tendy.parent)?.name ?? tendy.parent);
  const shown = onScreen === home.id ? undefined : byId.get(onScreen);
  const here =
    shown === undefined
      ? { id: home.id, name: HOME_NAME }
      : { id: shown.id, name: shown.name };
  const actions: readonly Candidate[] = (
    [
      {
        id: "spawn",
        icon: "sprout",
        label: NEW_TENDY,
        sub: `in ${here.name}`,
        keywords: ["start", "start a tendy", "new garden", "spawn"],
        knownBy: [],
        identity: [],
        run: { kind: "spawn", parent: here.id },
      },
      {
        id: "archive",
        icon: "archive",
        label: "Archive",
        sub: "Restore or delete what was archived",
        keywords: [],
        knownBy: [],
        identity: [],
        run: { kind: "open", subject: { kind: "archive" } },
      },
      {
        id: "health",
        icon: "health",
        label: "Health",
        sub: "Each machine's build, start and what went wrong",
        keywords: ["daemon", "log"],
        knownBy: [],
        identity: [],
        run: { kind: "open", subject: { kind: "health" } },
      },
    ] as const satisfies readonly (Candidate & {
      readonly id: keyof typeof ACTION_OFFERS;
    })[]
  ).filter((action) => offered[ACTION_OFFERS[action.id]]);
  const arranging: readonly Candidate[] = [
    {
      id: "split",
      icon: "split_right",
      label: "Split right",
      sub: `${here.name} in a second pane`,
      keywords: ["pane", "beside"],
      knownBy: [],
      identity: [],
      run: { kind: "split" },
    },
    {
      id: "window",
      icon: "window",
      label: "Open in its own window",
      sub: `${here.name} in a window of its own`,
      keywords: [],
      knownBy: [],
      identity: [],
      run: { kind: "window" },
    },
  ] as const satisfies readonly (Candidate & { readonly id: keyof Arrange })[];
  const arranged = arranging.filter(
    (action) => arrange[action.id as keyof Arrange],
  );
  const moving = moves === null ? undefined : byId.get(moves);
  const movingRow: readonly Candidate[] =
    moving === undefined
      ? []
      : [
          {
            id: "move",
            icon: "swap",
            label: MOVE_GARDEN,
            sub: `${moving.name} into another garden`,
            keywords: ["move", "parent", "reparent"],
            knownBy: [],
            identity: [],
            run: { kind: "move", tendy: moving.id },
          },
        ];
  const listed: readonly Candidate[] = data.tendies
    .filter((tendy) => tendy.id !== home.id && isListed(tendy))
    .map((tendy) => ({
      id: `tendy-${tendy.id}`,
      icon: "sprout",
      label: tendy.name,
      sub: `${roleName(tendy)} · in ${placeOf(tendy)}`,
      keywords: [tendy.id],
      knownBy: tendy.knownBy,
      identity: [tendy.name, tendy.id],
      run: { kind: "open", subject: { kind: "tendy", tendy: tendy.id } },
    }));
  const terminalRow = (
    tendy: TendyId,
    name: string,
    machine: string,
  ): Candidate => ({
    id: `terminal-${tendy}`,
    icon: "terminal",
    label: `Terminal: ${name}`,
    sub: `A shell on ${machine}`,
    keywords: ["shell", tendy],
    knownBy: [],
    identity: [name, tendy],
    run: { kind: "open", subject: { kind: "terminal", tendy } },
  });
  const terminals: readonly Candidate[] =
    !offered.openTerminals || !ASKS_FOR_TERMINAL.test(query)
      ? []
      : [
          terminalRow(home.id, HOME_NAME, home.machine),
          ...data.tendies
            .filter((tendy) => tendy.id !== home.id && isListed(tendy))
            .map((tendy) => terminalRow(tendy.id, tendy.name, tendy.machine)),
        ];
  const homeRow: Candidate = {
    id: "home",
    icon: "home",
    label: HOME_NAME,
    sub: tendiesWords(listed.length),
    keywords: [home.name, home.id],
    knownBy: home.knownBy,
    identity: [HOME_NAME, home.name, home.id],
    run: { kind: "open", subject: { kind: "home" } },
  };
  const shelved: readonly Candidate[] = archived
    .filter((line) => line.kept)
    .map((line) => ({
      id: `archived-${line.id}`,
      icon: "archive",
      label: line.name,
      sub: `Archived ${roleName(line)} · restore and open`,
      keywords: [line.id, line.why ?? ""],
      knownBy: [],
      identity: [line.name, line.id],
      run: { kind: "restore", tendy: line.id, name: line.name },
    }));
  const named = [homeRow, ...listed, ...shelved].some((row) =>
    isNamed(row.identity),
  );
  const keepNamed = (rows: readonly Candidate[]): readonly Candidate[] =>
    named ? rows.filter((row) => isNamed(row.identity)) : rows;
  const tendies = keepNamed([homeRow, ...listed]);
  const matchOf = paletteMatcher(query);
  return {
    recent: tendies,
    actions: [
      {
        label: "Actions",
        rows: [...actions, ...movingRow, ...arranged],
        limit: actions.length + movingRow.length + arranged.length,
        matchOf,
      },
    ],
    rest: [
      { label: "Tendies", rows: tendies, limit: tendies.length, matchOf },
      {
        label: "Terminals",
        rows: keepNamed(terminals),
        limit: terminals.length,
        matchOf,
      },
    ],
    archived: keepNamed(shelved),
    settings: settingsGroup(query, settings),
  };
};

const compareRanked = (a: Ranked, b: Ranked): number =>
  a.match.rank - b.match.rank ||
  Number(b.picked) - Number(a.picked) ||
  compareMatches(
    { ...a.match, score: a.match.score * a.lift },
    { ...b.match, score: b.match.score * b.lift },
  );

const rankerOf = (history: PaletteHistory, now: number, query: string) => {
  const fade = (at: number): number =>
    0.5 ** (Math.max(0, now - at) / USE_HALF_LIFE);
  const lifts = new Map(
    history.rows.map((use) => {
      const recency = use.uses.length === 0 ? 0 : fade(Math.max(...use.uses));
      const frequency = use.uses.reduce((sum, at) => sum + fade(at), 0);
      return [
        use.row,
        Math.min(
          MOST_LIFT,
          1 + RECENCY_WEIGHT * recency + FREQUENCY_WEIGHT * frequency,
        ),
      ];
    }),
  );
  const key = paletteQueryKey(query);
  const pick = history.picks.find(
    (held) => held.query === key && now - held.at <= PICK_MEMORY,
  )?.row;
  return (row: string, match: SearchMatch): Ranked => ({
    match,
    picked: row === pick,
    lift: lifts.get(row) ?? 1,
  });
};

const plain = (row: Candidate): PaletteRow => ({
  id: row.id,
  icon: row.icon,
  label: row.label,
  parts: [{ text: row.label, matched: false }],
  sub: row.sub,
  run: row.run,
});

type Scorer = ReturnType<typeof searchScorer>;

const foundBy = (row: Candidate, score: Scorer): string => {
  if (
    row.knownBy.length === 0 ||
    score(row.label, row.sub, row.keywords) !== null
  )
    return row.sub;
  return (
    row.knownBy.find(
      (words) => score(row.label, words, row.keywords) !== null,
    ) ?? row.sub
  );
};

const shownMatch = (
  row: Candidate,
  match: SearchMatch,
  score: Scorer,
): PaletteRow => ({
  ...plain(row),
  parts:
    match.ranges.length === 0
      ? [{ text: row.label, matched: false }]
      : labelParts(row.label, match.ranges),
  sub: foundBy(row, score),
});

const rankedSections = (
  rawQuery: string,
  world: PaletteWorld,
): readonly Section[] => {
  const trimmed = rawQuery.trim();
  const actionsOnly = trimmed.startsWith(ACTIONS_ONLY);
  const query = actionsOnly
    ? trimmed.slice(ACTIONS_ONLY.length).trim()
    : trimmed;
  const score = searchScorer(query);
  const ranker = rankerOf(world.history, world.now, query);
  const {
    recent: candidates,
    actions,
    rest,
    archived,
    settings,
  } = groupsOf(query, world);
  const section = ({
    label,
    rows,
    limit,
    matchOf,
  }: Group): Section & { readonly best: Ranked | undefined } => {
    if (query.length === 0)
      return { label, rows: rows.slice(0, limit).map(plain), best: undefined };
    const scored = rows
      .flatMap((row) => {
        const match = matchOf(row);
        return match === null
          ? []
          : [
              {
                row: shownMatch(row, match, score),
                ranked: ranker(row.id, match),
              },
            ];
      })
      .sort((a, b) => compareRanked(a.ranked, b.ranked));
    return {
      label,
      rows: scored.slice(0, limit).map(({ row }) => row),
      best: scored[0]?.ranked,
    };
  };
  const byBest = (groups: readonly Group[]): Section[] =>
    groups
      .map(section)
      .filter((entry) => entry.rows.length > 0)
      .sort((a, b) =>
        a.best === undefined || b.best === undefined
          ? 0
          : compareRanked(a.best, b.best),
      )
      .map(({ label, rows }) => ({ label, rows }));
  if (actionsOnly) return byBest(actions);
  const byId = new Map(candidates.map((row) => [row.id, row]));
  const recent =
    query.length > 0
      ? []
      : world.history.rows
          .flatMap((use) => {
            const row = byId.get(use.row);
            return row === undefined ? [] : [row];
          })
          .slice(0, RECENT_ROWS);
  const drawnAbove = new Set(recent.map((row) => row.id));
  const below = rest.map((each) => ({
    ...each,
    rows: each.rows.filter((row) => !drawnAbove.has(row.id)),
  }));
  const matchOf = paletteMatcher(query);
  const shelf =
    query.length === 0
      ? []
      : byBest([
          { label: "Archived", rows: archived, limit: ARCHIVED_ROWS, matchOf },
        ]);
  const found = query.length === 0 ? [] : [settings];
  return [
    ...byBest([
      { label: "Recent", rows: recent, limit: ROWS_PER_SECTION, matchOf },
    ]),
    ...byBest([...actions, ...below, ...found]),
    ...shelf,
  ];
};

export const paletteView = (
  query: string,
  world: PaletteWorld,
): PaletteView => ({
  title: PALETTE_TITLE,
  placeholder: world.offered.startTendies ? PALETTE_PLACEHOLDER : JUMPS_ONLY,
  sections: rankedSections(query, world),
});

export type DeviceSettings =
  | { readonly kind: "every" }
  | {
      readonly kind: "own";
      readonly title: string;
      readonly native: boolean;
      readonly assistant: boolean;
    };

export const EVERY_SETTING: DeviceSettings = { kind: "every" };

export const DEVICE_SETTING = {
  alerts: SettingId.spelled("device.alerts"),
  opens: SettingId.spelled("device.opens"),
  bubble: SettingId.spelled("device.bubble"),
  assistant: SettingId.spelled("device.assistant"),
  pairing: SettingId.spelled("device.pairing"),
  version: SettingId.spelled("device.version"),
} as const;

type DeviceRow = {
  readonly key: keyof typeof DEVICE_SETTING;
  readonly label: string;
  readonly keywords: readonly string[];
  readonly native: boolean;
};

const DEVICE_ROWS: readonly DeviceRow[] = [
  {
    key: "alerts",
    label: "Alerts",
    keywords: ["notifications", "push"],
    native: true,
  },
  {
    key: "opens",
    label: "Tendy the widget and bubble open",
    keywords: ["pin"],
    native: true,
  },
  { key: "bubble", label: "Tendy bubble", keywords: ["float"], native: true },
  {
    key: "assistant",
    label: "Assistant",
    keywords: ["voice", "talk", "microphone", "screen"],
    native: true,
  },
  {
    key: "pairing",
    label: "Pairing",
    keywords: ["paired", "relay", "forget", "unpair", "disconnect"],
    native: false,
  },
  {
    key: "version",
    label: "Version",
    keywords: ["update", "download", "upgrade"],
    native: false,
  },
];

type OwnDevice = Extract<DeviceSettings, { readonly kind: "own" }>;

const offeredOn = (device: OwnDevice, row: DeviceRow): boolean =>
  row.key === "assistant" ? device.assistant : device.native || !row.native;

const deviceSub = (device: OwnDevice): string => `${device.title} · Settings`;

const deviceRowsFound = (
  query: string,
  device: OwnDevice,
): readonly { readonly row: DeviceRow; readonly match: SearchMatch }[] => {
  const score = searchScorer(query);
  return DEVICE_ROWS.filter((row) => offeredOn(device, row)).flatMap((row) => {
    const match = score(row.label, deviceSub(device), row.keywords);
    return match === null ? [] : [{ row, match }];
  });
};

export const deviceSettingsFound = (
  query: string,
  device: OwnDevice,
): ReadonlySet<SettingId> =>
  new Set(
    deviceRowsFound(query, device).map(({ row }) => DEVICE_SETTING[row.key]),
  );

const deviceSection = (query: string, device: OwnDevice): Section => {
  const found = deviceRowsFound(query, device).map(({ row, match }) => {
    const parts =
      match.ranges.length === 0
        ? [{ text: row.label, matched: false }]
        : labelParts(row.label, match.ranges);
    const shown: PaletteRow = {
      id: `device-${row.key}`,
      icon: "settings",
      label: row.label,
      parts,
      sub: deviceSub(device),
      run: { kind: "setting", id: DEVICE_SETTING[row.key] },
    };
    return { match, shown };
  });
  return {
    label: "Settings",
    rows: found
      .sort((a, b) => compareMatches(a.match, b.match))
      .map(({ shown }) => shown),
  };
};

export const withDeviceSettings = (
  view: PaletteView,
  rawQuery: string,
  device: DeviceSettings,
): PaletteView => {
  const query = rawQuery.trim();
  if (
    device.kind === "every" ||
    query.length === 0 ||
    query.startsWith(ACTIONS_ONLY)
  )
    return view;
  const section = deviceSection(query, device);
  return section.rows.length === 0
    ? view
    : { ...view, sections: [...view.sections, section] };
};
