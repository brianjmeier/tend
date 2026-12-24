import {
  DIALING_MACHINE,
  gardenProposal,
  isPhoneJob,
  PHONE_CALLS,
  placeWordsOf,
  isSecretChange,
  questionsOf,
  sameJson,
  SETTINGS_SAVE,
  typedIn,
  typesGateWords,
  type Answer,
  type Answering,
  type Call,
  type CallId,
  type CallReply,
  type GardenProposal,
  type Json,
  type MovedSetting,
  type ProcedureName,
  type Refusal,
  type SaidFrom,
  type Telling,
  type SettingId,
  type SettingsChange,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import { refusal, refused } from "../../../../packages/tend/src/answers";
import type { MachineId } from "../../../../packages/world/src/index";
import type { Asks } from "../asks/index";
import {
  ALWAYS_ALLOW,
  callKeptBy,
  keepsWords,
  showsCallKept,
} from "../gate/asked";
import type { Link } from "../link/index";
import type { Caller } from "../serve/index";
import type { Settings } from "../settings/index";
import type { Shown } from "./shown";

/** The person's hand counts from the window of the machine they sit at, from a phone paired with it, which comes in at that window's door, and where that machine passes it on. From any other linked machine it does not. */
export const isFromHere = (as: Caller): boolean =>
  as.kind === "tendy" ||
  as.from === "here" ||
  as.from.machine === DIALING_MACHINE;

export const saidFrom = (as: Caller): SaidFrom =>
  isFromHere(as) ? "here" : "linked";

/** What a machine tells of a Tendy it hosts, as this machine takes it. What the machine the person sits at says they typed or pressed, they did. What another one says is its own word. */
export const believed = (machine: MachineId, telling: Telling): Telling =>
  machine === DIALING_MACHINE || telling.kind === "refused"
    ? telling
    : {
        kind: "told",
        told: {
          ...telling.told,
          said: telling.told.said.map((line) => ({
            ...line,
            how:
              line.how.kind === "pressed"
                ? line.how
                : { ...line.how, from: "linked" },
          })),
          pressed: [],
        },
      };

/** Whether no garden on the way up to Home runs on a linked machine. One that stands under nothing known may stand under such a garden. */
export const standsUnderNoneLinked = (
  garden: TendyId,
  gardens: {
    readonly gardenOf: Shown["gardenOf"];
    readonly above: Shown["grownAbove"];
    readonly hosts: (garden: TendyId) => boolean;
    readonly satAt: (garden: TendyId) => boolean;
  },
): boolean =>
  gardens.gardenOf(garden).kind === "on" &&
  [garden, ...gardens.above(garden)].every(
    (one) => gardens.hosts(one) || gardens.satAt(one),
  );

export const AT_THE_COMPUTER = "in Tend on the computer you sit at";

const OR_ON_A_PHONE = ", or on a phone paired with it";

export const doneHereWords = (procedure: ProcedureName): string =>
  `this is done ${AT_THE_COMPUTER}${PHONE_CALLS.has(procedure) ? OR_ON_A_PHONE : ""}, so nothing was done`;

export const HELPER_UNREACHED =
  "A toolkit's helper is told something only in Tend on the computer you sit at, or on a phone paired with it, so nothing was done";

export type Writing =
  | {
      readonly kind: "value";
      readonly garden: TendyId;
      readonly id: SettingId;
    }
  | { readonly kind: "set"; readonly input: SettingsChange }
  | {
      readonly kind: "decision";
      readonly garden: TendyId;
      readonly id: SettingId;
      readonly item: Json;
    };

/** What an answer on its way finishes: whether it is this writing, or why it keeps none. */
type Finishes = (writing: Writing) => boolean | Refusal;

export type PersonHere = {
  answerRefusal(as: Caller, ask: CallId): Refusal | null;
  writeRefusal(as: Caller, writing: Writing): Answer | null;
  /** Why a request puts no garden under another one, by moving it or by ending the one a snoozed garden goes back into. */
  moveRefusal(as: Caller, changes: readonly MovedSetting[]): Answer | null;
  /** The machine that asked carries out the person's answer, and may have to write the outcome here: while the answer is on its way to it, it writes what they answered, once. */
  relaying(to: MachineId, link: Link | null): Link | null;
};

export const personHere = ({
  asks,
  afar,
  settings,
  root,
}: {
  readonly asks: Pick<Asks, "onlyTells">;
  readonly afar: () => readonly Call[];
  readonly settings: Pick<Settings, "declared" | "written">;
  readonly root: () => TendyId | null;
}): PersonHere => {
  const answered = new Set<{
    readonly to: MachineId;
    readonly finishes: Finishes;
  }>();

  const allowsItsCall =
    (card: Call): Finishes =>
    (writing) => {
      if (writing.kind !== "decision" || writing.garden !== root())
        return false;
      const call = callKeptBy(writing.item);
      return call !== null && card.context.endsWith(keepsWords(call));
    };

  const keepsNone =
    (to: MachineId): Finishes =>
    (writing) =>
      writing.kind === "decision" &&
      refusal(
        "denied",
        `Always allow was not kept: ${placeWordsOf(to)} needs the update first. Allow once lets this call run.`,
      );

  const kept = (id: SettingId, value: Json): Json =>
    value === null ? null : settings.written(id, value);

  const savesWhatIsShown =
    (
      { garden, rows }: GardenProposal,
      reply: Extract<CallReply, { readonly kind: "picked" | "edited" }>,
    ): Finishes =>
    (writing) => {
      if (writing.kind !== "set" || writing.input.garden !== garden)
        return false;
      const edits = reply.kind === "edited" ? reply.edits : [];
      const shown = new Map(
        [...rows.filter((row) => row.kind === "setting"), ...edits].map(
          ({ id, value }) => [id, value],
        ),
      );
      return writing.input.changes.every((change) => {
        const value = shown.get(change.id);
        return (
          value !== undefined &&
          !isSecretChange(change) &&
          sameJson(kept(change.id, change.value), kept(change.id, value)) &&
          (typedIn(change) === "" || typesGateWords(reply.words))
        );
      });
    };

  const finishesOf = (
    to: MachineId,
    answering: Answering,
  ): readonly Finishes[] => {
    const card = afar().find(
      ({ id, version }) =>
        id === answering.ask && version === answering.version,
    );
    if (card === undefined) return [];
    return questionsOf(card).flatMap((question, at) => {
      const reply = answering.replies[at];
      if (reply?.kind !== "picked" && reply?.kind !== "edited") return [];
      if (card.askedBy === "safety" && reply.labels.includes(ALWAYS_ALLOW))
        return [
          showsCallKept(card.context) ? allowsItsCall(card) : keepsNone(to),
        ];
      const proposal = gardenProposal(question.settings);
      return proposal !== null && reply.labels.includes(SETTINGS_SAVE)
        ? [savesWhatIsShown(proposal, reply)]
        : [];
    });
  };

  const finishesOne = (as: Caller, writing: Writing): boolean | Refusal => {
    if (as.kind !== "app" || as.from === "here") return false;
    const { machine } = as.from;
    for (const one of answered) {
      const finished = one.to === machine && one.finishes(writing);
      if (finished === false) continue;
      answered.delete(one);
      return finished;
    }
    return false;
  };

  return {
    answerRefusal: (as, ask) =>
      isFromHere(as) || asks.onlyTells(ask)
        ? null
        : refusal(
            "denied",
            `This is answered ${AT_THE_COMPUTER}${OR_ON_A_PHONE}, so nothing was done`,
          ),
    writeRefusal: (as, writing) => {
      if (isFromHere(as)) return null;
      const [garden, ids] =
        writing.kind === "set"
          ? [writing.input.garden, writing.input.changes.map(({ id }) => id)]
          : [writing.garden, [writing.id]];
      const critical = ids
        .map((id) => ({ id, declared: settings.declared(id) }))
        .find(
          ({ declared }) => declared === null || declared.critical !== null,
        );
      if (critical === undefined) return null;
      const finished = finishesOne(as, writing);
      if (finished === true) return null;
      if (finished !== false) return { kind: "refused", refusal: finished };
      const { id, declared } = critical;
      const onAPhone =
        declared !== null && isPhoneJob(declared.job.id) && garden === root();
      return refused(
        "denied",
        `${declared?.label ?? id} is changed ${AT_THE_COMPUTER}${onAPhone ? OR_ON_A_PHONE : ""}, so nothing was changed`,
      );
    },
    moveRefusal: (as, changes) => {
      const critical = changes.find((one) => one.critical);
      return isFromHere(as) || critical === undefined
        ? null
        : refused(
            "denied",
            `A garden would run under another ${critical.label}, so this is done ${AT_THE_COMPUTER}, and nothing was changed`,
          );
    },
    relaying: (to, link) =>
      link === null
        ? null
        : {
            ...link,
            request: async (id, by, procedure, input, signal, arriving) => {
              const mine =
                procedure === "asks.answer" && by.kind === "person"
                  ? finishesOf(to, input as unknown as Answering).map(
                      (finishes) => ({ to, finishes }),
                    )
                  : [];
              mine.forEach((one) => answered.add(one));
              try {
                return await link.request(
                  id,
                  by,
                  procedure,
                  input,
                  signal,
                  arriving,
                );
              } finally {
                mine.forEach((one) => answered.delete(one));
              }
            },
          },
  };
};
