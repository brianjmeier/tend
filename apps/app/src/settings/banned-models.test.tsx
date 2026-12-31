import { optionsFor } from "../../test-support/providers";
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
  ModelId,
  ProgramName,
  providerId,
  signInName,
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

  banned: [],
};

const PICKS = new Map([
  [
    "mac",
    {
      kind: "read" as const,
      pickable: PICKABLE,
      options: optionsFor(PICKABLE),
      readFor: new Map(),
    },
  ],
]);

describe("BannedModelsEditor", () => {
  test("adds an everywhere ban and a program-scoped ban via the UI", async () => {
    const written: (readonly Json[])[] = [];
    render(
      <BannedModelsEditor
        items={[{ value: { model: "glm-3.5.3" }, keptAbove: null }]}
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
      within(document.body).getByRole("radio", { name: "Program" }),
    );
    fireEvent.click(within(document.body).getByRole("button", { name: /Pi/ }));
    fireEvent.click(
      within(document.body).getByRole("button", { name: "Add ban" }),
    );

    await waitFor(() => expect(written.length).toBe(1));
    expect(written[0]).toEqual([
      { model: "glm-3.5.3" },
      { model: "opus", on: { kind: "program", program: PI } },
    ]);
  });

  test("two API keys of one program are told apart by the names they were given", () => {
    const tag = (name: string) => ({ kind: "tag" as const, name });
    const pickable: Pickable = {
      ...PICKABLE,
      entries: PICKABLE.entries.map((entry) =>
        entry.name === PI
          ? { ...entry, accounts: [tag("api.k1"), tag("api.k2")] }
          : entry,
      ),
    };
    const options = optionsFor(pickable);
    const keys = ["Team", "Backup"].map((label, at) => ({
      program: PI,
      tag: `api.k${at + 1}`,
      label,
      endpoint: "",
    }));
    render(
      <BannedModelsEditor
        items={[
          {
            value: {
              model: "opus",
              on: { kind: "account", program: PI, credential: tag("api.k2") },
            },
            keptAbove: null,
          },
        ]}
        picks={
          new Map([
            [
              "local",
              {
                kind: "read",
                options: {
                  ...options,
                  providers: { ...options.providers, keys },
                },
                pickable: options.catalog,
                readFor: new Map(),
              },
            ],
          ])
        }
        readOnly={false}
        write={async () => null}
      />,
      { wrapper: Timed },
    );
    const page = within(document.body);
    expect(page.getByText("on Pi · Backup")).toBeTruthy();
    fireEvent.click(page.getByRole("button", { name: /Add banned model/i }));
    fireEvent.click(page.getByRole("radio", { name: "Provider" }));
    for (const name of ["Pi · Team", "Pi · Backup"])
      expect(page.getByRole("button", { name })).toBeTruthy();
  });

  test("a sign-in discovered by the program can be selected directly from the provider catalog", async () => {
    const options = optionsFor(PICKABLE);
    const program = PI;
    const credential = { kind: "tag" as const, name: signInName("litellm") };
    const provider = {
      program,
      credential,
      id: providerId(options.machine, {
        account: { program, credential },
        instance: null,
      }),
      instance: null,
      billing: "managed" as const,
      lockable: true,
      defaultAllowed: true,
      offers: [],
      reason: null,
      until: null,
    };
    const written: (readonly Json[])[] = [];
    const view = render(
      <BannedModelsEditor
        items={[]}
        picks={
          new Map([
            [
              "local",
              {
                kind: "read",
                pickable: PICKABLE,
                readFor: new Map(),
                options: {
                  ...options,
                  providers: { ...options.providers, catalog: [provider] },
                },
              },
            ],
          ])
        }
        readOnly={false}
        write={async (next) => {
          written.push(next);
          return null;
        }}
      />,
      { wrapper: Timed },
    );
    fireEvent.click(view.getByRole("button", { name: /Add banned model/i }));
    fireEvent.change(view.getByRole("combobox", { name: "Model or pattern" }), {
      target: { value: "example-1.0" },
    });
    fireEvent.click(view.getByRole("radio", { name: "Provider" }));
    fireEvent.click(view.getByRole("button", { name: "Pi · LiteLLM" }));
    expect(view.queryByRole("button", { name: /api-key/ })).toBeNull();
    await act(
      async () =>
        void fireEvent.click(view.getByRole("button", { name: "Add ban" })),
    );
    expect(written).toEqual([
      [
        {
          model: "example-1.0",
          on: { kind: "provider", provider: provider.id },
        },
      ],
    ]);
  });
  test("removes an existing ban on click", async () => {
    const written: (readonly Json[])[] = [];
    render(
      <BannedModelsEditor
        items={[{ value: { model: "glm-*" }, keptAbove: null }]}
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
