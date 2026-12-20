import { describe, expect, test } from "bun:test";

import { RoleId, type ItemField, type Json } from "../../protocol/src/index";
import {
  chosenIn,
  executableOffersOf,
  fieldNotesOf,
  fieldsApplyingOf,
  filledPathOf,
  itemWith,
  kindCalledOf,
  typedOf,
  machinePicksOf,
  momentNoteOf,
  momentOf,
  momentShownOf,
  programKindPicksOf,
  pinsWith,
  rolePicksOf,
  toolPicksOf,
  trimmedOf,
  TOOLS_SCREENFUL,
} from "./item-fields";

const MACHINES = [
  { value: "local", label: "This machine" },
  { value: "devbox", label: "devbox" },
];

const FOUND = {
  kind: "read",
  found: [
    { kind: "found", adapter: "pi", called: "Pi", path: "/opt/pi" },
    { kind: "missing", adapter: "codex", called: "Codex" },
    {
      kind: "found",
      adapter: "claude-code",
      called: "Claude Code",
      path: "/opt/claude",
    },
  ],
} as const;

describe("an item's field", () => {
  test("is written at its place, making the places it needs and keeping the rest as it was", () => {
    const kept = { says: "git", grants: { kind: "readOnlyGit" }, role: null };
    expect(itemWith(kept, ["grants", "pattern"], "git *")).toEqual({
      says: "git",
      grants: { kind: "readOnlyGit", pattern: "git *" },
      role: null,
    });
    expect(itemWith(kept, ["role"], "builder")).toEqual({
      ...kept,
      role: "builder",
    });
    expect(itemWith(7, ["says"], "a")).toEqual({ says: "a" });
    expect(kept.grants).toEqual({ kind: "readOnlyGit" });
  });
});

describe("the fields drawn", () => {
  const ALLOWS = { path: ["grants", "kind"], is: ["allow", "refuse"] };
  const FIELDS: readonly ItemField[] = [
    {
      path: ["says"],
      label: "Says",
      control: { kind: "text", trims: false },
      when: null,
    },
    {
      path: ["grants", "kind"],
      label: "Grants",
      control: {
        kind: "select",
        options: [
          { value: "allow", words: "Allow" },
          { value: "refuse", words: "Refuse" },
          { value: "readOnlyGit", words: "Read-only git" },
        ],
      },
      when: null,
    },
    {
      path: ["grants", "on"],
      label: "On",
      control: { kind: "text", trims: false },
      when: ALLOWS,
    },
    {
      path: ["grants", "pattern"],
      label: "Pattern",
      control: { kind: "text", trims: false },
      when: ALLOWS,
    },
  ];
  const labels = (item: Json): readonly string[] =>
    fieldsApplyingOf(FIELDS, item).map((field) => field.label);

  test("are those that apply to the item as it now is: always, or while the field they depend on holds a value they apply at", () => {
    expect(
      labels({
        says: "a",
        grants: { kind: "allow", on: "command", pattern: "make *" },
      }),
    ).toEqual(["Says", "Grants", "On", "Pattern"]);
    expect(
      labels({
        says: "a",
        grants: { kind: "readOnlyGit", on: "command", pattern: "make *" },
      }),
    ).toEqual(["Says", "Grants"]);
    expect(labels({ says: "a" })).toEqual(["Says", "Grants"]);
  });
});

