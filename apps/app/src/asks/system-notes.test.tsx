import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { Timed } from "../../test-support/descriptions/seen";
import { SectionGroup } from "../descriptions/parts/settingspage/settings-section";
import { FindingContext, useFindingTally } from "../settings/finding";
import { systemNotesOf } from "./system-notes";
import {
  NotesBlocked,
  NotificationsRow,
  SystemNotesGiven,
} from "./system-notes-view";

afterEach(cleanup);

const NOTE = { title: "Fixer", body: "Waiting: Which branch?" };

const mac = (first: string, kept: string | null = null) => {
  const held = { stand: first, kept, settings: 0, settingsFail: false };
  const said: string[] = [];
  const notes = systemNotesOf(
    async (command) => {
      if (command === "notifications_stand") return held.stand;
      if (held.settingsFail) throw new Error("no System Settings");
      held.settings += 1;
      return null;
    },
    {
      read: () => held.kept,
      write: (text) => {
        held.kept = text;
      },
    },
    (why) => void said.push(why),
  );
  const notifier = notes.over({
    notify: async () => {
      if (held.stand !== "allowed") throw new Error("macOS did not show it");
    },
  });
  const send = () =>
    act(() =>
      notifier.notify(NOTE).then(
        () => "shown",
        () => "refused",
      ),
    );
  const view = render(
    <Timed>
      <SystemNotesGiven.Provider value={notes}>
        <NotificationsRow />
        <NotesBlocked still />
      </SystemNotesGiven.Provider>
    </Timed>,
  );
  const card = () => view.container.querySelector("[data-notes-blocked]");
  const row = () => view.container.querySelector("[data-notes-row]");
  const press = (within: Element | null, name: RegExp) =>
    act(async () => {
      const found = [...(within?.querySelectorAll("button") ?? [])].find(
        (one) =>
          name.test(one.getAttribute("aria-label") ?? one.textContent ?? ""),
      );
      if (found === undefined) throw new Error(`no press named ${name}`);
      fireEvent.click(found);
    });
  return { held, notes, said, send, card, row, press };
};

test("Settings says how macOS stands, and follows it when the person comes back from System Settings", async () => {
  const { held, notes, row, press } = mac("asking");
  expect(row()).toBeNull();
  await act(notes.look);
  expect(row()?.textContent).toContain("macOS is asking you");
  held.stand = "blocked";
  await act(notes.look);
  expect(row()?.textContent).toContain("Blocked by macOS");
  await press(row(), /System Settings/);
  expect(held.settings).toBe(1);
  held.stand = "allowed";
  await act(notes.look);
  expect(row()?.textContent).toContain("Allowed by macOS");
});

test("a note macOS blocks still reaches its caller as refused, and is told on one card", async () => {
  const { held, send, card, press } = mac("blocked");
  expect(card()).toBeNull();
  expect(await send()).toBe("refused");
  expect(card()?.textContent).toContain("macOS blocks Tend’s notifications");
  await press(card(), /System Settings/);
  expect(held.settings).toBe(1);
  expect(card()).toBeNull();
  await send();
  expect(card()).toBeNull();
});

test("a dismissed card stays away, on this device's next start too", async () => {
  const first = mac("blocked");
  await first.send();
  await first.press(first.card(), /Dismiss/);
  expect(first.card()).toBeNull();
  cleanup();
  const next = mac("blocked", first.held.kept);
  await next.send();
  expect(next.card()).toBeNull();
});

test("no card while macOS is still asking, nor when a note failed for another reason", async () => {
  const { held, send, card } = mac("asking");
  await send();
  expect(card()).toBeNull();
  held.stand = "allowed";
  expect(await send()).toBe("shown");
  expect(card()).toBeNull();
});

test("the card leaves once the person allows notifications", async () => {
  const { held, notes, send, card } = mac("blocked");
  await send();
  expect(card()).not.toBeNull();
  held.stand = "allowed";
  await act(notes.look);
  expect(card()).toBeNull();
});

test("System Settings failing to open is said on the row", async () => {
  const { held, notes, row, press } = mac("blocked");
  held.settingsFail = true;
  await act(notes.look);
  await press(row(), /System Settings/);
  expect(row()?.querySelector("[role=alert]")?.textContent).toContain(
    "no System Settings",
  );
});

test("an answer the page does not know hides the row and is logged", async () => {
  const { notes, said, row } = mac("maybe");
  await act(notes.look);
  expect(row()).toBeNull();
  expect(said).toHaveLength(1);
});

function Searched({ find }: { readonly find: string }) {
  const { within } = useFindingTally(find);
  return (
    <FindingContext.Provider value={within}>
      <SectionGroup name="Look and keys" finds={[]} note={null}>
        <NotificationsRow />
      </SectionGroup>
    </FindingContext.Provider>
  );
}

test("Search settings finds the row by its name, and only where macOS decides", async () => {
  const { notes } = mac("blocked");
  await act(notes.look);
  const shown = (find: string, given: typeof notes | null): boolean => {
    const { container, unmount } = render(
      <Timed>
        <SystemNotesGiven.Provider value={given}>
          <Searched find={find} />
        </SystemNotesGiven.Provider>
      </Timed>,
    );
    const seen = container.querySelector("section")?.hidden === false;
    unmount();
    return seen;
  };
  expect([
    shown("notifications", notes),
    shown("alerts", notes),
    shown("keyboard", notes),
    shown("notifications", null),
  ]).toEqual([true, true, false, false]);
});
