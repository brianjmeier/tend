import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";

import { qrCodeOf } from "../../../../packages/view/src/qr";
import { QrCode, TOO_LONG_TO_SCAN } from "./qr-code";

afterEach(cleanup);

const LINK = "tend://pair?relay=https%3A%2F%2Frelay.example&code=K7Q2-9XMB";

test("a QR code draws the text as a code to scan, named by its label", () => {
  const view = render(
    <QrCode text={LINK} label="The pairing code, to scan with the phone" />,
  );
  const code = view.getByRole("img", {
    name: "The pairing code, to scan with the phone",
  });
  const dark = qrCodeOf(LINK)!
    .dark.flat()
    .filter((one) => one).length;
  expect(code.querySelector("path")?.getAttribute("d")?.split("M").length).toBe(
    dark + 1,
  );
});

test("a text too long for a code says so in place of the code", () => {
  const view = render(
    <QrCode
      text={`${LINK}&${"x".repeat(400)}`}
      label="The pairing code, to scan with the phone"
    />,
  );
  expect(view.queryByRole("img")).toBeNull();
  expect(view.getByText(TOO_LONG_TO_SCAN)).toBeTruthy();
  expect(TOO_LONG_TO_SCAN).toBe(
    "The link is too long for a code to scan: copy it to the phone instead.",
  );
});
