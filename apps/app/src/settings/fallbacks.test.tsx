import { useState } from "react";
import {
  act,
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
  TendyId,
  type Json,
  type ModelOffer,
  type Pickable,
} from "../../../../packages/protocol/src/index";
import { manualClock } from "../../../../packages/world/src/fake";
import { Timed } from "../../test-support/descriptions/seen";
import { FallbackMaps, type KeptMap, type MapOffers } from "./fallbacks";
import type { Notice } from "../kit/refusal";
import type { PickerHost } from "../kit/route-picker";
import { TimersContext } from "../kit/timers";
import type { Measure } from "../kit/measure";

const HERE = TendyId.spelled("t-fern");
const UNOFFERED = TendyId.spelled("t-backyard");

type Pools = readonly {
  readonly applies: Json;
  readonly accounts: readonly Json[];
  readonly models: readonly Json[];
}[];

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
  known: [],
};

const PICKER: PickerHost = {
  recents: { read: async () => [], note: () => undefined },
  askAgain: async () => ({
    picks: { kind: "read", pickable: PICKABLE, readFor: new Map() },
    notice: null,
  }),
};

describe("FallbackMaps (ordered pool editor)", () => {
  test("choosing a model and effort makes a draft until Save", async () => {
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
    fireEvent.click(view.getByRole("button", { name: "Model" }));
    fireEvent.click(view.getByRole("button", { name: /^Claude Sonnet/ }));
    fireEvent.click(view.getByRole("button", { name: "high" }));
    expect(written).toHaveLength(0);
    fireEvent.click(view.getByRole("button", { name: "Save" }));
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
      { wrapper: Timed },
    );

    const card = document.querySelector(
      '[data-fallback-map="Default"]',
    ) as HTMLElement;
    expect(card).not.toBeNull();
    expect(within(card).getByText("Default")).toBeTruthy();
    expect(within(card).getByText("Everything")).toBeTruthy();
    expect(within(card).getByText("Claude Opus")).toBeTruthy();

    fireEvent.click(within(card).getByRole("button", { name: "Accounts" }));
    fireEvent.click(within(card).getByRole("button", { name: "Move Pi up" }));
    expect(written).toHaveLength(0);
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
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
      { wrapper: Timed },
    );

    fireEvent.click(
      within(document.body).getByRole("button", {
        name: /Add model defaults/i,
      }),
    );
    fireEvent.change(
      within(document.body).getByRole("textbox", { name: "Defaults name" }),
      { target: { value: "API" } },
    );
    const page = within(document.body);
    fireEvent.click(page.getByRole("button", { name: "Accounts" }));
    fireEvent.click(page.getByRole("button", { name: /Pi · key tag api-key/ }));
    expect(written).toHaveLength(0);
    fireEvent.click(page.getByRole("button", { name: "Create defaults" }));

    await waitFor(() => expect(written.length).toBe(1));
    expect(written[0]).toEqual([
      {
        kind: "fallbacks",
        name: LadderName.spelled("API"),
        applies: { kind: "everything" },
        accounts: [
          { program: "pi", credential: { kind: "tag", name: "api-key" } },
        ],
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
      { wrapper: Timed },
    );

    const card = document.querySelector(
      '[data-fallback-map="Default"]',
    ) as HTMLElement;
    fireEvent.click(within(card).getByRole("button", { name: "Edit" }));
    fireEvent.change(
      within(card).getByRole("textbox", { name: "Edit defaults name" }),
      { target: { value: "API" } },
    );
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(written.length).toBe(1));
    expect((written[0]![0] as { name: string }).name).toBe("API");

    fireEvent.click(within(card).getByRole("button", { name: "Accounts" }));
    fireEvent.click(
      within(card).getByRole("button", { name: /Pi · key tag api-key/i }),
    );
    fireEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(written.length).toBe(2));
    expect(
      (
        written[1]![0] as { accounts: readonly { program: string }[] }
      ).accounts.map((a) => a.program),
    ).toEqual(["claude-code", "pi"]);
  });

  test.each(["unchanged", "new scope", "new order"])(
    "a name edit protects the original model choices on refresh (%s)",
    async (change) => {
      const original = {
        kind: "fallbacks",
        name: "Work",
        applies: { kind: "everything" },
        accounts: [
          { program: "pi", credential: { kind: "tag", name: "external" } },
          { program: "claude-code", credential: { kind: "own" } },
        ],
        models: [
          { target: { kind: "default" }, effort: null },
          { target: { kind: "model", model: "default" }, effort: null },
          ...["low", "high"].map((effort) => ({
            target: { kind: "model", model: "anthropic/claude-opus-4.5" },
            effort,
          })),
        ],
      } as const;
      const writes: (readonly Json[])[] = [];
      const draw = (value: Json) => (
        <FallbackMaps
          maps={[{ value, keptAbove: null }]}
          was={null}
          offers={OFFERS}
          picker={PICKER}
          measure={MEASURE}
          write={async (next) => {
            writes.push(next);
            return null;
          }}
        />
      );
      const view = render(draw(original), { wrapper: Timed });
      const press = (name: string) =>
        act(
          async () => void fireEvent.click(view.getByRole("button", { name })),
        );
      await press("Edit");
      fireEvent.change(
        view.getByRole("textbox", { name: "Edit defaults name" }),
        { target: { value: "Studio" } },
      );
      view.rerender(
        draw(
          change === "new scope"
            ? { ...original, applies: { kind: "roles", roles: ["builder"] } }
            : change === "new order"
              ? { ...original, models: original.models.slice().reverse() }
              : { ...original },
        ),
      );
      await press("Save");
      if (change === "unchanged") {
        expect(writes).toEqual([[{ ...original, name: "Studio" }]]);
      } else {
        expect(writes).toHaveLength(0);
        expect(view.getByRole("alert").textContent).toContain(
          "changed elsewhere",
        );
        await press("Cancel");
        expect(view.getByText("Work")).toBeTruthy();
      }
    },
  );

  const pool = (name: string, scope: Json): Json => ({
    kind: "fallbacks",
    name,
    applies: scope,
    accounts: ["work", "home", "spare"].map((account) => ({
      program: "claude-code",
      credential: { kind: "home", name: account },
    })),
    models: ["low", "medium", "high"].map((effort) => ({
      target: { kind: "model", model: "opus" },
      effort,
    })),
  });

  function Kept({ onWritten }: { readonly onWritten: (own: Pools) => void }) {
    const [own, setOwn] = useState<readonly Json[]>([
      pool("Default", { kind: "everything" }),
      pool("Building", { kind: "roles", roles: ["builder"] }),
      pool("Fixing", { kind: "roles", roles: ["fixer"] }),
    ]);
    return (
      <FallbackMaps
        maps={own.map((value) => ({ keptAbove: null, value }))}
        was={null}
        offers={OFFERS}
        picker={PICKER}
        measure={MEASURE}
        write={async (next) => {
          setOwn(next);
          onWritten(next as unknown as Pools);
          return null;
        }}
      />
    );
  }

  test.each([
    [/^Remove Claude Code ·/, [3, 2, 3]],
    ["Remove model 1", [3, 3, 2]],
    ["Remove", [2, 3, 3]],
  ] as const)(
    "two presses in one place on %s remove one",
    async (name, left) => {
      const written: Pools[] = [];
      render(<Kept onWritten={(own) => written.push(own)} />, {
        wrapper: Timed,
      });
      const press = () =>
        act(
          async () =>
            void fireEvent.click(
              within(document.body).getAllByRole("button", { name })[0]!,
              { detail: 1, clientX: 40, clientY: 40 },
            ),
        );
      const button = (label: string) =>
        within(document.body).getAllByRole("button", { name: label })[0]!;
      if (name !== "Remove")
        fireEvent.click(
          button(name === "Remove model 1" ? "Try next" : "Accounts"),
        );
      await press();
      await press();
      if (name !== "Remove")
        await act(async () => void fireEvent.click(button("Save")));
      const now = written.at(-1)!;
      expect([
        written.length,
        now.length,
        now[0]!.accounts.length,
        now[0]!.models.length,
      ]).toEqual([1, ...left]);
    },
  );

  test("a garden and a role no longer here, and a garden no list offers, are each a press in Edit, and pressing one takes it out of the pool", async () => {
    const written: Pools[] = [];
    const scoped = async (applies: Json, gone: string | RegExp) => {
      const view = render(
        <FallbackMaps
          maps={[{ keptAbove: null, value: pool("Old", applies) }]}
          was={null}
          offers={{
            ...OFFERS,
            gardens: [{ value: HERE, label: "Fern" }],
            known: [
              { value: HERE, label: "Fern" },
              { value: UNOFFERED, label: "Backyard" },
            ],
          }}
          picker={PICKER}
          measure={MEASURE}
          write={async (next) => {
            written.push(next as unknown as Pools);
            return null;
          }}
        />,
        { wrapper: Timed },
      );
      const page = within(view.container);
      fireEvent.click(page.getByRole("button", { name: "Edit" }));
      const press = page.getByRole("button", { name: gone });
      const on = press.getAttribute("aria-pressed");
      fireEvent.click(press);
      await act(async () =>
        fireEvent.click(page.getByRole("button", { name: "Save" })),
      );
      view.unmount();
      return on;
    };
    expect([
      await scoped(
        { kind: "gardens", gardens: [HERE, "t-gone"] },
        "a garden no longer here",
      ),
      await scoped({ kind: "roles", roles: ["builder", "gone-role"] }, /gone/i),
      await scoped({ kind: "gardens", gardens: [HERE, UNOFFERED] }, "Backyard"),
      written.map((own) => own[0]!.applies),
    ]).toEqual([
      "true",
      "true",
      "true",
      [
        { kind: "gardens", gardens: [HERE] },
        { kind: "roles", roles: ["builder"] },
        { kind: "gardens", gardens: [HERE] },
      ],
    ]);
  });

  test("a pool whose removal is refused comes back and the list says why, though its card was gone while it saved", async () => {
    const answer = Promise.withResolvers<Notice | null>();
    function Refusing() {
      const all = [pool("Default", { kind: "everything" })];
      const [own, setOwn] = useState<readonly Json[]>(all);
      return (
        <FallbackMaps
          maps={own.map((value) => ({ keptAbove: null, value }))}
          was={null}
          offers={OFFERS}
          picker={PICKER}
          measure={MEASURE}
          write={async (next) => {
            setOwn(next);
            const told = await answer.promise;
            setOwn(all);
            return told;
          }}
        />
      );
    }
    const view = render(<Refusing />, { wrapper: Timed });
    await act(
      async () =>
        void fireEvent.click(view.getByRole("button", { name: "Remove" })),
    );
    const gone = view.queryByText("Default");
    await act(async () => answer.resolve({ words: "It moved", tone: "error" }));
    expect([
      gone,
      view.queryByText("Default") !== null,
      view.getByRole("alert").textContent,
    ]).toEqual([null, true, "It moved"]);
  });

  test("why a removal was refused goes at the next change that is saved, and a cancelled one says nothing", async () => {
    const answers: (Notice | null)[] = [
      { words: "It moved", tone: "error" },
      null,
      { words: "Nothing was changed.", tone: "info" },
    ];
    const view = render(
      <FallbackMaps
        maps={[
          { keptAbove: null, value: pool("Default", { kind: "everything" }) },
        ]}
        was={null}
        offers={OFFERS}
        picker={PICKER}
        measure={MEASURE}
        write={async () => answers.shift()!}
      />,
      { wrapper: Timed },
    );
    const press = (name: string) =>
      act(
        async () =>
          void fireEvent.click(view.getAllByRole("button", { name })[0]!),
      );
    await press("Remove");
    const first = view.queryByText("It moved") !== null;
    await press("Try next");
    await press("Move model 1 down");
    await press("Save");
    const then = view.queryByText("It moved") !== null;
    await press("Remove");
    expect([first, then, view.queryByText("Nothing was changed.")]).toEqual([
      true,
      false,
      null,
    ]);
  });
});

