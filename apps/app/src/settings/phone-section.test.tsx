import { ringOf } from "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import { refusal } from "../../../../packages/client/src/index";
import type { Answer, Json } from "../../../../packages/protocol/src/index";
import type {
  CodeEnded,
  PhoneDevice,
  PhoneLine,
  PhoneShown,
} from "../../../../packages/protocol/src/phone";
import { manualClock } from "../../../../packages/world/src/fake";
import { TimersContext } from "../kit/timers";
import { answered, fakeClient } from "../../../../packages/client/src/fake";
import {
  PHONE_EVERY_MS,
  PhoneSection,
  phoneCalls,
  type Copy,
  type PhoneCalls,
} from "./phone-section";
import { RELAY_IN_THE_CLEAR } from "../../../../packages/protocol/src/phone";
import {
  PAIR_HELD,
  PAIRING_CONNECTING,
  PAIRING_ELSEWHERE,
  RELAY_ELSEWHERE,
  RELAY_HTTPS,
  RELAY_SHOWN,
  relayOnlyHereOf,
  RELAY_UNSET,
} from "../../../../packages/view/src/phone";
import { WordsContext, type Words } from "../transcript/markdown";
import { chooseIn } from "../../test-support/menus";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";
import { VisibilityContext } from "../transcript/visibility";
import { fakeVisibility } from "../../test-support/visibility";

afterEach(cleanup);

const NOW = Date.parse("2026-11-23T10:00:00.000Z");
const LINK =
  "tend://pair?relay=http%3A%2F%2F127.0.0.1%3A8787&route=abcdefghijklmnopqrstuvwxyz&code=ABCD2345&seal=abcdefghijklmnopqrstuvwxyz234567";
const PHONE: PhoneDevice = {
  id: "devicefingerprintabcdefghijklmno",
  name: "Rowan's phone",
  paired: "2026-11-21T10:00:00.000Z",
  seen: "2026-11-23T09:57:00.000Z",
};

const done = (said: string): Answer => ({
  kind: "done",
  done: { [said]: true } as never,
});

const LOCAL_RELAY = "http://127.0.0.1:8080";

const keptPhone = (
  line: PhoneLine,
  devices: readonly PhoneDevice[],
  copy: Copy,
  relay = "http://127.0.0.1:8787",
) => {
  let shown: PhoneShown = {
    on: line.kind !== "off",
    relay,
    line,
    devices,
    pairing: null,
    ended: null,
    ask: null,
    relayHere: { kind: "off" },
  };
  const sent: string[] = [];
  const calls: PhoneCalls = {
    state: async () => shown,
    write: async (id: string, value: Json) => {
      sent.push(`write ${id} ${JSON.stringify(value)}`);
      if (id === "phone.on")
        shown = {
          ...shown,
          on: value === "on",
          line: value === "on" ? { kind: "up" } : { kind: "off" },
        };
      else if (id === "phone.relay-here")
        shown = {
          ...shown,
          relayHere:
            value === "on"
              ? { kind: "listening", url: LOCAL_RELAY }
              : { kind: "off" },
        };
      else shown = { ...shown, relay: String(value) };
      return done("written");
    },
    pair: async () => {
      sent.push("pair");
      const pairing = {
        code: "ABCD2345",
        link: LINK,
        ends: "2026-11-23T10:10:00.000Z",
      };
      shown = { ...shown, pairing };
      return pairing;
    },
    revoke: async (device) => {
      sent.push(`revoke ${device}`);
      shown = {
        ...shown,
        devices: shown.devices.filter((one) => one.id !== device),
      };
      return done("revoked");
    },
    rekey: async () => {
      sent.push("rekey");
      shown = { ...shown, devices: [] };
      return done("rekeyed");
    },
    copy,
  };
  return { calls, sent };
};

const copied: string[] = [];
const CLIPBOARD: Copy = async (text) => void copied.push(text);

const opened: string[] = [];

const WORDS: Words = {
  open: (url) => void opened.push(url),
  copy: async (text) => void copied.push(text),
  file: async () => ({ kind: "opened" }),
  notice: () => {},
  tendies: NO_TENDY_REFS,
  machine: null,
};

