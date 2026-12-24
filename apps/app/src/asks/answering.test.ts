import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";

import { CallId, isKept } from "../../../../packages/protocol/src/index";
import { askViewOf } from "../../../../packages/view/src/asks";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import type { Act, AskView } from "../../../../packages/view/src/index";
import { useAnswering } from "./answering";

afterEach(cleanup);

const CAP = CallId.spelled("ask-cap");

const capView = (): AskView => {
  const data = fixture();
  const ask = data.asks.filter(isKept).find((one) => one.id === CAP)!;
  return askViewOf(
    data,
    data.tendies.find((tendy) => tendy.id === ask.from)!,
    ask,
    FIXTURE_NOW,
  );
};

const answer = (label: string): Act => ({
  kind: "answer",
  ask: CAP,
  version: 2,
  replies: [{ kind: "picked", labels: [label], words: "" }],
});

type Held = {
  readonly acts: Act[];
  readonly settle: Array<(refused: boolean) => void>;
};

const acting = (): Held & { readonly act: (one: Act) => Promise<void> } => {
  const held: Held = { acts: [], settle: [] };
  return {
    ...held,
    act: (one) => {
      held.acts.push(one);
      return new Promise<void>(
        (resolve, reject) =>
          void held.settle.push((refused) =>
            refused ? reject(new Error("refused")) : resolve(),
          ),
      );
    },
  };
};

const answered = (view: AskView, act: (one: Act) => Promise<void>) =>
  renderHook(({ ask }) => useAnswering(ask, act), {
    initialProps: { ask: view },
  });

test("an ask that does not send on a pick keeps what was chosen, and sends it once however often send is pressed", async () => {
  const held = acting();
  const { result } = answered({ ...capView(), sendsOnPick: false }, held.act);
  expect(result.current.replies).toBeNull();
  act(() => result.current.pick(0, "Per plan"));
  expect([held.acts, result.current.chosen[0]?.picked]).toEqual([
    [],
    ["Per plan"],
  ]);
  act(() => result.current.send());
  act(() => result.current.send());
  expect([held.acts, result.current.pressed, result.current.sent]).toEqual([
    [answer("Per plan")],
    "send",
    null,
  ]);
  await act(async () => held.settle[0]!(false));
  expect(result.current.sent).toEqual([
    { kind: "picked", labels: ["Per plan"], words: "" },
  ]);
});

test("an ask that sends on a pick answers with the pick at once, while choosing only marks it, and keeps what it sent", async () => {
  const held = acting();
  const { result } = answered(capView(), held.act);
  act(() => result.current.choose(0, "Per endpoint"));
  expect([held.acts, result.current.chosen[0]?.picked]).toEqual([
    [],
    ["Per endpoint"],
  ]);
  act(() => result.current.pick(0, "Per plan"));
  expect([held.acts, result.current.pressed]).toEqual([
    [answer("Per plan")],
    "B",
  ]);
  await act(async () => held.settle[0]?.(false));
  expect(result.current.sent).toEqual([
    { kind: "picked", labels: ["Per plan"], words: "" },
  ]);
});

test("an answer the app refuses frees the ask to be answered again", async () => {
  const held = acting();
  const { result } = answered({ ...capView(), sendsOnPick: false }, held.act);
  act(() => result.current.choose(0, "Per plan"));
  act(() => result.current.send());
  await act(async () => held.settle[0]!(true));
  expect([result.current.pressed, result.current.sent]).toEqual([null, null]);
  act(() => result.current.send());
  expect(held.acts).toHaveLength(2);
});

test("while the ask waits for its link nothing is sent, and when the wait ends a press that went out is freed", async () => {
  const held = acting();
  const view = { ...capView(), sendsOnPick: false };
  const { result, rerender } = answered(view, held.act);
  act(() => result.current.choose(0, "Per plan"));
  act(() => result.current.send());
  await act(async () => held.settle[0]!(false));
  rerender({ ask: { ...view, waitsFor: "devbox" } });
  act(() => result.current.send());
  expect([result.current.held, held.acts.length, result.current.sent]).toEqual([
    true,
    1,
    [{ kind: "picked", labels: ["Per plan"], words: "" }],
  ]);
  rerender({ ask: view });
  expect([
    result.current.held,
    result.current.pressed,
    result.current.sent,
  ]).toEqual([false, null, null]);
});

test("clearing an ask goes out once", () => {
  const held = acting();
  const { result } = answered(capView(), held.act);
  act(() => result.current.clear());
  act(() => result.current.clear());
  expect(held.acts).toEqual([{ kind: "dismiss", ask: CAP }]);
});

test("words typed on a question that changed are kept only where it takes words the same way, so words typed hidden never show", () => {
  const held = acting();
  const view = capView();
  const taking = (ownWords: "shown" | "masked"): AskView => ({
    ...view,
    questions: view.questions.map((one) => ({ ...one, ownWords })),
  });
  const { result, rerender } = answered(taking("masked"), held.act);
  act(() => result.current.write(0, "sk-test-1234"));
  rerender({ ask: { ...taking("masked"), version: view.version + 1 } });
  expect(result.current.chosen[0]?.words).toBe("sk-test-1234");
  rerender({ ask: { ...taking("shown"), version: view.version + 2 } });
  expect(result.current.chosen[0]?.words).toBe("");
});

test("when a question joins a card Tend raised, a pick stands on each question that is the same as it was, and one whose option now does something else is picked again", () => {
  const view = capView();
  const [cap] = view.questions;
  const asked = (words: string, consequence: string) => ({
    ...cap!,
    key: words,
    words,
    options: ["Delete", "Keep"].map((label, at) => ({
      key: "AB"[at]!,
      label,
      consequence,
      lean: false,
    })),
  });
  const card = (version: number, questions: AskView["questions"]): AskView => ({
    ...view,
    version,
    questions,
    sendsOnPick: false,
    raisedBy: "tend",
  });
  const { result, rerender } = answered(
    card(1, [asked("Clover?", "It goes."), asked("Sorrel?", "It goes.")]),
    acting().act,
  );
  act(() => result.current.choose(0, "Delete"));
  act(() => result.current.choose(1, "Keep"));
  const picks = () => result.current.chosen.map((one) => one.picked);
  rerender({
    ask: card(2, [
      asked("Sorrel?", "It goes."),
      asked("Yarrow?", "It goes."),
      asked("Clover?", "Its commits stay."),
    ]),
  });
  expect(picks()).toEqual([["Keep"], [], []]);
});
