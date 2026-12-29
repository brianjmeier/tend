import {
  isRecord,
  type Answer,
  type Json,
  type TendyId,
} from "../../../protocol/src/index";
import { refused } from "../answers";
import type { SettingDeclaration } from "../declare";
import type { KeptCommand } from "../kept-command";
import type { Tend } from "../tend";
import type { GuestAction } from "./guests";

export type Launch = { readonly [key: string]: Json };

export type LaunchedCommand = Pick<KeptCommand, "setting" | "adds"> & {
  readonly launched: string;
  readonly line: (value: Json) => string;
  readonly cwd: "workspace" | "/" | null;
  readonly atEachUse?: true;
  readonly remakes?: true;
};

export type KeptLease = {
  readonly id: string;
  readonly variant: string;
  readonly state: string;
  readonly launch: Launch;
};

export const keptLeaseOf = (value: unknown): KeptLease => {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.state !== "string" ||
    typeof value.variant !== "string" ||
    !isRecord(value.launch)
  )
    throw new Error("Leasehold keeps a lease that Tend cannot read");
  return value as KeptLease;
};

type LeaseUse = GuestAction["kind"];

const runsAgain = (
  one: LaunchedCommand,
  lease: KeptLease,
  use: LeaseUse,
  oldest: boolean,
): boolean => {
  if (["queued", "starting", "ready"].includes(lease.state))
    return one.atEachUse === true;
  return (
    lease.state === "stopped" &&
    ((use === "using" && oldest) || (use === "lease" && one.remakes !== true))
  );
};

type Run = KeptCommand & { readonly label: string };

export type Cleared =
  | {
      readonly kind: "cleared";
      readonly leases: readonly KeptLease[];
      readonly launch: Launch;
    }
  | { readonly kind: "held"; readonly answer: Answer };

type Use = {
  readonly use: LeaseUse;
  readonly garden: TendyId;
  readonly launch: () => Launch;
  readonly asksFor?: string;
  readonly leases: () => Promise<readonly KeptLease[]>;
};

export type LeaseAdvice = { readonly holder: string; readonly above: string };

export const launchedCommands = (
  settings: readonly SettingDeclaration[],
  commands: readonly LaunchedCommand[],
  advice: LeaseAdvice,
) => {
  const every = commands.map((one) => {
    const { label, default: shipped } = settings.find(
      (declared) => declared.id === one.setting,
    )!;
    return { ...one, label, shipped };
  });

  const runOf = (one: (typeof every)[number], launch: Launch): Run => ({
    setting: one.setting,
    label: one.label,
    line: one.line(launch[one.launched] ?? one.shipped),
    ...(one.adds === undefined ? {} : { adds: one.adds }),
    cwd: one.cwd === "workspace" ? String(launch.workspace) : one.cwd,
  });

  const againOf = (
    lease: KeptLease,
    { use, asksFor }: Use,
    launch: Launch | null,
    oldest: boolean,
  ): readonly Run[] => {
    if (asksFor !== undefined && asksFor !== lease.variant) return [];
    return every
      .filter((one) => runsAgain(one, lease, use, oldest))
      .flatMap((one) => {
        const run = runOf(one, lease.launch);
        if (run.line === one.line(one.shipped)) return [];
        return launch !== null && run.line === runOf(one, launch).line
          ? [run]
          : [{ ...run, former: true as const }];
      });
  };

  const judged = async (
    tend: Tend,
    { label, ...run }: Run,
    garden: TendyId,
  ): Promise<Answer> => {
    const may = await tend.keptCommand({ ...run, garden });
    if (run.former === undefined || may.kind === "done") return may;
    const named = `${label} (${run.setting})`;
    return refused(
      "denied",
      garden === tend.caller.garden
        ? `This lease was started with a command that ${named} no longer holds, and Safety has not allowed that command, so Tend did not run it again. ${advice.holder}`
        : `This lease was started with a command kept in ${named}, and Safety has not allowed that command, so Tend did not run it again. ${advice.above}`,
    );
  };

  const cleared = async (tend: Tend, asked: Use): Promise<Cleared> => {
    const allowed = new Set<string>();
    const { garden } = asked;
    const own = garden === tend.caller.garden;
    for (;;) {
      const leases = await asked.leases();
      const launch = asked.launch();
      const runs = [
        ...(asked.use === "lease"
          ? every.map((one) => runOf(one, launch))
          : []),
        ...leases.flatMap((lease, at) =>
          againOf(lease, asked, own ? launch : null, at === 0),
        ),
      ].filter((run) => !allowed.has(run.setting + "\n" + run.line));
      if (runs.length === 0) return { kind: "cleared", leases, launch };
      const answers = await Promise.all(
        runs.map((run) => judged(tend, run, garden)),
      );
      const answer =
        answers.find((one) => one.kind === "refused") ??
        answers.find((one) => one.kind !== "done");
      if (answer !== undefined) return { kind: "held", answer };
      for (const run of runs) allowed.add(run.setting + "\n" + run.line);
    }
  };
  return { cleared };
};
