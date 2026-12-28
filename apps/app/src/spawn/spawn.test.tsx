import "../../test-support/dom";
import { markBeside, markOf, PLAIN } from "../../test-support/program-marks";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import {
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  RoleId,
  type Pickable,
  type Picked,
  type RecentModel,
  type RoleInfo,
  type StartWorks,
} from "../../../../packages/protocol/src/index";
import {
  offeredFirstOf,
  type Choice,
  type Offered,
  type RoleOn,
} from "../../../../packages/view/src/index";
import type { SpawnRepository } from "../../../../packages/view/src/repository";
import type { FolderLook, FoldersOn } from "../kit/folder-picker";
import { openMenu, ringOf } from "../../test-support/dom";
import {
  heldRecents,
  NEVER_ASKED,
  pickerHost,
  UNSAID,
} from "../../test-support/picker";
import { Timed } from "../../test-support/descriptions/seen";
import { Icon, type IconName } from "../kit/icons";
import type { Picks } from "../kit/route-picker";
import { SpawnComposer, type Draft, type Unstarted } from "./spawn";

afterEach(cleanup);

const roles = (...names: readonly string[]): readonly Choice<RoleId>[] =>
  names.map((name) => ({
    value: RoleId.spelled(name.toLowerCase()),
    label: name,
  }));

type Start = {
  readonly role: RoleId;
  readonly name: string | null;
  readonly brief: string;
};

type Repositories = (on: RoleOn) => SpawnRepository;

const IN_FOLDERS: Repositories = () => ({ kind: "folder" });

const REPOSITORIES: ReadonlySet<string> = new Set([
  "/Users/you/code/shelf",
  "/home/you/burrow",
]);

const NO_FOLDERS: FoldersOn = {
  kind: "on",
  where: "the machine you sit at",
  browse: async (at) => ({
    kind: "read",
    listing: { at: at ?? "/Users/you", folders: [], known: [] },
  }),
};

const LOOKED = async (_machine: string, at: string): Promise<FolderLook> => ({
  kind: "looked",
  folder: { at, kind: REPOSITORIES.has(at) ? "repository" : "plain" },
});

const OPUS = {
  id: ModelId.spelled("opus-x"),
  name: "Opus X",
  efforts: [Effort.spelled("high")],
  defaultEffort: null,
  preferred: true,
  ...UNSAID,
};

const SERVED: Pickable = {
  entries: [
    {
      name: ProgramName.spelled("work-pi"),
      kind: "pi",
      shown: "Pi",
      on: true,
      models: {
        listed: { models: [OPUS], at: "2026-11-18T09:00:00.000Z" },
        failed: null,
      },
      accounts: [],
    },
  ],
  ladders: [LadderName.spelled("agents")],
  maps: [],
  banned: [],
};

const UNSERVED: Pickable = { ...SERVED, ladders: [] };

type Asked = { readonly role: RoleId; readonly machine: string };

type Offers = (asked: Asked) => Picks;

const ONE_MACHINE: readonly Choice<string>[] = [
  { value: "local", label: "This machine" },
];

const TWO_MACHINES: readonly Choice<string>[] = [
  ...ONE_MACHINE,
  { value: "devbox", label: "devbox · last heard 5m ago" },
];

const dialogOn = (
  offered: readonly Choice<RoleId>[],
  first: RoleId | null,
  unstarted: Unstarted | null,
  machines: readonly Choice<string>[],
  machine: string,
  offers: Offers,
  repositoryOf: Repositories,
) => {
  const started: Start[] = [];
  const startedBy: string[] = [];
  const placed: string[] = [];
  const cancelled: string[] = [];
  const routes: (Picked | null)[] = [];
  const repositories: StartWorks[] = [];
  const asked: Asked[] = [];
  const settings: string[] = [];
  const noted: RecentModel[] = [];
  const drafts: Draft[] = [];
  const browsedOn: string[] = [];
  const shown = (held: readonly Choice<RoleId>[]) => (
    <SpawnComposer
      location={null}
      onDraft={() => {}}
      onHide={() => cancelled.push("cancel")}
      garden="Home"
      rolesOf={() => ({ roles: held, first })}
      machines={machines}
      machineNamed={(machine) => machine}
      machine={machine}
      unstarted={unstarted}
      readPicks={async (role, on) => {
        asked.push({ role, machine: on });
        return offers({ role, machine: on });
      }}
      host={pickerHost(heldRecents([], noted), NEVER_ASKED)}
      repositoryOf={repositoryOf}
      foldersOn={(on) => {
        browsedOn.push(on);
        return NO_FOLDERS;
      }}
      lookFolder={LOOKED}
      onSettings={() => settings.push("settings")}
      onStart={(role, name, brief, on, route, works, draft, by) => {
        startedBy.push(by);
        started.push({ role, name, brief });
        repositories.push(works);
        placed.push(on);
        routes.push(route);
        drafts.push(draft);
      }}
      onCancel={() => cancelled.push("cancel")}
    />
  );
  const view = render(shown(offered), { wrapper: Timed });
  return {
    view,
    started,
    startedBy,
    placed,
    cancelled,
    routes,
    repositories,
    asked,
    settings,
    drafts,
    browsedOn,
    rerender: (held: readonly Choice<RoleId>[]) => view.rerender(shown(held)),
    dialog: () => view.getByRole("region", { name: "New Tendy in Home" }),
  };
};

const SERVING: Offers = () => ({
  kind: "read",
  readFor: new Map(),
  pickable: SERVED,
});

const OFFERED_FIRST = RoleId.spelled("builder");

const dialogWith = (
  offered: readonly Choice<RoleId>[],
  unstarted: Unstarted | null,
) =>
  dialogOn(
    offered,
    OFFERED_FIRST,
    unstarted,
    ONE_MACHINE,
    "local",
    SERVING,
    IN_FOLDERS,
  );

