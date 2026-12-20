import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a QrCode is a text to scan, named by its label", () => {
  expect(
    said(inStack('QrCode("tend://pair?code=K7Q2", "The pairing code")')),
  ).toEqual([]);
  expect(said(inStack('QrCode("", "The pairing code")'))).toEqual([
    'In root, QrCode "text": Too small: expected string to have >=1 characters',
  ]);
  expect(said(inStack('QrCode("tend://pair?code=K7Q2", "")'))).toEqual([
    'In root, QrCode "label": Too small: expected string to have >=1 characters',
  ]);
});
