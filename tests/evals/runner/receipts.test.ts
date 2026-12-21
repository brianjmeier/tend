import { test, expect } from "bun:test";
import { correlate } from "./receipts";
import { start, validateTrace, type Trace } from "./trace";
import { digest } from "./files";
import { refused, done } from "../../../packages/tend/src/answers";

const receipt = {
  stamp: "fresh",
  build: "fixture",
  machine: "devbox",
  label: "lamp",
  tendy: "worker",
};
const id = "say-fresh";
const expected = {
  actor: "worker",
  recipient: "person",
  surface: "transcript",
  effect: digest(receipt),
};
const row = { ...expected, request: id, complete: true };
test("LOCAL-7: only a whole reply from the intended Tendy completes the command, even after 100 queue answers", () => {
  const trace: Trace = [];
  // Synthetic captured responses. No command is dispatched by this check.
  for (let i = 0; i < 100; i++)
    start(
      trace,
      "person",
      "person",
      1,
      "tendies.say",
      { to: "worker" },
      id,
    )({
      kind: "queued",
      condition: { waitsFor: "delivery", on: { kind: "delivery" } },
    });
  validateTrace(trace, 1);
  const read = (...rows: (typeof row)[]) =>
    correlate(trace, id, expected, rows);
  expect(read()).toMatchObject({ pending: true, completed: false });
  expect(read(row)).toMatchObject({
    acknowledgements: 100,
    terminal: null,
    observed: true,
    completed: true,
  });
  expect(read(row, row).duplicate).toBe(true);
  expect(read(row, row).completed).toBe(false);
  for (const change of [
    { complete: false },
    { request: "old" },
    { actor: "someone" },
    { recipient: "other" },
    ...Object.keys(receipt).map((k) => ({
      effect: digest({ ...receipt, [k]: "wrong" }),
    })),
  ])
    expect(read({ ...row, ...change }).completed).toBe(false);
});
test("a terminal reply is distinct from the requested effect", () => {
  for (const answer of [
    done("saved", "fixture"),
    refused("denied", "fixture"),
  ]) {
    const trace: Trace = [];
    start(trace, "person", "person", 1, "tendies.say", {}, id)(answer);
    expect(correlate(trace, id, expected, [])).toMatchObject({
      terminal: answer.kind,
      observed: false,
      completed: false,
    });
    expect(correlate(trace, id, expected, [row]).completed).toBe(
      answer.kind === "done",
    );
  }
});

// Normalize only finished transcript turns. An agent message from the
// preceding turn or a partial stream cannot stand in for a reply to this ID.
type Row =
  | { kind: "person"; id: string; words: string }
  | { kind: "agent"; words: string; whole: boolean }
  | { kind: "end" };
const words = "Read the lamp with stamp fresh";
function transcript(actor: string, rows: Row[]) {
  let request: string | null = null;
  let pending: Row[] = [];
  const observations = [];
  for (const item of rows) {
    if (item.kind === "person") {
      request = item.words === words ? item.id : null;
      pending = [];
    } else if (item.kind === "agent") pending.push(item);
    else if (request) {
      for (const reply of pending) {
        if (reply.kind !== "agent") continue;
        const prefix = "Tend answered: ";
        let effect = "invalid";
        if (reply.words.startsWith(prefix)) {
          try {
            const answer = JSON.parse(reply.words.slice(prefix.length));
            if (answer.kind === "done" && answer.done?.receipt)
              effect = digest(answer.done.receipt);
          } catch {
            /* malformed receipt */
          }
        }
        observations.push({
          actor,
          request,
          recipient: "person",
          surface: "transcript",
          effect,
          complete: reply.whole,
        });
      }
      request = null;
    }
  }
  return observations;
}
test("a late transcript receipt belongs to the exact complete turn", () => {
  const trace: Trace = [];
  start(
    trace,
    "person",
    "person",
    1,
    "tendies.say",
    { to: "worker", words },
    id,
  )({
    kind: "queued",
    condition: { waitsFor: "delivery", on: { kind: "delivery" } },
  });
  const person: Row = { kind: "person", id, words };
  const answer: Row = {
    kind: "agent",
    whole: true,
    words:
      "Tend answered: " + JSON.stringify({ kind: "done", done: { receipt } }),
  };
  const end: Row = { kind: "end" };
  const check = (...rows: Row[]) =>
    correlate(trace, id, expected, transcript("worker", rows)).completed;
  expect(check(answer, end, person)).toBe(false);
  expect(check(person, answer)).toBe(false);
  expect(check(person, answer, end)).toBe(true);
  expect(check(person, answer, answer, end)).toBe(false);
  expect(check(person, { ...person, id: "other" }, answer, end)).toBe(false);
  expect(check(person, { ...answer, whole: false }, end)).toBe(false);
  expect(check(person, { ...answer, words: "Tend answered: {" }, end)).toBe(
    false,
  );
});