const waits = (press: HTMLElement): boolean =>
  press.getAttribute("aria-disabled") === "true";

const typed = async (dialog: HTMLElement, words: string): Promise<void> => {
  await act(async () => {});
  fireEvent.input(
    within(dialog).getByRole("textbox", { name: "What it is for" }),
    { target: { value: words } },
  );
};

const nameBox = (dialog: HTMLElement): HTMLInputElement =>
  within(dialog).getByRole("textbox", { name: "Name" }) as HTMLInputElement;

describe("the new garden composer", () => {
  test("asks for a role among those offered and what it is for, starts only once both are given, and every press carries a glyph", async () => {
    const { started, dialog, view } = dialogWith(
      roles("Builder", "Fixer"),
      null,
    );
    expect(document.activeElement).toBe(
      within(dialog()).getByRole("textbox", { name: "What it is for" }),
    );
    expect(
      waits(within(dialog()).getByRole("button", { name: /^Start/ })),
    ).toBe(true);
    expect(
      within(dialog())
        .getAllByRole("button")
        .every((press) => press.querySelector("svg") !== null),
    ).toBe(true);

    await act(async () =>
      openMenu(within(dialog()).getByRole("button", { name: "Builder" })),
    );
    expect(
      view.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Builder", "Fixer"]);
    await act(async () =>
      fireEvent.click(view.getByRole("menuitem", { name: "Fixer" })),
    );
    await typed(dialog(), "  Add the products test  ");
    await act(async () =>
      fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })),
    );

    expect(started).toEqual([
      {
        role: RoleId.spelled("fixer"),
        name: null,
        brief: "Add the products test",
      },
    ]);
  });

  test("the name draws its own focus ring and the opening message uses the shared composer border", () => {
    const { dialog } = dialogWith(roles("Builder"), null);
    expect(ringOf(nameBox(dialog()))).toEqual([[], false]);
    const field = within(dialog()).getByRole("textbox", {
      name: "What it is for",
    });
    expect(
      field.closest("[data-composer]")?.firstElementChild?.className,
    ).toContain("focus-visible]:border-accent");
  });

  test("a one-line Name field above what it is for says Tend picks a name when it is left empty, and sends the name typed, or null when it is left blank", async () => {
    const sent = async (name: string): Promise<string | null | undefined> => {
      const { started, dialog, view } = dialogWith(roles("Builder"), null);
      fireEvent.input(nameBox(dialog()), { target: { value: name } });
      await typed(dialog(), "Tidy the README");
      await act(async () =>
        fireEvent.click(
          within(dialog()).getByRole("button", { name: /^Start/ }),
        ),
      );
      view.unmount();
      return started[0]?.name;
    };
    const { dialog, view } = dialogWith(roles("Builder"), null);
    const fields = within(dialog())
      .getAllByRole("textbox")
      .map((box) => [box.tagName, box.getAttribute("placeholder")]);
    view.unmount();
    expect([fields, await sent("shelf keeper"), await sent("   ")]).toEqual([
      [
        ["INPUT", "New Tendy"],
        ["TEXTAREA", "What should this Tendy work on?"],
      ],
      "shelf keeper",
      null,
    ]);
  });

  test("a refused start opens the dialog again with the refusal's words and everything typed, and may be started again", async () => {
    const why =
      "shelf keeper is taken by shelf keeper: type a name no other Tendy here goes by.";
    const first = dialogWith(roles("Builder", "Fixer"), null);
    await act(async () =>
      openMenu(within(first.dialog()).getByRole("button", { name: "Builder" })),
    );
    await act(async () =>
      fireEvent.click(first.view.getByRole("menuitem", { name: "Fixer" })),
    );
    fireEvent.input(nameBox(first.dialog()), {
      target: { value: "shelf keeper" },
    });
    await typed(first.dialog(), "Tidy the README");
    await act(async () =>
      fireEvent.click(
        within(first.dialog()).getByRole("button", { name: /^Start/ }),
      ),
    );
    first.view.unmount();
    const again = dialogWith(roles("Builder", "Fixer"), {
      draft: first.drafts[0]!,
      notice: { words: why, tone: "error" },
    });
    await act(async () => {});
    const shown = [
      within(again.dialog()).getByRole("alert").textContent,
      nameBox(again.dialog()).value,
      (
        within(again.dialog()).getByRole("textbox", {
          name: "What it is for",
        }) as HTMLTextAreaElement
      ).value,
    ];
    await act(async () =>
      fireEvent.click(
        within(again.dialog()).getByRole("button", { name: /^Start/ }),
      ),
    );
    expect([shown, again.started]).toEqual([
      [why, "shelf keeper", "Tidy the README"],
      [
        {
          role: RoleId.spelled("fixer"),
          name: "shelf keeper",
          brief: "Tidy the README",
        },
      ],
    ]);
  });

  test("the Enter that confirms composition does not start a Tendy, the next plain Enter does", async () => {
    const { started, dialog } = dialogWith(roles("Builder"), null);
    await typed(dialog(), "Check the report");
    const field = within(dialog()).getByRole("textbox", {
      name: "What it is for",
    });
    fireEvent.keyDown(field, {
      key: "Enter",
      keyCode: 229,
      isComposing: false,
    });
    fireEvent.keyDown(field, { key: "Enter", isComposing: true });
    expect(started).toHaveLength(0);
    fireEvent.keyDown(field, { key: "Enter" });
    expect(started).toHaveLength(1);
  });

  test("a pointer click, keyboard activation of Start and Enter in the brief retain their input method", async () => {
    const { startedBy, dialog } = dialogWith(roles("Builder"), null);
    await typed(dialog(), "Check the report");
    const start = within(dialog()).getByRole("button", { name: /^Start/ });
    fireEvent.click(start, { detail: 1 });
    fireEvent.click(start, { detail: 0 });
    fireEvent.keyDown(
      within(dialog()).getByRole("textbox", { name: "What it is for" }),
      { key: "Enter" },
    );
    expect(startedBy).toEqual(["pointer", "keys", "keys"]);
  });

  test("⌘↵ starts it from the words", async () => {
    const { started, dialog } = dialogWith(roles("Builder"), null);
    await typed(dialog(), "Tidy the README");
    await act(async () =>
      fireEvent.keyDown(
        within(dialog()).getByRole("textbox", { name: "What it is for" }),
        { key: "Enter", metaKey: true },
      ),
    );
    expect(started).toEqual([
      { role: RoleId.spelled("builder"), name: null, brief: "Tidy the README" },
    ]);
  });

  test("only Cancel and Escape leave the composer, clicking the garden never discards a draft", () => {
    const { cancelled, dialog, view } = dialogWith(roles("Builder"), null);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(dialog(), { key: "Escape" });
    fireEvent.click(view.container.firstElementChild!);
    expect(cancelled).toEqual(["cancel", "cancel"]);
  });

  test("with no role to give it says so and cannot start", async () => {
    const { dialog } = dialogWith([], null);
    expect(
      within(dialog()).getByText("No role can be given to a new Tendy."),
    ).toBeDefined();
    await typed(dialog(), "Tidy the README");
    expect(
      waits(within(dialog()).getByRole("button", { name: /^Start/ })),
    ).toBe(true);
  });

  test("the role the listing offers first is chosen, not the one at the top of the offer; with none offered first nothing is chosen until the person chooses, and Start waits", async () => {
    const fixerFirst = dialogOn(
      roles("Builder", "Gardener", "Fixer"),
      RoleId.spelled("fixer"),
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      IN_FOLDERS,
    );
    const chosenFirst = within(fixerFirst.dialog()).getByRole("button", {
      name: "Fixer",
    }).textContent;
    cleanup();
    const { started, dialog } = dialogOn(
      roles("Fixer", "Reviewer"),
      null,
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      IN_FOLDERS,
    );
    await typed(dialog(), "Tidy the README");
    const waited = waits(
      within(dialog()).getByRole("button", { name: /^Start/ }),
    );
    await act(async () =>
      openMenu(within(dialog()).getByRole("button", { name: "Choose a role" })),
    );
    await act(async () =>
      fireEvent.click(
        within(document.body).getByRole("menuitem", { name: "Reviewer" }),
      ),
    );
    await act(async () =>
      fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })),
    );
    expect([chosenFirst, waited, started.map((each) => each.role)]).toEqual([
      "Fixer",
      true,
      [RoleId.spelled("reviewer")],
    ]);
  });

  test("when two roles of the listing both say they are offered first, the sheet chooses neither and asks for a role", () => {
    const listed = (id: string, offeredFirst: boolean): RoleInfo => ({
      id: RoleId.spelled(id),
      name: id,
      palette: "role-1",
      offeredFirst,
      pickable: true,
      worksIn: "folder",
    });
    const { dialog } = dialogOn(
      roles("Builder", "Planner"),
      offeredFirstOf([listed("builder", true), listed("planner", true)]),
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      IN_FOLDERS,
    );
    expect(
      within(dialog()).getByRole("button", { name: "Choose a role" }),
    ).toBeDefined();
  });

  test("the role offered first is chosen by its id wherever it sits in the offer, and stays chosen when the offer changes around it", async () => {
    const { started, dialog, rerender } = dialogWith(
      roles("Reviewer", "Builder"),
      null,
    );
    rerender(roles("Builder"));
    expect(
      within(dialog()).getByRole("button", { name: "Builder" }),
    ).toBeDefined();
    await typed(dialog(), "Tidy the README");
    await act(async () =>
      fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })),
    );
    expect(started.map((each) => each.role)).toEqual([
      RoleId.spelled("builder"),
    ]);
  });
});

