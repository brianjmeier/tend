import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { drawnFrom } from "../../../../test-support/descriptions/seen";
import { TOO_LONG_TO_SCAN } from "../../../kit/qr-code";

afterEach(cleanup);

test("a QrCode draws its text as a code to scan, named by its label", () => {
  const view = drawnFrom(
    'root = Stack("stack", [QrCode("tend://pair?code=K7Q2-9XMB", "The pairing code, to scan with the phone")])',
  );
  expect(
    view.getByRole("img", { name: "The pairing code, to scan with the phone" }),
  ).toBeTruthy();
});

test("a QrCode whose text is too long for a code says so", () => {
  const view = drawnFrom(
    `root = Stack("stack", [QrCode("tend://pair?code=${"x".repeat(400)}", "The pairing code")])`,
  );
  expect(view.getByText(TOO_LONG_TO_SCAN)).toBeTruthy();
});
