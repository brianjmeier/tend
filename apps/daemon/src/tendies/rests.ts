import {
  andJoined,
  type At,
  type CallId,
  type TendyId,
  type WorkState,
} from "../../../../packages/protocol/src/index";
import {
  personsTimeWords,
  restsOnPersonsTime,
  sleepsInOwnGarden,
  type Obligated,
  type Promised,
  type RosterEntry,
} from "../../../../packages/tend/src/ports";
import { waitsForCommand } from "../commands/index";
import {
  excuses,
  promisesNow,
  type Finishing,
  type PromiseHolder,
  type Unkept,
} from "./finishing";

export type Rest =
  | { readonly kind: "own"; readonly state: WorkState }
  | { readonly kind: "results"; readonly names: readonly string[] }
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
  readonly snooze?: (tendy: TendyId) => RosterEntry["snooze"] | null;
  readonly name?: (tendy: TendyId) => string | null;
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
    let loadedEntry: RosterEntry | null | undefined;
    const fullEntry = (): RosterEntry | null => {
      if (loadedEntry === undefined) loadedEntry = ports.entry(tendy);
      return loadedEntry;
    };
    const snooze = ports.snooze
      ? ports.snooze(tendy)
      : (fullEntry()?.snooze ?? null);
    if (snooze === null) return NOWHERE;
    const part = parts(tendy);
    const now = ports.now();
    const own = ports.own(tendy);
    const approving = ports.approving(tendy);
    const startedIds = ports.started(tendy);
    let results: string[] | null = null;
    for (let i = 0; i < startedIds.length; i += 1) {
      const child = startedIds[i]!;
      const childName = ports.name
        ? ports.name(child)
        : (ports.entry(child)?.name ?? null);
      if (
        childName !== null &&
        excuses(parts(child), ports.own(child) ?? { kind: "idle" }, tendy, part)
      ) {
        (results ??= []).push(childName);
      }
    }
    const { waits, unkept } =
      part === "none" || part.promised.length === 0
        ? NOWHERE_PROMISED
        : (() => {
            const entry = fullEntry();
            return entry === null
              ? NOWHERE_PROMISED
              : promisesNow(
                  part.promised,
                  (toolkit) => ports.holder(entry, toolkit),
                  now,
                );
          })();
    const snoozeOwner = { id: tendy, snooze };
    const on: Rest[] = [];
    if (own !== null) on.push({ kind: "own", state: own });
    if (part !== "none")
      for (const peer of part.peers)
        (results ??= []).push(`${peer.name}’s result`);
    if (results !== null) on.push({ kind: "results", names: results });
    if (approving !== null) on.push({ kind: "approval", ...approving });
    if (waits.length > 0) on.push({ kind: "promised", held: waits });
    if (snooze.kind === "snoozed" && restsOnPersonsTime(snoozeOwner, now)) {
      on.push({
        kind: "snoozed",
        until: snooze.until,
        when: ports.when(snooze.until),
      });
    }
    return {
      on,
      atWork: own?.kind === "working" || ports.background(tendy),
      sleeps: sleepsInOwnGarden(snoozeOwner),
      unkept,
    };
  };

const stateOf = (rest: Rest): WorkState => {
  switch (rest.kind) {
    case "own":
      return rest.state;
    case "results":
      return { kind: "waits", forStep: andJoined(rest.names) };
    case "promised":
      return {
        kind: "waits",
        forStep: andJoined([...new Set(rest.held.map((one) => one.words))]),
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
  if (
    first?.kind === "own" ||
    first?.kind === "results" ||
    (first?.kind === "promised" && first.held.some(waitsForCommand))
  )
    return stateOf(first);
  return stall ?? (first === undefined ? null : stateOf(first));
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
        (held) =>
          held.excuses === "everything" &&
          (held.toolkit !== about.toolkit || held.key === about.key),
      ),
  );
