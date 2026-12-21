import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import { answered } from "../../../../packages/client/src/fake";
import {
  CallId,
  questionsOf,
  SettingId,
  TendyId,
  withQuestions,
  type AnsweredCall,
  type Json,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { HOME_RUNS } from "../../test-support/home-runs";
import { pageOn } from "../../test-support/page";
import { safetyGate } from "../../test-support/safety-gate";

afterEach(cleanup);

const settings = () =>
  within(document.querySelector<HTMLElement>("[data-shell-side]")!).getByRole(
    "button",
    { name: "Settings" },
  );
const marked = () => settings().querySelector("[data-warning]") !== null;

const home = TendyId.spelled("t-juniper");
const proposal = (
  id: string,
  setting: string,
  picked: "Save" | "Drop",
  garden = home,
  value: Json = "reviewing",
): AnsweredCall => {
  const call = fixture().asks.find((one) => one.id === "ask-cap")!;
  const row = {
    kind: "setting" as const,
    id: SettingId.spelled(setting),
    value,
    now: "Off",
  };
  return {
    ask: {
      ...call,
      id: CallId.spelled(id),
      askedBy: "proposal",
      wants: withQuestions(call.wants, [
        {
          ...questionsOf(call)[0]!,
          options: ["Save", "Drop"].map((label) => ({
            label,
            consequence: "",
            lean: false,
            whole: null,
          })),
          settings: { garden, rows: [row] },
        },
      ]),
    },
    closed: "answered",
    replies: [{ kind: "picked", labels: [picked], words: "" }],
    at: call.raisedAt,
  };
};

test("saved Home Safety and Fallbacks proposals refresh the sidebar outside Settings without polling", async () => {
  const data = fixture();
  let reviewing = false;
  let available = false;
  const { client, callsTo } = pageOn(data, {
    "settings.list": () =>
      answered([
        safetyGate(reviewing ? "reviewing" : "yolo", null),
        ...HOME_RUNS,
      ]),
    "tendies.picks": () =>
      answered({ entries: [], ladders: available ? ["review"] : [] }),
  });
  await waitFor(() => expect(marked()).toBe(false));
  const others = [
    proposal("ask-drop", "gate.safety", "Drop"),
    proposal("ask-switch", "gate.safety", "Save", TendyId.spelled("t-moss")),
    proposal("ask-sound", "agents.sound", "Save", home, true),
  ];
  const show = (items: readonly AnsweredCall[]) =>
    act(async () =>
      client.show({
        ...data,
        answered: [...items, ...others, ...data.answered],
      }),
    );
  await show([]);
  expect(callsTo("settings.list")).toHaveLength(1);
  reviewing = true;
  const first = proposal("ask-enable", "gate.safety", "Save");
  await show([first]);
  expect(marked()).toBe(true);
  const second: AnsweredCall = {
    ...proposal("ask-fallbacks", "models.ladders", "Save", home, []),
    replies: [
      {
        kind: "edited",
        labels: ["Save"],
        words: "",
        edits: [
          {
            id: SettingId.spelled("models.ladders"),
            value: HOME_RUNS[1]!.setting.value,
          },
        ],
      },
    ],
  };
  available = true;
  await show([second, first]);
  expect(marked()).toBe(false);
  await show([second, first]);
  expect(callsTo("settings.list")).toHaveLength(3);
  expect(callsTo("tendies.picks")).toHaveLength(2);
});

test("a gate proposal keeps the last known warning until its read confirms review was turned off", async () => {
  const data = fixture();
  let reviewing = true;
  const { client, callsTo } = pageOn(data, {
    "settings.list": () =>
      answered([
        safetyGate(reviewing ? "reviewing" : "yolo", null),
        ...HOME_RUNS,
      ]),
    "tendies.picks": () => answered({ entries: [], ladders: [] }),
  });
  await waitFor(() => expect(marked()).toBe(true));
  const release = client.holds();
  reviewing = false;
  await act(async () =>
    client.show({
      ...data,
      answered: [
        proposal("ask-disable", "gate.safety", "Save", home, "yolo"),
        ...data.answered,
      ],
    }),
  );
  const during = marked();
  await act(async () => release());
  expect([during, marked()]).toEqual([true, false]);
  expect(callsTo("tendies.picks")).toHaveLength(1);
});

test("opening Settings keeps a known warning while settings and reviewer picks are loading", async () => {
  const { client, callsTo } = pageOn(fixture(), {
    "settings.list": () =>
      answered([safetyGate("reviewing", null), ...HOME_RUNS]),
    "tendies.picks": () => answered({ entries: [], ladders: [] }),
  });
  await waitFor(() => expect(marked()).toBe(true));
  const release = client.holds();
  await act(async () => void fireEvent.click(settings()));
  const listing = marked();
  let releasePicks = () => {};
  await act(async () => {
    release();
    releasePicks = client.holds();
  });
  const serving = marked();
  const picking = callsTo("tendies.picks").length;
  await act(async () => releasePicks());
  expect(picking).toBeGreaterThan(1);
  expect([listing, serving, marked()]).toEqual([true, true, true]);
});