describe("where the new Tendy runs", () => {
  test("with one machine, the dialog offers no choice of where, and the start goes to it", async () => {
    const { placed, dialog } = dialogWith(roles("Builder"), null);
    expect(within(dialog()).queryByText("Machine")).toBeNull();
    await typed(dialog(), "Tidy the README");
    await act(async () =>
      fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })),
    );
    expect(placed).toEqual(["local"]);
  });

  test("with two, it offers each machine, the one it was opened with chosen at first, and the start goes to the machine chosen", async () => {
    const { placed, dialog, view } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      TWO_MACHINES,
      "devbox",
      SERVING,
      IN_FOLDERS,
    );
    expect(within(dialog()).getByText("Machine")).toBeDefined();
    const glyph = (name: IconName): string =>
      render(<Icon name={name} size={14} />).container.querySelector("svg")!
        .innerHTML;
    expect(
      within(dialog())
        .getByRole("button", { name: "devbox · last heard 5m ago" })
        .querySelector("svg")!.innerHTML,
    ).toBe(glyph("machine"));
    expect(glyph("machine")).not.toBe(glyph("square"));
    await act(async () =>
      openMenu(
        within(dialog()).getByRole("button", {
          name: "devbox · last heard 5m ago",
        }),
      ),
    );
    expect(
      view.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["This machine", "devbox · last heard 5m ago"]);
    await act(async () =>
      fireEvent.click(view.getByRole("menuitem", { name: "This machine" })),
    );
    await typed(dialog(), "Tidy the README");
    await act(async () =>
      fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })),
    );
    expect(placed).toEqual(["local"]);
  });

  test("a start on a machine whose link is down opens again on that machine, with the daemon's refusal", async () => {
    const why = "the link to devbox is down, so tendies.start got no answer";
    const first = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      TWO_MACHINES,
      "local",
      SERVING,
      IN_FOLDERS,
    );
    await act(async () =>
      openMenu(
        within(first.dialog()).getByRole("button", {
          name: TWO_MACHINES[0]!.label,
        }),
      ),
    );
    await act(async () =>
      fireEvent.click(
        first.view.getByRole("menuitem", { name: TWO_MACHINES[1]!.label }),
      ),
    );
    await typed(first.dialog(), "Tidy the README");
    await act(async () =>
      fireEvent.click(
        within(first.dialog()).getByRole("button", { name: /^Start/ }),
      ),
    );
    first.view.unmount();
    const { placed, dialog } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      { draft: first.drafts[0]!, notice: { words: why, tone: "error" } },
      TWO_MACHINES,
      "local",
      SERVING,
      IN_FOLDERS,
    );
    await act(async () => {});
    await act(async () =>
      fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })),
    );
    expect([
      first.placed,
      placed,
      within(dialog()).getByText(why) !== null,
    ]).toEqual([["devbox"], ["devbox"], true]);
  });
});

