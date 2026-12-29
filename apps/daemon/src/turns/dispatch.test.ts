import { expect, test } from "bun:test";
import { dispatchAction, nextQueued } from "./dispatch";

const unexpected = (): never => {
  throw new Error("looked up a hold for an ineligible turn");
};
const ready = {
  rested: false,
  compacting: false,
  active: false,
  draining: false,
  retiring: false,
  switching: null,
  stopped: false,
  gone: false,
  forking: () => false,
  signedOut: () => false,
  armed: false,
};

test("an active turn and a switch already launching delay retirement", () => {
  const retiring = {
    ...ready,
    retiring: true,
    stopped: true,
    switching: { begun: false },
    forking: unexpected,
    signedOut: unexpected,
  };
  expect(dispatchAction({ ...retiring, active: true })).toBe("wait");
  expect(dispatchAction({ ...retiring, switching: { begun: true } })).toBe(
    "wait",
  );
  expect(dispatchAction(retiring)).toBe("retire");
  expect(dispatchAction({ ...retiring, retiring: false })).toBe("switch");
});

test("a hold delays armed compaction, which precedes queued work", () => {
  const armed = { ...ready, armed: true };
  expect(dispatchAction({ ...armed, stopped: true, forking: unexpected })).toBe(
    "wait",
  );
  expect(
    dispatchAction({ ...armed, forking: () => true, signedOut: unexpected }),
  ).toBe("wait");
  expect(dispatchAction({ ...armed, signedOut: () => true })).toBe("wait");
  expect(dispatchAction(armed)).toBe("compact");
  expect(dispatchAction(ready)).toBe("queue");
});

test("expired reminders leave before pacing selects the first person's words", () => {
  const due = (word: string) => word !== "expired";
  const person = (word: string) => word.startsWith("person");
  let words = ["expired", "mail", "person 1", "person 2"];
  const pick = nextQueued(words, due, person);
  words = pick.queue;
  const paced = () => {
    expect(words).toEqual(["mail", "person 1", "person 2"]);
    return true;
  };
  expect(pick.at(paced)).toBe(1);
  expect(pick.at(() => false)).toBe(0);
  expect(nextQueued(["mail"], due, person).at(() => true)).toBe(-1);
  const empty = nextQueued(["expired"], due, person);
  expect(empty.queue).toEqual([]);
  expect(empty.at(unexpected)).toBe(-1);
});

test("a reserved command can go ahead of ordinary mail but not a person's words", () => {
  const pick = (queue: string[]) =>
    nextQueued(
      queue,
      () => true,
      (word) => word === "person",
    ).at((word) => word !== "reserved");
  expect([
    pick(["mail", "reserved"]),
    pick(["mail", "reserved", "person"]),
    pick(["mail", "more mail"]),
  ]).toEqual([1, 2, -1]);
});
