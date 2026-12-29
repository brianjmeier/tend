// The built-in toolkits translate Tend identities, settings and presentation
// to the same lease tools available to other MCP clients. No local driver.
import { getTendy, standsIn, tendyAbove, treeBelow } from "../ports";
import { asItsTendy, type Tend } from "../tend";
import { done, doneAll, refused, type Outcome } from "../answers";
import {
  flag,
  isRecord,
  sameJson,
  whole,
  words,
  type Json,
  type Decoder,
  type Answer,
  type Done,
  type TendyId,
} from "../../../protocol/src/index";
import { ToolkitId } from "../ids";
import { defineToolkit, type ToolkitSkillDeclaration } from "../toolkit";
import type { ToolDeclaration } from "../tool";
import type { InferToolInput, ToolInputSchema } from "../tool-schema";
import type { SettingDeclaration } from "../declare";
import { shellLine } from "../kept-command";
import { HELD_BY_THE_MACHINE_MS, machineFull } from "./full";
import { isLimited, limitId, QUEUE, type Kind, type Limit } from "./kinds";
import { isGuest, type GuestPool, type GuestAction } from "./guests";
import {
  keptLeaseOf,
  launchedCommands,
  type Cleared,
  type KeptLease,
  type Launch,
  type LaunchedCommand,
} from "./launched";
import { MINUTE } from "./minute";

export { SETTINGS } from "./kinds";

export function settingOf<T>(tend: Tend, id: string, as: Decoder<T>): T {
  const result = tend.setting(id, as);
  if (result.kind === "refused") throw new Error(result.refusal.why);
  return result.value;
}