describe("the roles offered by the machine the new Tendy runs on", () => {
  const OFFERS: Readonly<Record<string, Offered>> = {
    local: {
      roles: roles("Builder", "Weeder"),
      first: RoleId.spelled("builder"),
    },
    devbox: {
      roles: roles("Sifter", "Builder"),
      first: RoleId.spelled("sifter"),
    },
  };
  const opened = () => {
    const started: { readonly role: RoleId; readonly machine: string }[] = [];
    const view = render(
      <SpawnComposer
        location={null}
        onDraft={() => {}}
        onHide={() => {}}
        garden="Home"
        rolesOf={(machine) => OFFERS[machine]!}
        machines={TWO_MACHINES}
        machineNamed={(machine) => machine}
        machine="local"
        unstarted={null}
        readPicks={async () => ({
          kind: "read",
          readFor: new Map(),
          pickable: SERVED,
        })}
        host={pickerHost(heldRecents([], []), NEVER_ASKED)}
        repositoryOf={IN_FOLDERS}
        foldersOn={() => NO_FOLDERS}
        lookFolder={LOOKED}
        onSettings={() => {}}
        onStart={(role, _name, _brief, machine) => {
          started.push({ role, machine });
        }}
        onCancel={() => {}}
      />,
      { wrapper: Timed },
    );
    return {
      view,
      started,
      dialog: () => view.getByRole("region", { name: "New Tendy in Home" }),
    };
  };
  const chose = async (
    view: ReturnType<typeof render>,
    dialog: HTMLElement,
    from: string,
    to: string,
  ) => {
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: from })),
    );
    await act(async () =>
      fireEvent.click(view.getByRole("menuitem", { name: to })),
    );
  };
  const offeredNow = async (
    view: ReturnType<typeof render>,
    dialog: HTMLElement,
    press: string,
  ): Promise<readonly (string | null)[]> => {
    await act(async () =>
      openMenu(within(dialog).getByRole("button", { name: press })),
    );
    const offered = view
      .getAllByRole("menuitem")
      .map((item) => item.textContent);
    fireEvent.keyDown(view.getAllByRole("menuitem")[0]!, { key: "Escape" });
    return offered;
  };

  test("switching machine offers that machine's roles, and a role picked that it does not list goes back to the role it offers first", async () => {
    const { view, started, dialog } = opened();
    await chose(view, dialog(), "Builder", "Weeder");
    await chose(view, dialog(), "This machine", "devbox · last heard 5m ago");
    expect(await offeredNow(view, dialog(), "Sifter")).toEqual([
      "Sifter",
      "Builder",
    ]);
    await typed(dialog(), "Sift the beds");
    await act(async () =>
      fireEvent.click(within(dialog()).getByRole("button", { name: /^Start/ })),
    );
    expect(started).toEqual([
      { role: RoleId.spelled("sifter"), machine: "devbox" },
    ]);
  });

  test("a role picked that the new machine also lists stays picked", async () => {
    const { view, dialog } = opened();
    await chose(view, dialog(), "Builder", "Weeder");
    await chose(view, dialog(), "Weeder", "Builder");
    await chose(view, dialog(), "This machine", "devbox · last heard 5m ago");
    expect(
      within(dialog()).getByRole("button", { name: "Builder" }),
    ).toBeDefined();
  });
});

