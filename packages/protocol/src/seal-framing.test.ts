import { describe, expect, test } from "bun:test";

import cases from "./seal-framing-cases.json";
import {
  controlHeadOf,
  decodePlain,
  encodePlainChunk,
  encodePlainControl,
} from "./seal";

const bytesOf = (hex: string): Uint8Array =>
  Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const hexOf = (bytes: Uint8Array): string =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");

describe("the frames inside a seal, judged by the copied cases", () => {
  test("the cases carry every shape", () => {
    expect(cases.plain.map((row) => row.kind)).toEqual(
      expect.arrayContaining(["control", "chunk", "invalid"]),
    );
    expect(cases.controls.length).toBeGreaterThan(3);
  });

  test.each(cases.plain)("plain: $name", (row) => {
    const decoded = decodePlain(bytesOf(row.bytes));
    if (row.kind === "invalid") {
      expect(decoded).toBeNull();
    } else if (row.kind === "control") {
      expect(decoded).toEqual({ kind: "control", text: row.text! });
      expect(hexOf(encodePlainControl(row.text!))).toBe(row.bytes);
    } else {
      expect(
        decoded?.kind === "chunk" ? [decoded.id, hexOf(decoded.data)] : null,
      ).toEqual([row.id!, row.data!]);
      expect(hexOf(encodePlainChunk(row.id!, bytesOf(row.data!)))).toBe(
        row.bytes,
      );
    }
  });

  test.each(cases.controls)("control: $name", (row) => {
    const head = controlHeadOf(row.text);
    expect(head?.t ?? null).toBe(row.t);
    expect(typeof head?.id === "number" ? head.id : null).toBe(row.id);
    if (row.status !== undefined) expect(head?.status).toBe(row.status);
  });
});
