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
  type Json,
  type ModelOffer,
  type Pickable,
} from "../../../../packages/protocol/src/index";
import { Timed } from "../../test-support/descriptions/seen";
import type { Notice } from "../kit/refusal";
import { BannedModelsEditor } from "./banned-models";

afterEach(cleanup);

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const OPUS = ModelId.spelled("opus");

const offer = (id: ModelId, name: string): ModelOffer => ({
  id,
  name,
  efforts: [Effort.spelled("high")],
  defaultEffort: null,
  preferred: false,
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
          models: [offer(OPUS, "Claude Opus")],
          at: "2026-06-01T10:00:00.000Z",
        },
        failed: null,
      },
      accounts: [{ kind: "home", name: "work" }],
    },
    {
      name: PI,
      kind: "pi",
      shown: "Pi",
      on: true,
      models: {
        listed: {
          models: [offer(OPUS, "Claude Opus")],
          at: "2026-06-01T10:00:00.000Z",
        },
        failed: null,
      },
      accounts: [{ kind: "tag", name: "api-key" }],
    },
  ],
  ladders: [LadderName.spelled("Default"), LadderName.spelled("API")],
  maps: [],
  banned: [],
};

const PICKS = new Map([
  ["mac", { kind: "read" as const, pickable: PICKABLE, readFor: new Map() }],
]);

describe("BannedModelsEditor", () => {
  test("adds an everywhere ban and a pool-scoped ban via the UI", async () => {
    const written: (readonly Json[])[] = [];
    render(
      <BannedModelsEditor
        items={[{ value: { model: "glm-3.5.3" }, keptAbove: null }]}
        pools={[LadderName.spelled("Default"), LadderName.spelled("API")]}
        picks={PICKS}
        readOnly={false}
        write={async (next) => {
          written.push(next);
          return null;
        }}
      />,
      { wrapper: Timed },
    );

    expect(within(document.body).getByText("glm-3.5.3")).toBeTruthy();
    expect(within(document.body).getByText("everywhere")).toBeTruthy();

    fireEvent.click(
      within(document.body).getByRole("button", { name: /Add banned model/i }),
    );
    fireEvent.change(
      within(document.body).getByRole("combobox", { name: "Model or pattern" }),
      { target: { value: "opus" } },
    );
    fireEvent.click(
      within(document.body).getByRole("radio", { name: "Defaults" }),
    );
    fireEvent.click(within(document.body).getByRole("button", { name: "API" }));
    fireEvent.click(
      within(document.body).getByRole("button", { name: "Add ban" }),
    );

    await waitFor(() => expect(written.length).toBe(1));
    expect(written[0]).toEqual([
      { model: "glm-3.5.3" },
      { model: "opus", on: { kind: "pool", pool: "API" } },
    ]);
  });

  test("removes an existing ban on click", async () => {
    const written: (readonly Json[])[] = [];
    render(
      <BannedModelsEditor
        items={[{ value: { model: "glm-*" }, keptAbove: null }]}
        pools={[]}
        picks={PICKS}
        readOnly={false}
        write={async (next) => {
          written.push(next);
          return null;
        }}
      />,
      { wrapper: Timed },
    );

    fireEvent.click(
      within(document.body).getByRole("button", { name: "Remove ban glm-*" }),
    );
    await waitFor(() => expect(written.length).toBe(1));
    expect(written[0]).toEqual([]);
  });

  test("the form opens in its field, Enter adds once however often it is pressed, and Escape closes it", async () => {
    const written: (readonly Json[])[] = [];
    let finish = (): void => {};
    render(
      <BannedModelsEditor
        items={[]}
        pools={[]}
        picks={PICKS}
        readOnly={false}
        write={(next) => {
          written.push(next);
          return new Promise((resolve) => (finish = () => resolve(null)));
        }}
      />,
      { wrapper: Timed },
    );
    const page = within(document.body);
    const field = () =>
      page.queryByRole("combobox", { name: "Model or pattern" });
    fireEvent.click(page.getByRole("button", { name: /Add banned model/i }));
    expect(document.activeElement).toBe(field());
    fireEvent.change(field()!, { target: { value: "opus" } });
    fireEvent.keyDown(field()!, { key: "Enter" });
    fireEvent.keyDown(field()!, { key: "Enter" });
    finish();
    await waitFor(() => expect(field()).toBeNull());
    expect([written, page.queryByRole("alert")]).toEqual([
      [[{ model: "opus" }]],
      null,
    ]);
    fireEvent.click(page.getByRole("button", { name: /Add banned model/i }));
    fireEvent.keyDown(field()!, { key: "Escape" });
    expect(field()).toBeNull();
  });

  test("a ban still saving when the form was cancelled leaves the form opened since alone, and does not hold it up", async () => {
    const saving = Promise.withResolvers<Notice | null>();
    const written: (readonly Json[])[] = [];
    render(
      <BannedModelsEditor
        items={[]}
        pools={[]}
        picks={PICKS}
        readOnly={false}
        write={(next) => {
          written.push(next);
          return written.length === 1 ? saving.promise : new Promise(() => {});
        }}
      />,
      { wrapper: Timed },
    );
    const page = within(document.body);
    const field = () =>
      page.queryByRole("combobox", {
        name: "Model or pattern",
      }) as HTMLInputElement | null;
    const open = () =>
      fireEvent.click(page.getByRole("button", { name: /Add banned model/i }));
    open();
    fireEvent.change(field()!, { target: { value: "opus" } });
    fireEvent.keyDown(field()!, { key: "Enter" });
    fireEvent.click(page.getByRole("button", { name: "Cancel" }));
    open();
    fireEvent.change(field()!, { target: { value: "glm-*" } });
    fireEvent.keyDown(field()!, { key: "Enter" });
    expect(written.length).toBe(2);
    await act(async () =>
      saving.resolve({ words: "The first was refused", tone: "error" }),
    );
    expect([field()?.value, page.queryByRole("alert")]).toEqual([
      "glm-*",
      null,
    ]);
  });
});