describe("what the new Tendy runs on", () => {
  const spawnPress = (dialog: HTMLElement): HTMLButtonElement =>
    within(dialog).getByRole("button", { name: /^Start/ }) as HTMLButtonElement;

  test("when a ladder serves the role, the garden's ladder is chosen and the start sends no route", async () => {
    const { dialog, routes, asked } = dialogWith(roles("Builder"), null);
    expect(
      await within(dialog()).findByRole("button", {
        name: "Runs on: The garden's fallbacks",
      }),
    ).toBeDefined();
    expect(asked).toEqual([
      { role: RoleId.spelled("builder"), machine: "local" },
    ]);
    await typed(dialog(), "Tidy the README");
    await act(async () => fireEvent.click(spawnPress(dialog())));
    expect(routes).toEqual([null]);
  });

  test("when none does, nothing is chosen, the start is off, and the dialog says a program must be picked; a picked route is sent", async () => {
    const { dialog, routes, view } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      () => ({ kind: "read", readFor: new Map(), pickable: UNSERVED }),
      IN_FOLDERS,
    );
    const press = await within(dialog()).findByRole("button", {
      name: "Runs on: Choose a program",
    });
    expect(
      within(dialog()).getByText(
        "No Accounts map serves this role here: pick a program for it to run on.",
      ),
    ).toBeDefined();
    await typed(dialog(), "Tidy the README");
    expect(waits(spawnPress(dialog()))).toBe(true);
    await act(async () => fireEvent.click(press));
    const picker = within(
      view.getByRole("dialog", { name: "What the new Tendy runs on" }),
    );
    expect(picker.queryByRole("group", { name: "Fallbacks" })).toBeNull();
    await act(async () =>
      fireEvent.click(picker.getByRole("option", { name: "Opus X" })),
    );
    await act(async () =>
      fireEvent.click(picker.getByRole("option", { name: "high" })),
    );
    expect(
      within(dialog()).getByRole("button", {
        name: "Runs on: Pi · Opus X · high",
      }),
    ).toBeDefined();
    expect(within(dialog()).queryByText(/No Accounts map serves/)).toBeNull();
    await act(async () => fireEvent.click(spawnPress(dialog())));
    expect(routes).toEqual([
      {
        program: ProgramName.spelled("work-pi"),
        credential: { kind: "own" },
        model: ModelId.spelled("opus-x"),
        effort: Effort.spelled("high"),
      },
    ]);
  });

  test("the Runs on press draws the plain glyph until a program is picked, then the mark of the program's kind beside its name", async () => {
    const { dialog, view } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      () => ({ kind: "read", readFor: new Map(), pickable: UNSERVED }),
      IN_FOLDERS,
    );
    const press = await within(dialog()).findByRole("button", {
      name: "Runs on: Choose a program",
    });
    expect(markBeside(press)).toBe(PLAIN);
    await act(async () => fireEvent.click(press));
    const picker = within(
      view.getByRole("dialog", { name: "What the new Tendy runs on" }),
    );
    await act(async () =>
      fireEvent.click(picker.getByRole("option", { name: "Opus X" })),
    );
    await act(async () =>
      fireEvent.click(picker.getByRole("option", { name: "high" })),
    );
    expect(
      markBeside(
        within(dialog()).getByRole("button", {
          name: "Runs on: Pi · Opus X · high",
        }),
      ),
    ).toBe(markOf("pi"));
  });

  test("Escape in the picker closes the picker and leaves the dialog open", async () => {
    const { dialog, view, cancelled } = dialogWith(roles("Builder"), null);
    const press = await within(dialog()).findByRole("button", {
      name: "Runs on: The garden's fallbacks",
    });
    await act(async () => fireEvent.click(press));
    fireEvent.keyDown(
      view.getByRole("dialog", { name: "What the new Tendy runs on" }),
      { key: "Escape" },
    );
    expect([
      view.queryByRole("dialog", { name: "What the new Tendy runs on" }),
      cancelled,
    ]).toEqual([null, []]);
  });

  test("it reads again when the role or the machine changes; a picked route whose program is still on stays chosen", async () => {
    const offers: Offers = ({ machine }) => ({
      kind: "read",
      readFor: new Map(),
      pickable: machine === "devbox" ? SERVED : UNSERVED,
    });
    const { dialog, view, asked } = dialogOn(
      roles("Builder", "Fixer"),
      OFFERED_FIRST,
      null,
      TWO_MACHINES,
      "local",
      offers,
      IN_FOLDERS,
    );
    expect(
      await within(dialog()).findByRole("button", {
        name: "Runs on: Choose a program",
      }),
    ).toBeDefined();
    await act(async () =>
      openMenu(within(dialog()).getByRole("button", { name: "Builder" })),
    );
    await act(async () =>
      fireEvent.click(view.getByRole("menuitem", { name: "Fixer" })),
    );
    await act(async () =>
      openMenu(within(dialog()).getByRole("button", { name: "This machine" })),
    );
    await act(async () =>
      fireEvent.click(
        view.getByRole("menuitem", { name: "devbox · last heard 5m ago" }),
      ),
    );
    expect(
      await within(dialog()).findByRole("button", {
        name: "Runs on: The garden's fallbacks",
      }),
    ).toBeDefined();
    expect(asked).toEqual([
      { role: RoleId.spelled("builder"), machine: "local" },
      { role: RoleId.spelled("fixer"), machine: "local" },
      { role: RoleId.spelled("fixer"), machine: "devbox" },
    ]);
    await act(async () =>
      fireEvent.click(
        within(dialog()).getByRole("button", { name: /^Runs on/ }),
      ),
    );
    await act(async () =>
      fireEvent.click(view.getByRole("option", { name: "Pi" })),
    );
    await act(async () =>
      fireEvent.click(view.getByRole("option", { name: "Auto" })),
    );
    await act(async () =>
      openMenu(within(dialog()).getByRole("button", { name: "Fixer" })),
    );
    await act(async () =>
      fireEvent.click(view.getByRole("menuitem", { name: "Builder" })),
    );
    expect(
      await within(dialog()).findByRole("button", {
        name: "Runs on: Pi · Opus X · effort preview unavailable",
      }),
    ).toBeDefined();
  });

  test("a read that is refused says why, and nothing is chosen", async () => {
    const { dialog } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      () => ({ kind: "refused", why: "the link to devbox is down" }),
      IN_FOLDERS,
    );
    expect(
      await within(dialog()).findByText("the link to devbox is down"),
    ).toBeDefined();
    await typed(dialog(), "Tidy the README");
    expect(waits(spawnPress(dialog()))).toBe(true);
  });
});

