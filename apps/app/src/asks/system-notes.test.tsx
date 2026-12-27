import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { Timed } from "../../test-support/descriptions/seen";
import { SectionGroup } from "../descriptions/parts/settingspage/settings-section";
import { FindingContext, useFindingTally } from "../settings/finding";
import { NOTES_ANSWERED_EVENT, systemNotesOf } from "./system-notes";
import {
  NotesBlocked,
  NotificationsRow,
  SystemNotesGiven,
} from "./system-notes-view";

afterEach(cleanup);

const NOTE = { title: "Fixer", body: "Waiting: Which branch?" };

const mac = async (
  first: string,
  kept: string | null = null,
  broken: { readonly listenFail?: boolean } = {},
) => {
  const held = {
    stand: first,
    kept,
    settings: 0,
    settingsFail: false,
    standFail: false,
    noteFail: false,
    listenFail: false,
    storeFail: false,
    ...broken,
  };
  const said: string[] = [];
  const heard = new Set<() => void>();
  const shown = new Set<() => void>();
  const later: ((stand: string) => void)[] = [];
  let slow = false;
  const notes = systemNotesOf(
    {
      invoke: async (command) => {
        if (command === "notifications_settings") {
          if (held.settingsFail) throw new Error("no System Settings");
          held.settings += 1;
          return null;
        }
        if (held.standFail) throw new Error("no answer");
        return slow
          ? new Promise<string>((answer) => later.push(answer))
          : held.stand;
      },
      listen: async (event, listener) => {
        expect(event).toBe(NOTES_ANSWERED_EVENT);
        if (held.listenFail) throw new Error("not heard");
        const one = () => listener(null);
        heard.add(one);
        return () => heard.delete(one);
      },
    },
    {
      read: () => {
        if (held.storeFail) throw new Error("no storage");
        return held.kept;
      },
      write: (text) => {
        if (held.storeFail) throw new Error("no storage");
        held.kept = text;
      },
    },
    (why) => void said.push(why),
  );
  const notifier = notes.over({
    notify: async () => {
      if (held.noteFail || held.stand !== "allowed")
        throw new Error("the note was not shown");
    },
  });
  const send = () =>
    act(() =>
      notifier.notify(NOTE).then(
        () => "shown",
        (error: unknown) => String(error),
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
  const follow = () =>
    act(async () =>
      notes.follow((again) => {
        shown.add(again);
        return () => shown.delete(again);
      }),
    );
  const stop = await follow();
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
  return {
    held,
    notes,
    said,
    send,
    card,
    row,
    press,
    stop,
    follows: () => heard.size + shown.size,
    answered: () => act(async () => heard.forEach((one) => one())),
    comesBack: () => act(async () => shown.forEach((one) => one())),
    slowly: (): typeof later => {
      slow = true;
      return later;
    },
  };
};

test("the row says macOS is asking, and what the person answered as soon as they answer", async () => {
  const { held, row, answered } = await mac("asking");
  expect(row()?.textContent).toContain("macOS is asking you");
  held.stand = "allowed";
  await answered();
  expect(row()?.textContent).toContain("Allowed by macOS");
});

test("the row follows what the person changed in System Settings when they come back", async () => {
  const { held, row, press, comesBack } = await mac("blocked");
  expect(row()?.textContent).toContain("Blocked by macOS");
  await press(row(), /System Settings/);
  expect(held.settings).toBe(1);
  held.stand = "allowed";
  await comesBack();
  expect(row()?.textContent).toContain("Allowed by macOS");
});

test("a window that ends stops following", async () => {
  const { stop, follows } = await mac("blocked");
  expect(follows()).toBe(2);
  await act(async () => stop());
  expect(follows()).toBe(0);
});

test("an older answer that arrives late does not replace a newer one", async () => {
  const { row, comesBack, slowly } = await mac("asking");
  const later = slowly();
  await comesBack();
  await comesBack();
  await act(async () => later[1]!("allowed"));
  await act(async () => later[0]!("blocked"));
  expect(row()?.textContent).toContain("Allowed by macOS");
});

test("a note macOS blocks still reaches its caller as refused, and is told on one card", async () => {
  const { held, send, card, press } = await mac("blocked");
  expect(card()).toBeNull();
  expect(await send()).toBe("Error: the note was not shown");
  expect(card()?.textContent).toContain("macOS blocks Tend’s notifications");
  await press(card(), /System Settings/);
  expect(held.settings).toBe(1);
  expect(card()).toBeNull();
  await send();
  expect(card()).toBeNull();
});

test("a dismissed card stays away, on this device's next start too", async () => {
  const first = await mac("blocked");
  await first.send();
  await first.press(first.card(), /Dismiss/);
  expect(first.card()).toBeNull();
  cleanup();
  const next = await mac("blocked", first.held.kept);
  await next.send();
  expect(next.card()).toBeNull();
});

test("no card while macOS is still asking", async () => {
  const { send, card } = await mac("asking");
  await send();
  expect(card()).toBeNull();
});

test("no card when a note fails while macOS allows them", async () => {
  const { held, send, card } = await mac("allowed");
  held.noteFail = true;
  expect(await send()).toBe("Error: the note was not shown");
  expect(card()).toBeNull();
});

test("the card leaves once the person allows notifications", async () => {
  const { held, send, card, comesBack } = await mac("blocked");
  await send();
  expect(card()).not.toBeNull();
  held.stand = "allowed";
  await comesBack();
  expect(card()).toBeNull();
});

test("System Settings failing to open is said on the card, which stays, and on the row", async () => {
  const { held, send, card, row, press } = await mac("blocked");
  held.settingsFail = true;
  await send();
  await press(card(), /System Settings/);
  expect(card()?.textContent).toContain("no System Settings");
  expect(row()?.querySelector("[role=alert]")?.textContent).toContain(
    "no System Settings",
  );
  expect(held.kept).toBeNull();
});

test("opening System Settings from the row before any note is blocked leaves the card for the first one that is", async () => {
  for (const before of ["allowed", "asking", "blocked"]) {
    const { held, send, card, row, press } = await mac(before);
    await press(row(), /System Settings/);
    held.stand = "blocked";
    await send();
    expect([before, card() !== null]).toEqual([before, true]);
    cleanup();
  }
});

test("a card opens without the reason an earlier press on the row failed", async () => {
  const { held, send, card, row, press } = await mac("blocked");
  held.settingsFail = true;
  await press(row(), /System Settings/);
  await send();
  expect(card()?.textContent).not.toContain("no System Settings");
});

test("no card when a note fails and how macOS stands cannot be read", async () => {
  const { held, send, card } = await mac("blocked");
  held.standFail = true;
  expect(await send()).toBe("Error: the note was not shown");
  expect(card()).toBeNull();
});

test("no card when macOS allows notes again before the look after a blocked one is answered", async () => {
  const { send, card, comesBack, slowly } = await mac("blocked");
  const later = slowly();
  const sent = send();
  while (later.length < 1) await Promise.resolve();
  await comesBack();
  await act(async () => later[1]!("allowed"));
  await act(async () => later[0]!("blocked"));
  await sent;
  expect(card()).toBeNull();
});

test("the row still says how macOS stands when its answer cannot be heard", async () => {
  const { said, row } = await mac("blocked", null, { listenFail: true });
  expect(row()?.textContent).toContain("Blocked by macOS");
  expect(said).toEqual(["Could not hear when macOS is answered"]);
});

test("with storage that throws, the caller still hears why, and a dismissed card stays away while Tend runs", async () => {
  const { held, said, send, card, press } = await mac("blocked");
  held.storeFail = true;
  expect(await send()).toBe("Error: the note was not shown");
  await press(card(), /Dismiss/);
  await send();
  expect(card()).toBeNull();
  expect(said).toEqual([
    "Could not read whether blocked notifications were told",
    "Could not keep that blocked notifications were told",
  ]);
});

test("an answer the page does not know, or none, hides the row and is logged", async () => {
  const { held, said, row, comesBack } = await mac("allowed");
  held.stand = "maybe";
  await comesBack();
  expect(row()).toBeNull();
  held.stand = "allowed";
  await comesBack();
  expect(row()).not.toBeNull();
  held.standFail = true;
  await comesBack();
  expect(row()).toBeNull();
  expect(said).toHaveLength(2);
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
  const { notes } = await mac("blocked");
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
