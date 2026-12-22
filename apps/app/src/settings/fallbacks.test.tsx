import {
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, test } from "bun:test";

import {
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  RoleId,
  type Json,
  type ModelOffer,
  type Pickable,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { FallbackMaps, type KeptMap, type MapOffers } from "./fallbacks";
import type { PickerHost } from "../kit/route-picker";
import { TimersContext } from "../kit/timers";
import type { Measure } from "../kit/measure";

const MEASURE: Measure = {
  size: () => ({ width: 800, height: 400 }),
  resized: () => () => undefined,
};

afterEach(cleanup);

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const OPUS = ModelId.spelled("opus");
const SONNET = ModelId.spelled("sonnet");

const offer = (id: ModelId, name: string): ModelOffer => ({
  id,
  name,
  efforts: [Effort.spelled("high")],
  defaultEffort: null,
  preferred: id === OPUS,
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: true,
  images: null,
});

const PICKABLE: Pickable = {
  entries: [
    {
      name: CLAUDE,
      kind: "claude-code",
      shown: "Claude Code",
      on: true,
      models: {
        listed: {
          models: [offer(OPUS, "Claude Opus"), offer(SONNET, "Claude Sonnet")],
          at: "2026-06-01T10:00:00.000Z",
        },
        failed: null,
      },
      accounts: [
        { kind: "home", name: "work" },
        { kind: "home", name: "personal" },
      ],
    },
    {
      name: PI,
      kind: "pi",
      shown: "Pi",
      on: true,
      models: {
        listed: {
          models: [offer(SONNET, "Claude Sonnet")],
          at: "2026-06-01T10:00:00.000Z",
        },
        failed: null,
      },
      accounts: [{ kind: "tag", name: "api-key" }],
    },
  ],
  ladders: [],
  maps: [],
  banned: [],
};

const OFFERS: MapOffers = {
  picks: new Map([
    ["mac", { kind: "read", pickable: PICKABLE, readFor: new Map() }],
  ]),
  machines: [{ value: "mac", label: "Mac" }],
  roles: [{ value: RoleId.spelled("builder"), label: "Builder" }],
  gardens: [],
};

const PICKER: PickerHost = {
  recents: { read: async () => [], note: () => undefined },
  askAgain: async () => ({
    picks: { kind: "read", pickable: PICKABLE, readFor: new Map() },
    notice: null,
  }),
};

describe("FallbackMaps (ordered pool editor)", () => {
  test("Add model opens the picker from its own press, where a click gives the press no focus, and adds the model picked", async () => {
    const written: (readonly Json[])[] = [];
    const view = render(
      <TimersContext value={manualClock(0)}>
        <FallbackMaps
          maps={[
            {
              keptAbove: null,
              value: {
                kind: "fallbacks",
                name: "Shared",
                applies: { kind: "everything" },
                accounts: [],
                models: [],
              },
            },
          ]}
          was={null}
          offers={OFFERS}
          picker={PICKER}
          measure={MEASURE}
          write={async (next) => {
            written.push(next);
            return null;
          }}
        />
      </TimersContext>,
    );
    const press = view.getByRole("button", { name: "Add model" });
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(press);
    const dialog = await view.findByRole("dialog", {
      name: "Add model to Shared",
    });
    expect(press.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(
      within(dialog).getAllByRole("option", { name: /Sonnet/ })[0]!,
    );
    fireEvent.click(within(dialog).getByRole("option", { name: /^high/i }));
    await waitFor(() => expect(written).toHaveLength(1));
    expect(written[0]).toEqual([
      {
        kind: "fallbacks",
        name: "Shared",
        applies: { kind: "everything" },
        accounts: [],
        models: [
          { target: { kind: "model", model: "sonnet" }, effort: "high" },
        ],
      },
    ]);
    expect(view.queryByRole("dialog")).toBeNull();
  });

  test("renders pools with ordered accounts and models, and reorders accounts on click", async () => {
    const written: (readonly Json[])[] = [];
    const maps: readonly KeptMap[] = [
      {
        keptAbove: null,
        value: {
          kind: "fallbacks",
          name: "Default",
          applies: { kind: "everything" },
          accounts: [
            {
              program: "claude-code",
              credential: { kind: "home", name: "work" },
            },
            { program: "pi", credential: { kind: "tag", name: "api-key" } },
          ],
          models: [{ target: { kind: "model", model: "opus" }, effort: null }],
        },
      },
    ];
    render(
      <FallbackMaps
        maps={maps}
        was={null}
        offers={OFFERS}
        picker={PICKER}
        measure={MEASURE}
        write={async (next) => {
          written.push(next);
          return null;
        }}
      />,
    );

    const card = document.querySelector(
      '[data-fallback-map="Default"]',
    ) as HTMLElement;
    expect(card).not.toBeNull();
    expect(within(card).getByText("Default")).toBeTruthy();
    expect(within(card).getByText("Everything")).toBeTruthy();
    expect(within(card).getByText("Claude Opus")).toBeTruthy();

    fireEvent.click(within(card).getByRole("button", { name: "Move Pi up" }));
    await waitFor(() => expect(written.length).toBe(1));
    expect(
      (
        written[0]![0] as { accounts: readonly { program: string }[] }
      ).accounts.map((a) => a.program),
    ).toEqual(["pi", "claude-code"]);
  });

  test("creates a new named pool (e.g. API)", async () => {
    const written: (readonly Json[])[] = [];
    render(
      <FallbackMaps
        maps={[]}
        was={null}
        offers={OFFERS}
        picker={PICKER}
        measure={MEASURE}
        write={async (next) => {
          written.push(next);
          return null;
        }}
      />,
    );

    fireEvent.click(
      within(document.body).getByRole("button", { name: /Add fallback pool/i }),
    );
    fireEvent.change(
      within(document.body).getByRole("textbox", { name: "Pool name" }),
      { target: { value: "API" } },
    );
    fireEvent.click(
      within(document.body).getByRole("button", { name: "Create pool" }),
    );

    await waitFor(() => expect(written.length).toBe(1));
    expect(written[0]).toEqual([
      {
        kind: "fallbacks",
        name: LadderName.spelled("API"),
        applies: { kind: "everything" },
        accounts: [],
        models: [],
      },
    ]);
  });

  test("edits a pool's name and scope inline and adds an account directly", async () => {
    const written: (readonly Json[])[] = [];
    const maps: readonly KeptMap[] = [
      {
        keptAbove: null,
        value: {
          kind: "fallbacks",
          name: "Default",
          applies: { kind: "everything" },
          accounts: [
            {
              program: "claude-code",
              credential: { kind: "home", name: "work" },
            },
          ],
          models: [],
        },
      },
    ];
    render(
      <FallbackMaps
        maps={maps}
        was={null}
        offers={OFFERS}
        picker={PICKER}
        measure={MEASURE}
        write={async (next) => {
          written.push(next);
          return null;
        }}
      />,
    );

    const card = document.querySelector(
      '[data-fallback-map="Default"]',
    ) as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Edit" }));
    fireEvent.change(
      within(card).getByRole("textbox", { name: "Edit pool name" }),
      { target: { value: "API" } },
    );
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(written.length).toBe(1));
    expect((written[0]![0] as { name: string }).name).toBe("API");

    fireEvent.click(within(card).getByRole("button", { name: "Add account" }));
    fireEvent.click(
      within(card).getByRole("button", { name: /Pi · key tag api-key/i }),
    );
    await waitFor(() => expect(written.length).toBe(2));
    expect(
      (
        written[1]![0] as { accounts: readonly { program: string }[] }
      ).accounts.map((a) => a.program),
    ).toEqual(["claude-code", "pi"]);
  });
});
