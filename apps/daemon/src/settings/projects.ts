import {
  decodeWith,
  list,
  SettingId,
  struct,
  tendJobId,
  text,
  words,
} from "../../../../packages/protocol/src/index";
import type { SettingDecl } from "../../../../packages/tend/src/declare";

export const PROJECTS_ANSWERED = SettingId.spelled("projects.ownSettings");

export const USED = "Used";
export const LEFT_OUT = "Left out";

/** What the person answered about a project's own settings. */
export type Kept = {
  readonly project: string;
  readonly answer: typeof USED | typeof LEFT_OUT;
  /** One for each thing the person agreed to. Leaving them out goes for all. */
  readonly prints: readonly string[];
};

export const keptCodec = struct<Kept>({
  project: text,
  answer: words([USED, LEFT_OUT]),
  prints: list(text),
});

export const PROJECTS_ANSWERED_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("machines"),
  id: PROJECTS_ANSWERED,
  label: "Projects whose own settings agents use or leave out",
  default: [],
  control: {
    kind: "list",
    titledBy: "project",
    shows: [["answer"]],
    starts: { project: "", answer: "", prints: [] },
    fields: [
      {
        path: ["project"],
        label: "Project",
        control: { kind: "text", trims: true },
        when: null,
      },
      {
        path: ["answer"],
        label: "Its settings are",
        control: { kind: "text", trims: true },
        when: null,
      },
    ],
  },
  refuses: (value) => {
    const read = decodeWith(list(keptCodec), value);
    return read.kind === "decoded" ? null : read.why;
  },
  critical: {
    why: "it decides which projects' own settings agents start with on this machine",
    runs: "never",
  },
};
