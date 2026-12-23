// The built-in toolkits translate Tend identities, settings and presentation
// to the same lease tools available to other MCP clients. No local driver.
import { getTendy, standsIn, tendyAbove, treeBelow } from "../ports";
import { asItsTendy, type Tend } from "../tend";
import { done, doneAll, refused, type Outcome } from "../answers";
import {
  atRest,
  isRecord,
  whole,
  words,
  type Json,
  type Decoder,
  type Answer,
  type TendyId,
} from "../../../protocol/src/index";
import { ToolkitId } from "../ids";
import { defineToolkit, type ToolkitSkillDeclaration } from "../toolkit";
import type { InferToolInput, ToolInputSchema } from "../tool-schema";
import { refusesNothing, type SettingDeclaration } from "../declare";
import { isGuest, type GuestPool, type GuestAction } from "./guests";
import {
  keptLeaseOf,
  launchedCommands,
  type Cleared,
  type KeptLease,
  type Launch,
  type LaunchedCommand,
} from "./launched";
import { MINUTE } from "./lease";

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
};
type Options<I extends ToolInputSchema> = {
  id: string;
  name: string;
  needs: string;
  singular: string;
  variants: readonly string[];
  settings: readonly SettingDeclaration[];
  skills?: readonly ToolkitSkillDeclaration[];
  limit: number;
  slots: number;
  idleMs: number;
  input: I;
  says: string;
  variant: (input: InferToolInput<I>) => string;
  label?: (input: InferToolInput<I>) => string;
  requiresWorkspace?: boolean;
  memorySetting?: string;
  settingsFor: (tend: Tend) => Record<string, Json>;
  commands?: readonly LaunchedCommand[];
  ready: (one: View) => Json;
};
const caller = (tend: Tend) =>
  tend.caller.kind === "tendy" ? tend.caller.who.tendy : null;
