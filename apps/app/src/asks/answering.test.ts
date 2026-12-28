import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { createElement, type ReactNode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";

import {
  CallId,
  TendyId,
  isKept,
  isRecord,
  basedOnChoices,
  type KeptCall,
} from "../../../../packages/protocol/src/index";
import { askViewOf } from "../../../../packages/view/src/asks";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import type { Act, AskView } from "../../../../packages/view/src/index";
import { draftsOf, KeptDrafts, useAnswering } from "./answering";
import { manualClock } from "../../../../packages/world/src/fake";
import { computer } from "../../test-support/stored";
import { fakeStored, storedOn, type Facts } from "../stored/fake";
import type { Stored } from "../stored/stored";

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

test("a new reader cannot inherit a written answer, even on a ruled-out path and after other edits", () => {
  const data = fixture();
  const map = {
    name: "Limits",
    garden: TendyId.spelled("t-moss"),
    after: null,
  };
  const root = {
    ...data.asks.filter(isKept).find((one) => one.id === CAP)!,
    map,
  };
  const owner = data.tendies.find((tendy) => tendy.id === root.from)!;
  const second = { ...root, id: CallId.spelled("ask-second") };
  const joined = (from: string) => ({
    ...root,
    id: CallId.spelled("ask-peer"),
    from: TendyId.spelled(from),
    map: {
      ...map,
      after: {
        ask: CAP,
        version: root.version,
        question: 1,
        option: "Per plan",
      },
    },
  });
  const view = (from?: string) =>
    askViewOf(
      {
        ...data,
        asks: [root, second, ...(from ? [joined(from)] : [])],
      },
      owner,
      root,
      FIXTURE_NOW,
    );
  const held = acting();
  const { result, rerender } = answered(view(), held.act);
  act(() => result.current.writeOwn(0, "Wait for my call"));
  act(() => result.current.pick(1, "Per endpoint"));
  expect(result.current.replies).not.toBeNull();
  rerender({ ask: view("t-quiet-heron") });
  act(() =>
    result.current.writeUnder(1, "Per endpoint", "For the other question"),
  );
  act(() => result.current.send());
  expect(held.acts).toEqual([]);
  expect(result.current.replies).toBeNull();
  expect(result.current.chosen[0]?.words).toBe("Wait for my call");
  act(() => result.current.confirmAnswer(0));
  expect(result.current.replies).not.toBeNull();
  rerender({ ask: view("t-dusk-otter") });
  act(() => result.current.send());
  expect(held.acts).toEqual([]);
  act(() => result.current.confirmAnswer(0));
  act(() => result.current.send());
  expect(held.acts).toHaveLength(1);
});

test("reopening nested branches keeps notes but requires reviewing each restored answer before send", () => {
  const view = capView();
  const first = view.questions[0]!;
  const ask = {
    ...view,
    sendsOnPick: false,
    questions: [
      first,
      { ...first, key: "second", when: { question: 1, option: "Per plan" } },
      { ...first, key: "third", when: { question: 2, option: "Per endpoint" } },
    ],
  };
  const held = acting();
  const { result } = answered(ask, held.act);
  act(() => result.current.pick(0, "Per plan"));
  act(() => result.current.writeUnder(1, "Per endpoint", "Keep this note"));
  act(() => result.current.pick(2, "Per plan"));
  expect(result.current.replies).not.toBeNull();
  act(() => result.current.pick(0, "Per endpoint"));
  expect(result.current.replies?.slice(1)).toEqual([
    { kind: "skipped", words: "" },
    { kind: "skipped", words: "" },
  ]);
  act(() => result.current.pick(0, "Per plan"));
  act(() => result.current.send());
  expect(held.acts).toEqual([]);
  expect(result.current.left).toBe(2);
  act(() => result.current.confirmAnswer(1));
  act(() => result.current.send());
  expect(held.acts).toEqual([]);
  act(() => result.current.confirmAnswer(2));
  expect(result.current.replies?.[1]).toEqual({
    kind: "picked",
    labels: ["Per endpoint"],
    words: "Keep this note",
  });
});

test("a revision that changes the parent choice cannot carry notes onto a different branch", () => {
  const held = acting();
  const view = capView();
  const root = view.questions[0]!;
  const linked = (option: string): AskView => ({
    ...view,
    sendsOnPick: false,
    questions: [
      root,
      {
        ...root,
        key: "cap-1",
        words: "Which limit?",
        when: { question: 1, option },
      },
    ],
  });
  const { result, rerender } = answered(linked("Per plan"), held.act);
  act(() => result.current.choose(0, "Per plan"));
  act(() => result.current.writeUnder(1, "Per plan", "Only on the free plan"));
  rerender({ ask: { ...linked("Per endpoint"), version: view.version + 1 } });
  act(() => result.current.choose(0, "Per endpoint"));
  expect(result.current.chosen[1]!.underOptions).toEqual({});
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

const decision = (
  variant:
    | "ordinary"
    | "masked"
    | "proposal"
    | "program"
    | "several"
    | "single map" = "ordinary",
): AskView => {
  const data = fixture();
  const base = data.asks.filter(isKept).find((one) => one.id === CAP)!;
  if (base.wants.kind !== "answer") throw Error("expected the cap question");
  const q = base.wants.questions[0]!;
  const first =
    variant === "masked" ? { ...q, ownWords: "masked" as const } : q;
  const ask: KeptCall = {
    ...base,
    askedBy:
      variant === "proposal" || variant === "program" ? variant : "tendy",
    ...(variant === "single map"
      ? { map: { garden: base.from, name: "Capacity", after: null } }
      : {}),
    wants: {
      ...base.wants,
      questions:
        variant === "several"
          ? [{ ...first, several: true }]
          : variant === "single map"
            ? [first]
            : [
                first,
                { ...first, when: { question: 1, option: "Per plan" } },
                { ...first, when: { question: 1, option: "Per endpoint" } },
              ],
    },
  };
  const owner = data.tendies.find((t) => t.id === base.from)!;
  return askViewOf({ ...data, asks: [ask] }, owner, ask, FIXTURE_NOW);
};

const device = (store: Stored, view = decision(), drafts = draftsOf(store)) => {
  const actions = acting();
  return {
    ...actions,
    ...renderHook(({ ask }) => useAnswering(ask, actions.act), {
      initialProps: { ask: view },
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(KeptDrafts.Provider, { value: drafts }, children),
    }),
  };
};

test("the board follows the phone's unfinished picks and the phone follows the board, without sending", async () => {
  const store = fakeStored();
  const phone = device(store);
  const mac = device(store);
  await act(async () => phone.result.current.pick(0, "Per plan"));
  expect(mac.result.current.chosen[0]?.picked).toEqual(["Per plan"]);
  expect(mac.result.current.editing).toBe(1);
  expect(mac.result.current.left).toBe(1);
  await act(async () => mac.result.current.pick(1, "Per endpoint"));
  expect(phone.result.current.left).toBe(0);
  expect(phone.result.current.replies).toEqual(mac.result.current.replies);
  const reopened = device(store);
  expect(reopened.result.current.replies).toEqual(mac.result.current.replies);
  expect([...phone.acts, ...mac.acts, ...reopened.acts]).toEqual([]);
  act(() => phone.result.current.send());
  expect(phone.acts).toHaveLength(1);
  expect(mac.acts).toHaveLength(0);
});

test("reconnecting restores picks without copying notes, secrets or approvals", async () => {
  const facts = fakeStored();
  const sent: unknown[] = [];
  const store = storedOn({
    ...facts,
    write: async (key, value) => {
      sent.push(value);
      return facts.write(key, value);
    },
  });
  const phone = device(store);
  const mac = device(store);
  facts.cut();
  await act(async () => phone.result.current.pick(0, "Per plan"));
  expect(mac.result.current.chosen[0]?.picked).toEqual([]);
  await act(async () =>
    phone.result.current.writeUnder(0, "Per plan", "my private note"),
  );
  await act(async () => facts.mend());
  expect(mac.result.current.chosen[0]?.picked).toEqual(["Per plan"]);
  expect(mac.result.current.chosen[0]?.underOptions).toEqual({});
  expect(JSON.stringify(sent)).not.toContain("my private note");
  const count = sent.length;
  const view = decision();
  for (const unsafe of [
    decision("proposal"),
    decision("masked"),
    decision("program"),
  ]) {
    const local = device(store, unsafe);
    expect(local.result.current.chosen[0]?.picked).toEqual([]);
    await act(async () => local.result.current.pick(0, "Per plan"));
  }
  expect(sent).toHaveLength(count);
  const next = device(store, { ...view, version: view.version + 1 });
  expect(next.result.current.chosen[0]?.picked).toEqual([]);
});

test("a newer pick that arrives while an earlier write is awaiting its receipt wins", async () => {
  const facts = fakeStored();
  const hold = Promise.withResolvers<void>();
  const phone = device(
    storedOn({
      ...facts,
      write: async (key, value) => {
        const problem = await facts.write(key, value);
        await hold.promise;
        return problem;
      },
    }),
  );
  const mac = device(facts);
  await act(async () => phone.result.current.choose(0, "Per plan"));
  expect(mac.result.current.chosen[0]?.picked).toEqual(["Per plan"]);
  await act(async () => mac.result.current.choose(0, "Per endpoint"));
  await act(async () => hold.resolve());
  expect(phone.result.current.chosen[0]?.picked).toEqual(["Per endpoint"]);
  expect(phone.result.current.editing).toBe(2);
  expect(phone.acts).toEqual([]);
});

test("two quick picks on one screen never let the first receipt erase the second", async () => {
  const facts = fakeStored();
  const wait = Promise.withResolvers<void>();
  let n = 0;
  const phone = device(
    storedOn({
      ...facts,
      write: async (key, value) => {
        if (++n === 1) await wait.promise;
        return facts.write(key, value);
      },
    }),
  );
  const desk = device(facts);
  await act(async () => phone.result.current.choose(0, "Per plan"));
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  await act(async () => wait.resolve());
  expect(phone.result.current.left).toBe(0);
  expect(desk.result.current.replies).toEqual(phone.result.current.replies);
});

test("switching the branch on a second screen never revives an earlier answer without a review", async () => {
  const store = fakeStored();
  const phone = device(store);
  const desktop = device(store);
  await act(async () => phone.result.current.choose(0, "Per plan"));
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  await act(async () => desktop.result.current.choose(0, "Per endpoint"));
  await act(async () => desktop.result.current.choose(0, "Per plan"));
  expect(desktop.result.current.reviews[1]?.restored).toBe(true);
  expect(phone.result.current.replies).toBeNull();
  expect(desktop.result.current.replies).toBeNull();
});

test("a one-click action stays on the phone until the person sends it", async () => {
  const store = fakeStored();
  const phone = device(store, capView());
  const desk = device(store, capView());
  await act(async () => phone.result.current.choose(0, "Per plan"));
  expect(phone.result.current.chosen[0]?.picked).toEqual(["Per plan"]);
  expect(desk.result.current.chosen[0]?.picked).toEqual([]);
  expect([...phone.acts, ...desk.acts]).toEqual([]);
});

test.each(["several", "single map"] as const)(
  "one question still syncs when it has an explicit Answer step (%s)",
  async (variant) => {
    const store = fakeStored();
    const view = decision(variant);
    const phone = device(store, view),
      desk = device(store, view);
    await act(async () => phone.result.current.choose(0, "Per plan"));
    expect(desk.result.current.chosen[0]?.picked).toEqual(["Per plan"]);
    expect([...phone.acts, ...desk.acts]).toEqual([]);
  },
);

test("a failed save leaves the selection available and tells the person it is local", async () => {
  const phone = device(
    storedOn({
      ...fakeStored(),
      write: async () => "Tend could not save.",
    }),
  );
  await act(async () => phone.result.current.choose(0, "Per plan"));
  expect(phone.result.current.chosen[0]?.picked).toEqual(["Per plan"]);
  expect(phone.result.current.localOnly).toBe(true);
});
test("a delayed first save cannot hide a refused second save on a single screen", async () => {
  const facts = fakeStored();
  let n = 0;
  const release = Promise.withResolvers<void>();
  const phone = device(
    storedOn({
      ...facts,
      write: async (key, value) => {
        if (++n === 1) {
          await release.promise;
          return facts.write(key, value);
        }
        return "disk full";
      },
    }),
  );
  await act(async () => phone.result.current.choose(0, "Per plan"));
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  expect(phone.result.current.left).toBe(0);
  await act(async () => release.resolve());
  expect(phone.result.current.chosen[1]!.picked).toEqual(["Per endpoint"]);
  expect(phone.result.current.localOnly).toBeTrue();
});

test("a late saved pick and reopening cannot erase a newer unsaved choice, and a successful edit resumes sync", async () => {
  const facts = fakeStored();
  let writes = 0;
  const store = storedOn({
    ...facts,
    write: async (key, value) =>
      ++writes === 2 ? "disk full" : facts.write(key, value),
  });
  const drafts = draftsOf(store);
  const phone = device(store, decision(), drafts);
  const desktop = device(facts);
  facts.cut();
  await act(async () => phone.result.current.choose(0, "Per plan"));
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  expect(phone.result.current.localOnly).toBeTrue();
  await act(async () => facts.mend());
  expect(phone.result.current.chosen[1]?.picked).toEqual(["Per endpoint"]);
  expect(desktop.result.current.chosen[1]?.picked).toEqual([]);
  phone.unmount();
  const reopened = device(store, decision(), drafts);
  expect(reopened.result.current.localOnly).toBeTrue();
  expect(reopened.result.current.chosen[1]?.picked).toEqual(["Per endpoint"]);
  await act(async () => reopened.result.current.choose(1, "Per plan"));
  expect(reopened.result.current.localOnly).toBeFalse();
  expect(desktop.result.current.chosen[1]?.picked).toEqual(["Per plan"]);
  await act(async () => desktop.result.current.choose(1, "Per endpoint"));
  expect(reopened.result.current.chosen[1]?.picked).toEqual(["Per endpoint"]);
  expect([...phone.acts, ...desktop.acts, ...reopened.acts]).toEqual([]);
});

test("a save warning stays with its revision even after a local edit to a revised card", async () => {
  const view = decision();
  const phone = device(
    storedOn({ ...fakeStored(), write: async () => "refused" }),
    view,
  );
  await act(async () => phone.result.current.choose(0, "Per plan"));
  expect(phone.result.current.localOnly).toBeTrue();
  phone.rerender({ ask: { ...view, version: view.version + 1 } });
  await act(async () => phone.result.current.writeOwn(0, "new words"));
  expect(phone.result.current.localOnly).toBeFalse();
});

test("a screen keeping a private note cannot claim to have adopted a different saved choice", async () => {
  const facts = fakeStored();
  const sent: unknown[] = [];
  const phone = device(
    storedOn({
      ...facts,
      write: async (k, v) => {
        sent.push(v);
        return facts.write(k, v);
      },
    }),
  );
  const desktop = device(facts);
  await act(async () => phone.result.current.choose(0, "Per plan"));
  await act(async () =>
    phone.result.current.writeUnder(0, "Per plan", "for this plan"),
  );
  await act(async () => desktop.result.current.choose(0, "Per endpoint"));
  expect(phone.result.current.chosen[0]?.picked).toEqual(["Per plan"]);
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  expect(phone.result.current.localOnly).toBeTrue();
  expect(desktop.result.current.chosen.map((one) => one.picked)).toEqual([
    ["Per endpoint"],
    [],
    [],
  ]);
  expect(JSON.stringify(sent)).not.toContain("for this plan");
});

// Simulate a line that can lose a notification or a receipt independently.
// Use the same comparison as a write within the daemon's writer batch.
const paired = (count = 2, several = false) => {
  const facts = fakeStored();
  let lost = false;
  const store: Facts = {
    ...facts,
    write: async (key, request) => {
      const read = await facts.read(key);
      if (read.kind !== "read" || !isRecord(request))
        throw Error("expected a draft");
      const { previous, ...value } = request;
      if (!basedOnChoices(read.value, value, previous))
        return "choices changed";
      await facts.write(key, value);
      if (lost) {
        lost = false;
        return "no reply";
      }
      return null;
    },
  };
  const view = decision();
  const independent = {
    ...view,
    questions: view.questions
      .slice(0, count)
      .map((q) => ({ ...q, several, when: undefined })),
  };
  let offline = false;
  const phone = device(
    storedOn({
      ...store,
      read: async (k) =>
        offline && !lost ? { kind: "refused", why: "offline" } : facts.read(k),
      follow: (key, hear) =>
        facts.follow(key, (read) => {
          if (!offline) hear(read);
        }),
      write: async (k, v) => (offline && !lost ? "offline" : store.write(k, v)),
    }),
    independent,
  );
  const mac = device(storedOn(store), independent);
  return {
    facts,
    phone,
    mac,
    disconnect: (down: boolean) => {
      offline = down;
    },
    lose: () => {
      lost = true;
    },
  };
};
test("a lost receipt does not prevent further saves", async () => {
  const { facts, phone, mac, lose } = paired();
  await act(async () => phone.result.current.choose(0, "Per plan"));
  facts.cut();
  lose();
  await act(async () => phone.result.current.choose(1, "Per plan"));
  await act(async () => facts.mend());
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  expect(phone.result.current.localOnly).toBeFalse();
  expect(mac.result.current.chosen[1]?.picked).toEqual(["Per endpoint"]);
  expect([...phone.acts, ...mac.acts]).toEqual([]);
});
test("when screens edit different questions before hearing each other, both picks survive and keep syncing", async () => {
  const { facts, phone, mac } = paired();
  await act(async () => mac.result.current.choose(0, "Per plan"));
  facts.cut();
  await act(async () => mac.result.current.choose(0, "Per endpoint"));
  await act(async () => phone.result.current.choose(1, "Per plan"));
  await act(async () => facts.mend());
  expect(phone.result.current.localOnly).toBeFalse();
  expect(phone.result.current.chosen.map((q) => q.picked)).toEqual([
    ["Per endpoint"],
    ["Per plan"],
  ]);
  expect(mac.result.current.replies).toEqual(phone.result.current.replies);
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  expect(mac.result.current.chosen[1]?.picked).toEqual(["Per endpoint"]);
  expect([...phone.acts, ...mac.acts]).toEqual([]);
});

test("a queued edit preserves the other screen's pick adopted by the previous write", async () => {
  const { facts, phone, mac } = paired();
  await act(async () => mac.result.current.choose(0, "Per plan"));
  facts.cut();
  await act(async () => mac.result.current.choose(0, "Per endpoint"));
  await act(async () => {
    phone.result.current.choose(1, "Per plan");
    phone.result.current.choose(1, "Per endpoint");
  });
  await act(async () => facts.mend());
  expect(phone.result.current.chosen.map((q) => q.picked)).toEqual([
    ["Per endpoint"],
    ["Per endpoint"],
  ]);
  expect(phone.result.current.localOnly).toBeFalse();
  expect(mac.result.current.replies).toEqual(phone.result.current.replies);
});

test("after a lost receipt and a second offline edit, changing a different question saves both", async () => {
  const { phone, mac, lose, disconnect } = paired();
  lose();
  disconnect(true);
  await act(async () => phone.result.current.choose(0, "Per plan"));
  expect(phone.result.current.localOnly).toBeTrue();
  await act(async () => phone.result.current.choose(0, "Per endpoint"));
  disconnect(false);
  await act(async () => phone.result.current.choose(1, "Per plan"));
  expect(phone.result.current.chosen.map((q) => q.picked)).toEqual([
    ["Per endpoint"],
    ["Per plan"],
  ]);
  expect(phone.result.current.localOnly).toBeFalse();
  expect(mac.result.current.replies).toEqual(phone.result.current.replies);
});

test("an unsaved pick, an edit on another screen and a new local edit all survive reconnect", async () => {
  const { phone, mac, disconnect } = paired(3);
  await act(async () => phone.result.current.choose(0, "Per plan"));
  disconnect(true);
  await act(async () => phone.result.current.choose(0, "Per endpoint"));
  await act(async () => mac.result.current.choose(2, "Per plan"));
  disconnect(false);
  await act(async () => phone.result.current.choose(1, "Per plan"));
  expect(phone.result.current.chosen.map((q) => q.picked)).toEqual([
    ["Per endpoint"],
    ["Per plan"],
    ["Per plan"],
  ]);
  expect(phone.result.current.localOnly).toBeFalse();
  expect(mac.result.current.replies).toEqual(phone.result.current.replies);
  expect([...phone.acts, ...mac.acts]).toHaveLength(0);
});

test("losing a receipt cannot replay a pick over a later confirmed change to the same question", async () => {
  const facts = fakeStored();
  const hold = Promise.withResolvers<void>();
  let writes = 0;
  const phone = device(
    storedOn({
      ...facts,
      write: async (key, value) => {
        await facts.write(key, value);
        if (++writes === 1) {
          await hold.promise;
          return "receipt lost";
        }
        return null;
      },
    }),
  );
  const mac = device(facts);
  await act(async () => phone.result.current.choose(0, "Per plan"));
  await act(async () => mac.result.current.choose(0, "Per endpoint"));
  await act(async () => hold.resolve());
  expect(mac.result.current.chosen[0]?.picked).toEqual(["Per endpoint"]);
  expect(writes).toBe(1);
  expect(phone.result.current.localOnly).toBeTrue();
  expect([...phone.acts, ...mac.acts]).toEqual([]);
});

test("two offline changes to the same question still merge with an edit to a different question", async () => {
  const { mac, phone, disconnect } = paired(3);
  await act(async () => mac.result.current.choose(0, "Per plan"));
  disconnect(true);
  await act(async () => phone.result.current.choose(1, "Per plan"));
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  await act(async () => mac.result.current.choose(0, "Per endpoint"));
  disconnect(false);
  await act(async () => phone.result.current.choose(2, "Per plan"));
  expect(phone.result.current.localOnly).toBeFalse();
  expect(mac.result.current.chosen.map((q) => q.picked)).toEqual([
    ["Per endpoint"],
    ["Per endpoint"],
    ["Per plan"],
  ]);
  expect(phone.result.current.replies).toEqual(mac.result.current.replies);
});

test("multiple offline toggles after a lost receipt keep the last selection when another question changes", async () => {
  const { phone, mac, lose, disconnect } = paired(2, true);
  disconnect(true);
  lose();
  await act(async () => phone.result.current.choose(0, "Per plan"));
  await act(async () => phone.result.current.choose(0, "Per endpoint"));
  await act(async () => phone.result.current.choose(0, "Per plan"));
  await act(async () => mac.result.current.choose(1, "Per endpoint"));
  disconnect(false);
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  expect(phone.result.current.localOnly).toBeFalse();
  expect(mac.result.current.chosen.map((q) => q.picked)).toEqual([
    ["Per endpoint"],
    ["Per endpoint"],
  ]);
  expect([...phone.acts, ...mac.acts]).toHaveLength(0);
});

test("a pick made before the saved ones were heard is never sent without naming those it replaces, and both screens' picks survive", async () => {
  const facts = computer();
  const clock = manualClock(0);
  const shown = decision();
  const view = {
    ...shown,
    questions: shown.questions.map((one) => ({ ...one, when: undefined })),
  };
  const mac = device(facts.line("mac", clock).stored, view);
  const phoneLine = facts.line("phone", clock);
  await act(async () => mac.result.current.choose(0, "Per plan"));
  phoneLine.cut();
  const phone = device(phoneLine.stored, view);
  await act(async () => {});
  phoneLine.mend();
  await act(async () => phone.result.current.choose(1, "Per endpoint"));
  expect([
    phoneLine.asked
      .filter((one) => one.name === "stored.write")
      .map(({ value }) => isRecord(value) && value.previous !== undefined),
    phone.result.current.localOnly,
    mac.result.current.chosen.map((one) => one.picked),
  ]).toEqual([[true], false, [["Per plan"], ["Per endpoint"], []]]);
});
