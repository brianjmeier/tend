import { answered } from "../../../packages/client/src/fake";
import { PROGRAMS_LIST } from "../../../packages/programs/src/entries";
import {
  isRecord,
  ModelId,
  ProgramName,
  SettingId,
  type AccountRow,
  type Json,
  type ListedSetting,
  type PickEntry,
  type ProgramAccounts,
  type SettingsChange,
  SETTINGS_TOPICS,
  tendJobListed,
} from "../../../packages/protocol/src/index";
import { NO_PALETTE_HISTORY } from "../../../packages/protocol/src/palette-history";
import { FIXTURE_NOW } from "../../../packages/view/src/fake";
import { stampOf } from "../../../packages/world/src/index";
import { openingOf } from "../src/shell/tabs";
import { sceneOptions, dataOf, HOME, heardFrom, type Said } from "./decide";
import type { Scene } from "./timeline";

export const PROGRAMS_TAB = SETTINGS_TOPICS.models;

const OPEN_SETTINGS = "Settings";

const HERE = "local";

type Program = {
  readonly name: string;
  readonly kind: string;
  readonly shown: string;
  readonly path: string;
  readonly models: number;
};

const CLAUDE_CODE: Program = {
  name: "claude",
  kind: "claude-code",
  shown: "Claude Code",
  path: "/usr/local/bin/claude",
  models: 3,
};
const PI: Program = {
  name: "pi",
  kind: "pi",
  shown: "Pi",
  path: "/usr/local/bin/pi",
  models: 6,
};
const OPENCODE: Program = {
  name: "opencode",
  kind: "opencode",
  shown: "OpenCode",
  path: "/usr/local/bin/opencode",
  models: 5,
};

const FOUND: readonly Program[] = [CLAUDE_CODE, PI, OPENCODE];

export const ADDED_FIRST: readonly Program[] = [CLAUDE_CODE, PI];

const entryOf = (program: Program): Json => ({
  name: program.name,
  kind: program.kind,
  machine: HERE,
  executable: program.path,
  on: true,
});

const CHECKED = stampOf(FIXTURE_NOW - 4 * 60_000);

const modelOf = (program: Program, at: number) => ({
  id: ModelId.spelled(`${program.name}-${at + 1}`),
  name: `${program.shown} ${at + 1}`,
  efforts: [],
  defaultEffort: null,
  preferred: at === 0,
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
});

const pickOf = (program: Program, on: boolean): PickEntry => ({
  name: ProgramName.spelled(program.name),
  kind: program.kind,
  shown: program.shown,
  on,
  models: {
    listed: {
      models: Array.from({ length: program.models }, (_, at) =>
        modelOf(program, at),
      ),
      at: CHECKED,
    },
    failed: null,
  },
  accounts: [],
});

const HOMES = "/Users/you/Library/Application Support/dev.tend/homes";

const ACCOUNTS: Readonly<
  Record<
    string,
    Pick<ProgramAccounts, "keys" | "takes" | "signsIn" | "accounts">
  >
> = {
  "claude-code": {
    takes: "home",
    signsIn: "here",
    accounts: [
      { kind: "own", spent: null },
      {
        kind: "home",
        name: "work",
        home: `${HOMES}/claude/work`,
        state: "signedIn",
        spent: null,
      },
    ],
  },
  pi: {
    keys: [
      {
        program: ProgramName.spelled("pi"),
        tag: "deepseek",
        label: "deepseek",
        endpoint: "https://proxy.example.com/v1",
      },
    ],
    takes: "tag",
    signsIn: "none",
    accounts: [
      { kind: "own", spent: null },
      {
        kind: "tag",
        name: "deepseek",
        reset: null,
        spent: null,
      } satisfies AccountRow,
    ],
  },
  opencode: {
    takes: "none",
    signsIn: "none",
    accounts: [{ kind: "own", spent: null }],
  },
};

const listedOf = (programs: readonly Json[]): readonly ListedSetting[] => [
  {
    setting: {
      id: SettingId.spelled("programs"),
      path: [],
      label: "Programs",
      control: { kind: "programs", list: PROGRAMS_LIST },
      value: programs,
    },
    heading: "Tend",
    job: tendJobListed("models"),
    chosen: true,
    from: { kind: "chosen", at: HOME },
    above: { kind: "default" },
    passes: null,
    aboveValue: [],
    critical: null,
    default: [],
    items: programs.map((value) => ({
      value,
      from: { kind: "chosen", at: HOME },
    })),
  },
];

const programIn = (entry: Json): Program | null =>
  FOUND.find((program) => isRecord(entry) && program.name === entry.name) ??
  null;

const SAID: Said = new Map();

export const BRING: Scene = {
  title: "Bring the programs you already use.",
  opening: openingOf([{ kind: "settings" }], { kind: "settings" }),
  bubbles: [],
  read: [],
  first: dataOf({ kind: "idle" }, []),
  heard: heardFrom(SAID),
  steps: [
    { at: 200, play: (stage) => stage.press([OPEN_SETTINGS, PROGRAMS_TAB]) },
  ],
  script: () => {
    let programs: readonly Json[] = ADDED_FIRST.map(entryOf);
    const added = (): readonly {
      readonly program: Program;
      readonly on: boolean;
    }[] =>
      programs.flatMap((entry) => {
        const program = programIn(entry);
        return program === null
          ? []
          : [{ program, on: isRecord(entry) && entry.on === true }];
      });
    return {
      "tendies.settings": () => answered([]),
      "code.yours": () => answered({ kind: "unnamed", from: "here" }),
      "settings.listHere": () => answered([]),
      "machines.links": () => answered([]),
      "daemon.report": () =>
        answered({
          build: "tend-2026.11.11-b4",
          startedAt: CHECKED,
          phases: [],
          groups: [],
        }),
      "phone.state": () =>
        answered({
          on: false,
          relay: "",
          line: { kind: "off" },
          devices: [],
          pairing: null,
          ended: null,
          ask: null,
          relayHere: { kind: "off" },
        }),
      "settings.list": () => answered(listedOf(programs)),
      "settings.change": (asked: SettingsChange) => {
        const change = asked.changes.find((one) => one.id === "programs");
        if (
          change !== undefined &&
          "value" in change &&
          Array.isArray(change.value)
        )
          programs = change.value;
        return answered({ kind: "done", done: { written: "programs" } });
      },
      "tendy.options": () =>
        sceneOptions(added().map(({ program, on }) => pickOf(program, on))),
      "machines.programs": () =>
        answered(
          FOUND.map((program) => ({
            kind: "found",
            adapter: program.kind,
            called: program.shown,
            path: program.path,
          })),
        ),
      "machines.hosts": () => answered([]),
      "downloads.list": () => answered([]),
      "palette.history": () => answered(NO_PALETTE_HISTORY),
      "accounts.providers": () => answered({ keys: null, providers: [] }),
      "accounts.list": () =>
        answered(
          added().map(({ program }) => ({
            program: ProgramName.spelled(program.name),
            shown: program.shown,
            adapter: program.kind,
            underWay: [],
            ...ACCOUNTS[program.kind]!,
          })),
        ),
    };
  },
};
