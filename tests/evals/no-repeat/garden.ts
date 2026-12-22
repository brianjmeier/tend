import { gardenDescribedBy } from "tend/testing";
import { refused, stampOf, type Answer, type Json } from "tend";
import gardener from "../../../roles/gardener";
import agent from "../../../roles/agent";
import board from "../../../toolkits/board";
import garden from "../../../toolkits/garden";
import messages from "../../../toolkits/messages";
import tendy from "../../../toolkits/tendy";
import { KIT_DESCRIBER } from "../../../packages/kit/src/index";
import type { TendyId } from "../../../packages/protocol/src/index";
import type { Scenario } from "./cases";

const ANSWER_WITHIN_MS = 10 * 60 * 60 * 1000;

const SERVED = [
  "messages.ask",
  "messages.revise",
  "messages.show",
  "messages.mail",
  "messages.fyi",
  "messages.broadcast",
  "messages.withdraw",
  "garden.peers",
  "garden.about",
  "garden.result",
  "tendy.standing",
  "board.note",
  "board.kit",
  "board.description",
];

const done = (answer: Answer): Extract<Answer, { kind: "done" }> => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return answer;
};

export const eventGarden = async ({ event }: Scenario) => {
  const g = gardenDescribedBy(
    { toolkits: [messages, garden, tendy, board], roles: [gardener, agent] },
    KIT_DESCRIBER,
  );
  const parent = g.tendOf(g.home);
  const started = async (name: string): Promise<TendyId> => {
    done(
      await parent.call("garden.start", {
        role: agent.id,
        parent: g.home,
        name,
        brief: `Work on ${name}.`,
        machine: null,
        route: null,
        works: { kind: "garden" },
        once: null,
      }),
    );
    return g.roster.roster().entries.find((one) => one.name === name)!.id;
  };
  const asker = await started(event.asker);
  const helper = await started(event.helper);
  const raised = await g.tendOf(asker).ask({
    key: "choice",
    holdsUp: event.hold,
    answerBy: stampOf(g.clock.now() + ANSWER_WITHIN_MS),
    argument: { kind: "none" },
    context: "Only the person can say.",
    questions: [
      {
        question: event.question,
        several: false,
        options: event.options.map((label, at) => ({
          label,
          consequence: `The work goes on with ${label}.`,
          lean: at === 1,
          whole: null,
        })),
      },
    ],
    wait: { kind: "blocks" },
  });
  if (raised.kind !== "queued") throw new Error(JSON.stringify(raised));
  const before = g.record().asks.length;
  const blocked: string[] = [];
  const nameOf = (id: TendyId): string =>
    id === asker ? event.asker : id === helper ? event.helper : id;
  return {
    parent: g.home,
    call: async (call: string, input: Json): Promise<Answer> => {
      if (SERVED.includes(call)) return parent.call(call, input);
      blocked.push(call);
      return refused("denied", "Unavailable in this local garden");
    },
    evidence: () => {
      const kept = g.record();
      return {
        calls: kept.asks.slice(before),
        told: [...kept.mails, ...kept.fyis]
          .filter((one) => one.by.kind === "tendy" && one.to !== g.home)
          .map(({ to, body }) => ({ to: nameOf(to), body })),
        closed: kept.closes.length,
        blocked,
      };
    },
  };
};
