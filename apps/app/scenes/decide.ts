import { KIT_DESCRIBER } from "../../../packages/kit/src/describer";
import { noted, TAKES_NOTHING } from "./note";
import { keptDraft, type KeptDraft } from "../test-support/drafts";
import { answered } from "../../../packages/client/src/fake";
import {
  addRegion,
  CallId,
  GARDENER,
  lockedBoard,
  ProgramName,
  RegionId,
  RoleId,
  SettingId,
  shippedBoard,
  TendyId,
  type Call,
  type GardenBoard,
  type Json,
  type ListedSetting,
  type PickEntry,
  type LiveLine,
  type TendyHosting,
  type TranscriptRow,
  type WorkState,
  tendJobListed,
} from "../../../packages/protocol/src/index";
import { NO_PALETTE_HISTORY } from "../../../packages/protocol/src/palette-history";
import {
  CATALOGUE,
  fixture,
  FIXTURE_NOW,
  GARDEN_DESCRIPTION,
  plant,
} from "../../../packages/view/src/fake";
import type { Data, Drawn, Tendy } from "../../../packages/view/src/index";
import { stampOf, type Clock } from "../../../packages/world/src/index";
import { openingOf } from "../src/shell/tabs";
import { openedFirst, type Scene, type Stage } from "./timeline";

const at = (minutesBefore: number): string =>
  stampOf(FIXTURE_NOW - minutesBefore * 60_000);

const BUILDER = RoleId.spelled("builder");
const FIXER = RoleId.spelled("fixer");
export const REVIEWER = RoleId.spelled("reviewer");

export const sceneOptions = (entries: readonly PickEntry[]) =>
  answered({
    kind: "done",
    done: {
      options: {
        machine: "local",
        catalog: { entries, ladders: [], maps: [], banned: [] },
        current: null,
        custom: false,
        temporary: false,
        order: { accounts: [], models: [] },
        inherited: { accounts: [], models: [] },
        available: [],
        issue: null,
        next: null,
      },
    },
  });

export const HOME = TendyId.spelled("t-birch");
export const PLOTMATE = TendyId.spelled("t-plotmate");

export const PLOTMATE_NAME = "Plotmate";
export const MOSS = TendyId.spelled("t-moss");
export const SPRIG = TendyId.spelled("t-sprig");
export const FERN = TendyId.spelled("t-fern");
export const CLOVER = TendyId.spelled("t-clover");

export const MERGE_ASK = CallId.spelled("ask-merge-41");

const PLAN = RegionId.spelled("plan");

const planned = (): GardenBoard => {
  const added = addRegion(
    shippedBoard("garden").template,
    {
      id: PLAN,
      title: "Rate limits",
      component: "drawn",
      source: { name: "garden.drawing", params: { drawing: "plan" } },
    },
    CATALOGUE,
  );
  if (added.kind === "refused") throw new Error(added.reasons.join("\n"));
  return lockedBoard(added.template);
};

const PLAN_DRAWN: Drawn = {
  by: PLOTMATE,
  region: PLAN,
  view: {
    kind: "stack",
    items: [
      {
        kind: "prose",
        markdown:
          "- Retry ladder: done\n- **Limit each key**: in review as #41\n- 429 page copy\n- Release",
      },
    ],
  },
  made: { kind: "tendy", tendy: PLOTMATE },
  at: at(20),
};

export const tendyOf = (
  id: TendyId,
  name: string,
  role: RoleId,
  parent: TendyId | null,
  state: WorkState,
  line: string,
): Tendy => ({
  ...plant(id, role, parent, state),
  name,
  line,
  startedAt: at(150),
  activeAt: at(2),
  board:
    id === PLOTMATE
      ? planned()
      : shippedBoard(parent === null ? "home" : "garden"),
});

const option = (label: string, consequence: string, lean: boolean) => ({
  label,
  consequence,
  lean,
  whole: null,
});