test("adding a role's model needs no new name or copy of the shared accounts", async () => {
  const written: (readonly Json[])[] = [];
  const view = render(
    <FallbackMaps
      maps={[
        {
          keptAbove: null,
          value: {
            kind: "fallbacks",
            name: "Default",
            applies: { kind: "everything" },
            accounts: [{ program: CLAUDE, credential: { kind: "own" } }],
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
    />,
    { wrapper: Timed },
  );
  fireEvent.click(view.getByRole("button", { name: "Add model defaults" }));
  const form = within(
    view.container.querySelector("[data-map-adds]") as HTMLElement,
  );
  fireEvent.click(form.getByRole("button", { name: "Builder" }));
  fireEvent.click(form.getByRole("button", { name: "Model" }));
  fireEvent.click(form.getByRole("button", { name: /^Claude Sonnet/ }));
  fireEvent.click(form.getByRole("button", { name: "high" }));
  await act(
    async () =>
      void fireEvent.click(
        form.getByRole("button", { name: "Create defaults" }),
      ),
  );
  expect(written[0]?.[1]).toMatchObject({
    name: "Builder",
    applies: { kind: "roles", roles: ["builder"] },
    accounts: [],
    models: [{ target: { kind: "model", model: "sonnet" }, effort: "high" }],
  });
});
