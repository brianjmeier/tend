// The commands a lease runs, each kept in a setting, and whether Safety allows them before Leasehold runs one.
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
  oldest: boolean,
): boolean => {
  // One still being built can be ready by the time Leasehold answers.
  if (["queued", "starting", "ready"].includes(lease.state))
    return one.atEachUse === true;
  return (
    lease.state === "stopped" &&
    // A call to use a lease names the oldest one, and starts no other.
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
  // Where the holder reads its settings. A lead that acts on a lease below it reads its own in another garden.
  readonly garden: TendyId;
  // The launch a new lease would be given, as the settings stand when it is asked for.
  readonly launch: () => Launch;
  readonly asksFor?: string;
  // Every lease the holder has, oldest first. Two calls made at once leave it with two, and Leasehold reads how each stands.
  readonly leases: () => Promise<readonly KeptLease[]>;
};

// What a refusal tells whoever used the lease to do: its holder, or a Tendy above it.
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

  // Whether the holder's setting still holds a command can be read only in the holder's garden. From another one it counts as former, so it runs only where Safety allowed it.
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
          : [{ ...run, former: "again" as const }];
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

  // Every command a call would run is judged before any of them runs, and all are asked about together, so a call waits no longer for two than for one. The leases and the settings can change while a review is open, so both are read again until nothing that would run is left to ask about, and what is launched is the last reading. The launch is read and asked about with no wait between, since a setting gone back to what Tend ships is not judged.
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
