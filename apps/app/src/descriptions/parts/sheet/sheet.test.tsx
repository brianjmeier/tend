import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  drawnFrom,
  drawnPressing,
} from "../../../../test-support/descriptions/seen";
import {
  boxHeightPx,
  computedStyleOf,
  DESKTOP_LIGHT,
  isVisibleIn,
  PHONE_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const SHEET =
  'root = Stack("stack", [Sheet("Opened in place, in Billing rewrite", @Do("close"), [Title("Which ledger?"), Press("The new ledger", "check", @Do("new ledger"))])])';

test("a Sheet is one card over the dimmed window, named at its top, and takes focus onto itself", () => {
  const view = drawnFrom(SHEET);
  const sheet = view.getByRole("dialog", {
    name: "Opened in place, in Billing rewrite",
  });
  expect(sheet.getAttribute("aria-modal")).toBe("true");
  expect(
    within(sheet).getByText("Opened in place, in Billing rewrite"),
  ).toBeTruthy();
  expect(
    within(sheet).getByRole("heading", { name: "Which ledger?" }),
  ).toBeTruthy();
  expect(document.activeElement).toBe(sheet);
});

test("Close, Esc and pressing the dimmed page report what closing does; the presses it holds report their own", () => {
  const pressed: string[] = [];
  const view = drawnPressing(SHEET, ({ what }) => pressed.push(what));
  const sheet = view.getByRole("dialog");
  fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
  fireEvent.keyDown(sheet, { key: "Escape" });
  fireEvent.click(sheet.closest("[data-dimmed]")!);
  fireEvent.click(
    within(sheet).getByRole("button", { name: "The new ledger" }),
  );
  expect(pressed).toEqual(["close", "close", "close", "new ledger"]);
});

test("the keyboard cannot leave an open Sheet", () => {
  const view = drawnFrom(SHEET);
  const sheet = view.getByRole("dialog");
  const presses = within(sheet).getAllByRole("button");
  presses[presses.length - 1]!.focus();
  fireEvent.keyDown(document.activeElement!, { key: "Tab" });
  expect(document.activeElement).toBe(presses[0]!);
  fireEvent.keyDown(document.activeElement!, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(presses[presses.length - 1]!);
});

test("a Sheet's name is its heading, and on a phone it rises from the bottom edge as a sheet with a large Close and no Esc hint", () => {
  const view = drawnFrom(SHEET);
  const sheet = view.getByRole("dialog", {
    name: "Opened in place, in Billing rewrite",
  });
  const close = within(sheet).getByRole("button", { name: "Close" });
  const esc = sheet.querySelector("kbd")!;
  const onPhone = computedStyleOf(sheet, PHONE_LIGHT);
  expect(
    within(sheet).getByRole("heading", {
      level: 2,
      name: "Opened in place, in Billing rewrite",
    }),
  ).toBeTruthy();
  expect([
    onPhone.get("margin-top"),
    onPhone.get("border-bottom-left-radius"),
    onPhone.get("max-width"),
    onPhone.get("padding-bottom"),
  ]).toEqual(["auto", "0", "none", "var(--safe-area-inset-bottom)"]);
  expect([
    boxHeightPx(close, PHONE_LIGHT) >= 44,
    isVisibleIn(esc, PHONE_LIGHT),
    isVisibleIn(esc, DESKTOP_LIGHT),
  ]).toEqual([true, false, true]);
});

test("on the desktop a Sheet stays a centred card, its name quiet above what it holds", () => {
  const view = drawnFrom(SHEET);
  const sheet = view.getByRole("dialog");
  const onDesktop = computedStyleOf(sheet, DESKTOP_LIGHT);
  expect([
    onDesktop.get("margin"),
    onDesktop.get("max-width"),
    onDesktop.has("border-bottom-left-radius"),
  ]).toEqual(["auto", "800px", false]);
});

test("a Sheet balances its name and heading lines so no orphan word is left alone", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Sheet("Opened in place, in Billing rewrite", @Do("close"), [Title("Which ledger do invoices move to?"), Press("The new ledger", "check", @Do("new ledger"))])])',
  );
  const sheet = view.getByRole("dialog");
  const name = within(sheet).getByText("Opened in place, in Billing rewrite");
  const heading = within(sheet).getByRole("heading", {
    name: "Which ledger do invoices move to?",
  });
  expect([
    computedStyleOf(name, PHONE_LIGHT).get("text-wrap"),
    computedStyleOf(heading, PHONE_LIGHT).get("text-wrap"),
  ]).toEqual(["balance", "balance"]);
});

test("all modal OpenUI covers share the bottom edge on touch and keep their desktop placement", () => {
  const cases = [
    [SHEET, "dialog"],
    [
      'root = Stack("stack", [Overlay("Details", @Do("close"), [Text("Ready")])])',
      "dialog",
    ],
    [
      'root = Stack("stack", [Confirm("Keep?", "Keep this.", "Keep", "check", @Do("yes"), @Do("no"))])',
      "alertdialog",
    ],
    [
      'root = Stack("stack", [Combobox("Pick", @Do("close"), [Press("Here", "check", @Do("choose"))])])',
      "dialog",
    ],
  ] as const;
  for (const [text, role] of cases) {
    const view = drawnFrom(text);
    const panel = view.getByRole(role);
    const frame = panel.closest("[data-dimmed]")!;
    const mobile = computedStyleOf(panel, PHONE_LIGHT);
    expect(computedStyleOf(frame, PHONE_LIGHT).get("align-items")).toBe(
      "flex-end",
    );
    expect([
      mobile.get("width"),
      mobile.get("max-height"),
      mobile.get("border-bottom-right-radius"),
    ]).toEqual(["100%", "100%", "0"]);
    expect(
      computedStyleOf(panel, DESKTOP_LIGHT).has("border-bottom-right-radius"),
    ).toBe(false);
    cleanup();
  }
});