describe("what an item's fields still need", () => {
  const ALLOWS = { path: ["grants", "kind"], is: ["allow"] };
  const FIELDS: readonly ItemField[] = [
    {
      path: ["says"],
      label: "Says",
      control: { kind: "text", trims: false },
      when: null,
    },
    {
      path: ["grants", "kind"],
      label: "Grants",
      control: {
        kind: "select",
        options: [
          { value: "allow", words: "Allow" },
          { value: "readOnlyGit", words: "Read-only git" },
        ],
      },
      when: null,
    },
    {
      path: ["grants", "pattern"],
      label: "Pattern",
      control: { kind: "text", trims: false },
      when: ALLOWS,
    },
    {
      path: ["machine"],
      label: "Machine",
      control: { kind: "machine" },
      when: null,
    },
    {
      path: ["until"],
      label: "Until",
      control: { kind: "moment" },
      when: null,
    },
  ];

  test("is said per field in words for its control, from the same refusal the daemon gives: what is empty where it applies, and what its kind cannot write", () => {
    const notes = fieldNotesOf(FIELDS, {
      says: "",
      grants: { kind: "allow", pattern: "" },
      machine: "",
      until: "2027-01-31T17:00:00",
    });
    expect([...notes]).toEqual([
      ["says", { kind: "empty", words: "Nothing is typed yet." }],
      ["grants.pattern", { kind: "empty", words: "Nothing is typed yet." }],
      ["machine", { kind: "empty", words: "Choose a machine." }],
      [
        "until",
        {
          kind: "wrong",
          words:
            "This was kept as 2027-01-31T17:00:00 with no time zone: choose the time again.",
        },
      ],
    ]);
    expect([
      ...fieldNotesOf(FIELDS, {
        says: "a",
        grants: { kind: "readOnlyGit", pattern: "" },
        machine: "local",
        until: "",
      }),
    ]).toEqual([
      ["until", { kind: "empty", words: "Choose a date and a time." }],
    ]);
    expect([
      ...fieldNotesOf(FIELDS, {
        says: "a",
        grants: { kind: "readOnlyGit" },
        machine: "local",
        until: "2099-01-01T00:00:00Z",
      }),
    ]).toEqual([]);
  });
});

describe("what is typed", () => {
  test("is trimmed by one rule, for a setting and an item alike: a text that says it trims, and a program's path", () => {
    expect([
      typedOf({ kind: "text", trims: true }, " tunnel\n"),
      typedOf({ kind: "text", trims: false }, " hi "),
      typedOf(
        { kind: "executable", machine: ["m"], program: ["k"] },
        " /opt/pi ",
      ),
    ]).toEqual(["tunnel", " hi ", "/opt/pi"]);
  });

  test("is trimmed where its field is a name, an address or a path, kept as typed where it is a person's own words, and left as kept where the field does not apply", () => {
    const fields: readonly ItemField[] = [
      {
        path: ["name"],
        label: "Name",
        control: { kind: "text", trims: true },
        when: null,
      },
      {
        path: ["says"],
        label: "Says",
        control: { kind: "text", trims: false },
        when: null,
      },
      {
        path: ["executable"],
        label: "Path",
        control: {
          kind: "executable",
          machine: ["machine"],
          program: ["kind"],
        },
        when: null,
      },
      {
        path: ["url"],
        label: "Address",
        control: { kind: "text", trims: true },
        when: { path: ["kind"], is: ["remote"] },
      },
    ];
    expect(
      trimmedOf(fields, {
        name: " pi ",
        says: " hi ",
        executable: " /opt/pi\n",
        url: " https://x ",
        kind: "local",
      }),
    ).toEqual({
      name: "pi",
      says: " hi ",
      executable: "/opt/pi",
      url: " https://x ",
      kind: "local",
    });
    expect(
      trimmedOf(fields, { name: 7, kind: "remote", url: " https://x " }),
    ).toEqual({ name: 7, kind: "remote", url: "https://x" });
  });
});

describe("a machine", () => {
  test("offers the machines Tend knows by the names people use, and says when the one kept is not among them", () => {
    expect(machinePicksOf(MACHINES, "devbox")).toEqual({
      word: "devbox",
      rows: [
        { value: "local", label: "This machine", chosen: false },
        { value: "devbox", label: "devbox", chosen: true },
      ],
      notes: [],
    });
    expect(machinePicksOf(MACHINES, "").word).toBe("Choose a machine");
    expect(machinePicksOf(MACHINES, "local").word).toBe("This machine");
    expect(machinePicksOf(MACHINES, "attic").notes).toEqual([
      "attic is not linked: link it under This machine, or choose another.",
    ]);
  });
});

describe("a role", () => {
  const ROLES = [
    { value: RoleId.spelled("builder"), label: "Builder" },
    { value: RoleId.spelled("fixer"), label: "Fixer" },
  ];

  test("offers none first where the field says what none means, then the roles Tend has by their names", () => {
    const picks = rolePicksOf(ROLES, "Every role", null);
    expect(picks.word).toBe("Every role");
    expect(picks.rows.map((row) => [row.label, row.chosen])).toEqual([
      ["Every role", true],
      ["Builder", false],
      ["Fixer", false],
    ]);
    expect(
      rolePicksOf(ROLES, null, "fixer").rows.map((row) => row.label),
    ).toEqual(["Builder", "Fixer"]);
    expect(rolePicksOf(ROLES, null, "fixer").word).toBe("Fixer");
    expect(rolePicksOf(ROLES, null, null).word).toBe("Choose a role");
  });

  test("says when the role kept is not one Tend has now, and still shows it by its name made from its id", () => {
    const picks = rolePicksOf(ROLES, "Every role", "night-owl");
    expect([picks.word, picks.notes]).toEqual([
      "Night owl",
      ["Night owl is not a role Tend has now."],
    ]);
  });
});