const shownWith = async (
  calls: PhoneCalls,
  machine = "local",
  name = "this machine",
  clock = manualClock(NOW),
) =>
  act(async () =>
    render(
      <WordsContext.Provider value={WORDS}>
        <TimersContext.Provider value={clock}>
          <VisibilityContext.Provider value={fakeVisibility()}>
            <PhoneSection
              calls={calls}
              machine={machine}
              name={name}
              now={NOW}
            />
          </VisibilityContext.Provider>
        </TimersContext.Provider>
      </WordsContext.Provider>,
    ),
  );

const ONLY_HERE = relayOnlyHereOf("this machine");

const press = (element: HTMLElement): Promise<void> =>
  act(async () => void fireEvent.click(element));

describe("the phone under a machine in settings", () => {
  test("a line that says more than the switch is shown while the switch reads off", async () => {
    const { calls } = keptPhone(
      { kind: "failed", why: "the disk is full" },
      [],
      CLIPBOARD,
    );
    const view = await shownWith({
      ...calls,
      state: async () => ({
        ...((await calls.state()) as PhoneShown),
        on: false,
      }),
    });
    expect([
      view
        .getByRole("switch", { name: "A phone reaches this machine" })
        .getAttribute("aria-checked"),
      view
        .getByText(/could not start: the disk is full/)
        .textContent?.startsWith("The phone could not start"),
    ]).toEqual(["false", true]);
  });

  test("off, its switch alone says so, offers no code to scan, and its switch turned on writes the machine's setting", async () => {
    const { calls, sent } = keptPhone({ kind: "off" }, [], CLIPBOARD);
    const view = await shownWith(calls);
    const flip = view.getByRole("switch", {
      name: "A phone reaches this machine",
    });
    expect([
      view.queryByText("The phone is off."),
      flip.getAttribute("aria-checked"),
      view.queryByRole("img"),
      view.queryByRole("button", { name: "Pair a phone" }),
    ]).toEqual([null, "false", null, null]);
    const was = flip.getAttribute("aria-checked");
    await press(flip);
    expect([
      was,
      sent,
      view.getByText("Waiting for a phone.").textContent,
    ]).toEqual(["false", ['write phone.on "on"'], "Waiting for a phone."]);
  });

  test("under devbox's group, both switches and the relay's advice name devbox, never this machine", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "");
    const view = await shownWith(calls, "devbox", "devbox");
    expect([
      view
        .getByRole("switch", { name: "A phone reaches devbox" })
        .getAttribute("aria-checked"),
      view
        .getByRole("switch", { name: "Run a relay on devbox" })
        .getAttribute("aria-checked"),
      view.getByText(RELAY_UNSET).textContent,
      view.container.textContent?.includes("this machine"),
    ]).toEqual([
      "true",
      "false",
      "Write the address of a relay you run elsewhere, or turn the relay on above.",
      false,
    ]);
  });

  test("the relay's address field draws the app's one focus ring and nothing takes it off", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD);
    const view = await shownWith(calls);
    expect(ringOf(view.getByLabelText("The relay's address"))).toEqual([
      [],
      false,
    ]);
  });

  test("a relay's address typed and saved is written to the machine", async () => {
    const { calls, sent } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD);
    const view = await shownWith(calls);
    const field = view.getByLabelText("The relay's address");
    await act(
      async () =>
        void fireEvent.change(field, {
          target: { value: " https://relay.example " },
        }),
    );
    await press(view.getByRole("button", { name: "Save" }));
    expect([view.getByText("No relay is set.").textContent, sent]).toEqual([
      "No relay is set.",
      ['write phone.relay "https://relay.example"'],
    ]);
  });

  test("with no relay written, beside the address it says Tend runs none, to run one here or write another's address, and https only, with no line to copy", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "");
    const view = await shownWith(calls);
    const relay = within(
      view.container.querySelector("[data-phone-relay]") as HTMLElement,
    );
    const said = [RELAY_UNSET, RELAY_HTTPS].map(
      (words) => relay.getByText(words).textContent,
    );
    expect([
      said,
      view.container.querySelector("[data-code-line]"),
      view.getAllByText("No relay is set.").length,
      view.container.textContent?.includes("repository"),
    ]).toEqual([[RELAY_UNSET, RELAY_HTTPS], null, 1, false]);
  });

  test("Run a relay on this machine turned on writes the machine's setting, says where the relay listens, leaves the address as written, and says only this computer reaches it", async () => {
    const { calls, sent } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "");
    const view = await shownWith(calls);
    await press(
      view.getByRole("switch", { name: "Run a relay on this machine" }),
    );
    const relay = within(
      view.container.querySelector("[data-phone-relay]") as HTMLElement,
    );
    expect([
      sent,
      view
        .getByRole("switch", { name: "Run a relay on this machine" })
        .getAttribute("aria-checked"),
      view.getByText(`The relay listens at ${LOCAL_RELAY}.`).textContent,
      (view.getByLabelText("The relay's address") as HTMLInputElement).value,
      relay.getByText(ONLY_HERE).textContent,
      relay.getByText(RELAY_HTTPS).textContent,
      relay.queryByText(RELAY_UNSET),
    ]).toEqual([
      ['write phone.relay-here "on"'],
      "true",
      `The relay listens at ${LOCAL_RELAY}.`,
      "",
      ONLY_HERE,
      RELAY_HTTPS,
      null,
    ]);
  });

  test("a relay on this machine that stopped says why and how to start it again", async () => {
    const { calls } = keptPhone(
      { kind: "dialling", attempt: 2, why: "connection refused" },
      [],
      CLIPBOARD,
      "",
    );
    const view = await shownWith({
      ...calls,
      state: async () => ({
        ...((await calls.state()) as PhoneShown),
        relayHere: {
          kind: "stopped",
          why: "could not listen on 127.0.0.1:8080: Failed to start server. Is port 8080 in use?",
        },
      }),
    });
    expect(view.getByText(/^The relay stopped:/).textContent).toBe(
      "The relay stopped: could not listen on 127.0.0.1:8080: Failed to start server. Is port 8080 in use? Turn it off and on again to start it.",
    );
  });

  test("the relay's switch writes to the machine the section is about", async () => {
    const shownOn: PhoneShown = {
      on: false,
      relay: "",
      line: { kind: "off" },
      devices: [],
      pairing: null,
      ended: null,
      ask: null,
      relayHere: { kind: "off" },
    };
    const client = fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: {
        "phone.state": () => answered(shownOn),
        "settings.writeOn": () => answered(done("written")),
      },
    });
    const there = await shownWith(
      phoneCalls(client.call, "devbox", CLIPBOARD),
      "devbox",
      "devbox",
    );
    await press(there.getByRole("switch", { name: "Run a relay on devbox" }));
    expect(
      client.calls
        .filter((one) => one.name === "settings.writeOn")
        .map((one) => one.input),
    ).toEqual([
      { machine: "devbox", id: "phone.relay-here", path: [], value: "on" },
    ]);
  });

  test("How to run a relay opens the instructions inside the app, the README's own sections and where the routes that need the repository are, opens nothing outside, and closes", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "");
    const view = await shownWith(calls);
    const before = opened.length;
    await press(
      within(
        view.container.querySelector("[data-phone-relay]") as HTMLElement,
      ).getByRole("button", { name: "How to run a relay" }),
    );
    const sheet = within(
      view.getByRole("dialog", { name: "How to run a relay" }),
    );
    const headings = sheet
      .getAllByRole("heading")
      .map((one) => one.textContent);
    const shown = [
      headings.filter((heading) => RELAY_SHOWN.some((one) => heading === one)),
      sheet.getByText(RELAY_ELSEWHERE).textContent,
      sheet.getByText("tailscale serve --bg 8080").textContent,
      opened.length - before,
    ];
    await press(sheet.getByRole("button", { name: "Close" }));
    expect([shown, view.queryByRole("dialog")]).toEqual([
      [[...RELAY_SHOWN], RELAY_ELSEWHERE, "tailscale serve --bg 8080", 0],
      null,
    ]);
  });

  test("Escape closes the instructions and stops there, so nothing around Settings hears it, and Settings stays open", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "");
    const view = await shownWith(calls);
    const heard: string[] = [];
    const hear = (event: KeyboardEvent): void => void heard.push(event.key);
    window.addEventListener("keydown", hear);
    await press(view.getByRole("button", { name: "How to run a relay" }));
    await act(
      async () =>
        void fireEvent.keyDown(
          view.getByRole("dialog", { name: "How to run a relay" }),
          { key: "Escape" },
        ),
    );
    window.removeEventListener("keydown", hear);
    expect([
      view.queryByRole("dialog"),
      heard,
      view.getByLabelText("The relay's address").tagName,
    ]).toEqual([null, [], "INPUT"]);
  });

  test("a press on the backdrop closes the instructions and Settings stays open, and a press inside the sheet keeps it open", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "");
    const view = await shownWith(calls);
    await press(view.getByRole("button", { name: "How to run a relay" }));
    const sheet = view.getByRole("dialog", { name: "How to run a relay" });
    await press(sheet);
    const keptOpen =
      view.queryByRole("dialog", { name: "How to run a relay" }) !== null;
    await press(sheet.parentElement as HTMLElement);
    expect([
      keptOpen,
      view.queryByRole("dialog"),
      view.getByLabelText("The relay's address").tagName,
    ]).toEqual([true, null, "INPUT"]);
  });

  test("with a relay written and dialled, nothing about running one is shown: no line, no press", async () => {
    const { calls } = keptPhone(
      { kind: "up" },
      [],
      CLIPBOARD,
      "https://relay.example",
    );
    const view = await shownWith(calls);
    expect([
      view.container.querySelector("[data-phone-runs] [data-code-line] code"),
      view.queryByText(RELAY_UNSET),
      view.queryByRole("button", { name: "How to run a relay" }),
      view.getByText("Waiting for a phone.").textContent,
    ]).toEqual([null, null, null, "Waiting for a phone."]);
  });

  test("off with no relay written, only its switch says it is off, and the relay's advice is still there to follow", async () => {
    const { calls } = keptPhone({ kind: "off" }, [], CLIPBOARD, "");
    const view = await shownWith(calls);
    const relay = within(
      view.container.querySelector("[data-phone-relay]") as HTMLElement,
    );
    expect([
      view.queryByText("The phone is off."),
      relay.getByText(RELAY_UNSET).textContent,
      relay.getByRole("button", { name: "How to run a relay" }).textContent,
    ]).toEqual([null, RELAY_UNSET, "How to run a relay"]);
  });

  test("an address the machine refuses as it is saved is said beside it, with the two ways to give a relay https and the press to the instructions", async () => {
    const { calls, sent } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD, "");
    const refusing: PhoneCalls = {
      ...calls,
      write: async (id, value) =>
        id === "phone.relay"
          ? refusal("invalid", RELAY_IN_THE_CLEAR)
          : calls.write(id, value),
    };
    const view = await shownWith(refusing);
    await act(
      async () =>
        void fireEvent.change(view.getByLabelText("The relay's address"), {
          target: { value: "http://192.168.1.20:8080" },
        }),
    );
    await press(view.getByRole("button", { name: "Save" }));
    const relay = within(
      view.container.querySelector("[data-phone-relay]") as HTMLElement,
    );
    expect([
      relay.getByRole("alert").textContent,
      relay.getByText(RELAY_HTTPS).textContent,
      relay.getByRole("button", { name: "How to run a relay" }).textContent,
      sent,
    ]).toEqual([RELAY_IN_THE_CLEAR, RELAY_HTTPS, "How to run a relay", []]);
  });

  test("a kept address the machine will not dial is said beside it and not above, with the two ways to give a relay https", async () => {
    const { calls } = keptPhone(
      { kind: "unusable-relay", why: RELAY_IN_THE_CLEAR },
      [],
      CLIPBOARD,
      "http://192.168.1.20:8080",
    );
    const view = await shownWith(calls);
    const relay = within(
      view.container.querySelector("[data-phone-relay]") as HTMLElement,
    );
    const words = `The relay's address is kept but not dialled: ${RELAY_IN_THE_CLEAR}`;
    expect([
      relay.getByRole("alert").textContent,
      relay.getByText(RELAY_HTTPS).textContent,
      view.getAllByText(words).length,
    ]).toEqual([words, RELAY_HTTPS, 1]);
  });

  test("while the relay dialled is one only this machine reaches, Pair a phone is there but held, saying why, and writing the relay's https address frees it", async () => {
    const { calls } = keptPhone({ kind: "up" }, [], CLIPBOARD, "");
    const view = await shownWith({
      ...calls,
      state: async () => ({
        ...((await calls.state()) as PhoneShown),
        relayHere: { kind: "listening", url: LOCAL_RELAY },
      }),
    });
    const held = view.getByRole("button", { name: "Pair a phone" });
    const why = [
      held.hasAttribute("disabled"),
      held.getAttribute("aria-describedby") === null
        ? null
        : document.getElementById(held.getAttribute("aria-describedby")!)
            ?.textContent,
    ];
    const field = view.getByLabelText(
      "The relay's address",
    ) as HTMLInputElement;
    await act(
      async () =>
        void fireEvent.change(field, {
          target: { value: "https://relay.example" },
        }),
    );
    await act(async () => void fireEvent.keyDown(field, { key: "Enter" }));
    const freed = view.getByRole("button", { name: "Pair a phone" });
    expect([
      why,
      freed.hasAttribute("disabled"),
      view.queryByText(PAIR_HELD),
    ]).toEqual([[true, PAIR_HELD], false, null]);
  });

  test("pairing shows a code to scan beside the code in two groups of four, who scans it, how long it works, and copies the link", async () => {
    const { calls, sent } = keptPhone(
      { kind: "up" },
      [],
      CLIPBOARD,
      "https://relay.example",
    );
    const view = await shownWith(calls);
    await press(view.getByRole("button", { name: "Pair a phone" }));
    const pairing = view.container.querySelector(
      "[data-phone-pairing]",
    ) as HTMLElement;
    await press(within(pairing).getByRole("button", { name: "Copy the link" }));
    expect([
      sent,
      within(pairing)
        .getByRole("img", { name: "The pairing code, to scan with the phone" })
        .getAttribute("data-scan"),
      within(pairing).getByText(PAIRING_ELSEWHERE).textContent,
      pairing.querySelector("[data-phone-code]")?.textContent,
      within(pairing).getByText("The code works for 10 more minutes.")
        .textContent,
      within(pairing).queryByText(PAIRING_CONNECTING),
      copied.at(-1),
      within(pairing).getByText("Copied.").textContent,
      view.getByRole("button", { name: "A new pairing code" }).textContent,
    ]).toEqual([
      ["pair"],
      "8",
      PAIRING_ELSEWHERE,
      "ABCD 2345",
      "The code works for 10 more minutes.",
      null,
      LINK,
      "Copied.",
      "A new pairing code",
    ]);
  });

  test("the code is drawn from the press's own answer at once, with no second reading and no wait for the next tick", async () => {
    const { calls } = keptPhone(
      { kind: "up" },
      [],
      CLIPBOARD,
      "https://relay.example",
    );
    let readings = 0;
    const clock = manualClock(NOW);
    const view = await shownWith(
      {
        ...calls,
        state: async () => (
          (readings += 1),
          { ...((await calls.state()) as PhoneShown), pairing: null }
        ),
      },
      "local",
      "this machine",
      clock,
    );
    const before = readings;
    await press(view.getByRole("button", { name: "Pair a phone" }));
    expect([
      before,
      readings,
      view.container.querySelector("[data-phone-code]")?.textContent,
    ]).toEqual([1, 1, "ABCD 2345"]);
  });

  test("a reading asked before the press that lands after it does not take the code away", async () => {
    const { calls } = keptPhone(
      { kind: "up" },
      [],
      CLIPBOARD,
      "https://relay.example",
    );
    const clock = manualClock(NOW);
    const late: ((shown: PhoneShown) => void)[] = [];
    let readings = 0;
    const state = async (): Promise<PhoneShown> => {
      readings += 1;
      const shown = (await calls.state()) as PhoneShown;
      if (readings === 1) return shown;
      return new Promise<PhoneShown>(
        (answer) => void late.push(() => answer({ ...shown, pairing: null })),
      );
    };
    const view = await shownWith(
      { ...calls, state },
      "local",
      "this machine",
      clock,
    );
    await act(async () => clock.advance(PHONE_EVERY_MS));
    await press(view.getByRole("button", { name: "Pair a phone" }));
    await act(async () => late.forEach((answer) => answer({} as PhoneShown)));
    expect([
      readings,
      view.container.querySelector("[data-phone-code]")?.textContent,
    ]).toEqual([2, "ABCD 2345"]);
  });

  test("while the relay is still dialling, Pair a phone is there and its code shows at once, saying the line is still connecting", async () => {
    const { calls, sent } = keptPhone(
      { kind: "dialling", attempt: 1, why: null },
      [],
      CLIPBOARD,
      "https://relay.example",
    );
    const view = await shownWith(calls);
    await press(view.getByRole("button", { name: "Pair a phone" }));
    const pairing = view.container.querySelector(
      "[data-phone-pairing]",
    ) as HTMLElement;
    expect([
      sent,
      pairing.querySelector("[data-phone-code]")?.textContent,
      within(pairing).getByText(PAIRING_CONNECTING).textContent,
      within(pairing)
        .getByRole("img", { name: "The pairing code, to scan with the phone" })
        .getAttribute("data-scan"),
    ]).toEqual([["pair"], "ABCD 2345", PAIRING_CONNECTING, "8"]);
  });

  test("a press the machine refuses says why and draws no code", async () => {
    const { calls } = keptPhone(
      { kind: "dialling", attempt: 1, why: null },
      [],
      CLIPBOARD,
      "https://relay.example",
    );
    const view = await shownWith({
      ...calls,
      pair: async () =>
        refusal("invalid", "the phone is not dialling the relay yet"),
    });
    await press(view.getByRole("button", { name: "Pair a phone" }));
    expect([
      view.getByRole("alert").textContent,
      view.container.querySelector("[data-phone-pairing]"),
    ]).toEqual(["the phone is not dialling the relay yet", null]);
  });

  test("a code that ended says how where the code was, and the press beside it makes a new one", async () => {
    const { calls, sent } = keptPhone(
      { kind: "up" },
      [],
      CLIPBOARD,
      "https://relay.example",
    );
    let ended: CodeEnded | null = { kind: "spent", tries: 5 };
    const endedCalls: PhoneCalls = {
      ...calls,
      state: async () => ({ ...((await calls.state()) as PhoneShown), ended }),
      pair: async () => {
        ended = null;
        return calls.pair();
      },
    };
    const view = await shownWith(endedCalls);
    const place = view.container.querySelector(
      "[data-phone-ended]",
    ) as HTMLElement;
    const before = [
      within(place).getByText(
        "Someone tried the last code 5 times without the right letters, so it stopped working and they were not let in.",
      ).textContent,
      view.queryAllByRole("button", { name: /pair/i }).length,
    ];
    await press(
      within(place).getByRole("button", { name: "A new pairing code" }),
    );
    expect([
      before,
      sent,
      view.container.querySelector("[data-phone-ended]"),
      view.container.querySelector("[data-phone-code]")?.textContent,
    ]).toEqual([
      [
        "Someone tried the last code 5 times without the right letters, so it stopped working and they were not let in.",
        1,
      ],
      ["pair"],
      null,
      "ABCD 2345",
    ]);
  });

  test("a paired phone is one row saying what it watches and when it was last seen, with paired as its status, and the phone's own settings fold closed under one row once it is set up", async () => {
    const { calls } = keptPhone(
      { kind: "up" },
      [PHONE],
      CLIPBOARD,
      "https://relay.example",
    );
    const view = await shownWith(calls);
    const row = view.container.querySelector<HTMLElement>(
      `[data-phone-device="${PHONE.id}"]`,
    )!;
    const fold = view.container.querySelector<HTMLDetailsElement>(
      "details[data-phone-setup]",
    )!;
    const relay = view.getByLabelText("The relay's address");
    expect([
      within(row).getByText("Rowan's phone") !== null,
      row.querySelector("[data-row-sub]")?.textContent,
      row.querySelector("[data-status]")?.textContent,
      fold.open,
      fold.querySelector("summary")?.textContent,
      relay.closest("details") === fold,
      row.closest("details"),
    ]).toEqual([
      true,
      "Watches and answers this machine · last seen 3m ago",
      "paired",
      false,
      "Reach this machine from a phoneon",
      true,
      null,
    ]);
    await press(fold.querySelector("summary")!);
    expect(fold.open).toBe(true);
  });

  test("off, the phone's settings fold closed, and while it is being set up they stand open", async () => {
    const off = await shownWith(
      keptPhone({ kind: "off" }, [], CLIPBOARD).calls,
    );
    const closed = off.container.querySelector<HTMLDetailsElement>(
      "details[data-phone-setup]",
    )!.open;
    cleanup();
    const waiting = await shownWith(
      keptPhone({ kind: "up" }, [], CLIPBOARD, "https://relay.example").calls,
    );
    expect([
      closed,
      waiting.container.querySelector<HTMLDetailsElement>(
        "details[data-phone-setup]",
      )!.open,
    ]).toEqual([false, true]);
  });

  test("a phone is unpaired from its row's menu only after a confirmation, and keeping it sends nothing", async () => {
    const { calls, sent } = keptPhone({ kind: "up" }, [PHONE], CLIPBOARD);
    const view = await shownWith(calls);
    const row = view.container.querySelector(
      `[data-phone-device="${PHONE.id}"]`,
    ) as HTMLElement;
    await chooseIn(row, "Rowan's phone", "Unpair");
    await press(within(row).getByRole("button", { name: "Keep it" }));
    const kept = [...sent];
    await chooseIn(row, "Rowan's phone", "Unpair");
    await press(
      within(row).getByRole("button", { name: "Unpair Rowan's phone" }),
    );
    expect([
      kept,
      sent,
      view.container.querySelector("[data-phone-device]"),
      view.getByText("Waiting for a phone.").textContent,
    ]).toEqual([[], [`revoke ${PHONE.id}`], null, "Waiting for a phone."]);
  });

  test("a new key is made from a phone's menu only after a confirmation that says every phone pairs again", async () => {
    const { calls, sent } = keptPhone({ kind: "up" }, [PHONE], CLIPBOARD);
    const view = await shownWith(calls);
    const row = view.container.querySelector(
      `[data-phone-device="${PHONE.id}"]`,
    ) as HTMLElement;
    await chooseIn(row, "Rowan's phone", "New key");
    const asked = [
      view.getByText("A new key forgets every paired phone: each pairs again.")
        .textContent,
      [...sent],
    ];
    await press(view.getByRole("button", { name: "Make a new key" }));
    expect([asked, sent]).toEqual([
      ["A new key forgets every paired phone: each pairs again.", []],
      ["rekey"],
    ]);
  });

  test("a refused reading is said as a sentence in the machine's words, with no switch", async () => {
    const calls: PhoneCalls = {
      ...keptPhone({ kind: "off" }, [], CLIPBOARD).calls,
      state: async () =>
        refusal("machine", "the link to devbox is down, so it got no answer"),
    };
    const view = await shownWith(calls);
    expect([
      view.getByRole("alert").textContent,
      view.queryByRole("switch", { name: "A phone reaches this machine" }),
    ]).toEqual(["The link to devbox is down, so it got no answer.", null]);
  });

  test("the relay address field is drawn like every settings text field: as tall as the others, the row's whole width under its label, and as tall as the foot's presses on a phone", async () => {
    const { calls } = keptPhone({ kind: "no-relay" }, [], CLIPBOARD);
    const view = await shownWith(calls);
    const tokens = view
      .getByLabelText("The relay's address")
      .className.split(/\s+/);
    const untouched = tokens.filter((token) => !token.startsWith("touch:"));
    expect([
      untouched.includes("h-9"),
      untouched.includes("w-full"),
      untouched.includes("basis-full"),
      tokens.includes("touch:min-h-11"),
    ]).toEqual([true, true, true, true]);
  });
});
