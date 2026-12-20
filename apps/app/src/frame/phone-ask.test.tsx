import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import type { Call } from "../../../../packages/client/src/index";
import {
  answered,
  failed,
  fakeClient,
  type Script,
} from "../../../../packages/client/src/fake";
import type {
  PhoneAsk,
  PhoneShown,
} from "../../../../packages/protocol/src/phone";
import { manualClock } from "../../../../packages/world/src/fake";
import type { AskNote, WindowFocus } from "../asks/alerts";
import { TimersContext } from "../kit/timers";
import {
  PHONE_ASK_EVERY_MS,
  PHONE_OFF_EVERY_MS,
  PhoneAsks,
  phoneMachinesOf,
} from "./phone-ask";

afterEach(cleanup);

const NOW = Date.parse("2026-11-23T10:00:00.000Z");

const askOf = (id: string, name: string, number: string): PhoneAsk => ({
  id,
  name,
  number,
  ends: "2026-11-23T10:02:00.000Z",
});

const shownWith = (on: boolean, ask: PhoneAsk | null): PhoneShown => ({
  on,
  relay: "https://relay.example",
  line: on ? { kind: "up" } : { kind: "off" },
  devices: [],
  pairing: null,
  ended: null,
  ask,
  relayHere: { kind: "off" },
});

type Machines = Map<string, { on: boolean; ask: PhoneAsk | null }>;

const SAME = (call: Call): Call => call;

const mountedWith = (
  machines: Machines,
  focused: boolean,
  through: (call: Call) => Call,
) => {
  const notes: AskNote[] = [];
  const refusals: string[] = [];
  const answers: string[] = [];
  const script: Script = {
    "phone.state": ({ machine }) =>
      answered(
        shownWith(machines.get(machine)!.on, machines.get(machine)!.ask),
      ),
    "phone.approve": ({ machine, ask }) => {
      answers.push(`approve ${machine} ${ask}`);
      if (machine === "stuck")
        return failed(503, "unreachable", "the computer could not be reached");
      machines.get(machine)!.ask = null;
      return answered({ kind: "done", done: { paired: "device-1" } });
    },
    "phone.decline": ({ machine, ask }) => {
      answers.push(`decline ${machine} ${ask}`);
      machines.get(machine)!.ask = null;
      return answered({
        kind: "refused",
        refusal: {
          kind: { kind: "unknown", closest: [] },
          why: "that phone is no longer asking to pair",
        },
      });
    },
  };
  const client = fakeClient({ live: [], reachable: true, script, stream: [] });
  const clock = manualClock(NOW);
  const focus: WindowFocus = { focused: () => focused };
  render(
    <TimersContext.Provider value={clock}>
      <PhoneAsks
        call={through(client.call)}
        machines={[...machines.keys()]}
        notifier={{ notify: async (note) => void notes.push(note) }}
        focus={focus}
        onRefuse={(why) => refusals.push(why)}
      />
    </TimersContext.Provider>,
  );
  const tick = (ms: number) => act(async () => clock.advance(ms));
  return { client, notes, refusals, answers, tick };
};

const confirms = () =>
  [...document.querySelectorAll<HTMLElement>("[data-phone-ask]")].map((one) =>
    one.getAttribute("aria-label"),
  );

test("the confirm names the phone, shows its number in two groups and says when to pair", async () => {
  mountedWith(
    new Map([
      ["local", { on: true, ask: askOf("ask-1", "Rowan's iPhone", "482913") }],
    ]),
    true,
    SAME,
  );
  const confirm = await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPhone?",
  });
  expect([
    confirm.querySelector("[data-phone-ask-number]")?.textContent,
    confirm.textContent?.includes(
      "Pair only if Rowan's iPhone shows the same number. It will reach this computer's gardens.",
    ),
    within(confirm)
      .getAllByRole("button")
      .map((one) => one.textContent),
  ]).toEqual(["482 913", true, ["Not this phone", "Pair"]]);
});

test("Not this phone declines the ask on its machine, closes the confirm, and a refusal is told in words", async () => {
  const { answers, refusals } = mountedWith(
    new Map([
      ["devbox", { on: true, ask: askOf("ask-2", "Rowan's iPad", "104552") }],
    ]),
    true,
    SAME,
  );
  const confirm = await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPad?",
  });
  await act(async () =>
    fireEvent.click(
      within(confirm).getByRole("button", { name: "Not this phone" }),
    ),
  );
  await waitFor(() => expect(refusals).toHaveLength(1));
  expect([answers, confirms(), refusals]).toEqual([
    ["decline devbox ask-2"],
    [],
    ["that phone is no longer asking to pair"],
  ]);
});

test("an ask the phone withdraws, or that runs out, closes the confirm at the next read", async () => {
  const machines: Machines = new Map([
    ["local", { on: true, ask: askOf("ask-1", "Rowan's iPhone", "482913") }],
  ]);
  const { tick } = mountedWith(machines, true, SAME);
  await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPhone?",
  });
  machines.get("local")!.ask = null;
  await tick(PHONE_ASK_EVERY_MS);
  expect(confirms()).toEqual([]);
});