describe("a program's kind", () => {
  test("offers the programs Tend can run by the names the machine calls them, as it reports them, and keeps the kind as written", () => {
    const picks = programKindPicksOf(
      { machine: "devbox", named: "devbox", read: FOUND },
      "pi",
    );
    expect(picks.rows.map((row) => [row.value, row.label, row.chosen])).toEqual(
      [
        ["pi", "Pi", true],
        ["codex", "Codex", false],
        ["claude-code", "Claude Code", false],
      ],
    );
    expect(picks.word).toBe("Pi");
    expect(
      programKindPicksOf(
        { machine: "devbox", named: "devbox", read: FOUND },
        "",
      ).word,
    ).toBe("Choose a kind");
  });

  test("says when the machine was not found to have the kind chosen, and keeps it chosen", () => {
    const on = { machine: "devbox", named: "devbox", read: FOUND };
    expect([
      programKindPicksOf(on, "codex").word,
      programKindPicksOf(on, "codex").notes,
    ]).toEqual([
      "Codex",
      [
        "devbox was not found to have Codex: it stays chosen, and its path is typed.",
      ],
    ]);
    expect(programKindPicksOf(on, "opencode").notes).toEqual([
      "devbox was not found to have opencode: it stays chosen, and its path is typed.",
    ]);
    expect([
      programKindPicksOf(on, "pi").notes,
      programKindPicksOf(on, "").notes,
    ]).toEqual([[], []]);
  });

  test("says in words why there is nothing to offer: no machine yet, still reading, or the machine did not answer", () => {
    expect(
      programKindPicksOf({ machine: "", named: "", read: null }, "").notes,
    ).toEqual(["Choose its machine first."]);
    expect(
      programKindPicksOf(
        { machine: "devbox", named: "devbox", read: { kind: "reading" } },
        "",
      ).notes,
    ).toEqual(["Reading what devbox can run."]);
    expect(
      programKindPicksOf(
        {
          machine: "devbox",
          named: "devbox",
          read: { kind: "refused", why: "devbox is not linked" },
        },
        "",
      ).notes,
    ).toEqual(["What devbox can run could not be read: devbox is not linked"]);
  });
});

describe("a program's kind on its row", () => {
  test("is the name the machine's reading calls it, and its id while that machine has not been read", () => {
    expect([
      kindCalledOf(FOUND, "claude-code"),
      kindCalledOf({ kind: "reading" }, "claude-code"),
      kindCalledOf(undefined, "pi"),
      kindCalledOf(FOUND, "opencode"),
    ]).toEqual(["Claude Code", "claude-code", "pi", "opencode"]);
  });
});

