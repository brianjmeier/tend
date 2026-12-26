import {
  isRecord,
  mcpProxyHost,
  SettingId,
  type Call,
  type McpProxyServer,
  type TendyId,
  tendJobId,
} from "../../../../packages/protocol/src/index";
import {
  ADAPTERS,
  type Adapters,
} from "../../../../packages/programs/src/adapters";
import {
  KINDS,
  type ProgramEntry,
} from "../../../../packages/programs/src/entries";
import type { AdapterKind } from "../../../../packages/programs/src/index";
import type {
  McpPlace,
  NativeMcp,
} from "../../../../packages/programs/src/mcp";
import type { SettingDecl } from "../../../../packages/tend/src/declare";
import { refusal } from "../../../../packages/tend/src/answers";
import type { Roster } from "../../../../packages/tend/src/ports";
import type { World } from "../../../../packages/world/src/index";
import {
  reminderStated,
  statedSame,
  takenOf,
  type Asks,
  type InName,
  type Stated,
} from "../asks/index";
import { pulse } from "../serve/pulse";
import type { Settings } from "../settings/index";

export const OFF_IN_PROGRAMS = SettingId.spelled("mcpProxy.offInPrograms");

type Selection = { readonly program: AdapterKind; readonly host: string };

const keyOf = ({ program, host }: Selection): string => `${program}/${host}`;

const isSelection = (value: unknown): value is Selection =>
  isRecord(value) &&
  Object.keys(value).length === 2 &&
  KINDS.some((kind) => kind === value.program) &&
  typeof value.host === "string" &&
  value.host !== "" &&
  (mcpProxyHost(`https://${value.host}`) === value.host ||
    mcpProxyHost(`http://${value.host}`) === value.host);

export const PROGRAM_MCP_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("machines"),
  id: OFF_IN_PROGRAMS,
  label: "MCP connections turned off in programs launched by Tend",
  default: [],
  critical: {
    why: "it changes which MCP connections a program opens for every garden on this machine",
    runs: "never",
  },
  control: {
    kind: "list",
    titledBy: "host",
    shows: [["program"]],
    starts: { program: "", host: "" },
    fields: [
      {
        path: ["program"],
        label: "Program",
        control: {
          kind: "select",
          options: KINDS.map((kind) => ({
            value: kind,
            words: ADAPTERS[kind].called,
          })),
        },
        when: null,
      },
      {
        path: ["host"],
        label: "MCP host",
        control: { kind: "text", trims: true },
        when: null,
      },
    ],
  },
  refuses: (value) => {
    if (!Array.isArray(value) || !value.every(isSelection))
      return "choose a program and the server host without a scheme or path";
    return new Set(value.map(keyOf)).size === value.length
      ? null
      : "the same program and host appear twice";
  },
};

type Options = {
  readonly world: World;
  readonly machine: string;
  readonly adapters: Adapters;
  readonly settings: Pick<Settings, "here" | "add">;
  readonly programs: () => readonly ProgramEntry[];
  readonly servers: () => readonly McpProxyServer[];
};

type Observation = {
  readonly program: AdapterKind;
  readonly place: McpPlace;
  readonly connections: readonly NativeMcp[];
};
type Duplicate = Selection & { readonly place: McpPlace | null };

const PREFIX = "mcp-duplicate/";
const USE_TEND = "Use Tend only";
const BOTH = "Keep both";
const isOurs = (ask: Call) =>
  ask.askedBy === "reminder" && ask.key?.startsWith(PREFIX) === true;

