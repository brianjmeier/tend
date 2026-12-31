import { useState } from "react";
import { chooseOption, optionsIn } from "../../test-support/select";
import "../../test-support/dom";
import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import {
  Effort,
  ModelId,
  ProgramName,
  providerId,
  exactOffer,
  matchEvidence,
  separateFrom,
  type ModelOptions,
  type ProviderChoice,
  firstModel,
  AWAITS_A_CHOICE,
  type MapCard,
} from "../../../../packages/protocol/src/index";
import { Timed } from "../../test-support/descriptions/seen";
import { modelName, ProviderPicker } from "./provider-picker";
import { ReviewerPick } from "./reviewer-pick";
afterEach(cleanup);
const program = ProgramName.spelled("claude-code");
const own: MapCard = { program, credential: { kind: "own" } };
const key: MapCard = { program, credential: { kind: "tag", name: "api.1" } };
const lock = { machine: "mac", account: key, instance: null };
const high = Effort.spelled("high");
const opus = ModelId.spelled("claude-opus-5-6");
const sonnet = ModelId.spelled("claude-sonnet-4-6");
const models = [
  { name: "Claude Opus 5.6", id: ModelId.spelled("opus") },
  { name: "Claude Sonnet 4.6", id: sonnet },
].map((m) => ({
  ...m,
  efforts: [high],
  preferred: false,
  route: null,
  defaultEffort: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
  price: null,
}));
const opts: ModelOptions = {
  machine: "mac",
  catalog: {
    entries: [
      {
        name: program,
        shown: "Claude Code",
        kind: "claude-code",
        on: true,
        models: {
          listed: { models, at: "2026-01-01T00:00:00Z" },
          failed: null,
        },
        accounts: [],
      },
    ],
    banned: [],
  },
  providers: {
    defaults: { model: opus, effort: high, lock: null },
    personal: null,
    catalog: [
      {
        ...own,
        id: providerId("mac", { account: own, instance: null }),
        reason: null,
        until: null,
        billing: "subscription",
        offers: models,
        lockable: true,
        instance: null,
        defaultAllowed: true,
      },
      {
        ...key,
        id: providerId("mac", lock),
        reason: null,
        until: null,
        billing: "key",
        offers: models,
        lockable: true,
        instance: null,
        defaultAllowed: true,
      },
    ],

    source: "role",
    families: [
      {
        id: ModelId.spelled("writers"),
        name: "Writing",
        members: ["claude-opus-*", "claude-sonnet-4-6"],
      },
    ],
    matches: [],
    keys: [
      {
        program,
        tag: "api.1",
        label: "EU West",
        endpoint: "https://eu.example.com",
      },
    ],
  },
  current: null,
  custom: false,
  temporary: false,
  issue: null,
  next: { ...own, model: models[0]!.id, effort: high },
};
const open = (value: ProviderChoice | null = null, options = opts) => {
  const writes: (ProviderChoice | null)[] = [];
  const view = render(
    <ProviderPicker
      options={options}
      value={value}
      cleared={null}
      save={async (x) => {
        writes.push(x);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  return {
    view,
    writes,
    press: async (name: string | RegExp) => {
      await act(async () => {
        fireEvent.click(view.getByRole("button", { name }));
      });
    },
  };
};
const main = opts.providers.catalog[0]!.id;
const meteredId = opts.providers.catalog[1]!.id;
const family = ModelId.spelled("writers");
const route = (model: ModelId, provider = main) => ({
  model,
  provider,
  effort: high,
  family: model === family,
  nearest: false,
});
test("choose a family once and put two other routes on either side of a different provider", async () => {
  const { view, writes, press } = open();
  await press("Writing");
  await press(/^Claude Code · Subscription/);
  expect(writes.at(-1)).toEqual({ routes: [route(family)] });
  await press("Add route");
  await press(/^Claude Sonnet 4.6/);
  await press(/EU West/);
  await press("Add route");
  await press(/^Claude Opus 5.6/);
  await press(/^Claude Code · Subscription/);
  await press("Move route 3 up");
  expect(writes.at(-1)).toMatchObject({
    routes: [
      { model: family, provider: main },
      { model: opus, provider: main },
      { model: sonnet, provider: meteredId },
    ],
  });
  await press("Move route 2 down");
  await press("Remove route 3");
  await press(/^Route 2 /);
  await press("high");
  await act(
    async () =>
      void fireEvent.click(
        view.getByRole("switch", { name: "Use nearest supported effort" }),
      ),
  );
  expect(writes.at(-1)).toEqual({
    routes: [route(family), { ...route(sonnet, meteredId), nearest: true }],
  });
  await press("Use default · Claude Opus 5.6");
  expect(writes.at(-1)).toBeNull();
});

test("the preview shows actual effort and availability in configured order, not billing order", () => {
  const { view } = open(
    {
      routes: [
        {
          ...route(family, meteredId),
          nearest: true,
          effort: Effort.spelled("xhigh"),
        },
        route(sonnet),
      ],
    },
    {
      ...opts,
      providers: {
        ...opts.providers,
        catalog: opts.providers.catalog.map((r, i) =>
          i ? { ...r, reason: "Provider limit" } : r,
        ),
      },
    },
  );
  const routes = within(
    view.getByRole("list", { name: "Routes in order" }),
  ).getAllByRole("listitem");
  expect(routes).toHaveLength(3);
  expect(routes[0]?.textContent).toMatch(
    /Claude Opus 5.6.*high.*EU West.*Metered.*Provider limit/,
  );
  expect(routes[2]?.textContent).toMatch(
    /Claude Sonnet 4.6.*high.*Subscription.*Available/,
  );
  expect(view.getByRole("status").textContent).toContain(
    "Next turn via Claude Code",
  );
});
test("choosing a provider first uses only its permitted program default", async () => {
  const { view, writes, press } = open(null, {
    ...opts,
    providers: {
      ...opts.providers,
      defaults: { model: null, effort: null, lock: null },
      catalog: opts.providers.catalog.map((p, i) => ({
        ...p,
        offers: [],
        defaultAllowed: i === 0,
      })),
    },
  });
  await press(/^Provider/);
  expect(
    (view.getByRole("button", { name: /EU West/ }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  await press(/^Claude Code · Subscription/);
  expect(writes).toEqual([
    {
      routes: [
        {
          provider: main,
          model: null,
          effort: null,
          family: false,
          nearest: false,
        },
      ],
    },
  ]);
  expect(
    view.queryByRole("switch", { name: "Use nearest supported effort" }),
  ).toBeNull();
});
test("a single provider choice stays exact and can be cleared as a whole", async () => {
  const { writes, press, view } = open({ routes: [route(sonnet, meteredId)] });
  expect(view.getByText(/Next turn via EU West/)).toBeTruthy();
  expect(view.getByText(/No fallback/)).toBeTruthy();
  expect(view.container.textContent).not.toContain(meteredId);
  expect(view.container.textContent).not.toMatch(/account|connection/i);
  await press(/Use default/);
  expect(writes).toEqual([null]);
});
test("a metered key takes over automatically when the first subscription is limited", () => {
  const { view } = open(null, {
    ...opts,
    next: { ...key, model: models[0]!.id, effort: high },
    providers: {
      ...opts.providers,
      catalog: opts.providers.catalog.map((one, i) =>
        i ? one : { ...one, reason: "Provider limit" },
      ),
    },
  });
  expect(view.getByText(/Next turn via EU West/)).toBeTruthy();
});

import { ModelDefaults, ModelMatches } from "../settings/provider-settings";
import {
  RoleId,
  type ModelDefault,
  type ModelMatch,
} from "../../../../packages/protocol/src/index";

test("setting a role route keeps the selected provider and leaves its garden unchanged", async () => {
  const defaults: ModelDefault[][] = [];
  const view = render(
    <ModelDefaults
      elsewhere={[]}
      machine={null}
      options={opts}
      roles={[{ value: RoleId.spelled("builder"), label: "Builder" }]}
      name="Willow"
      home={false}
      held={false}
      own={[{ role: null, lock, model: sonnet, effort: high }]}
      write={async (rows) => {
        defaults.push([...rows]);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  await chooseOption(
    view.getByRole("combobox", { name: "Set a role default" }),
    "Builder",
  );
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: /Claude Opus 5.6/ }));
  });
  expect(defaults).toEqual([
    [
      { role: null, lock, model: sonnet, effort: high },
      {
        role: RoleId.spelled("builder"),
        routes: [route(opus, meteredId)],
      },
    ],
  ]);
});

test("a manual model match offers only exact releases and records the provider id, offer and catalog evidence", async () => {
  const writes: ModelMatch[][] = [];
  const pending = { ...models[0]!, id: ModelId.spelled("opus-prod") };
  const view = render(
    <ModelMatches
      machine={null}
      options={{
        ...opts,
        providers: {
          ...opts.providers,
          catalog: [
            { ...opts.providers.catalog[0]!, offers: [pending, ...models] },
          ],
        },
      }}
      own={[]}
      held={false}
      write={async (rows) => {
        writes.push([...rows]);
        return null;
      }}
      ask={async () => null}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(view.getByRole("button", { name: /Review|Change a match/ }));
  expect(view.getByRole("button", { name: /Ask a Tendy/ })).toBeTruthy();
  expect(
    await optionsIn(view.getByRole("combobox", { name: "Matches" })),
  ).toEqual(["Claude Opus 5.6 · claude-opus-5-6"]);
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Keep separate" }));
  });
  expect(writes[0]?.[0]).toMatchObject({
    program,
    id: pending.id,
    model: null,
    evidence: expect.any(String),
  });
});

test("a new decision on a gateway model replaces the one saved before its provider was told apart, and an agent that chose it keeps running", async () => {
  const pi = ProgramName.spelled("pi");
  const gateway = {
    ...models[0]!,
    id: ModelId.spelled("litellm/opus-prod"),
    route: "litellm",
  };
  const signIn = {
    program: pi,
    credential: { kind: "tag" as const, name: "signin.litellm" },
  };
  const provider = {
    ...opts.providers.catalog[0]!,
    ...signIn,
    id: providerId(opts.machine, { account: signIn, instance: null }),
    offers: [gateway],
  };
  const before: ModelMatch = {
    program: pi,
    provider: providerId(opts.machine, {
      account: { program: pi, credential: { kind: "own" } },
      instance: null,
    }),
    id: gateway.id,
    evidence: matchEvidence(gateway),
    model: opus,
  };
  const writes: ModelMatch[][] = [];
  const view = render(
    <ModelMatches
      machine={null}
      options={{
        ...opts,
        providers: {
          ...opts.providers,
          catalog: [provider],
          matches: [before],
        },
      }}
      own={[before]}
      held={false}
      write={async (rows) => {
        writes.push([...rows]);
        return null;
      }}
      ask={async () => null}
    />,
    { wrapper: Timed },
  );
  expect(view.container.textContent).not.toContain("Needs review");
  fireEvent.click(view.getByRole("button", { name: "Change a match" }));
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Keep separate" }));
  });
  const [rules] = writes;
  expect(rules).toEqual([{ ...before, model: null }]);
  const runs = (model: ModelId) =>
    exactOffer(pi, [gateway], model, null, rules, provider.id)?.id ?? null;
  expect([runs(opus), runs(gateway.id)]).toEqual([null, gateway.id]);
});

test("Use garden clears the entire personal route and follows the garden", async () => {
  const writes: ModelDefault[][] = [];
  const role = RoleId.spelled("builder");
  const view = render(
    <ModelDefaults
      elsewhere={[]}
      machine={null}
      options={opts}
      roles={[{ value: role, label: "Builder" }]}
      name="Home"
      home
      held={false}
      own={[{ role, model: opus, effort: high, lock }]}
      write={async (rows) => {
        writes.push([...rows]);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Use garden" }));
  });
  expect(writes).toEqual([[]]);
});
test("editing a role keeps its backups and resetting restores the garden's family and effort policy", async () => {
  const role = RoleId.spelled("builder");
  const garden = { role: null, routes: [{ ...route(family), nearest: true }] };
  const builder = { role, routes: [route(opus, meteredId), route(sonnet)] };
  const writes: ModelDefault[][] = [];
  const view = render(
    <ModelDefaults
      options={opts}
      roles={[{ value: role, label: "Builder" }]}
      name="Home"
      home
      machine={null}
      elsewhere={[]}
      held={false}
      own={[garden, builder]}
      write={async (rows) => {
        writes.push([...rows]);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  const press = (name: string | RegExp) =>
    act(async () => {
      fireEvent.click(view.getByRole("button", { name }));
    });
  await press("Change model for Builder");
  await press("Default");
  expect(writes.at(-1)).toEqual([
    garden,
    {
      role,
      routes: [{ ...route(opus, meteredId), effort: null }, route(sonnet)],
    },
  ]);
  await press(/^Use default · Writing/);
  expect(writes.at(-1)).toEqual([garden]);
  expect(
    view.getByRole("switch", {
      name: "Use nearest supported effort",
      checked: true,
    }),
  ).toBeTruthy();
  await press("Default");
  expect(writes.at(-1)).toEqual([
    garden,
    { role, routes: [{ ...route(family), nearest: true, effort: null }] },
  ]);
});

test("a child preset editor keeps the inherited lock when choosing a model", async () => {
  const view = render(
    <ModelDefaults
      elsewhere={[]}
      machine={null}
      options={{
        ...opts,
        providers: {
          ...opts.providers!,
          defaults: { model: opus, effort: high, lock },
        },
      }}
      roles={[]}
      name="Weather"
      home={false}
      held={false}
      own={[]}
      write={async () => null}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(
    view.getByRole("button", { name: "Change model for Weather" }),
  );
  expect(view.getByText(/Next turn via EU West/)).toBeTruthy();
});

const waitingAtHome = {
  ...opts,
  next: null,
  providers: { ...opts.providers, defaults: { ...AWAITS_A_CHOICE } },
};

test("while work waits after an update every model can be chosen, and choosing one is a plain choice", async () => {
  const { view, writes, press } = open({ ...AWAITS_A_CHOICE }, waitingAtHome);
  const sonnet46 = view.getByRole("button", { name: /Claude Sonnet 4.6/ });
  expect(sonnet46.hasAttribute("disabled")).toBe(false);
  expect(view.container.textContent).not.toContain("Choose a new provider");
  await press(/Claude Sonnet 4.6/);
  await press(/^Claude Code · Subscription/);
  expect(writes).toEqual([{ routes: [{ ...route(sonnet), effort: null }] }]);
});

test("a default left waiting by an update says so, and Program default settles it", async () => {
  const writes: ModelDefault[][] = [];
  const view = render(
    <ModelDefaults
      elsewhere={[]}
      machine={null}
      options={waitingAtHome}
      roles={[]}
      name="Home"
      home
      held={false}
      own={[{ ...AWAITS_A_CHOICE, role: null }]}
      write={async (rows) => {
        writes.push([...rows]);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  expect(view.container.textContent).toContain(
    "Work waits until you choose a model",
  );
  fireEvent.click(view.getByRole("button", { name: "Change model for Home" }));
  fireEvent.click(view.getByRole("button", { name: /^Provider/ }));
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: /Program default/ }));
  });
  expect(writes).toEqual([
    [{ role: null, model: null, effort: null, lock: null }],
  ]);
});

test("Use default on a model chosen while work waited leaves nothing waiting", async () => {
  const writes: ModelDefault[][] = [];
  const view = render(
    <ModelDefaults
      elsewhere={[]}
      machine={null}
      options={opts}
      roles={[]}
      name="Home"
      home
      held={false}
      own={[{ ...AWAITS_A_CHOICE, model: sonnet, role: null }]}
      write={async (rows) => {
        writes.push([...rows]);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Use default" }));
  });
  expect(writes).toEqual([[]]);
});

test("a release a locked key lists in one region can be chosen, and an older saved name shows as its model", async () => {
  const regional = {
    ...models[0]!,
    id: ModelId.spelled("gateway/anthropic/us/claude-opus-5-6"),
  };
  const [subscription, metered] = opts.providers.catalog;
  const options: ModelOptions = {
    ...opts,
    providers: {
      ...opts.providers,
      defaults: { model: null, effort: null, lock: null },
      catalog: [subscription!, { ...metered!, offers: [regional] }],
    },
  };
  const { view, writes } = open({ model: null, effort: null, lock }, options);
  expect(view.getByRole("button", { name: "Writing" })).toBeTruthy();
  const row = view
    .getAllByRole("button", { name: /Claude Opus 5.6/ })
    .find((one) => !one.textContent?.includes("US"))!;
  expect(row.hasAttribute("disabled")).toBe(false);
  await act(async () => {
    fireEvent.click(row);
  });
  expect(writes).toEqual([
    { routes: [{ ...route(opus, meteredId), effort: null }] },
  ]);
  cleanup();
  const older = open(
    {
      model: separateFrom(subscription!.id, models[0]!),
      effort: null,
      lock: null,
    },
    opts,
  ).view;
  expect(
    older
      .getByRole("button", { name: /^Claude Opus 5.6/ })
      .getAttribute("aria-pressed"),
  ).toBe("true");
});

test("Program default at Home is saved as a choice even when Home had none", async () => {
  const writes: ModelDefault[][] = [];
  const view = render(
    <ModelDefaults
      options={opts}
      roles={[]}
      name="Home"
      home
      machine={null}
      elsewhere={[]}
      held={false}
      own={[]}
      write={async (rows) => {
        writes.push([...rows]);
        return null;
      }}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(view.getByRole("button", { name: "Change model for Home" }));
  fireEvent.click(view.getByRole("button", { name: /^Provider/ }));
  fireEvent.click(view.getByRole("button", { name: /Program default/ }));
  await act(async () => {});
  expect(writes).toEqual([
    [{ role: null, model: null, effort: null, lock: null }],
  ]);
});

test("a garden that goes back to the default follows its parent, by the parent's model name", async () => {
  const writes: ModelDefault[][] = [];
  const settings = (own: readonly ModelDefault[]) => (
    <ModelDefaults
      options={opts}
      roles={[]}
      name="Willow"
      home={false}
      machine={null}
      elsewhere={[]}
      held={false}
      own={own}
      write={async (rows) => {
        writes.push([...rows]);
        return null;
      }}
    />
  );
  const view = render(
    settings([{ role: null, model: sonnet, effort: null, lock: null }]),
    { wrapper: Timed },
  );
  fireEvent.click(
    view.getByRole("button", { name: "Change model for Willow" }),
  );
  fireEvent.click(view.getByRole("button", { name: /^Use default ·/ }));
  await act(async () => {});
  expect(writes).toEqual([[]]);
  view.rerender(
    settings([{ role: null, model: null, effort: null, lock: null }]),
  );
  expect(view.container.textContent).toContain("From parent · Claude Opus 5.6");
});

test("a program default saved as a model is named as the program's default", () => {
  const listed = {
    ...models[0]!,
    id: ModelId.spelled("default"),
    preferred: true,
  };
  const [subscription] = opts.providers.catalog;
  const options = {
    ...opts,
    providers: {
      ...opts.providers,
      catalog: [{ ...subscription!, offers: [listed] }],
    },
  };
  const saved = separateFrom(subscription!.id, listed);
  expect(modelName(options, saved)).toBeNull();
  const { container } = render(
    <ModelDefaults
      options={{
        ...options,
        providers: {
          ...options.providers,
          defaults: { model: saved, effort: null, lock: null },
        },
      }}
      roles={[]}
      name="Willow"
      home={false}
      machine={null}
      elsewhere={[]}
      held={false}
      own={[]}
      write={async () => null}
    />,
    { wrapper: Timed },
  );
  expect(container.textContent).toContain("Each program’s own default");
  expect(modelName(opts, opus)).toBe("Claude Opus 5.6");
});

test("while work waits the picker never says it will run, and an empty choice in a conversation changes nothing", async () => {
  const conversation = open(null, waitingAtHome);
  const says = "Work waits until you choose a model";
  expect(conversation.view.getByRole("status").textContent).toContain(says);
  await conversation.press(/^Provider/);
  await conversation.press(/Program default/);
  expect(conversation.view.getByRole("status").textContent).toContain(says);
  expect(conversation.writes).toEqual([]);
  await conversation.press(/Claude Sonnet 4.6/);
  await conversation.press(/^Claude Code · Subscription/);
  expect(conversation.view.getByRole("status").textContent).toContain(
    "Next turn via Claude Code",
  );
  cleanup();
  const view = render(
    <ModelDefaults
      options={waitingAtHome}
      roles={[]}
      name="Home"
      home
      machine={null}
      elsewhere={[]}
      held={false}
      own={[{ ...AWAITS_A_CHOICE, role: null }]}
      write={async () => null}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(view.getByRole("button", { name: "Change model for Home" }));
  expect(view.getByRole("status").textContent).toContain(says);
  fireEvent.click(view.getByRole("button", { name: /^Provider/ }));
  fireEvent.click(view.getByRole("button", { name: /Program default/ }));
  expect(view.getByRole("status").textContent).toContain(
    "Next turn via Claude Code",
  );
});

test("in settings Use default says work will wait exactly where saving it leaves it waiting", async () => {
  const builder = RoleId.spelled("builder");
  const chosen = { model: sonnet, effort: null, lock: null };
  const settled = { model: null, effort: null, lock: null };
  const afterUseDefault = async (
    own: readonly ModelDefault[],
    title: string,
    home: boolean,
  ) => {
    const writes: ModelDefault[][] = [];
    const view = render(
      <ModelDefaults
        options={waitingAtHome}
        roles={[{ value: builder, label: "Builder" }]}
        name="Willow"
        home={home}
        machine={null}
        elsewhere={[]}
        held={false}
        own={own}
        write={async (rows) => {
          writes.push([...rows]);
          return null;
        }}
      />,
      { wrapper: Timed },
    );
    fireEvent.click(
      view.getByRole("button", { name: "Change model for " + title }),
    );
    const picker = view.container.querySelector("[data-provider-picker]")!;
    fireEvent.click(
      [...picker.querySelectorAll("button")].find((one) =>
        one.textContent?.startsWith("Use default"),
      )!,
    );
    await act(async () => {});
    const says = view.getByRole("status").textContent;
    cleanup();
    return [says, writes];
  };
  const waits = "Work waits until you choose a model";
  const runs = "Next turn via Claude Code · Program default · Default effort";
  expect([
    await afterUseDefault([{ ...chosen, role: null }], "Willow", false),
    await afterUseDefault([{ ...chosen, role: null }], "Willow", true),
    await afterUseDefault([{ ...chosen, role: builder }], "Builder", false),
    await afterUseDefault(
      [
        { ...settled, role: null },
        { ...chosen, role: builder },
      ],
      "Builder",
      false,
    ),
  ]).toEqual([
    [waits, [[]]],
    [runs, [[{ ...settled, role: null }]]],
    [waits, [[]]],
    [runs, [[{ ...settled, role: null }]]],
  ]);
});

test("a garden set to Program default while Home waits says its work will run", () => {
  const view = render(
    <ModelDefaults
      options={waitingAtHome}
      roles={[]}
      name="Willow"
      home={false}
      machine={null}
      elsewhere={[]}
      held={false}
      own={[{ role: null, model: null, effort: null, lock: null }]}
      write={async () => null}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(
    view.getByRole("button", { name: "Change model for Willow" }),
  );
  expect(view.getByRole("status").textContent).toContain(
    "Next turn via Claude Code",
  );
});

test("each press applies at once, stays open for the next one, and goes back with the reason when it is refused", async () => {
  const writes: (ProviderChoice | null)[] = [];
  let refuse = false;
  function Kept() {
    const [value, keep] = useState<ProviderChoice | null>(null);
    return (
      <ProviderPicker
        options={opts}
        value={value}
        cleared={null}
        save={async (next) => {
          writes.push(next);
          if (refuse) return { tone: "error", words: "Not on this machine" };
          keep(next);
          return null;
        }}
      />
    );
  }
  const view = render(<Kept />, { wrapper: Timed });
  const press = (name: string | RegExp) =>
    act(async () => {
      fireEvent.click(view.getByRole("button", { name }));
    });
  const shown = () =>
    view
      .getAllByRole("button", { pressed: true })
      .map((one) => one.textContent);
  await press(/Claude Sonnet 4.6/);
  await press(/^Claude Code · Subscription/);
  await press("Default");
  expect(writes).toEqual([
    { routes: [route(sonnet)] },
    { routes: [{ ...route(sonnet), effort: null }] },
  ]);
  const before = shown();
  refuse = true;
  await press(/^Claude Opus 5.6/);
  expect(view.getByRole("alert").textContent).toBe("Not on this machine");
  expect(shown()).toEqual(before);
  expect(view.queryByRole("button", { name: "Save" })).toBeNull();
});

test("going back to the first model before the page heard of the second is saved too", async () => {
  const { writes, press } = open(
    { model: opus, effort: null, lock: null },
    opts,
  );
  await press(/Sonnet 4.6/);
  await press(/^Claude Code · Subscription/);
  await press(/^Claude Opus 5.6/);
  expect(writes.map((one) => one && firstModel(one))).toEqual([sonnet, opus]);
});

test("a role's first choice keeps its picker open as it was", async () => {
  const builder = RoleId.spelled("builder");
  function Page() {
    const [own, keep] = useState<readonly ModelDefault[]>([]);
    return (
      <ModelDefaults
        options={opts}
        roles={[{ value: builder, label: "Builder" }]}
        name="Home"
        home
        machine={null}
        elsewhere={[]}
        held={false}
        own={own}
        write={async (rows) => {
          keep(rows);
          return null;
        }}
      />
    );
  }
  const view = render(<Page />, { wrapper: Timed });
  await chooseOption(
    view.getByRole("combobox", { name: "Set a role default" }),
    "Builder",
  );
  const picker = () => view.container.querySelector("[data-provider-picker]");
  const before = picker();
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: /Sonnet 4.6/ }));
  });
  expect(before).not.toBeNull();
  expect(picker()).toBe(before);
});

test("the reviewer's picker goes back with the reason when its choice is refused", async () => {
  const view = render(
    <ReviewerPick
      picks={{
        kind: "read",
        options: opts,
        pickable: opts.catalog,
        readFor: new Map(),
      }}
      host={null as never}
      chosen={null}
      onChoose={async () => ({ tone: "error", words: "Not from here" })}
    />,
    { wrapper: Timed },
  );
  fireEvent.click(
    view.getByRole("button", { name: "Choose what the reviewer runs on" }),
  );
  const menu = within(await view.findByRole("dialog"));
  await act(async () => {
    fireEvent.click(menu.getByRole("button", { name: /Sonnet 4.6/ }));
  });
  await act(
    async () =>
      void fireEvent.click(
        menu.getByRole("button", { name: /^Claude Code · Subscription/ }),
      ),
  );
  expect(menu.getByRole("alert").textContent).toBe("Not from here");
  expect(
    menu
      .getByRole("button", { name: /Sonnet 4.6/ })
      .getAttribute("aria-pressed"),
  ).toBe("false");
});

test("the row that was pressed stays usable while its choice is saved, so the keyboard stays on it", async () => {
  const saving = Promise.withResolvers<null>();
  const view = render(
    <ProviderPicker
      options={opts}
      value={{ routes: [route(opus)] }}
      cleared={null}
      save={() => saving.promise}
    />,
    { wrapper: Timed },
  );
  const row = view.getByRole("button", { name: /Sonnet 4.6/ });
  await act(async () => {
    fireEvent.click(row);
  });
  expect(row.closest("[aria-busy=true]")).not.toBeNull();
  expect(row.isConnected && !row.hasAttribute("disabled")).toBe(true);
  await act(async () => saving.resolve(null));
});

test("a press made while an earlier choice is saving is saved after it, with both in force", async () => {
  const writes: (ProviderChoice | null)[] = [];
  const first = Promise.withResolvers<null>();
  const view = render(
    <ProviderPicker
      options={opts}
      value={null}
      cleared={null}
      save={(next) => {
        writes.push(next);
        return writes.length === 1 ? first.promise : Promise.resolve(null);
      }}
    />,
    { wrapper: Timed },
  );
  const press = (name: string | RegExp) =>
    act(async () => {
      fireEvent.click(view.getByRole("button", { name }));
    });
  await press(/Sonnet 4.6/);
  await press(/^Claude Code · Subscription/);
  await press(/^Provider/);
  await press(/EU West/);
  expect(writes).toHaveLength(1);
  expect(view.getByRole("button", { name: /^Provider/ }).textContent).toContain(
    "EU West",
  );
  await act(async () => first.resolve(null));
  expect(writes.at(-1)).toMatchObject({ routes: [route(sonnet, meteredId)] });
  expect(writes).toHaveLength(2);
});

test("pressing the provider setting a garden already has saves nothing", async () => {
  const { writes, press } = open(
    { model: null, effort: null, lock: null },
    waitingAtHome,
  );
  await press(/^Provider/);
  await press(/Program default/);
  expect(writes).toEqual([]);
});