describe("a program's name", () => {
  const FIELDS: readonly ItemField[] = [
    {
      path: ["kind"],
      label: "Kind",
      control: { kind: "programKind", machine: ["machine"] },
      when: null,
    },
    {
      path: ["name"],
      label: "Name",
      control: { kind: "programName", program: ["kind"] },
      when: null,
    },
  ];

  test("fills from the kind chosen while it is empty, and a name typed stays as it was typed", () => {
    expect(
      chosenIn(FIELDS, { name: "", kind: "" }, ["kind"], "claude-code"),
    ).toEqual({ name: "claude-code", kind: "claude-code" });
    expect(
      chosenIn(FIELDS, { name: "work", kind: "" }, ["kind"], "pi"),
    ).toEqual({ name: "work", kind: "pi" });
    expect(
      chosenIn(FIELDS, { name: "", kind: "pi" }, ["name"], "mine"),
    ).toEqual({ name: "mine", kind: "pi" });
    expect(typedOf(FIELDS[1]!.control, " pi ")).toBe("pi");
  });

  test("a path belongs to its kind and machine: choosing another of either empties it, and choosing the same again keeps it", () => {
    const WITH_PATH: readonly ItemField[] = [
      ...FIELDS,
      {
        path: ["executable"],
        label: "Path",
        control: {
          kind: "executable",
          machine: ["machine"],
          program: ["kind"],
        },
        when: null,
      },
    ];
    const held = {
      name: "claude-code",
      kind: "claude-code",
      machine: "local",
      executable: "/opt/claude",
    };
    expect(chosenIn(WITH_PATH, held, ["kind"], "codex")).toEqual({
      name: "codex",
      kind: "codex",
      machine: "local",
      executable: "",
    });
    expect(chosenIn(WITH_PATH, held, ["machine"], "devbox")).toEqual({
      ...held,
      machine: "devbox",
      executable: "",
    });
    expect(chosenIn(WITH_PATH, held, ["kind"], "claude-code")).toEqual(held);
    expect(
      chosenIn(WITH_PATH, held, ["executable"], "/usr/bin/claude"),
    ).toEqual({ ...held, executable: "/usr/bin/claude" });
  });

  test("a name filled from the kind follows the kind chosen next, until the person types one", () => {
    expect(
      chosenIn(
        FIELDS,
        { name: "claude-code", kind: "claude-code" },
        ["kind"],
        "codex",
      ),
    ).toEqual({ name: "codex", kind: "codex" });
    expect(
      chosenIn(
        FIELDS,
        { name: "claude-work", kind: "claude-code" },
        ["kind"],
        "codex",
      ),
    ).toEqual({ name: "claude-work", kind: "codex" });
  });
});

describe("a program's path", () => {
  test("is filled when the kind is chosen, the path is empty and the machine was found to have exactly one for that kind", () => {
    const on = { machine: "devbox", named: "devbox", read: FOUND };
    expect([
      filledPathOf(on, "pi", ""),
      filledPathOf(on, "pi", "/home/me/pi"),
      filledPathOf(on, "codex", ""),
      filledPathOf(on, "", ""),
      filledPathOf({ ...on, read: { kind: "reading" } }, "pi", ""),
    ]).toEqual(["/opt/pi", null, null, null, null]);
    const twice = {
      ...on,
      read: {
        kind: "read",
        found: [
          ...FOUND.found,
          { kind: "found", adapter: "pi", called: "Pi", path: "/usr/bin/pi" },
        ],
      },
    } as const;
    expect(filledPathOf(twice, "pi", "")).toBeNull();
  });

  test("is offered from what the chosen machine was found to have for the chosen kind", () => {
    expect(
      executableOffersOf(
        { machine: "devbox", named: "devbox", read: FOUND },
        "pi",
        "",
      ),
    ).toEqual({ offers: ["/opt/pi"], notes: [] });
    expect(
      executableOffersOf(
        { machine: "devbox", named: "devbox", read: FOUND },
        "pi",
        "/opt/pi",
      ),
    ).toEqual({ offers: [], notes: [] });
  });

  test("says when nothing was found and the path is to be typed, and why else there is nothing to offer", () => {
    expect(
      executableOffersOf(
        { machine: "devbox", named: "devbox", read: FOUND },
        "codex",
        "",
      ).notes,
    ).toEqual(["devbox has no Codex on its path: type where it is."]);
    expect(
      executableOffersOf({ machine: "", named: "", read: null }, "pi", "")
        .notes,
    ).toEqual(["Choose its machine first."]);
    expect(
      executableOffersOf(
        { machine: "devbox", named: "devbox", read: FOUND },
        "",
        "",
      ).notes,
    ).toEqual(["Choose its kind first."]);
    expect(
      executableOffersOf(
        {
          machine: "devbox",
          named: "devbox",
          read: { kind: "refused", why: "it did not answer" },
        },
        "pi",
        "",
      ).notes,
    ).toEqual(["What devbox has could not be read: it did not answer"]);
  });
});

