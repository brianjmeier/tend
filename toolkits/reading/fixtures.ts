import {
  TOOL_DEADLINE_MS,
  type Answer,
  type Json,
  type Store,
  type Tend,
  type Toolkit,
} from "tend";
import type { Garden } from "tend/testing";

import shipped from "./index";

const reading: Toolkit = shipped;

type Received = { readonly outcomes: Json; readonly changed: boolean };

export type AnsweredTwice = {
  readonly first: Answer;
  readonly again: Answer;
  readonly received: readonly Received[];
};

const everythingIn = async (g: Garden, store: Store): Promise<string> => {
  const stored = await Promise.all(
    [...(await store.keys())]
      .sort()
      .map(async (key) => [key, await store.get(key)]),
  );
  return JSON.stringify({ stored, garden: g.record() });
};

// The call ends once the receiving tool has answered, as when Tend stops, so reading saves nothing of it.
const endingOnceReceived = (tend: Tend): Tend => {
  const ended = { now: false };
  return {
    ...tend,
    call: async (call, input) => {
      const answer = await tend.call(call, input);
      ended.now = true;
      return answer;
    },
    store: {
      ...tend.store,
      update: async (key, change) =>
        ended.now ? { kind: "closed" } : tend.store.update(key, change),
    },
  };
};

// The Reader answers, the receiving tool keeps the answers and the call ends before reading saves that. The items still wait, so the Reader answers them the same way again, and the tool receives them a second time.
export const answeredTwice = async (
  g: Garden,
  receiver: Toolkit,
  tool: string,
  answer: () => Promise<Answer>,
): Promise<AnsweredTwice> => {
  const received: Received[] = [];
  const receives = receiver.tools[tool]!;
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...receiver,
      tools: {
        ...receiver.tools,
        [tool]: {
          ...receives,
          call: async (tend, input) => {
            const before = await everythingIn(g, tend.store);
            const given = await receives.call(tend, input);
            received.push({
              outcomes:
                given.kind === "done" ? (given.done["answered"] ?? null) : null,
              changed: (await everythingIn(g, tend.store)) !== before,
            });
            return given;
          },
        },
      },
    },
  });
  const answers = reading.tools["answer"]!;
  g.swap({
    kind: "toolkit",
    toolkit: {
      ...reading,
      tools: {
        ...reading.tools,
        answer: {
          ...answers,
          call: (tend, input) => answers.call(endingOnceReceived(tend), input),
        },
      },
    },
  });
  const first = await answer();
  g.swap({ kind: "toolkit", toolkit: reading });
  g.clock.advance(TOOL_DEADLINE_MS);
  const again = await answer();
  g.swap({ kind: "toolkit", toolkit: receiver });
  return { first, again, received };
};
