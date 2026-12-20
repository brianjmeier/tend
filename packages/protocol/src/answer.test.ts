import { describe, expect, test } from "bun:test";

import {
  answer,
  closest,
  done,
  doneCodec,
  doneWith,
  hand,
  machineFaultWords,
  machineReason,
  type MachineFault,
} from "./answer";
import { decodeWith } from "./decode";

describe("an answer", () => {
  test("a done answer says what happened: one that names no field is refused, so a success that says nothing cannot cross the wire, and one that says it was refused is no done answer, so a refusal is never read as a success", () => {
    expect(decodeWith(doneCodec, {})).toEqual({
      kind: "refused",
      why: "value: a done answer must say what happened",
    });
    expect(
      decodeWith(doneCodec, {
        kind: "refused",
        refusal: { kind: { kind: "gone" }, why: "t-moss has ended" },
      }),
    ).toEqual({
      kind: "refused",
      why: "value: a done answer never says it was refused",
    });
    expect(decodeWith(answer, { kind: "done", done: {} }).kind).toBe("refused");
    expect(doneWith(done("sent", "3 files"), "to", "t-quiet-heron")).toEqual({
      sent: "3 files",
      to: "t-quiet-heron",
    } as never);
  });

  test("a queued answer names every ask it waits on by the ids the daemon minted", () => {
    const waiting = {
      kind: "queued",
      condition: {
        waitsFor: "the person to answer",
        on: { kind: "asks", asks: ["ask-7", "ask-8"] },
      },
    };
    expect(decodeWith(answer, waiting)).toEqual({
      kind: "decoded",
      value: waiting,
    } as never);
    expect(
      decodeWith(answer, {
        kind: "queued",
        condition: {
          waitsFor: "the person to answer",
          on: { kind: "ask", ask: "ask-7" },
        },
      }).kind,
    ).toBe("refused");
  });

  test("an answer that is not one of done, queued or refused is refused", () => {
    expect(decodeWith(answer, { kind: "parked", why: "x" }).kind).toBe(
      "refused",
    );
    expect(
      decodeWith(answer, {
        kind: "done",
        done: { a: 1 },
        refusal: { kind: { kind: "gone" }, why: "x" },
      }).kind,
    ).toBe("refused");
    expect(decodeWith(answer, "done").kind).toBe("refused");
    expect(decodeWith(answer, { done: { a: 1 } }).kind).toBe("refused");
  });

  test("a refusal refuses a field it does not name", () => {
    expect(
      decodeWith(answer, {
        kind: "refused",
        refusal: { kind: { kind: "gone" }, why: "ended", hint: "retry" },
      }).kind,
    ).toBe("refused");
  });
});

describe("whose hand", () => {
  test("is the person, a Tendy or Tend, and nothing else: a machine's hand does not decode", () => {
    expect(decodeWith(hand, { kind: "person" })).toEqual({
      kind: "decoded",
      value: { kind: "person" },
    });
    expect(decodeWith(hand, { kind: "tend" })).toEqual({
      kind: "decoded",
      value: { kind: "tend" },
    });
    expect(decodeWith(hand, { kind: "machine", machine: "devbox" }).kind).toBe(
      "refused",
    );
    expect(decodeWith(hand, { kind: "role", role: "reviewer" }).kind).toBe(
      "refused",
    );
    expect(decodeWith(hand, { kind: "tendy" }).kind).toBe("refused");
    expect(decodeWith(hand, { kind: "tendy", tendy: "has space" }).kind).toBe(
      "refused",
    );
    expect(decodeWith(hand, { kind: "person", tendy: "t-a" }).kind).toBe(
      "refused",
    );
  });
});

describe("the one spelling", () => {
  test("a union is the object its type describes, so the serde spelling it once had is refused", () => {
    expect(decodeWith(hand, "person").kind).toBe("refused");
    expect(decodeWith(hand, { machine: "devbox" }).kind).toBe("refused");
    expect(
      decodeWith(answer, { refused: { kind: "gone", why: "x" } }).kind,
    ).toBe("refused");
    expect(decodeWith(machineReason, { reason: "signedOut" }).kind).toBe(
      "refused",
    );
    expect(decodeWith(machineReason, { kind: "signedOut" })).toEqual({
      kind: "decoded",
      value: { kind: "signedOut" },
    });
  });

  test("what a decoder returns is what was sent", () => {
    const sent = {
      kind: "refused",
      refusal: {
        kind: {
          kind: "machine",
          fault: {
            id: "devbox",
            procedure: "x",
            reason: { kind: "refused", why: "no" },
            waited: 3,
          },
        },
        why: "no",
      },
    };
    expect(decodeWith(answer, JSON.parse(JSON.stringify(sent)))).toEqual({
      kind: "decoded",
      value: sent as never,
    });
  });
});

describe("closest", () => {
  test("offers up to three live names, the longest shared start first, ties in the order given", () => {
    expect(
      closest("quiet-hero", [
        "bold-finch",
        "quiet-hare",
        "quiet-heron",
        "quick",
        "calm-otter",
      ]),
    ).toEqual(["quiet-heron", "quiet-hare", "quick"]);
    expect(closest("x", ["a", "b"])).toEqual(["a", "b"]);
    expect(closest("x", [])).toEqual([]);
  });
});

describe("a machine fault", () => {
  const fault = (
    id: string,
    reason: MachineFault["reason"],
    waited: number,
  ): MachineFault => ({ id, procedure: "tendies.say", reason, waited });
  const faults = (id: string) => [
    fault(id, { kind: "signedOut" }, 0),
    fault(id, { kind: "unreachable" }, 1200),
    fault(id, { kind: "refused", why: "the checkout is gone" }, 340),
    fault(id, { kind: "deadline" }, 30000),
  ];

  test("A machine fault's words name that machine as the app names it and never name the procedure or the internal local id", () => {
    faults("devbox").forEach((each) => {
      const words = machineFaultWords(each);
      expect(words).toContain("devbox");
      expect(words).not.toContain("tendies.say");
      expect(words).not.toMatch(/this daemon|this machine|local/i);
    });
    faults("local").forEach((each) => {
      const words = machineFaultWords(each);
      expect(words).toContain("the machine you sit at");
      expect(words).not.toContain("tendies.say");
      expect(words).not.toMatch(/this daemon|this machine|local/i);
    });
    expect(faults("devbox").map((each) => machineFaultWords(each))).toEqual([
      "devbox is signed out, so it could not be reached; sign in to devbox again",
      "the link to devbox is down, so it got no answer",
      "devbox refused it: the checkout is gone",
      "devbox did not answer within 30 s; it may have run",
    ]);
    expect(faults("local").map((each) => machineFaultWords(each))).toEqual([
      "the machine you sit at is signed out, so it could not be reached; sign in to the machine you sit at again",
      "the link to the machine you sit at is down, so it got no answer",
      "the machine you sit at refused it: the checkout is gone",
      "the machine you sit at did not answer within 30 s; it may have run",
    ]);
  });
});
