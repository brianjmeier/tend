import "../../test-support/dom";
import {
  act,
  cleanup,
  render,
  fireEvent,
  within,
} from "@testing-library/react";
import { afterEach, expect, test } from "bun:test";
import { optionsFor } from "../../test-support/providers";
import { Timed } from "../../test-support/descriptions/seen";
import { fromPress } from "./dropdown";
import { ModelMenu, OPENS_ON_ROUTE, READING, type Picks } from "./route-picker";
import {
  modelControls,
  NO_MODEL_CONTROLS,
} from "../conversation/model-controls";
import {
  AWAITS_A_CHOICE,
  type ProviderChoice,
  ModelId,
  Effort,
  ProgramName,
} from "../../../../packages/protocol/src/index";

afterEach(cleanup);
const program = ProgramName.spelled("claude-code");
const high = Effort.spelled("high");
const model = ModelId.spelled("claude-opus-4-6");
const current = {
  program,
  model,
  effort: null,
  credential: { kind: "own" as const },
  modelShown: "Claude Opus 4.6",
};
const entries = [
  {
    name: program,
    kind: "claude-code",
    shown: "Claude Code",
    on: true,
    accounts: [{ kind: "tag", name: "api.eu" }],
    models: {
      failed: null,
      listed: {
        at: "2026-11-18T09:00:00.000Z",
        models: Array.from({ length: 56 }, (_, i) => ({
          id: i ? "model-1." + i : model,
          name: i ? "Example " + i : current.modelShown,
          efforts: [high],
          defaultEffort: null,
          preferred: !i,
          route: null,
          price: null,
          context: null,
          output: null,
          images: null,
          reasoning: null,
        })),
      },
    },
  },
];
const options = optionsFor({ entries }, { current });
const read: Picks = {
  kind: "read",
  options,
  pickable: options.catalog,
  readFor: new Map(),
};
const shown = (picks: Picks) => {
  const writes: (ProviderChoice | null)[] = [];
  render(
    <ModelMenu
      scope={null}
      from={fromPress(<button>Models</button>)}
      open
      onOpenChange={() => {}}
      picks={picks}
      opens={OPENS_ON_ROUTE}
      roleName="Builder"
      title="Pick a model"
      onSettings={null}
      value={(o) => o.providers.personal}
      save={async (choice) => {
        writes.push(choice);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  return { menu: within(within(document.body).getByRole("dialog")), writes };
};
test.each([READING, { kind: "refused" as const, why: "Machine offline" }])(
  "an unavailable model source cannot edit the active route",
  (picks) => {
    const { menu, writes } = shown(picks);
    expect(menu.getByRole("status").textContent).toBe(
      picks.kind === "reading" ? "Reading models…" : "Machine offline",
    );
    const controls = modelControls(picks);
    expect(controls).toBe(NO_MODEL_CONTROLS);
    expect(controls.effort(current, model)).toBeNull();
    expect(writes).toEqual([]);
  },
);
test("search reaches models past the first page and combines credentials in one selectable row", async () => {
  const { menu, writes } = shown(read);
  const field = menu.getByRole("searchbox");
  expect(menu.queryByRole("button", { name: /Example 55/ })).toBeNull();
  fireEvent.change(field, { target: { value: "model-1.55" } });
  const press = (name: string | RegExp) =>
    act(async () => void fireEvent.click(menu.getByRole("button", { name })));
  await press(/Example 55/);
  await press(/^Claude Code · Subscription/);
  await press("high");
  expect(writes.at(-1)).toMatchObject({
    routes: [
      {
        model: "model-1.55",
        effort: high,
        provider: options.providers.catalog[0]!.id,
      },
    ],
  });
});
test("effort commands cannot borrow an offer from another provider or freeze an inherited lock", () => {
  const [own, regional] = options.providers.catalog;
  const lock = {
    account: { program, credential: regional!.credential },
    machine: options.machine,
    instance: null,
  };
  const controls = modelControls({
    ...read,
    options: {
      ...options,
      providers: {
        ...options.providers,
        defaults: { model, effort: null, lock },
        catalog: [{ ...own!, offers: [] }, regional!],
      },
    },
  });
  expect(controls.effort(current, model)).toBeNull();
  expect(
    controls
      .effort({ ...current, credential: regional!.credential }, model)
      ?.choose(high),
  ).toEqual({ model, effort: high, lock: null });
});
test("changing effort while a chosen release runs on a regional listing keeps the release", () => {
  const [own] = options.providers.catalog;
  const regional = ModelId.spelled("gateway/anthropic/us/claude-opus-4-6");
  const controls = modelControls({
    ...read,
    options: {
      ...options,
      providers: {
        ...options.providers,
        defaults: { model, effort: null, lock: null },
        catalog: [{ ...own!, offers: [{ ...own!.offers[0]!, id: regional }] }],
      },
    },
  });
  const effort = controls.effort({ ...current, model: regional }, regional);
  expect(effort?.stale).toBe(false);
  expect(effort?.choose(high)).toEqual({ model, effort: high, lock: null });
});
test("the effort shortcut adjusts the active backup without pinning its release", () => {
  const provider = options.providers.catalog[0]!.id;
  const first = {
    model: ModelId.spelled("claude-sonnet-5"),
    provider,
    family: false,
    effort: null,
    nearest: false,
  };
  const backup = { ...first, model: ModelId.spelled("writing"), family: true };
  const controls = modelControls({
    ...read,
    options: {
      ...options,
      providers: {
        ...options.providers,
        defaults: { routes: [first, backup] },
        families: [{ id: backup.model, name: "Writing", members: [model] }],
      },
    },
  });
  const level = controls.effort(current, model);
  expect(level?.stale).toBe(false);
  expect(level?.choose(high)).toEqual({
    routes: [first, { ...backup, effort: high }],
  });
});
test("a lock an update left behind is not named as the provider", () => {
  const controls = modelControls({
    ...read,
    options: {
      ...options,
      providers: { ...options.providers, defaults: AWAITS_A_CHOICE },
    },
  });
  expect(controls.labels(current)).toMatchObject({ locked: null });
});