const settled: Outcome = { kind: "settled" };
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
  const toolkitId = ToolkitId.spelled(id);
  const limit = (tend: Tend) => settingOf(tend, id + ".maxRunning", whole);
  const held = async (tend: Tend, owner: string): Promise<View | null> => {
    if (!tend.resources) return null;
    const rows = await tend.resources("held", {}, { owner });
    if (!Array.isArray(rows)) throw new Error("Expected a list of leases");
    return rows.length ? view(rows[0]) : null;
  };
  function project(one: View | null): Json {
    if (!one || one.state === "released") return { kind: "none" };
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
      waits: one.position === null ? null : { ahead: one.position - 1 },
    };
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
          ? done("lease", project(null))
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
          ...(options.memorySetting
            ? { memoryMb: settingOf(tend, options.memorySetting, whole) }
            : {}),
          workspace: worktree ?? "/",
          idleMs: settingOf(tend, id + ".idleLimit", whole),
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
        const prior = temporary ? await held(tend, owner) : may.leases[0];
        if (prior && prior.variant !== action.needs) {
          if (temporary)
            return refused(
              "invalid",
              "Release the current lease before changing its variant.",
            );
          await tend.resources("release", { lease: prior.id }, { owner });
        }
        const next = view(
          await tend.resources(
            "lease",
            { variant: action.needs, waitMs: 0 },
            { owner, temporary, launch: may.launch, limit: limit(tend) },
          ),
        );
        return done("lease", project(next));
      }
      const may: Cleared = temporary
        ? { kind: "cleared", leases: [], launch: {} }
        : await clearedToUse(tend, owner, action.kind);
      if (may.kind === "held") return may.answer;
      if (action.kind === "held")
        return done("lease", project(await held(tend, owner)));
      const prior = temporary ? await held(tend, owner) : may.leases[0];
      if (!prior) return refused("gone", "This resource is no longer held.");
      const args: Record<string, Json> = { lease: prior.id };
      if (action.kind === "keep") args.keep = action.kept;
      const next = view(
        await tend.resources(action.kind, args, { owner, temporary }),
      );
      return action.kind === "keep"
        ? doneAll({ tendy: owner, kept: next.keep })
        : done("using", owner);
    } catch (error) {
      return refused(
        "unreachable",
        error instanceof Error ? error.message : "Leasehold did not answer",
      );
    }
  };
  const guests: GuestPool = {
    variants: options.variants,
    call: (tend, guest, action) =>
      execute(tend, guest.owner, action, guest.workspace),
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
        return execute(tend, owner, action);
      },
    );
  async function nextNotice(tend: Tend) {
    const owner = caller(tend);
    if (!owner) return null;
    // Inspect only status here. A readiness check or an automatic credential
    // probe must not count as user activity on an otherwise idle database.
    const rows =
      (await tend.resources?.("held", {}, { owner, summary: true })) ?? [];
    if (!Array.isArray(rows)) return null;
    const summary = rows.find((row) => isRecord(row) && row.owner === owner);
    const one = summary ? view(summary) : null;
    if (!one || !["ready", "failed", "stopped"].includes(one.state))
      return null;
    const holder = entry(tend, owner);
    const key = "notice." + owner;
    const noticed = async (state: string, body: string) => {
      const version = one.id + "." + state;
      return (await tend.store.get(key)) === version
        ? null
        : { owner, body, key, version };
    };
    if (one.state === "ready" && holder && !atRest(holder.state)) {
      // It marks only a lease that is ready, so no stopped one starts again here.
      const may = await clearedToUse(tend, owner, "held");
      if (may.kind === "held")
        return noticed(
          "unchecked",
          `Tend no longer checks on your ${singular}. Call ${id}.held to see whether you can still use it.${may.answer.kind === "refused" ? `\n\n${may.answer.refusal.why}` : ""}`,
        );
      if (
        may.leases.some(({ id, state }) => id === one.id && state === "ready")
      )
        await tend.resources?.("using", { lease: one.id }, { owner });
    }
    return noticed(
      one.state,
      one.state === "ready"
        ? `Your ${singular} is ready. Call ${id}.held for the connection details.`
        : `Your ${singular} ${one.state}. Do not use the saved address. Ask again with ${id}.lease.`,
    );
  }
  const notify = async (
    tend: Tend,
    notice: NonNullable<Awaited<ReturnType<typeof nextNotice>>>,
  ): Promise<Outcome> => {
    const { owner, body, key, version } = notice;
    if ((await tend.store.get(key)) === version) return settled;
    const result = await tend.mail(owner, body);
    if (result.kind === "refused")
      return { kind: "failed", refusal: result.refusal };
    await tend.store.put(key, version);
    return settled;
  };
  const published = async (tend: Tend): Promise<Json> => {
    const rows =
      (await tend.resources?.("held", {}, { owner: "board", summary: true })) ??
      [];
    if (!Array.isArray(rows)) throw new Error("Expected a resource inventory");
    const items = rows.flatMap((row) => {
      if (
        !isRecord(row) ||
        typeof row.owner !== "string" ||
        !visible(tend, row.owner)
      )
        return [];
      const owner = row.owner;
      const title = isGuest(owner)
        ? "MCP client " + owner.slice(-6)
        : (entry(tend, owner)?.name ?? owner);
      return [
        {
          id: owner,
          title,
          opens: isGuest(owner) ? null : owner,
          end: String(row.label ?? row.variant) + (row.keep ? " · kept" : ""),
          word: row.position
            ? "waiting · " + String(row.position)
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
          also: {
            label: row.keep ? "Stop keeping" : "Keep",
            tool: id + ".keep",
            input: { tendy: owner, kept: !row.keep },
            open: [],
            glyph: row.keep ? "off" : "on",
          },
          group: name,
          tags: [],
          progress: null,
        },
      ];
    });
    return { from: name, groups: [{ name, waits: false }], items };
  };
  const toolkit = defineToolkit({
    id,
    name,
    needs: options.needs,
    jobs: [],
    settings: [
      {
        shownOn: "page",
        job: "machines",
        id: id + ".maxRunning",
        label:
          id === "databases"
            ? "The most databases running or being built at once on this machine"
            : "The most " +
              name.toLowerCase() +
              " running or starting at once on this machine",
        default: options.limit,
        control: { kind: "count", least: 1, most: options.slots },
        refuses: refusesNothing,
        critical: null,
      },
      {
        shownOn: "page",
        job: "machines",
        id: id + ".idleLimit",
        label:
          id === "databases"
            ? "Stop a database, keeping its data, once it and its Tendy sit unused this long"
            : "Reclaim a " +
              singular +
              " once it and its Tendy sit unused this long",
        default: options.idleMs,
        control: { kind: "duration", least: MINUTE },
        refuses: refusesNothing,
        critical: null,
      },
      ...options.settings,
    ],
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
          return execute(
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
            ? execute(tend, who, { kind: "release", lease: null })
            : refused("denied", "Only a Tendy holds a lease.");
        },
      },
      keep: {
        says: "Keep your lease through idle periods.",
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
      if (tend.resources)
        await tend.resources("release", { all: true }, { owner: tendy });
      await tend.store.remove("notice." + tendy);
    },
  });
  return { toolkit, guests };
}
