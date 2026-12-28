import "../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { playedScene } from "../test-support/scene";
import { DESK_SCREENS, heldScreens } from "../test-support/screens";
import { BRING } from "./bring";

afterEach(cleanup);

const programsSetting = (): HTMLElement =>
  document.querySelector<HTMLElement>('[data-setting="programs"]')!;

const programRows = (): readonly string[] =>
  [...document.querySelectorAll("[data-program]")].map(
    (row) => row.getAttribute("data-program") ?? "",
  );

const accountRows = (): readonly string[] =>
  [...document.querySelectorAll("[data-account-row]")].map(
    (row) => row.getAttribute("data-account-row") ?? "",
  );

const opened = async () => {
  const shown = playedScene(BRING, DESK_SCREENS);
  await act(async () => shown.clock.advance(BRING.steps[0]!.at));
  await waitFor(() => expect(programsSetting()).not.toBeNull());
  return shown;
};

describe("the bring scene on the landing page", () => {
  test("Settings opens on Programs and accounts: each program a row with what it offers, and each one's sign-ins under Accounts", async () => {
    const { unscripted } = await opened();
    await waitFor(() =>
      expect(
        within(
          document.querySelector<HTMLElement>('[data-program="claude"]')!,
        ).getByRole("status").textContent,
      ).toBe("3 models"),
    );
    expect(document.querySelector("[data-your-folder]")).toBeNull();
    for (const name of programRows()) {
      const opener = document.querySelector(
        `[data-program-row="${name}"] [aria-expanded]:not([aria-haspopup])`,
      )!;
      await act(async () => void fireEvent.click(opener));
    }
    await waitFor(() =>
      expect(accountRows()).toEqual(["claude/work", "pi/deepseek"]),
    );
    expect([programRows(), unscripted]).toEqual([["claude", "pi"], []]);
  });

  test("Add a program lists what Tend found on the machine, and one press adds OpenCode", async () => {
    const { unscripted } = await opened();
    await act(
      async () =>
        void fireEvent.click(
          within(programsSetting()).getByRole("button", {
            name: "Add a program",
          }),
        ),
    );
    const offers = await waitFor(() =>
      document.querySelector<HTMLElement>(
        '[role="group"][aria-label="Add a program"] [data-offer="local:opencode"]',
      )!,
    );
    await act(
      async () =>
        void fireEvent.click(
          within(offers).getByRole("button", { name: /Add OpenCode/ }),
        ),
    );
    await waitFor(() =>
      expect(programRows()).toEqual(["claude", "pi", "opencode"]),
    );
    expect(unscripted).toEqual([]);
  });
});

test("the phone opens Models and accounts with the programs it found", async () => {
  const { playing } = playedScene(BRING, heldScreens("phone", "one"));
  await waitFor(() =>
    expect(document.querySelector("[data-shell-body]")).not.toBeNull(),
  );
  await act(async () => playing.hurried());
  expect(programRows()).toEqual(["claude", "pi"]);
});
