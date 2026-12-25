import type {
  HeldFrom,
  HeldToolkit,
  ListenerFailed,
  ListenerOf,
  ListenerRan,
  TendyHolds,
  TendyId,
} from "../../protocol/src/index";
import { PAUSED } from "../../protocol/src/index";
import { ageOf, spanWords } from "./age";
import type {
  HeldLine,
  HeldView,
  HoldingView,
  HoldsView,
  ListenerLine,
  RoleShown,
  Tendy,
} from "./index";

export type HoldsWords = {
  readonly garden: string;
  readonly machineOf: (tendy: Tendy) => string;
  readonly nameOf: (tendy: TendyId) => string | null;
  readonly roleOf: (tendy: Tendy) => RoleShown;
  readonly now: number;
};

const UNLISTED_GARDEN = "a garden not listed here";

const whyWords = (words: HoldsWords, role: string, from: HeldFrom): string => {
  if (from.kind === "role") return `every ${role} holds it`;
  if (from.kind === "base") return "every role holds it";
  return `the setting of ${words.nameOf(from.at) ?? UNLISTED_GARDEN} adds it to the ${role}s inside it`;
};

const isOwn = (from: HeldFrom): boolean =>
  from.kind === "role" || from.kind === "base";

const heldOf = (
  words: HoldsWords,
  role: string,
  toolkits: readonly HeldToolkit[],
): HeldView => {
  if (toolkits.length === 0)
    return { kind: "only", words: `Holds only what every ${role} holds.` };
  if (toolkits.every((one) => one.from.every(isOwn)))
    return {
      kind: "only",
      words: `Holds only what every ${role} holds: ${toolkits.map((one) => one.name).join(", ")}.`,
    };
  return {
    kind: "each",
    toolkits: toolkits.map((one): HeldLine => ({
      key: one.toolkit,
      name: one.name,
      why: one.from.map((from) => whyWords(words, role, from)).join(", and "),
    })),
  };
};

const ago = (at: string, now: number): string => `${ageOf(at, now)} ago`;

const doneWords = (ran: ListenerRan, now: number): string => {
  if (ran.looked === null) return "has not looked yet";
  return ran.acted === null
    ? "has not acted yet"
    : `last acted ${ago(ran.acted, now)}`;
};

const saysOf = (ran: ListenerRan, now: number): string =>
  `looks every ${spanWords(ran.every)} and ${doneWords(ran, now)}.`;

const failedSinceLook = (ran: ListenerRan): boolean =>
  ran.failed !== null &&
  ran.failed.what !== PAUSED &&
  (ran.looked === null || Date.parse(ran.failed.at) >= Date.parse(ran.looked));

const failedWords = (failed: ListenerFailed, now: number): string =>
  `${ago(failed.at, now)} it ${failed.what}: ${failed.why}`;

type Belongs = {
  readonly role: string;
  readonly name: string;
  readonly toolkits: readonly HeldToolkit[];
};

const keyOf = (of: ListenerOf): string =>
  of.kind === "toolkit"
    ? `toolkit:${of.toolkit}:${of.id}`
    : `${of.kind}:${of.id}`;

const belongsTo = (belongs: Belongs, of: ListenerOf): string => {
  if (of.kind === "toolkit")
    return (
      belongs.toolkits.find((one) => one.toolkit === of.toolkit)?.name ??
      of.toolkit
    );
  return of.kind === "role" ? belongs.role : `written by ${belongs.name}`;
};

const listenerOf = (
  belongs: Belongs,
  ran: ListenerRan,
  now: number,
): ListenerLine => ({
  key: keyOf(ran.of),
  name: `${belongsTo(belongs, ran.of)} · ${ran.of.id}`,
  says: saysOf(ran, now),
  failed: ran.failed === null ? null : failedWords(ran.failed, now),
  trouble: failedSinceLook(ran),
});

const stoppedOf = (
  words: HoldsWords,
  holds: TendyHolds,
  name: string,
): string | null => {
  const looking = holds.looking;
  if (holds.listeners.length === 0 || looking.kind === "looks") return null;
  return `Automations are off in ${words.nameOf(looking.garden) ?? UNLISTED_GARDEN}, so ${name}'s listeners do not look.`;
};

const holdingOf = (
  words: HoldsWords,
  tendy: Tendy,
  name: string,
): HoldingView => {
  const { name: role, palette } = words.roleOf(tendy);
  const shown = { tendy: tendy.id, name, role, palette };
  if (tendy.holds === null)
    return {
      ...shown,
      held: {
        kind: "only",
        words: `${words.machineOf(tendy)} runs an older Tend, so what ${name} holds is not shown.`,
      },
      stopped: null,
      listeners: [],
    };
  const belongs: Belongs = { role, name, toolkits: tendy.holds.toolkits };
  return {
    ...shown,
    held: heldOf(words, role, tendy.holds.toolkits),
    stopped: stoppedOf(words, tendy.holds, name),
    listeners: tendy.holds.listeners.map((ran) =>
      listenerOf(belongs, ran, words.now),
    ),
  };
};

const saidOf = (listening: boolean): string | null =>
  listening ? null : "No Tendy here has a listener.";

export const holdsViewOf = (
  words: HoldsWords,
  owner: Tendy,
  inside: readonly Tendy[],
): HoldsView => {
  const shown = [
    holdingOf(words, owner, words.garden),
    ...inside.map((tendy) => holdingOf(words, tendy, tendy.name)),
  ];
  return {
    says: saidOf(shown.some((one) => one.listeners.length > 0)),
    tendies: shown,
  };
};