export const programMcps = ({
  world,
  machine,
  adapters,
  settings,
  programs,
  servers,
}: Options) => {
  const changes = pulse();
  const dismissed = new Set<string>();
  const launches = new Map<TendyId, Observation>();
  let owner: TendyId | null = null;
  let pending = new Map<string, Duplicate>();
  let scanned: string | null = null;

  const off = () => {
    const value = settings.here(OFF_IN_PROGRAMS)?.chosen;
    return new Set(
      Array.isArray(value) ? value.filter(isSelection).map(keyOf) : [],
    );
  };

  const configuredHosts = () =>
    new Set(servers().map((server) => mcpProxyHost(server.url)));

  const inspect = async (program: AdapterKind, place: McpPlace | null) => {
    if (servers().length === 0) return [];
    const native = await adapters[program].mcps(world, place);
    const hosts = configuredHosts();
    return native.filter((one) => hosts.has(one.host));
  };

  const forLaunch = async (
    tendy: TendyId,
    program: AdapterKind,
    place: McpPlace,
  ): Promise<readonly NativeMcp[]> => {
    const connections = await inspect(program, place);
    const previous = launches.get(tendy);
    const current = { program, place, connections };
    launches.set(tendy, current);
    const approved = off();
    const needsNotice = (seen: Observation) =>
      seen.connections.some(
        ({ host }) => !approved.has(keyOf({ host, program: seen.program })),
      );
    if (needsNotice(current) || (previous && needsNotice(previous)))
      changes.touch();
    return connections.filter(({ host }) =>
      approved.has(keyOf({ host, program })),
    );
  };

  const observed = (roster: Roster, settingsChanged: boolean) => {
    const local = roster.entries.filter((entry) => entry.machine === machine);
    const head =
      local.find((entry) => entry.parent === null)?.id ?? local[0]?.id ?? null;
    let changed = owner !== head || settingsChanged;
    owner = head;
    const alive = new Set(local.map((entry) => entry.id));
    for (const [id, seen] of launches) {
      if (!alive.has(id)) {
        launches.delete(id);
        if (seen.connections.length > 0) changed = true;
      }
    }
    if (changed) changes.touch();
  };

  const notice = ({ program, host }: Selection): Stated => {
    const called = adapters[program].called;
    const question = `Tend and ${called} both connect to ${host} on ${machine}. Use only Tend’s connection when Tend starts ${called}?`;
    const context =
      "The program’s own connection can bypass your custom tools. Your normal sessions keep their setup.";
    const options = [
      {
        label: USE_TEND,
        consequence: `Turn off ${called}’s connection to ${host} from its next Tend launch on ${machine}.`,
        lean: false,
        whole: null,
      },
      {
        label: BOTH,
        consequence: "Leave both connections available.",
        lean: false,
        whole: null,
      },
    ];
    return reminderStated(
      PREFIX + keyOf({ program, host }),
      context,
      [{ question, options, several: false, settings: null }],
      world.clock.now(),
    );
  };

  const duplicates = async () => {
    const found = new Map<string, Duplicate>();
    const hosts = configuredHosts();
    if (owner === null || hosts.size === 0) {
      scanned = null;
      return found;
    }
    const current = JSON.stringify([...hosts].sort());
    if (scanned !== current) {
      for (const [id, launch] of [...launches]) {
        const connections = await adapters[launch.program].mcps(
          world,
          launch.place,
        );
        if (launches.get(id) === launch)
          launches.set(id, { ...launch, connections });
      }
      scanned = current;
    }
    const enabled = new Set(
      programs()
        .filter((entry) => entry.on)
        .map((entry) => entry.kind),
    );
    const approved = off();
    const add = (
      program: AdapterKind,
      place: McpPlace | null,
      connections: readonly NativeMcp[],
    ) => {
      for (const { host } of connections) {
        const key = keyOf({ program, host });
        if (!approved.has(key) && hosts.has(host))
          found.set(PREFIX + key, { program, host, place });
      }
    };
    for (const { program, place, connections } of launches.values())
      if (enabled.has(program)) add(program, place, connections);
    for (const program of enabled)
      add(program, null, await adapters[program].mcps(world, null));
    return found;
  };

  const reconcile = async (asks: Asks) => {
    const from = owner;
    const current = await duplicates();
    if (owner !== from) return;
    pending = current;
    for (const key of dismissed) if (!pending.has(key)) dismissed.delete(key);
    for (const ask of asks.open().filter(isOurs)) {
      if (ask.key !== null && (ask.from !== from || !pending.has(ask.key)))
        await asks.stateAs(ask.from, ask.key, () => null, "reminder", "keep");
    }
    if (from !== null)
      for (const [key, duplicate] of pending) {
        if (!dismissed.has(key))
          await asks.stateAs(
            from,
            key,
            () => notice(duplicate),
            "reminder",
            "keep",
          );
      }
  };

  const reminders = (other: InName): InName => ({
    answering: async (ask, chose) => {
      if (!isOurs(ask) || ask.key === null) return other.answering(ask, chose);
      const duplicate = pending.get(ask.key);
      const label = chose[0]?.labels[0];
      if (chose.length !== 1 || (label !== USE_TEND && label !== BOTH))
        return takenOf(
          refusal("invalid", "Choose Use Tend only or Keep both."),
        );
      if (
        duplicate === undefined ||
        ask.from !== owner ||
        !statedSame(ask, notice(duplicate))
      )
        return takenOf(refusal("gone", "This connection changed."));
      const { program, host, place } = duplicate;
      if (label === BOTH) {
        dismissed.add(ask.key);
        return takenOf(null);
      }
      const now = await inspect(program, place);
      if (
        !now.some((one) => one.host === host) ||
        !programs().some((entry) => entry.kind === program && entry.on)
      ) {
        scanned = null;
        changes.touch();
        return takenOf(
          refusal("gone", "This connection changed. No setting was written."),
        );
      }
      const answer = await settings.add({ kind: "machine" }, OFF_IN_PROGRAMS, {
        program,
        host,
      });
      return takenOf(answer.kind === "refused" ? answer.refusal : null);
    },
    clearing: (ask) => {
      if (isOurs(ask) && ask.key !== null) dismissed.add(ask.key);
      else other.clearing(ask);
    },
    ended: (ask) => {
      if (!isOurs(ask)) other.ended(ask);
    },
  });
  return { changes, forLaunch, observed, reconcile, reminders };
};