describe("the folder the new Tendy works in", () => {
  const spawnPress = (dialog: HTMLElement): HTMLButtonElement =>
    within(dialog).getByRole("button", { name: /^Start/ }) as HTMLButtonElement;

  const ASKS: Repositories = () => ({
    kind: "asks",
    words: "Home has no repository yet: choose the folder this Tendy works in.",
  });

  const chosen = async (
    dialog: () => HTMLElement,
    view: ReturnType<typeof render>,
    path: string,
  ) => {
    fireEvent.click(
      within(dialog()).getByRole("button", {
        name: /^(Choose a folder|Change)$/,
      }),
    );
    const picker = view.getByRole("dialog", {
      name: "The folder the new Tendy works in",
    });
    fireEvent.change(within(picker).getByRole("searchbox"), {
      target: { value: path },
    });
    await act(async () =>
      fireEvent.click(
        within(picker)
          .getAllByRole("button")
          .find((press) => press.textContent?.startsWith("Choose"))!,
      ),
    );
    await act(async () => {});
  };

  test("for a role that works in a worktree, where the garden has a repository, it says which repository the worktree is of; a role that works in a folder says it has one of its own; and either starts in what the garden gives", async () => {
    const worktree: Repositories = (on) =>
      on.role === RoleId.spelled("builder")
        ? {
            kind: "worktree",
            words: "Works in a worktree of /Users/you/code/tend",
          }
        : { kind: "folder" };
    const { dialog, view, repositories } = dialogOn(
      roles("Builder", "Plan"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      worktree,
    );
    const builder = dialog().querySelector(
      "[data-spawn-repository]",
    )?.textContent;
    await act(async () =>
      openMenu(within(dialog()).getByRole("button", { name: "Builder" })),
    );
    await act(async () =>
      fireEvent.click(view.getByRole("menuitem", { name: "Plan" })),
    );
    const plan = dialog().querySelector("[data-spawn-repository]")?.textContent;
    await typed(dialog(), "Tidy the README");
    await act(async () => fireEvent.click(spawnPress(dialog())));
    expect([builder, plan, repositories]).toEqual([
      "Works in a worktree of /Users/you/code/tend",
      "Works in a folder of its own",
      [{ kind: "garden" }],
    ]);
  });

  test("where the garden gives none here, Start waits for a folder; a repository folder chosen is offered as a worktree of it or as itself, and the one picked goes with the start", async () => {
    const { dialog, view, repositories } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      ASKS,
    );
    await typed(dialog(), "Tidy the README");
    const waited = [
      waits(spawnPress(dialog())),
      within(dialog()).getByText("Start waits for a folder.") !== null,
    ];
    await chosen(dialog, view, "/Users/you/code/shelf");
    const offered = within(dialog())
      .getAllByRole("radio")
      .map((one) => [
        one.getAttribute("aria-label") ?? one.textContent,
        one.getAttribute("aria-checked") === "true",
      ]);
    await act(async () => fireEvent.click(spawnPress(dialog())));
    await act(async () =>
      fireEvent.click(
        within(dialog()).getByRole("radio", { name: "The folder itself" }),
      ),
    );
    await act(async () => fireEvent.click(spawnPress(dialog())));
    expect([
      waited,
      offered,
      within(dialog()).getByText("/Users/you/code/shelf") !== null,
      within(dialog())
        .getAllByRole("button")
        .every((press) => press.querySelector("svg") !== null),
    ]).toEqual([
      [true, true],
      [
        ["A worktree of it", true],
        ["The folder itself", false],
      ],
      true,
      true,
    ]);
    expect(repositories).toEqual([
      { kind: "repository", repository: "/Users/you/code/shelf" },
      { kind: "folder", at: "/Users/you/code/shelf" },
    ]);
  });

  test("a folder that is no repository is taken as it is, for any role, with no worktree offered", async () => {
    const { dialog, view, repositories } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      IN_FOLDERS,
    );
    await chosen(dialog, view, "/Users/you/notes");
    await typed(dialog(), "Sort the notes");
    await act(async () => fireEvent.click(spawnPress(dialog())));
    expect([
      within(dialog()).queryAllByRole("radio").length,
      within(dialog()).getByText("The folder as it is") !== null,
      repositories,
    ]).toEqual([0, true, [{ kind: "folder", at: "/Users/you/notes" }]]);
  });

  test("a role that works in a folder takes a repository folder as it is, with no worktree offered", async () => {
    const { dialog, view, repositories } = dialogOn(
      roles("Plan"),
      RoleId.spelled("plan"),
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      IN_FOLDERS,
    );
    await chosen(dialog, view, "/Users/you/code/shelf");
    await typed(dialog(), "Plan the shelf");
    await act(async () => fireEvent.click(spawnPress(dialog())));
    expect([
      within(dialog()).queryAllByRole("radio").length,
      within(dialog()).getByText("The folder as it is") !== null,
      repositories,
    ]).toEqual([0, true, [{ kind: "folder", at: "/Users/you/code/shelf" }]]);
  });

  test("a folder chosen on one machine is cleared when the Tendy is moved to another, and the picker then lists that machine's folders", async () => {
    const { dialog, view, repositories, browsedOn } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      TWO_MACHINES,
      "local",
      SERVING,
      ASKS,
    );
    await chosen(dialog, view, "/Users/you/code/shelf");
    await act(async () =>
      openMenu(within(dialog()).getByRole("button", { name: "This machine" })),
    );
    await act(async () =>
      fireEvent.click(view.getByRole("menuitem", { name: /^devbox/ })),
    );
    const cleared = [
      within(dialog()).queryByText("/Users/you/code/shelf"),
      within(dialog()).queryByRole("button", { name: "Choose a folder" }) !==
        null,
    ];
    await chosen(dialog, view, "/home/you/burrow");
    await typed(dialog(), "Dig the far bed");
    await act(async () => fireEvent.click(spawnPress(dialog())));
    expect([cleared, browsedOn.at(-1), repositories]).toEqual([
      [null, true],
      "devbox",
      [{ kind: "repository", repository: "/home/you/burrow" }],
    ]);
  });

  test("a folder its machine cannot look at says why, and Start waits for a folder", async () => {
    const why =
      "devbox runs an older Tend, so it cannot tell whether /home/you/burrow is a repository: update Tend there";
    const view = render(
      <SpawnComposer
        location={null}
        onDraft={() => {}}
        onHide={() => {}}
        garden="Home"
        rolesOf={() => ({ roles: roles("Builder"), first: OFFERED_FIRST })}
        machines={ONE_MACHINE}
        machineNamed={(machine) => machine}
        machine="local"
        unstarted={null}
        readPicks={async () => ({
          kind: "read",
          readFor: new Map(),
          pickable: SERVED,
        })}
        host={pickerHost(heldRecents([], []), NEVER_ASKED)}
        repositoryOf={ASKS}
        foldersOn={() => NO_FOLDERS}
        lookFolder={async () => ({ kind: "refused", why })}
        onSettings={() => {}}
        onStart={() => {}}
        onCancel={() => {}}
      />,
      { wrapper: Timed },
    );
    const dialog = () =>
      view.getByRole("region", { name: "New Tendy in Home" });
    fireEvent.click(
      within(dialog()).getByRole("button", { name: "Choose a folder" }),
    );
    const picker = view.getByRole("dialog", {
      name: "The folder the new Tendy works in",
    });
    fireEvent.change(within(picker).getByRole("searchbox"), {
      target: { value: "/home/you/burrow" },
    });
    await act(async () =>
      fireEvent.click(
        within(picker)
          .getAllByRole("button")
          .find((press) => press.textContent?.startsWith("Choose"))!,
      ),
    );
    await typed(dialog(), "Dig the burrow");
    expect([
      within(dialog()).getByRole("alert").textContent,
      waits(spawnPress(dialog())),
      within(dialog()).queryByText("/home/you/burrow"),
    ]).toEqual([why, true, null]);
  });

  test("while a folder chosen is read Start waits, and of two folders chosen in turn the last one stands, however the reads come back", async () => {
    const held: { readonly at: string; readonly answer: () => void }[] = [];
    const slow = (_machine: string, at: string): Promise<FolderLook> =>
      new Promise((done) =>
        held.push({
          at,
          answer: () => done({ kind: "looked", folder: { at, kind: "plain" } }),
        }),
      );
    const view = render(
      <SpawnComposer
        location={null}
        onDraft={() => {}}
        onHide={() => {}}
        garden="Home"
        rolesOf={() => ({ roles: roles("Builder"), first: OFFERED_FIRST })}
        machines={ONE_MACHINE}
        machineNamed={(machine) => machine}
        machine="local"
        unstarted={null}
        readPicks={async () => ({
          kind: "read",
          readFor: new Map(),
          pickable: SERVED,
        })}
        host={pickerHost(heldRecents([], []), NEVER_ASKED)}
        repositoryOf={IN_FOLDERS}
        foldersOn={() => NO_FOLDERS}
        lookFolder={slow}
        onSettings={() => {}}
        onStart={() => {}}
        onCancel={() => {}}
      />,
      { wrapper: Timed },
    );
    const dialog = () =>
      view.getByRole("region", { name: "New Tendy in Home" });
    const take = async (path: string) => {
      fireEvent.click(
        within(dialog()).getByRole("button", {
          name: /^(Choose a folder|Change)$/,
        }),
      );
      const picker = view.getByRole("dialog", {
        name: "The folder the new Tendy works in",
      });
      fireEvent.change(within(picker).getByRole("searchbox"), {
        target: { value: path },
      });
      await act(async () =>
        fireEvent.click(
          within(picker)
            .getAllByRole("button")
            .find((press) => press.textContent?.startsWith("Choose"))!,
        ),
      );
    };
    await typed(dialog(), "Sort the notes");
    await take("/Users/you/notes");
    await take("/Users/you/code");
    const reading =
      within(dialog()).queryByText("Start waits for the folder to be read.") !==
      null;
    const taken = held;
    await act(async () =>
      taken.find((one) => one.at === "/Users/you/code")!.answer(),
    );
    await act(async () =>
      taken.find((one) => one.at === "/Users/you/notes")!.answer(),
    );
    expect([
      reading,
      within(dialog()).queryByText("/Users/you/code") !== null,
      within(dialog()).queryByText("/Users/you/notes"),
    ]).toEqual([true, true, null]);
  });

  test("a folder chosen is led by its name, so however long its path is cut, which one it is stays readable", async () => {
    const long =
      "/Users/you/code/clients/the-long-running-client/archive/2026/shelf";
    const { dialog, view } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      ASKS,
    );
    await chosen(dialog, view, long);
    const shown = dialog().querySelector("[data-spawn-repository='chosen']")!;
    expect([
      shown.querySelector("[data-repository-name]")?.textContent,
      shown.querySelector(`[title='${long}']`)?.textContent,
    ]).toEqual(["shelf", long]);
  });

  const reopened = async (notice: Unstarted["notice"]) => {
    const first = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      ASKS,
    );
    await typed(first.dialog(), "Tidy the README");
    await chosen(first.dialog, first.view, "/Users/you/code/shelf");
    await act(async () => fireEvent.click(spawnPress(first.dialog())));
    first.view.unmount();
    const again = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      { draft: first.drafts[0]!, notice },
      ONE_MACHINE,
      "local",
      SERVING,
      ASKS,
    );
    await act(async () => {});
    return again.dialog;
  };

  test("a start answered in the informing tone opens again in that tone, not as a refusal, with the folder kept to spawn again", async () => {
    const words = "The new Tendy waits for the link to devbox.";
    const dialog = await reopened({ words, tone: "info" });
    const told = within(dialog()).getByRole("status");
    expect([
      told.textContent,
      told.dataset.tone,
      within(dialog()).queryByRole("alert"),
      waits(spawnPress(dialog())),
      within(dialog()).getByText("/Users/you/code/shelf") !== null,
    ]).toEqual([words, "info", null, false, true]);
  });

  test("a refused start is shown as a refusal", async () => {
    const dialog = await reopened({
      words: "no procedure tendies.start",
      tone: "error",
    });
    expect([
      within(dialog()).getByRole("alert").textContent,
      within(dialog()).getByRole("alert").dataset.tone,
    ]).toEqual(["no procedure tendies.start", "error"]);
  });
});

