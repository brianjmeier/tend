import { expect, test } from "bun:test";
import { distribution, spans, parameters } from "./scale-worker";

test("timing distributions include the tail and reject missing data", () => {
  expect(distribution([8, 2, 1, 5])).toEqual({
    samples: 4,
    p50: 2,
    p95: 8,
    p99: 8,
    max: 8,
  });
  expect(distribution(Array.from({ length: 100 }, (_, i) => i + 1)).p95).toBe(
    95,
  );
  expect(() => distribution([])).toThrow();
  expect(() => distribution([1, -1])).toThrow();
  expect(() => distribution([Infinity])).toThrow();
});

test("turn spans exclude warmup and refuse damaged timestamps or partial turns", () => {
  const times = [0, 1, 2, 3, 4, 10, 12, 14, 16, 21].map((at) => ({
    at: new Date(at).toISOString(),
  }));
  expect(spans(times)).toEqual([11]);
  expect(() => spans(times.slice(0, -1))).toThrow();
  expect(() => spans([...times.slice(0, -1), times[0]!])).toThrow();
  expect(() => spans([...times.slice(0, -1), { at: "" }])).toThrow();
});

test("unbounded sizes and long runs with tiny fast inputs are refused", () => {
  expect(parameters("100", "60s", undefined)).toEqual({
    count: 100,
    waves: null,
  });
  expect(parameters("10", undefined, undefined)).toEqual({
    count: 10,
    waves: 20,
  });
  for (const [count, waves] of [
    ["10", "60s"],
    ["101", "4"],
    ["0", "4"],
    ["1", "3"],
    ["1", "257"],
    ["1", "4.5"],
  ]) {
    expect(() => parameters(count, waves, undefined)).toThrow();
  }
});