export type View = {
  id: string;
  pool: string;
  variant: string;
  state: string;
  reason: string | null;
  outputs: Record<string, string> | null;
  position: number | null;
  port: number | null;
  keep: boolean;
  profileDir?: string;
  label?: string;
  checkout?: Json;
  projectChanged?: boolean;
  lacks?: string;
};
type Options<I extends ToolInputSchema> = {
  id: Exclude<Kind, "commands" | "agents">;
  name: string;
  needs: string;
  singular: string;
  variants: readonly string[];
  settings: readonly SettingDeclaration[];
  skills?: readonly ToolkitSkillDeclaration[];
  buildsWithin: number;
  input: I;
  says: string;
  variant: (input: InferToolInput<I>) => string;
  label?: (input: InferToolInput<I>) => string;
  requiresWorkspace?: boolean;
  settingsFor: (tend: Tend) => Record<string, Json>;
  commands?: readonly LaunchedCommand[];
  // The field of the launch that a lease is made from once and keeps, whatever the settings say later.
  madeFrom?: string;
  ready: (one: View) => Record<string, Json>;
  run?: {
    readonly says: string;
    readonly unsets: (tend: Tend, name: string) => boolean;
  };
};
const TAIL_AT_MOST = 8 * 1024;
type Tail = { readonly text: string; readonly cut: string | null };
const tailOf = (named: string, said: Json | undefined): Tail => {
  const text = typeof said === "string" ? said : "";
  return text.length <= TAIL_AT_MOST
    ? { text, cut: null }
    : {
        text: text.slice(-TAIL_AT_MOST),
        cut: `${named} is cut to its last ${TAIL_AT_MOST} characters`,
      };
};
const ranOf = (done: Done) => {
  const stdout = tailOf("stdout", done.stdout);
  const stderr = tailOf("stderr", done.stderr);
  const cuts = [stdout.cut, stderr.cut].filter((cut) => cut !== null);
  return {
    exit: done.exit ?? null,
    stdout: stdout.text,
    stderr: stderr.text,
    cut: cuts.length === 0 ? null : cuts.join("; "),
  };
};
const passes = (exit: Json): boolean =>
  isRecord(exit) && exit.kind === "code" && exit.code === 0;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const agoWords = (ms: number): string => {
  if (ms >= 2 * DAY) return `${Math.floor(ms / DAY)} days ago`;
  if (ms >= 2 * HOUR) return `${Math.floor(ms / HOUR)} hours ago`;
  return ms >= 2 * MINUTE
    ? `${Math.floor(ms / MINUTE)} minutes ago`
    : "just now";
};
const sizeWords = (mb: number): string =>
  mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb} MB`;
const stoppedWords = (forMs: unknown, diskMb: unknown): string =>
  [
    typeof forMs === "number" ? `stopped ${agoWords(forMs)}` : "stopped",
    typeof diskMb === "number"
      ? `its data takes ${sizeWords(diskMb)}`
      : "its data is kept",
  ].join(" · ");
const caller = (tend: Tend) =>
  tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;
const settled: Outcome = { kind: "settled" };
const LEASE = "lease";
const PROMISED = "promised.";
const NOTICE = "notice.";
const unpromised = async (
  tend: Tend,
  owner: string,
  mail: string | null,
): Promise<Answer> => {
  const ended = await tend.unpromise(owner as TendyId, LEASE, mail);
  if (ended.kind !== "refused") await tend.store.remove(PROMISED + owner);
  return ended;
};
const entry = (tend: Tend, owner: string) =>
  getTendy(tend.roster(), owner as TendyId);
function visible(tend: Tend, owner: string) {
  const id = tend.caller.garden;
  return (
    entry(tend, id)?.parent === null ||
    owner === id ||
    treeBelow(tend.roster(), id).some((one) => one.id === owner)
  );
}
/** Who holds a lease of this pool, or waits for one, as far as the garden that reads it sees. */
export const holdersOf = async (tend: Tend) => {
  const rows =
    (await tend.resources?.("held", {}, { owner: "board", summary: true })) ??
    [];
  if (!Array.isArray(rows)) throw new Error("Expected a resource inventory");
  return rows.flatMap((row) => {
    if (
      !isRecord(row) ||
      typeof row.owner !== "string" ||
      !visible(tend, row.owner)
    )
      return [];
    const { owner } = row;
    return [
      isGuest(owner)
        ? { owner, title: "MCP client " + owner.slice(-6), opens: null, row }
        : {
            owner,
            title: entry(tend, owner)?.name ?? owner,
            opens: owner,
            row,
          },
    ];
  });
};
function view(value: unknown): View {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    typeof value.state !== "string" ||
    typeof value.variant !== "string"
  )
    throw new Error("Invalid MCP lease response");
  return value as View;
}
export function clientPool<I extends ToolInputSchema>(options: Options<I>) {
  const { id, name, singular } = options;
  const lanes = new Map<string, Promise<void>>();
  const oneAtATime = <T>(owner: string, work: () => Promise<T>): Promise<T> => {
    const result = (lanes.get(owner) ?? Promise.resolve()).then(work);
    const free = result.then(
      () => {},
      () => {},
    );
    lanes.set(owner, free);
    void free.then(() => {
      if (lanes.get(owner) === free) lanes.delete(owner);
    });
    return result;
  };
  const toolkitId = ToolkitId.spelled(id);
  const promised = async (tend: Tend, owner: string): Promise<void> => {
    await tend.store.put(PROMISED + owner, true);
    await tend.store.remove(NOTICE + owner);
    const made = await tend.promise(
      owner as TendyId,
      LEASE,
      "its " + singular,
      options.buildsWithin +
        (settingOf(tend, QUEUE, flag) ? HELD_BY_THE_MACHINE_MS : 0),
    );
    if (made.kind === "refused") await tend.store.remove(PROMISED + owner);
  };
  const limitNow = (tend: Tend, limit: Limit): number =>
    settingOf(tend, limitId(id, limit), whole);
  const mostForEach = (tend: Tend): Record<string, Json> =>
    Object.fromEntries(
      (
        [
          ["maxCores", "cores"],
          ["maxMemoryMb", "memoryMb"],
        ] as const
      ).flatMap(([limit, field]) => {
        const most = isLimited(id, limit) ? limitNow(tend, limit) : 0;
        return most > 0 ? [[field, most]] : [];
      }),
    );
  const held = async (tend: Tend, owner: string): Promise<View | null> => {
    if (!tend.resources) return null;
    const rows = await tend.resources("held", {}, { owner });
    if (!Array.isArray(rows)) throw new Error("Expected a list of leases");
    return rows.length ? view(rows[0]) : null;
  };
  // Every answer about a lease says it, so that nobody works on an old schema unaware.
  // A guest's bridge has a tool of its own for it.
  const releaseCall = (temporary: boolean): string =>
    temporary ? "release" : `${id}.release`;
  const changedOf = (one: View, temporary: boolean): Record<string, Json> =>
    one.projectChanged === true
      ? {
          projectChanged: true,
          note: `The project changed since this ${singular} was made, and it is as it was, without the newer migrations, seeds and settings. Apply them to it, or give it back with ${releaseCall(temporary)}, which deletes its data, and ask again for a fresh one.`,
        }
      : {};
  function project(one: View | null, temporary: boolean): Json {
    if (!one || one.state === "released") return { kind: "none" };
    return { ...standing(one), ...changedOf(one, temporary) };
  }
  function standing(one: View): Record<string, Json> {
    const needs = one.variant;
    const identity: Record<string, Json> =
      id === "databases"
        ? { needs }
        : { spec: id === "servers" ? { name: one.label ?? needs } : { needs } };
    if (one.state === "ready" && one.outputs) return options.ready(one);
    if (one.state === "failed")
      return {
        kind: "failed",
        ...identity,
        why: one.reason ?? "Resource failed",
      };
    if (one.state === "stopped")
      return { kind: "stopped", ...identity, why: one.reason, unusedFor: 0 };
    return {
      kind: "building",
      ...identity,
      waits: one.position === null ? null : waitsFor(one, one.position),
    };
  }
  // A full machine holds back every kind in one line, so how many of this kind are ahead is not the reason.
  function waitsFor(one: View, position: number): Record<string, Json> {
    const full = machineFull(one.lacks);
    return full === null
      ? { ahead: position - 1 }
      : { why: `${full}, whatever its kind.` };
  }
  const kept = async (
    tend: Tend,
    owner: string,
  ): Promise<readonly KeptLease[]> => {
    const rows = await tend.resources!("saved", {}, { owner });
    if (!Array.isArray(rows)) throw new Error("Expected a list of leases");
    return rows.map(keptLeaseOf);
  };
  const commands = launchedCommands(options.settings, options.commands ?? [], {
    holder: `Give the ${singular} back with ${id}.release, which removes its data, and ask again with ${id}.lease.`,
    above: `Have the Tendy that holds it ask again with ${id}.lease, which has Safety judge the command or says what to do.`,
  });
  const gardenOf = (tend: Tend, owner: string): TendyId => {
    const holder = entry(tend, owner);
    return holder === null ? tend.caller.garden : standsIn(holder);
  };
  const clearedToUse = (
    tend: Tend,
    owner: string,
    use: Exclude<GuestAction["kind"], "lease">,
  ): Promise<Cleared> =>
    commands.cleared(tend, {
      use,
      garden: gardenOf(tend, owner),
      launch: () => options.settingsFor(tend),
      leases: () => kept(tend, owner),
    });
  // Leasehold compares a lease with the launch it was made with, so a setting changed since is seen only here.
  const against = (
    tend: Tend,
    owner: string,
    one: View,
    leases: readonly KeptLease[],
  ): View => {
    const { madeFrom } = options;
    const made = leases.find((lease) => lease.id === one.id)?.launch;
    return madeFrom !== undefined &&
      made?.[madeFrom] !== undefined &&
      gardenOf(tend, owner) === tend.caller.garden &&
      !sameJson(made[madeFrom], options.settingsFor(tend)[madeFrom]!)
      ? { ...one, projectChanged: true }
      : one;
  };
  const execute = async (
    tend: Tend,
    owner: string,
    action: GuestAction,
    guestWorkspace?: string,
    label?: string,
  ): Promise<Answer> => {
    try {
      const temporary = guestWorkspace !== undefined;
      if (!tend.resources)
        return action.kind === "held"
          ? done("lease", project(null, temporary))
          : refused(
              "unreachable",
              "Leasehold MCP is unavailable for this resource.",
            );
      if (action.kind === "release") {
        const leases = await tend.resources(
          "release",
          action.lease === null ? { all: true } : { lease: action.lease },
          { owner, temporary },
        );
        if (!temporary) await unpromised(tend, owner, null);
        if (caller(tend) === owner) await tend.store.remove(NOTICE + owner);
        return done(
          "released",
          Array.isArray(leases) ? leases.length > 0 : leases !== null,
        );
      }
      if (action.kind === "lease") {
        if (!options.variants.includes(action.needs))
          return refused("invalid", "Unsupported resource variant");
        const worktree = guestWorkspace ?? entry(tend, owner)?.worktree;
        if (options.requiresWorkspace && !worktree)
          return refused("invalid", "This resource needs a worktree.");
        // Independent clients use Leasehold's own executable and command.
        // Share the machine limit without handing over a garden's recipe.
        const launchNow = (): Launch => ({
          ...(temporary ? { checkout: null } : options.settingsFor(tend)),
          ...mostForEach(tend),
          workspace: worktree ?? "/",
          idleMs: limitNow(tend, "idleLimit"),
          ...(label ? { label } : {}),
        });
        const may: Cleared = temporary
          ? { kind: "cleared", leases: [], launch: launchNow() }
          : await commands.cleared(tend, {
              use: "lease",
              garden: gardenOf(tend, owner),
              launch: launchNow,
              asksFor: action.needs,
              leases: () => kept(tend, owner),
            });
        if (may.kind === "held") return may.answer;
        const mine = temporary ? await kept(tend, owner) : may.leases;
        const other = mine.some((one) => one.variant === action.needs)
          ? undefined
          : mine.find((one) => !["failed", "released"].includes(one.state));
        if (other)
          return refused(
            "invalid",
            `You hold a ${singular} with ${other.variant}, and one with ${action.needs} would take its place and delete its data, so nothing changed. Go on with the one you hold, or give it back first with ${releaseCall(temporary)}, which deletes its data, and ask again.`,
          );
        const given = view(
          await tend.resources(
            "lease",
            { variant: action.needs, waitMs: 0 },
            {
              owner,
              temporary,
              launch: may.launch,
              limit: limitNow(tend, "maxRunning"),
            },
          ),
        );
        const told = await tend.store.get(NOTICE + owner);
        if (told !== null && told !== given.id + ".ready")
          await tend.store.remove(NOTICE + owner);
        const next = project(
          against(tend, owner, given, may.leases),
          temporary,
        );
        if (!temporary && isRecord(next) && next.kind === "building")
          await promised(tend, owner);
        return done("lease", next);
      }
      const may: Cleared = temporary
        ? { kind: "cleared", leases: [], launch: {} }
        : await clearedToUse(tend, owner, action.kind);
      if (may.kind === "held") return may.answer;
      if (action.kind === "held") {
        const one = await held(tend, owner);
        return done(
          "lease",
          project(one && against(tend, owner, one, may.leases), temporary),
        );
      }
      const prior = temporary ? await held(tend, owner) : may.leases[0];
      if (!prior) return refused("gone", "This resource is no longer held.");
      const args: Record<string, Json> = { lease: prior.id };
      if (action.kind === "keep") args.keep = action.kept;
      const next = against(
        tend,
        owner,
        view(await tend.resources(action.kind, args, { owner, temporary })),
        may.leases,
      );
      return action.kind === "keep"
        ? doneAll({
            tendy: owner,
            kept: next.keep,
            ...changedOf(next, temporary),
          })
        : doneAll({ using: owner, ...changedOf(next, temporary) });
    } catch (error) {
      return refused(
        "unreachable",
        error instanceof Error ? error.message : "Leasehold did not answer",
      );
    }
  };
  const laned = (
    tend: Tend,
    owner: string,
    action: GuestAction,
    guestWorkspace?: string,
    label?: string,
  ): Promise<Answer> =>
    action.kind === "lease" || action.kind === "release"
      ? oneAtATime(owner, () =>
          execute(tend, owner, action, guestWorkspace, label),
        )
      : execute(tend, owner, action, guestWorkspace, label);
  const ranOn = async (
    tend: Tend,
    owner: string,
    command: readonly string[],
    passed: "released" | "kept",
    unsets: (tend: Tend, name: string) => boolean,
  ): Promise<Answer> => {
    const lease = await execute(tend, owner, { kind: "held" });
    if (lease.kind !== "done") return lease;
    const one = lease.done.lease;
    if (!isRecord(one) || one.kind !== "ready")
      return refused(
        "invalid",
        `You hold no ready ${singular}, so nothing ran: ask for one with ${id}.lease, and run once it is ready.`,
      );
    const ran = await tend.run(shellLine(command), {
      unset: Object.keys(tend.world.env.vars()).filter((name) =>
        unsets(tend, name),
      ),
    });
    if (ran.kind === "queued") return ran;
    if (ran.kind === "refused")
      return {
        kind: "refused",
        refusal: {
          ...ran.refusal,
          why: `${ran.refusal.why}. Your ${singular} is kept.`,
        },
      };
    const said = ranOf(ran.done);
    const changed: Record<string, Json> =
      one.projectChanged === true
        ? { projectChanged: true, note: one.note! }
        : {};
    if (!passes(said.exit))
      return doneAll({
        ...said,
        ...changed,
        lease: "kept",
        why: `It failed, so your ${singular} is kept for you to look into: give it back with ${id}.release once you are done.`,
      });
    if (passed === "kept")
      return doneAll({
        ...said,
        ...changed,
        lease: "kept",
        why: `It passed, and your ${singular} is kept, as you asked.`,
      });
    const given = await execute(tend, owner, { kind: "release", lease: null });
    return given.kind === "done"
      ? doneAll({
          ...said,
          ...(one.projectChanged === true
            ? {
                projectChanged: true,
                note: `The project changed since that ${singular} was made, so this ran without the newer migrations, seeds and settings. Ask again with ${id}.lease for a fresh one, and run it there.`,
              }
            : {}),
          lease: "released",
          why: `It passed, so your ${singular} was given back.`,
        })
      : doneAll({
          ...said,
          ...changed,
          lease: "kept",
          why: `It passed, but your ${singular} was not given back${given.kind === "refused" ? `: ${given.refusal.why}` : ""}. Give it back with ${id}.release.`,
        });
  };
  const guests: GuestPool = {
    variants: options.variants,
    call: (tend, guest, action) =>
      laned(tend, guest.owner, action, guest.workspace),
  };
  const manage = (tend: Tend, owner: string, action: GuestAction) =>
    asItsTendy(
      tend,
      {
        byToolkit:
          "Only the holder or an authorized supervisor may change a lease.",
        undrawn: "This action needs a visible lease.",
      },
      toolkitId,
      async (by) => {
        const target = entry(tend, owner);
        const allowed =
          by.kind === "person"
            ? visible(tend, owner)
            : by.kind === "tendy" &&
              (by.tendy === owner ||
                (action.kind !== "keep" &&
                  target !== null &&
                  tendyAbove(target) === by.tendy));
        if (!allowed)
          return refused("denied", "You cannot change that holder's lease.");
        return laned(tend, owner, action);
      },
    );
  const noticeOf = (state: string): string => {
    if (state === "ready")
      return `Your ${singular} is ready. Call ${id}.held for the connection details.`;
    return state === "stopped"
      ? `Your ${singular} was stopped and its data is kept. Do not use the saved address. Once you need it again, ${id}.lease brings it back.`
      : `Your ${singular} ${state}. Do not use the saved address. Ask again with ${id}.lease.`;
  };
  // How the lease it holds stands, or null when it holds none. It runs and checks nothing.
  const noted = async (tend: Tend, owner: string): Promise<View | null> => {
    const rows =
      (await tend.resources?.("held", {}, { owner, summary: true })) ?? [];
    if (!Array.isArray(rows)) throw new Error("Expected a list of leases");
    const summary = rows.find((row) => isRecord(row) && row.owner === owner);
    const one = summary ? view(summary) : null;
    return one === null || one.state === "released" ? null : one;
  };
  async function nextNotice(tend: Tend) {
    const owner = caller(tend);
    if (!owner) return null;
    const one = await noted(tend, owner);
    if (one === null) {
      if ((await tend.store.get(PROMISED + owner)) !== null)
        return { kind: "lost" as const, owner };
      const told = await tend.store.get(NOTICE + owner);
      return typeof told === "string" && told.endsWith(".ready")
        ? { kind: "ended" as const, owner, told }
        : null;
    }
    if (!["ready", "failed", "stopped"].includes(one.state)) return null;
    const key = NOTICE + owner;
    const version = one.id + "." + one.state;
    return (await tend.store.get(key)) === version
      ? null
      : {
          kind: "told" as const,
          owner,
          body: noticeOf(one.state),
          stopped: one.state === "stopped",
          key,
          version,
        };
  }
  const notify = async (
    tend: Tend,
    notice: NonNullable<Awaited<ReturnType<typeof nextNotice>>>,
  ): Promise<Outcome> => {
    if (notice.kind === "lost") {
      const dropped = await unpromised(tend, notice.owner, null);
      return dropped.kind === "refused"
        ? { kind: "failed", refusal: dropped.refusal }
        : settled;
    }
    if (notice.kind === "ended") {
      const { owner, told } = notice;
      // The holder may have given it back or asked for a new one since the look.
      return oneAtATime(owner, async () => {
        if ((await tend.store.get(NOTICE + owner)) !== told) return settled;
        const said = await tend.fyi(
          owner as TendyId,
          `Your ${singular} has ended. Do not use its saved address: another Tendy can be given it. Once you need one again, ask with ${id}.lease.`,
        );
        if (said.kind === "refused")
          return { kind: "failed", refusal: said.refusal };
        await tend.store.remove(NOTICE + owner);
        return settled;
      });
    }
    const { owner, body, key, version } = notice;
    if ((await tend.store.get(key)) === version) return settled;
    const result = await unpromised(tend, owner, notice.stopped ? null : body);
    if (result.kind === "refused")
      return { kind: "failed", refusal: result.refusal };
    if (notice.stopped) {
      const said = await tend.fyi(owner as TendyId, body);
      if (said.kind === "refused")
        return { kind: "failed", refusal: said.refusal };
    }
    await tend.store.put(key, version);
    // A holder that gave it back meanwhile cleared this before it was kept. Without an answer it stands: the notice has gone.
    const now = await noted(tend, owner).catch(() => undefined);
    if (now === null) await tend.store.remove(key);
    return settled;
  };
  const published = async (tend: Tend): Promise<Json> => {
    const items = (await holdersOf(tend)).map(
      ({ owner, title, opens, row }): Record<string, Json> => ({
        id: owner,
        title,
        opens,
        end: String(row.label ?? row.variant) + (row.keep ? " · kept" : ""),
        word: row.position
          ? "waiting · " + String(row.position)
          : row.state === "stopped"
            ? stoppedWords(row.stoppedForMs, row.diskMb)
            : String(row.state),
        tone:
          row.state === "ready"
            ? "ok"
            : row.state === "failed"
              ? "warn"
              : row.position
                ? "waits"
                : "plain",
        address: row.port ? "127.0.0.1:" + String(row.port) : null,
        asks: {
          question: "Release " + title + "'s " + singular + "?",
          says: "The resource and its disposable data will be removed.",
        },
        press: {
          label: "Release",
          tool: id + ".releaseFor",
          input: { tendy: owner, lease: String(row.id) },
          open: [],
          glyph: "trash",
        },
        also:
          row.state === "stopped"
            ? {
                label: "Start again",
                tool: id + ".using",
                input: { tendy: owner },
                open: [],
                glyph: "play",
              }
            : {
                label: row.keep ? "Stop keeping" : "Keep",
                tool: id + ".keep",
                input: { tendy: owner, kept: !row.keep },
                open: [],
                glyph: row.keep ? "off" : "on",
              },
        group: name,
        tags: [],
        progress: null,
      }),
    );
    return { from: name, groups: [{ name, waits: false }], items };
  };
  const runInput = {
    command: {
      type: "array",
      items: "string",
      description: 'The words of the command, such as ["bun", "test"].',
    },
    passed: {
      type: "string",
      enum: ["released", "kept"],
      description: `What happens to your ${singular} when the command passes: released gives it back in this call, kept keeps it.`,
    },
  } as const;
  const asked = options.run;
  const ranTool: { run?: ToolDeclaration<typeof runInput> } =
    asked === undefined
      ? {}
      : {
          run: {
            says: asked.says,
            input: runInput,
            onlyReads: false,
            calledBy: "anyone",
            call: async (tend, input) => {
              const who = caller(tend);
              if (!who) return refused("denied", "Only a Tendy holds a lease.");
              if (
                input.command.length === 0 ||
                input.command.some((word) => word === "")
              )
                return refused(
                  "invalid",
                  'command is the words of the command, such as ["bun", "test"], and none of them is empty.',
                );
              return oneAtATime(who, () =>
                ranOn(tend, who, input.command, input.passed, asked.unsets),
              );
            },
          },
        };
  const toolkit = defineToolkit({
    id,
    name,
    needs: options.needs,
    jobs: [],
    settings: options.settings,
    secrets: [],
    tools: {
      lease: {
        says: options.says,
        input: options.input,
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend, input) => {
          const who = caller(tend);
          if (!who)
            return refused(
              "denied",
              "A " + singular + " is leased for a Tendy.",
            );
          if (settingOf(tend, "automations", words(["off", "on"])) === "off")
            return refused("invalid", "Automations are off in this garden.");
          return laned(
            tend,
            who,
            { kind: "lease", needs: options.variant(input) },
            undefined,
            options.label?.(input),
          );
        },
      },
      held: {
        says: "Your " + singular + " and its connection details when ready.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async (tend) => {
          const who = caller(tend);
          return who
            ? execute(tend, who, { kind: "held" })
            : done("lease", { kind: "none" });
        },
      },
      release: {
        says: "Release your " + singular + " and remove its data.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => {
          const who = caller(tend);
          return who
            ? laned(tend, who, { kind: "release", lease: null })
            : refused("denied", "Only a Tendy holds a lease.");
        },
      },
      ...ranTool,
      keep: {
        says: "Keep your own lease through idle periods. Another Tendy's is refused.",
        input: { tendy: "string", kept: "boolean" },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) =>
          manage(tend, input.tendy, { kind: "keep", kept: input.kept }),
      },
      using: {
        says: "Record activity on a lease.",
        input: { tendy: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) => manage(tend, input.tendy, { kind: "using" }),
      },
      releaseFor: {
        says: "Release a lease for a Tendy you supervise.",
        input: {
          tendy: "string",
          lease: {
            type: "string",
            optional: true,
            description:
              "The one lease to release; left out, every lease that Tendy holds here.",
          },
        },
        onlyReads: false,
        calledBy: "anyone",
        call: (tend, input) =>
          manage(tend, input.tendy, {
            kind: "release",
            lease: input.lease ?? null,
          }),
      },
    },
    listens: [
      { id: id + "-status", every: 5000, when: nextNotice, then: notify },
    ],
    publishes: {
      leases: {
        shape: "list",
        every: MINUTE,
        params: [],
        read: published,
        lists: "leases",
      },
    },
    words: {},
    base: false,
    supervises: null,
    skills: options.skills ?? [],
    components: {},
    results: [],
    ended: async (tend, { tendy }) => {
      const { resources } = tend;
      if (resources)
        await oneAtATime(tendy, () =>
          resources("release", { all: true }, { owner: tendy }),
        );
      await tend.store.remove(NOTICE + tendy);
      await tend.store.remove(PROMISED + tendy);
    },
  });
  return { toolkit, guests };
}