test("two machines asking show one confirm at a time, the next once the first is answered", async () => {
  const { answers, tick } = mountedWith(
    new Map([
      ["local", { on: true, ask: askOf("ask-1", "Rowan's iPhone", "482913") }],
      ["devbox", { on: true, ask: askOf("ask-2", "Rowan's iPad", "104552") }],
    ]),
    true,
    SAME,
  );
  const first = await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPhone?",
  });
  const one = confirms();
  await act(async () =>
    fireEvent.click(within(first).getByRole("button", { name: "Pair" })),
  );
  await tick(PHONE_ASK_EVERY_MS);
  await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPad?",
  });
  expect([one, confirms(), answers]).toEqual([
    ["Pair Rowan's iPhone?"],
    ["Pair Rowan's iPad?"],
    ["approve local ask-1"],
  ]);
});

test("Escape and a press on the dimmed page leave the confirm up, so the phone is never stranded waiting", async () => {
  const { tick, answers } = mountedWith(
    new Map([
      ["local", { on: true, ask: askOf("ask-1", "Rowan's iPhone", "482913") }],
    ]),
    true,
    SAME,
  );
  const confirm = await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPhone?",
  });
  await act(async () => fireEvent.keyDown(confirm, { key: "Escape" }));
  await act(async () => fireEvent.click(confirm.parentElement!));
  await tick(PHONE_ASK_EVERY_MS);
  const after = confirms();
  await act(async () =>
    fireEvent.click(
      within(document.body).getByRole("button", { name: "Pair" }),
    ),
  );
  expect([after, answers]).toEqual([
    ["Pair Rowan's iPhone?"],
    ["approve local ask-1"],
  ]);
});

const holdsApprove = (call: Call): Call =>
  ((name: string, input: unknown) =>
    name === "phone.approve"
      ? new Promise(() => {})
      : call(name as never, input as never)) as Call;

test("while one machine's answer is still on its way, another machine's ask is shown and told", async () => {
  const { notes } = mountedWith(
    new Map([
      ["local", { on: true, ask: askOf("ask-1", "Rowan's iPhone", "482913") }],
      ["devbox", { on: true, ask: askOf("ask-2", "Rowan's iPad", "104552") }],
    ]),
    false,
    holdsApprove,
  );
  const first = await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPhone?",
  });
  await act(async () =>
    fireEvent.click(within(first).getByRole("button", { name: "Pair" })),
  );
  await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPad?",
  });
  expect(notes.map((note) => note.title)).toEqual([
    "Pair Rowan's iPhone?",
    "Pair Rowan's iPad?",
  ]);
});

test("an answer that fails is told in words and the confirm comes back while the phone still asks", async () => {
  const { refusals, tick } = mountedWith(
    new Map([
      ["stuck", { on: true, ask: askOf("ask-1", "Rowan's iPhone", "482913") }],
    ]),
    true,
    SAME,
  );
  const confirm = await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPhone?",
  });
  await act(async () =>
    fireEvent.click(within(confirm).getByRole("button", { name: "Pair" })),
  );
  await waitFor(() => expect(refusals).toHaveLength(1));
  await tick(PHONE_ASK_EVERY_MS);
  expect([refusals, confirms()]).toEqual([
    ["the computer could not be reached"],
    ["Pair Rowan's iPhone?"],
  ]);
});

test("the system is told once per ask, and only while Tend is not in front", async () => {
  const away = mountedWith(
    new Map([
      ["local", { on: true, ask: askOf("ask-1", "Rowan's iPhone", "482913") }],
    ]),
    false,
    SAME,
  );
  await within(document.body).findByRole("alertdialog");
  await away.tick(PHONE_ASK_EVERY_MS);
  await away.tick(PHONE_ASK_EVERY_MS);
  const awayNotes = [...away.notes];
  cleanup();
  const front = mountedWith(
    new Map([
      ["local", { on: true, ask: askOf("ask-1", "Rowan's iPhone", "482913") }],
    ]),
    true,
    SAME,
  );
  await within(document.body).findByRole("alertdialog");
  expect([awayNotes, front.notes]).toEqual([
    [
      {
        title: "Pair Rowan's iPhone?",
        body: "Pair only if the phone shows 482 913.",
      },
    ],
    [],
  ]);
});

test("a machine with the phone off is read again only every 15 seconds, and an ask after it turns on is heard", async () => {
  const machines: Machines = new Map([["local", { on: false, ask: null }]]);
  const { client, tick } = mountedWith(machines, true, SAME);
  await waitFor(() => expect(client.calls.length).toBe(1));
  await tick(PHONE_ASK_EVERY_MS);
  const offReads = client.calls.length;
  machines.set("local", {
    on: true,
    ask: askOf("ask-1", "Rowan's iPhone", "482913"),
  });
  await tick(PHONE_OFF_EVERY_MS);
  await within(document.body).findByRole("alertdialog", {
    name: "Pair Rowan's iPhone?",
  });
  expect(offReads).toBe(1);
});

test("the machines watched are the one here and the connected ones", () => {
  expect(
    phoneMachinesOf([
      {
        kind: "here",
        machine: "local",
        newHome: { kind: "offered" },
        unreached: null,
      },
      { kind: "connected", machine: "devbox" },
      {
        kind: "notConnected",
        machine: "far",
        lastConnected: null,
        reach: {
          kind: "down",
          since: "2026-11-23T09:00:00.000Z",
          cause: "no connection",
          alerting: false,
        },
        redials: true,
      },
    ]),
  ).toEqual(["local", "devbox"]);
});
