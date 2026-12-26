import {
  andJoined,
  type At,
  type CallId,
  type TendyId,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import {
  LEASE_PROMISE,
  personsTimeWords,
  restsOnPersonsTime,
  sleepsInOwnGarden,
  type Obligated,
  type Promised,
  type RestOn,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import {
  excuses,
  promisesNow,
  type Finishing,
  type PromiseHolder,
  type Unkept,
} from "./finishing";

export type Rest =
  | { readonly kind: "own"; readonly state: WorkState }
  | { readonly kind: "started"; readonly names: readonly string[] }
  | { readonly kind: "promised"; readonly held: readonly Promised[] }
  | { readonly kind: "approval"; readonly ask: CallId; readonly since: At }
  | { readonly kind: "snoozed"; readonly until: At; readonly when: string };

export type Rests = {
  readonly on: readonly Rest[];
  /** Its own turn, or background work it runs. Waiting is not work, whoever it waits for. */
  readonly atWork: boolean;
  readonly sleeps: boolean;
  readonly unkept: readonly Unkept[];
};

export type RestPorts = {
  readonly entry: (tendy: TendyId) => RosterEntry | null;
  readonly own: (tendy: TendyId) => WorkState | null;
  readonly background: (tendy: TendyId) => boolean;
  readonly approving: (tendy: TendyId) => Approving | null;
  readonly started: (tendy: TendyId) => readonly TendyId[];
  readonly holder: PromiseHolder;
  readonly when: (until: At) => string;
  readonly now: () => number;
};

export type Approving = { readonly ask: CallId; readonly since: At };

export type Parts = (tendy: TendyId) => Finishing | "none";

export type RestsOf = (tendy: TendyId, parts: Parts) => Rests;

const NOWHERE: Rests = { on: [], atWork: false, sleeps: false, unkept: [] };

const NOWHERE_PROMISED = { waits: [], unkept: [] };

export const restsOn =
  (ports: RestPorts): RestsOf =>
  (tendy, parts) => {
    const entry = ports.entry(tendy);
    const part = parts(tendy);
    if (entry === null) return NOWHERE;
    const now = ports.now();
    const own = ports.own(tendy);
    const approving = ports.approving(tendy);
    const started = ports.started(tendy).flatMap((child) => {
      const one = ports.entry(child);
      return one !== null &&
        excuses(parts(child), ports.own(child) ?? { kind: "idle" }, tendy, part)
        ? [one.name]
        : [];
    });
    const { waits, unkept } =
      part === "none"
        ? NOWHERE_PROMISED
        : promisesNow(
            part.promised,
            (toolkit) => ports.holder(entry, toolkit),
            now,
          );
    const { snooze } = entry;
    const on: Rest[] = [
      ...(own === null ? [] : [{ kind: "own", state: own } as const]),
      ...(started.length === 0
        ? []
        : [{ kind: "started", names: started } as const]),
      ...(approving === null
        ? []
        : [{ kind: "approval", ...approving } as const]),
      ...(waits.length === 0
        ? []
        : [{ kind: "promised", held: waits } as const]),
      ...(snooze.kind === "snoozed" && restsOnPersonsTime(entry, now)
        ? [
            {
              kind: "snoozed",
              until: snooze.until,
              when: ports.when(snooze.until),
            } as const,
          ]
        : []),
    ];
    return {
      on,
      atWork: own?.kind === "working" || ports.background(tendy),
      sleeps: sleepsInOwnGarden(entry),
      unkept,
    };
  };

const stateOf = (rest: Rest): WorkState => {
  switch (rest.kind) {
    case "own":
      return rest.state;
    case "started":
      return { kind: "waits", forStep: andJoined(rest.names) };
    case "promised":
      return {
        kind: "waits",
        forStep: andJoined(rest.held.map((one) => one.words)),
      };
    case "approval":
      return { kind: "waitingOnYou", ask: rest.ask, since: rest.since };
    case "snoozed":
      return { kind: "waits", forStep: personsTimeWords(rest.when) };
  }
};

export const restState = (
  rests: Rests,
  stall: WorkState | null,
): WorkState | null => {
  const first = rests.on[0];
  if (first?.kind === "own" || first?.kind === "started") return stateOf(first);
  return stall ?? (first === undefined ? null : stateOf(first));
};

export const restOn = (rests: Rests): RestOn => {
  const first = rests.on[0];
  if (first === undefined) return "nothing";
  return first.kind === "promised" &&
    first.held.some((one) => one.key === LEASE_PROMISE)
    ? "lease"
    : first.kind;
};

/** Whether it waits for the person to answer a question of its own. */
export const asksThePerson = (rests: Rests): boolean =>
  rests.on.some(
    (one) => one.kind === "own" && one.state.kind === "waitingOnYou",
  );

export const excusesResult = (rests: Rests): boolean => rests.on.length > 0;

export const excusesObligation = (rests: Rests, about: Obligated): boolean =>
  rests.sleeps ||
  rests.on.some(
    (one) =>
      one.kind === "promised" &&
      one.held.some(
        (held) => held.toolkit !== about.toolkit || held.key === about.key,
      ),
  );
