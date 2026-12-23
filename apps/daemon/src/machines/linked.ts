import {
  DIALING_MACHINE,
  isRecord,
  SettingId,
  type Json,
  tendJobId,
} from "../../../../packages/protocol/src/index";
import { hostRefusal } from "../../../../packages/pipe/src/ssh";
import {
  refusesNothing,
  type SettingDecl,
} from "../../../../packages/tend/src/declare";
import {
  parseMachineId,
  type MachineId,
} from "../../../../packages/world/src/index";

export const MACHINES_LINKED = SettingId.spelled("machines.linked");

export const LINKED_SETTING: SettingDecl = {
  shownOn: "page",
  job: tendJobId("machines"),
  id: MACHINES_LINKED,
  label: "Linked machines",
  default: {},
  control: { kind: "json" },
  refuses: refusesNothing,
  critical: {
    why: "it lets Tend reach and run on another machine",
    runs: "never",
  },
};

export type Linked = ReadonlyMap<MachineId, string>;

export type ReadLinked =
  | { readonly kind: "read"; readonly linked: Linked }
  | { readonly kind: "refused"; readonly why: string };

const SHAPE = `${MACHINES_LINKED} must map each machine's name to the ssh host that reaches it, as { "devbox": "devbox-host" }`;

const refusalOf = (name: string, alias: string): string | null => {
  const machine = parseMachineId(name);
  if (typeof machine !== "string")
    return `${MACHINES_LINKED} names ${name}, which is not a machine's name: letters, digits, dots and dashes, at most 64`;
  if (machine === DIALING_MACHINE)
    return `${MACHINES_LINKED} names ${name}, which is this machine, the one you sit at: name each other machine by its own name`;
  const refused = hostRefusal(machine, alias);
  return refused === null ? null : `${MACHINES_LINKED}: ${refused}`;
};

export const readLinked = (value: Json): ReadLinked => {
  if (!isRecord(value)) return { kind: "refused", why: SHAPE };
  const named: (readonly [string, string])[] = [];
  for (const [name, alias] of Object.entries(value)) {
    if (typeof alias !== "string") return { kind: "refused", why: SHAPE };
    named.push([name, alias]);
  }
  const refusals = named
    .map(([name, alias]) => refusalOf(name, alias))
    .filter((why): why is string => why !== null);
  if (refusals.length > 0) return { kind: "refused", why: refusals.join("; ") };
  return {
    kind: "read",
    linked: new Map(named.map(([name, alias]) => [name as MachineId, alias])),
  };
};

export type Named = {
  readonly linked: Linked;
  // A name whose host another one links already, and that other name.
  readonly twice: ReadonlyMap<MachineId, MachineId>;
};

// Only the same spelling is surely the same machine: another user there has a Tend of its own, and what an alias reaches is for ssh to say.
export const namedOnce = (
  all: Linked,
  comesFirst: (name: MachineId) => boolean,
): Named => {
  const holders = new Map<string, MachineId>();
  for (const [name, host] of [
    ...[...all].filter(([name]) => comesFirst(name)),
    ...all,
  ])
    if (!holders.has(host)) holders.set(host, name);
  const holds = (name: MachineId, host: string): boolean =>
    holders.get(host) === name;
  return {
    linked: new Map([...all].filter(([name, host]) => holds(name, host))),
    twice: new Map(
      [...all].flatMap(([name, host]) =>
        holds(name, host) ? [] : [[name, holders.get(host)!] as const],
      ),
    ),
  };
};

export const twiceWords = (
  name: MachineId,
  host: string,
  holder: MachineId,
): string =>
  `${host} is linked as ${holder} already, and a machine is linked under one name: remove ${name}`;

// What was kept with two names for one host may still be changed: only a name that is new to its host is refused.
export const linkedTwiceRefusal = (whole: Json, kept: Json): string | null => {
  const read = readLinked(whole);
  if (read.kind === "refused") return null;
  const was = readLinked(kept);
  const before: Linked = was.kind === "read" ? was.linked : new Map();
  const isNew = (name: MachineId): boolean =>
    before.get(name) !== read.linked.get(name);
  const { twice } = namedOnce(read.linked, (name) => !isNew(name));
  const refusals = [...twice].flatMap(([name, holder]) =>
    isNew(name)
      ? [
          `${MACHINES_LINKED} names ${name} for ${read.linked.get(name)}, which is linked as ${holder} already: a machine is linked under one name`,
        ]
      : [],
  );
  return refusals.length === 0 ? null : refusals.join("; ");
};
