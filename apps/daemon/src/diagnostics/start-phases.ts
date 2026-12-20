import type {
  At,
  BuildId,
  DaemonReport,
  ReportedGroup,
} from "../../../../packages/protocol/src/index";
import { stampOf } from "../../../../packages/world/src/index";
import type { Diagnostics, LogGroup, Stamp } from "./index";

export const START_PHASES = [
  "the folder",
  "the state document",
  "the code",
  "the Tendies",
  "the modules",
  "the socket",
  "the revive",
] as const;

type StartPhase = (typeof START_PHASES)[number];

export type Steps = {
  next(name: StartPhase): Promise<void>;
  end(): Promise<void>;
};

export const stepsOf = (phase: Diagnostics["phase"]): Steps => {
  let open: { readonly done: () => void; readonly ran: Promise<void> } | null =
    null;
  const end = async (): Promise<void> => {
    const was = open;
    open = null;
    if (was === null) return;
    was.done();
    await was.ran;
  };
  return {
    next: async (name) => {
      await end();
      const ended = Promise.withResolvers<void>();
      open = {
        done: () => ended.resolve(),
        ran: phase(name, () => ended.promise),
      };
    },
    end,
  };
};

export const isStartPhase = (name: string): name is StartPhase =>
  (START_PHASES as readonly string[]).includes(name);

export const reportedGroupsOf = (
  groups: readonly LogGroup[],
): readonly ReportedGroup[] =>
  groups.map((group) => ({
    kind: group.kind,
    reason: group.reason,
    subject: group.subject,
    words: group.words,
    count: group.count,
    firstSeen: stampOf(group.firstSeen),
    lastSeen: stampOf(group.lastSeen),
    giveUp: null,
  }));

export const reportOf = (
  buildId: BuildId,
  startedAt: At,
  phases: readonly Stamp[],
  groups: readonly ReportedGroup[],
): DaemonReport => ({
  build: buildId,
  startedAt,
  phases: phases.map((stamp) => ({
    name: stamp.name,
    ms: Math.round(stamp.ms),
  })),
  groups,
});