describe("pinned tools", () => {
  const TOOLS = {
    kind: "read",
    tools: [
      { name: "search", description: "Finds notes" },
      { name: "write", description: "Writes a note" },
    ],
  } as const;

  test("are picked from the tools the server lists, the pinned first in the order they were pinned, and a pinned tool the server no longer lists is still shown as pinned", () => {
    const picks = toolPicksOf("notes", TOOLS, ["write", "gone"], "");
    expect(picks.rows).toEqual([
      { name: "write", description: "Writes a note", chosen: true },
      { name: "gone", description: "notes does not list it now", chosen: true },
      { name: "search", description: "Finds notes", chosen: false },
    ]);
    expect([picks.notes, picks.filters]).toEqual([[], false]);
  });

  test("past a screenful, are filtered by name or what they do; the pinned stay listed first whatever is typed, and a filter that matches no other says so", () => {
    const many = {
      kind: "read",
      tools: Array.from({ length: TOOLS_SCREENFUL + 1 }, (_, at) => ({
        name: `tool_${at}`,
        description: at === 3 ? "Opens a board" : "Does a thing",
      })),
    } as const;
    expect([
      toolPicksOf("boards", many, [], "").filters,
      toolPicksOf(
        "boards",
        { kind: "read", tools: many.tools.slice(1) },
        [],
        "",
      ).filters,
    ]).toEqual([true, false]);
    const picks = toolPicksOf("boards", many, ["tool_9", "tool_2"], "BOARD");
    expect(picks.rows.map((row) => [row.name, row.chosen])).toEqual([
      ["tool_9", true],
      ["tool_2", true],
      ["tool_3", false],
    ]);
    expect(toolPicksOf("boards", many, ["tool_9"], "zz").notes).toEqual([
      "No other tool boards lists matches zz.",
    ]);
  });

  test("are kept in the order the person pinned them: one pinned goes last, one unpinned leaves the rest as they were", () => {
    expect([
      pinsWith(["write", "gone"], "search", true),
      pinsWith(["write", "gone", "search"], "gone", false),
      pinsWith(["write"], "write", true),
      pinsWith(null, "write", true),
    ]).toEqual([
      ["write", "gone", "search"],
      ["write", "search"],
      ["write"],
      ["write"],
    ]);
  });

  test("say in words why there is nothing to offer", () => {
    expect(toolPicksOf("notes", { kind: "unsaved" }, [], "").notes).toEqual([
      "Its tools are offered once it is added and signed in.",
    ]);
    expect(toolPicksOf("notes", { kind: "reading" }, [], "").notes).toEqual([
      "Reading the tools notes lists.",
    ]);
    expect(
      toolPicksOf(
        "notes",
        { kind: "refused", why: 'The MCP server "notes" is signed out' },
        [],
        "",
      ).notes,
    ).toEqual(['The MCP server "notes" is signed out']);
    expect(
      toolPicksOf("notes", { kind: "read", tools: [] }, [], "").notes,
    ).toEqual(["notes lists no tools."]);
  });
});

describe("a moment", () => {
  test("is shown as a date and time on the viewer's clock and kept as the moment it names", () => {
    expect(momentShownOf("2027-01-31T17:00:00.000Z", "Europe/Madrid")).toBe(
      "2027-01-31T18:00",
    );
    expect(momentOf("2027-01-31T18:00", "Europe/Madrid")).toBe(
      "2027-01-31T17:00:00.000Z",
    );
    expect(momentOf("2027-07-01T09:30", "America/New_York")).toBe(
      "2027-07-01T13:30:00.000Z",
    );
    expect(momentShownOf("2027-07-01T13:30:00.000Z", "America/New_York")).toBe(
      "2027-07-01T09:30",
    );
  });

  test("left empty is shown empty and kept empty", () => {
    expect([
      momentShownOf("", "UTC"),
      momentShownOf(null, "UTC"),
      momentOf("", "UTC"),
    ]).toEqual(["", "", ""]);
  });

  test("kept with no zone is shown empty, never as a time the daemon would read differently", () => {
    expect(momentShownOf("2027-01-31T17:00:00", "Europe/Madrid")).toBe("");
  });

  test("kept with no zone, or as no time at all, says what was kept and that the time is to be chosen again; one that names its zone, or none chosen yet, says nothing", () => {
    expect(momentNoteOf("2027-01-31T17:00:00")).toBe(
      "This was kept as 2027-01-31T17:00:00 with no time zone: choose the time again.",
    );
    expect(momentNoteOf("soon")).toBe(
      "This was kept as soon, which is not a date and a time: choose the time again.",
    );
    expect(momentNoteOf(7)).toBe(
      "This was kept as 7, which is not a date and a time: choose the time again.",
    );
    expect([
      momentNoteOf("2027-01-31T17:00:00Z"),
      momentNoteOf(""),
      momentNoteOf(null),
    ]).toEqual([null, null, null]);
  });
});