export const MERGE: Call = {
  id: MERGE_ASK,
  from: FERN,
  askedBy: "tendy",
  key: "merge-41",
  version: 1,
  changes: [],
  context: "#41 has one approval and green checks.",
  wants: {
    kind: "answer",
    questions: [
      {
        question: "Merge #41 now, or wait?",
        options: [
          option("Now", "It merges as it is.", true),
          option("Wait", "It waits for the 429 page copy.", false),
        ],
        several: false,
        settings: null,
        ownWords: "each option",
      },
      {
        question: "Add a line to the changelog?",
        options: [
          option("Add", "One line under Fixes.", true),
          option("Skip", "The release notes stay as they are.", false),
        ],
        several: false,
        settings: null,
        ownWords: "each option",
      },
      {
        question: "Tell Moss once it is in?",
        options: [
          option("Yes", "Moss rebases its branch on it.", true),
          option("No", "Moss carries on as it is.", false),
        ],
        several: false,
        settings: null,
        ownWords: "each option",
      },
    ],
    wait: { kind: "blocks" },
    holdsUp: "the release",
    overdue: false,
    argument: { kind: "none" },
    answerBy: at(-90),
  },
  raisedAt: at(12),
};

const REVIEWING: WorkState = {
  kind: "working",
  verb: "checking #41",
  silentFor: null,
};
const WAITING: WorkState = {
  kind: "waitingOnYou",
  ask: MERGE_ASK,
  since: at(12),
};
const MERGING: WorkState = {
  kind: "working",
  verb: "merging #41",
  silentFor: null,
};
const MERGED: WorkState = { kind: "idle" };

export const MERGED_AFTER_MS = 2500;

type Planting = {
  readonly id: TendyId;
  readonly name: string;
  readonly role: RoleId;
  readonly parent: TendyId | null;
};

const PLANTINGS: readonly Planting[] = [
  { id: HOME, name: "Birch", role: GARDENER, parent: null },
  { id: PLOTMATE, name: PLOTMATE_NAME, role: GARDENER, parent: HOME },
  { id: MOSS, name: "Moss", role: BUILDER, parent: PLOTMATE },
  { id: SPRIG, name: "Sprig", role: BUILDER, parent: PLOTMATE },
  { id: FERN, name: "Fern", role: FIXER, parent: PLOTMATE },
  { id: CLOVER, name: "Clover", role: REVIEWER, parent: PLOTMATE },
];

const tendies = (fern: WorkState): readonly Tendy[] => [
  tendyOf(HOME, "Birch", GARDENER, null, { kind: "idle" }, ""),
  tendyOf(
    PLOTMATE,
    PLOTMATE_NAME,
    GARDENER,
    HOME,
    { kind: "idle" },
    "Rate limits: one of four done.",
  ),
  tendyOf(
    MOSS,
    "Moss",
    BUILDER,
    PLOTMATE,
    { kind: "working", verb: "writing the 429 page copy", silentFor: null },
    "The 429 page copy is next.",
  ),
  tendyOf(
    SPRIG,
    "Sprig",
    BUILDER,
    PLOTMATE,
    { kind: "idle" },
    "Limit each key is in review as #41.",
  ),
  tendyOf(FERN, "Fern", FIXER, PLOTMATE, fern, "Landing #41."),
];

const base = fixture();

export const dataOf = (fern: WorkState, asks: readonly Call[]): Data => {
  const planted = tendies(fern);
  return {
    ...base,
    tendies: planted,
    asks,
    answered: [],
    drawn: [PLAN_DRAWN],
    pages: [],
    threads: [],
    waiting: [],
    machines: [
      {
        kind: "here",
        machine: "local",
        newHome: { kind: "offered" },
        unreached: null,
      },
    ],
    automations: planted.map((tendy) => ({
      garden: tendy.id,
      automations: "off",
    })),
    repositories: planted.map((tendy) => ({
      garden: tendy.id,
      repository: "/Users/you/code/plotmate",
      from: { kind: "chosen", at: PLOTMATE },
      above:
        tendy.id === HOME
          ? { kind: "default" }
          : { kind: "chosen", at: PLOTMATE },
    })),
    descriptions: [],
    views: [],
    machineRoles: [{ machine: "local", roles: base.roles }],
    homesAway: [],
  };
};