describe("what a Start that cannot be pressed waits for", () => {
  const ASKS: Repositories = () => ({
    kind: "asks",
    words: "Home has no repository yet: choose the folder this Tendy works in.",
  });

  const told = (
    dialog: HTMLElement,
  ): { readonly waits: boolean; readonly says: string | null } => {
    const press = within(dialog).getByRole("button", { name: /^Start/ });
    const described = press.getAttribute("aria-describedby");
    return {
      waits: waits(press),
      says:
        described === null
          ? null
          : (document.getElementById(described)?.textContent ?? null),
    };
  };

  test("with the Builder role and no repository, the press says it waits for a folder until one is given, and then says nothing", async () => {
    const { dialog, view } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      ASKS,
    );
    await typed(dialog(), "Tidy the README");
    const waiting = told(dialog());
    fireEvent.click(
      within(dialog()).getByRole("button", { name: "Choose a folder" }),
    );
    const picker = view.getByRole("dialog", {
      name: "The folder the new Tendy works in",
    });
    fireEvent.change(within(picker).getByRole("searchbox"), {
      target: { value: "/Users/you/code/shelf" },
    });
    await act(async () =>
      fireEvent.click(
        within(picker).getByRole("button", { name: "Choose shelf" }),
      ),
    );
    await act(async () => {});
    expect([
      waiting,
      told(dialog()),
      within(dialog()).queryByText(/^Start waits/),
    ]).toEqual([
      { waits: true, says: "Start waits for a folder." },
      { waits: false, says: null },
      null,
    ]);
  });

  test("while the programs are read, when they could not be read and when no program is on for the machine, Start says so and asks for no choice", async () => {
    const saidWith = async (offers: Offers) => {
      const { dialog } = dialogOn(
        roles("Builder"),
        OFFERED_FIRST,
        null,
        ONE_MACHINE,
        "local",
        offers,
        IN_FOLDERS,
      );
      await typed(dialog(), "Tidy the README");
      const said = told(dialog());
      cleanup();
      return said;
    };
    const off: Pickable = {
      entries: SERVED.entries.map((entry) => ({ ...entry, on: false })),
      ladders: [],
      maps: [],
      banned: [],
    };
    expect([
      await saidWith(() => ({ kind: "reading" })),
      await saidWith(() => ({
        kind: "refused",
        why: "The machine did not answer.",
      })),
      await saidWith(() => ({
        kind: "read",
        readFor: new Map(),
        pickable: off,
      })),
    ]).toEqual([
      { waits: true, says: "Start waits while the programs are read." },
      { waits: true, says: "Start waits: the programs could not be read." },
      { waits: true, says: "Start waits: no program is on for local." },
    ]);
  });

  test("a Start that cannot be pressed is still reached by the keyboard, says it is disabled, does nothing when pressed, and its sentence is announced when it changes", async () => {
    const { dialog, started } = dialogOn(
      roles("Builder"),
      OFFERED_FIRST,
      null,
      ONE_MACHINE,
      "local",
      SERVING,
      ASKS,
    );
    await typed(dialog(), "Tidy the README");
    const press = within(dialog()).getByRole("button", {
      name: /^Start/,
    }) as HTMLButtonElement;
    press.focus();
    const focused = document.activeElement === press;
    await act(async () => fireEvent.click(press));
    fireEvent.keyDown(dialog(), { key: "Enter", metaKey: true });
    const sentence = document.getElementById(
      press.getAttribute("aria-describedby") ?? "",
    );
    expect([
      focused,
      press.disabled,
      waits(press),
      started,
      sentence?.closest("[aria-live='polite']") !== null,
    ]).toEqual([true, false, true, [], true]);
  });

  test("every case that keeps Start from being pressed names what is missing, in the sheet's order", async () => {
    const opened = await (async () => {
      const { dialog } = dialogWith(roles("Builder"), null);
      await act(async () => {});
      return told(dialog());
    })();
    cleanup();
    const roleless = await (async () => {
      const { dialog } = dialogOn(
        roles("Fixer"),
        null,
        null,
        ONE_MACHINE,
        "local",
        SERVING,
        IN_FOLDERS,
      );
      await typed(dialog(), "Tidy the README");
      return told(dialog());
    })();
    cleanup();
    const unserved = await (async () => {
      const { dialog } = dialogOn(
        roles("Builder"),
        OFFERED_FIRST,
        null,
        ONE_MACHINE,
        "local",
        () => ({ kind: "read", readFor: new Map(), pickable: UNSERVED }),
        IN_FOLDERS,
      );
      await typed(dialog(), "Tidy the README");
      return told(dialog());
    })();
    cleanup();
    const everything = await (async () => {
      const { dialog } = dialogOn(
        roles("Builder"),
        OFFERED_FIRST,
        null,
        ONE_MACHINE,
        "local",
        () => ({ kind: "read", readFor: new Map(), pickable: UNSERVED }),
        ASKS,
      );
      await act(async () => {});
      return told(dialog());
    })();
    expect([opened, roleless, unserved, everything]).toEqual([
      { waits: true, says: "Start waits for what it is for." },
      { waits: true, says: "Start waits for a role." },
      { waits: true, says: "Start waits for a program to run on." },
      {
        waits: true,
        says: "Start waits for a program to run on, a folder and what it is for.",
      },
    ]);
  });
});
