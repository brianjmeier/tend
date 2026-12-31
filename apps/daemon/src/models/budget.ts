import type { Call, TendyId } from "../../../../packages/protocol/src/index";
import { refusal } from "../../../../packages/tend/src/answers";
import type { World } from "../../../../packages/world/src/index";
import { reminderStated, takenOf, type Asks, type InName } from "../asks/index";
import type { DaemonScope } from "../scope/daemon-runtime";
import { ownTask, type Report } from "../scope/task";

const PREFIX = "model-budget/";
const RESUME = "Resume automatically";
const DECLINE = "Don’t retry";

type Decide = (resume: boolean) => Promise<boolean>;
export type AskBudget = (
  tendy: TendyId,
  context: string,
  decide: Decide,
) => (() => void) | null;

type Options = {
  readonly world: Pick<World, "clock" | "ids">;
  readonly scope: DaemonScope;
  readonly report: Report;
  readonly asks: () => Asks | null;
  readonly nameOf: (tendy: TendyId) => string;
  readonly automatic: (tendy: TendyId) => boolean;
};

const ours = (ask: Call): ask is Call & { key: string } =>
  ask.askedBy === "reminder" && !!ask.key?.startsWith(PREFIX);

export function budgetQuestions({
  world,
  scope,
  report,
  asks,
  nameOf,
  automatic,
}: Options) {
  const pending = new Map<string, Decide>();
  const update = (tendy: TendyId, key: string, context: string) =>
    ownTask(scope, "updating a usage limit question", report, async () => {
      await asks()?.stateAs(
        tendy,
        key,
        () =>
          pending.has(key)
            ? reminderStated(
                key,
                context,
                [
                  {
                    question: `Resume ${nameOf(tendy)} automatically when a provider is available?`,
                    options: [
                      {
                        label: RESUME,
                        consequence:
                          "Retry this turn on the first eligible provider. API key charges may apply.",
                        lean: false,
                        whole: null,
                      },
                      {
                        label: DECLINE,
                        consequence:
                          "Leave the message in the conversation without retrying it.",
                        lean: false,
                        whole: null,
                      },
                    ],
                    several: false,
                    settings: null,
                  },
                ],
                world.clock.now(),
              )
            : null,
        "reminder",
        "keep",
      );
    });
  const ask: AskBudget = (tendy, context, decide) => {
    if (automatic(tendy)) return null;
    const key = PREFIX + world.ids.mint();
    pending.set(key, decide);
    update(tendy, key, context);
    return () => {
      if (pending.delete(key)) update(tendy, key, context);
    };
  };
  const reminders = (other: InName): InName => ({
    answering: async (ask, chose) => {
      if (!ours(ask)) return other.answering(ask, chose);
      const label = chose[0]?.labels[0];
      if (label !== RESUME && label !== DECLINE)
        return takenOf(
          refusal("invalid", "Choose whether to retry this turn."),
        );
      const decide = pending.get(ask.key);
      if (!decide || !(await decide(label === RESUME)))
        return takenOf(
          refusal("gone", "This turn is no longer waiting for a retry."),
        );
      pending.delete(ask.key);
      return takenOf(null);
    },
    clearing: (ask) => {
      if (!ours(ask)) return other.clearing(ask);
      const decide = pending.get(ask.key);
      pending.delete(ask.key);
      if (decide)
        ownTask(scope, "declining a retry", report, async () => {
          await decide(false);
        });
    },
    ended: (ask) => {
      if (!ours(ask)) return other.ended(ask);
      pending.delete(ask.key);
    },
  });
  const closeStale = (open: Asks) => {
    for (const card of open.open())
      if (ours(card)) update(card.from, card.key, card.context);
  };
  return { ask, reminders, closeStale };
}