const kept = (id: string, label: string, value: Json): ListedSetting => ({
  setting: {
    id: SettingId.spelled(id),
    path: [],
    label,
    value,
    control: { kind: "json" },
  },
  heading: "Tend",
  job: tendJobListed("gardens"),
  chosen: true,
  from: { kind: "default" },
  above: { kind: "default" },
  passes: null,
  aboveValue: value,
  critical: null,
  default: value,
  items: null,
});

const CLAUDE_CODE = ProgramName.spelled("claude-code");

const RUNS: readonly ListedSetting[] = [
  kept("programs", "Programs", [
    {
      name: "claude-code",
      kind: "claude-code",
      machine: "local",
      executable: "claude",
      on: true,
    },
  ]),
  kept("models.ladders", "Models", [
    {
      name: "main",
      rungs: [
        {
          program: "claude-code",
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      ],
      onWarning: "stay",
      returnOnReset: true,
      onRefusal: null,
      serves: ["rest"],
    },
  ]),
];

const hostingOf = (planting: Planting): TendyHosting => ({
  displayName: planting.name,
  alive: true,
  role: planting.role,
  pinned: null,
  ladders: [],
  steps: [],
  worktree: planting.role !== GARDENER,
  facts: [],
  limit: null,
  usage: [],
  runsOn: {
    program: CLAUDE_CODE,
    credential: null,
    model: null,
    modelShown: null,
    effort: null,
  },
  programs: [{ name: CLAUDE_CODE, kind: "claude-code", shown: "Claude Code" }],
  can: { steer: false, compact: true },
  commands: [],
  widgets: [],
  continues: false,
});

export const FERN_READS = "#41 is green, and its review approves it.";

export const person = (words: string): TranscriptRow => ({
  kind: "person",
  words,
  id: null,
  files: [],
  pointed: [],
  how: { kind: "typed", from: "here" },
});
export const agent = (words: string): TranscriptRow => ({
  kind: "agent",
  words,
  ended: { kind: "whole" },
});

export type Said = ReadonlyMap<TendyId, readonly TranscriptRow[]>;

const SAID: Said = new Map([
  [
    PLOTMATE,
    [
      person("What blocks the release?"),
      agent(
        "Limit each key is #41. Fern holds it to land, and the release waits on her question to you.",
      ),
    ],
  ],
  [FERN, [agent(FERN_READS)]],
]);

const TAKE_BACK = "I take back my answer";

export type Telling = (tendy: TendyId, row: TranscriptRow) => void;

export const talked = (said: Said, stage: Stage, clock: Clock): Telling => {
  const rows = new Map<TendyId, number>();
  return (tendy, row) => {
    const n = (rows.get(tendy) ?? said.get(tendy)?.length ?? 0) + 1;
    rows.set(tendy, n);
    const line: LiveLine = {
      kind: "change",
      n,
      change: { kind: "row", row: { n: n - 1, at: stampOf(clock.now()), row } },
    };
    stage.tell(tendy, line);
  };
};

export type Look = (fern: WorkState, asks: readonly Call[]) => Data;

export const heardFrom =
  (said: Said) =>
  (tendy: TendyId): LiveLine => {
    const rows = said.get(tendy) ?? [];
    return {
      kind: "stand",
      epoch: "scene",
      n: rows.length,
      page: {
        rows: rows.map((row, n) => ({ n, at: at(14 - n), row })),
        older: null,
        newer: null,
      },
      open: [],
      queued: [],
    };
  };

export const merging =
  (look: Look, said: Said): Scene["script"] =>
  (stage, clock) => {
    const tell = talked(said, stage, clock);
    const now = (): string => stampOf(clock.now());
    let merging: unknown = null;
    let held = false;
    const showResult = (
      state: WorkState,
      title: string,
      words: string,
    ): void => {
      const data = look(state, []);
      const text = noted(
        GARDEN_DESCRIPTION,
        {
          kind: "note",
          name: "outcome",
          title,
          statements: `Markdown(${JSON.stringify(words)})`,
        },
        TAKES_NOTHING,
      );
      stage.show({
        ...data,
        descriptions: [
          ...data.descriptions.filter((one) => one.tendy !== FERN),
          { tendy: FERN, text, kit: KIT_DESCRIBER.kit },
        ],
        tendies: data.tendies.map((one) =>
          one.id === FERN ? { ...one, line: title, activeAt: now() } : one,
        ),
      });
      stage.bring(title, [], "everywhere");
    };
    const merged = (): void => {
      merging = null;
      showResult(
        MERGED,
        "Merged #41",
        "The key limit is in. Moss can finish the 429 page copy.",
      );
      tell(FERN, agent("#41 is in."));
    };
    const takenBack = (): void => {
      if (!held && merging === null)
        return tell(
          FERN,
          agent("#41 is already in. Say so if it should be reverted."),
        );
      if (!held) clock.clearTimeout(merging);
      held = false;
      merging = null;
      stage.show(look(WAITING, [MERGE]));
      tell(
        FERN,
        agent("Understood. #41 waits, and the question is open again."),
      );
    };
    const drafts = new Map<string, KeptDraft>();
    const draftOf = (tendy: string): KeptDraft => {
      const kept = drafts.get(tendy) ?? keptDraft("");
      drafts.set(tendy, kept);
      return kept;
    };
    return {
      "tendies.transcript": () =>
        answered({ rows: [], older: null, newer: null }),
      "tendies.hosting": (input) => {
        const planting = PLANTINGS.find((one) => one.id === input.tendy);
        return planting === undefined
          ? answered(null)
          : answered(hostingOf(planting));
      },
      "downloads.list": () => answered([]),
      "tendies.above": () => answered({ kind: "none" }),
      "tendies.heldDraft": ({ tendy }) => answered(draftOf(tendy).held()),
      "tendies.replaceDraft": ({ tendy, version, draft }) =>
        answered(draftOf(tendy).replace(version, draft)),
      "tendies.sent": () => answered([]),
      "palette.history": () => answered(NO_PALETTE_HISTORY),
      "palette.record": (run) => answered({ recorded: run.row }),
      "tendy.options": () => sceneOptions([]),
      "settings.listHere": () => answered([]),
      "settings.list": () => answered(RUNS),
      "boards.view": () => answered({ kind: "done", done: { viewed: true } }),
      "asks.answer": (input) => {
        const choice = input.replies[0];
        held = choice?.kind !== "picked" || !choice.labels.includes("Now");
        if (held) {
          showResult(
            { kind: "idle" },
            "Left #41 open",
            "The key limit is still in review. The release is on hold.",
          );
          tell(FERN, agent("I’ll leave #41 open."));
        } else {
          showResult(
            MERGING,
            "Merging #41",
            "Checks passed and the review is approved.",
          );
          tell(
            FERN,
            agent("Merging #41 now. The release still needs the 429 message."),
          );
          merging = clock.setTimeout(merged, MERGED_AFTER_MS);
        }
        return answered({
          ask: input.ask,
          by: "person",
          at: now(),
          replies: input.replies,
          undoUntil: stampOf(clock.now() + 12_000),
        });
      },
      "tendies.say": (input) => {
        tell(input.tendy, {
          kind: "person",
          words: input.words,
          id: input.id,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        });
        if (input.tendy === FERN && input.words.startsWith(TAKE_BACK))
          takenBack();
        else if (input.tendy === FERN)
          tell(FERN, agent("Noted. I will keep that in the review."));
        return answered({ kind: "done", done: { said: true } });
      },
    };
  };

export const reviewingOf = (look: Look): Data => look(REVIEWING, []);

export const waitingOf = (look: Look): Data => look(WAITING, [MERGE]);

export const DECIDE: Scene = {
  title: "Press T. Land on the decision.",
  opening: openingOf([{ kind: "tendy", tendy: PLOTMATE }], {
    kind: "tendy",
    tendy: PLOTMATE,
  }),
  bubbles: [],
  read: [],
  first: reviewingOf(dataOf),
  heard: heardFrom(SAID),
  steps: [
    { at: 900, play: (stage) => stage.show(waitingOf(dataOf)) },
    openedFirst(PLOTMATE_NAME),
  ],
  script: merging(dataOf, SAID),
};
