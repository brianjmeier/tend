// The commands a lease runs, each kept in a setting, and whether Safety allows them before Leasehold runs one.
import { isRecord, type Answer, type Json } from "../../../protocol/src/index";
import { refused } from "../answers";
import type { SettingDeclaration } from "../declare";
import type { KeptCommand } from "../kept-command";
import type { Tend } from "../tend";
import type { GuestAction } from "./guests";

export type Launch = { readonly [key: string]: Json };

export type LaunchedCommand = Pick<KeptCommand, "setting" | "adds"> & {
  // The field of the launch that carries it, and that field in the words the setting's verdict is on.
  readonly launched: string;
  readonly line: (value: Json) => string;
  readonly cwd: "workspace" | "/" | null;
  // Leasehold runs it at each use of a running lease too, to read how the lease stands.
  readonly atEachUse?: true;
  // Asking again once this changed makes a new lease, so the earlier one runs again only when it is used.
  readonly remakes?: true;
};

// A lease as Leasehold keeps it. It runs the launch it was given again, whatever the settings say by now.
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
): boolean => {
  // One still being built can be ready by the time Leasehold answers.
  if (["queued", "starting", "ready"].includes(lease.state))
    return one.atEachUse === true;
  return (
    lease.state === "stopped" &&
    (use === "using" || (use === "lease" && one.remakes !== true))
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
  // The launch a new lease would be given, as the settings stand when it is asked for.
  readonly launch: () => Launch;
  readonly asksFor?: string;
  // Every lease the holder has, oldest first. Two calls made at once leave it with two, and Leasehold reads how each stands.
  readonly leases: () => Promise<readonly KeptLease[]>;
};

export const launchedCommands = (
  settings: readonly SettingDeclaration[],
  commands: readonly LaunchedCommand[],
  giveBack: string,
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
    launch: Launch,
  ): readonly Run[] => {
    if (asksFor !== undefined && asksFor !== lease.variant) return [];
    return every
      .filter((one) => runsAgain(one, lease, use))
      .flatMap((one) => {
        const run = runOf(one, lease.launch);
        if (run.line === one.line(one.shipped)) return [];
        return run.line === runOf(one, launch).line
          ? [run]
          : [{ ...run, former: true as const }];
      });
  };

  const judged = async (
    tend: Tend,
    { label, ...run }: Run,
  ): Promise<Answer> => {
    const may = await tend.keptCommand(run);
    return run.former === true && may.kind !== "done"
      ? refused(
          "denied",
          `This lease was started with a command that ${label} (${run.setting}) no longer holds, and Safety has not allowed that command, so Tend did not run it again. ${giveBack}`,
        )
      : may;
  };

  // Every command a call would run is judged before any of them runs, and all are asked about together, so a call waits no longer for two than for one. The leases and the settings can change while a review is open, so both are read again until nothing that would run is left to ask about, and what is launched is the last reading. The launch is read and asked about with no wait between, since a setting gone back to what Tend ships is not judged.
  const cleared = async (tend: Tend, asked: Use): Promise<Cleared> => {
    const allowed = new Set<string>();
    for (;;) {
      const leases = await asked.leases();
      const launch = asked.launch();
      const runs = [
        ...(asked.use === "lease"
          ? every.map((one) => runOf(one, launch))
          : []),
        ...leases.flatMap((lease) => againOf(lease, asked, launch)),
      ].filter((run) => !allowed.has(run.setting + "\n" + run.line));
      if (runs.length === 0) return { kind: "cleared", leases, launch };
      const answers = await Promise.all(runs.map((run) => judged(tend, run)));
      const answer =
        answers.find((one) => one.kind === "refused") ??
        answers.find((one) => one.kind !== "done");
      if (answer !== undefined) return { kind: "held", answer };
      for (const run of runs) allowed.add(run.setting + "\n" + run.line);
    }
  };
  return { cleared };
};
