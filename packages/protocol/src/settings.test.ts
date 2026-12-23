import { describe, expect, test } from "bun:test";

import { decodeWith, type Json } from "./decode";
import { ONE_WORD } from "./ids";
import {
  AUTOMATIONS_CHOICES,
  AUTOMATIONS_OPTIONS,
  automations,
  canWrite,
  control,
  emptyWords,
  fieldControl,
  fieldsRefusal,
  itemFieldRefusal,
  type ItemField,
  kindRefusal,
  lengthWords,
  listedSetting,
  writeAt,
  type Control,
  type FieldControl,
  type ListControl,
} from "./settings";

describe("a setting", () => {
  test("writes a value at the place its path names, the rest as it was", () => {
    const columns = { build: { auto: true, cap: 2 }, review: { auto: false } };
    expect(writeAt(columns, ["build", "auto"], false)).toEqual({
      build: { auto: false, cap: 2 },
      review: { auto: false },
    });
    expect(writeAt("dark", [], "light")).toBe("light");
    expect(columns.build.auto).toBe(true);
  });

  test("never makes a place: a path it holds no place at writes nothing", () => {
    expect(
      writeAt({ build: { auto: true } }, ["ship", "auto"], true),
    ).toBeNull();
    expect(writeAt({ build: [true] }, ["build", "0"], false)).toBeNull();
    expect(writeAt("dark", ["theme"], "light")).toBeNull();
  });

  test("its field writes only what it can make: a select one of its options, a toggle a boolean, text or a secret a string, JSON anything", () => {
    const light = { value: "light", words: "Light" };
    expect([
      canWrite(
        { kind: "select", options: [light, { value: "dark", words: "Dark" }] },
        "dark",
      ),
      canWrite({ kind: "select", options: [light] }, "dark"),
      canWrite({ kind: "select", options: [light] }, "Light"),
    ]).toEqual([true, false, false]);
    expect([
      canWrite({ kind: "toggle" }, true),
      canWrite({ kind: "toggle" }, "true"),
    ]).toEqual([true, false]);
    expect([
      canWrite({ kind: "text", trims: false }, "x"),
      canWrite({ kind: "secret" }, 1),
    ]).toEqual([true, false]);
    expect([
      canWrite({ kind: "json" }, { days: [1, 2] }),
      canWrite({ kind: "json" }, null),
    ]).toEqual([true, true]);
  });

  test("a folder is named from the root or left empty, and a repository is a folder or the address git fetches it from", () => {
    const folder = { kind: "folder" } as const;
    const repository = { kind: "repository" } as const;
    expect([
      canWrite(folder, ""),
      canWrite(folder, "/Users/you/code"),
      canWrite(folder, "code"),
      canWrite(folder, 7),
    ]).toEqual([true, true, false, false]);
    expect(kindRefusal(folder, "code")).toBe(
      "a folder is named from the root, like /Users/you/code, or left empty while none is chosen, and code does not start at /",
    );
    expect([
      canWrite(repository, "git@github.com:you/code.git"),
      canWrite(repository, "/Users/you/code"),
      canWrite(repository, 7),
    ]).toEqual([true, true, false]);
    expect(kindRefusal(repository, 7)).toBe(
      "a repository is a folder named from the root, like /Users/you/code, or the address git fetches it from, and 7 is not text",
    );
  });

  test("a count is a whole number from its least to its most, and says so in words", () => {
    const most = { kind: "count", least: 1, most: 100 } as const;
    expect([
      canWrite(most, 1),
      canWrite(most, 100),
      canWrite(most, 0),
      canWrite(most, 101),
      canWrite(most, 2.5),
      canWrite(most, "8"),
    ]).toEqual([true, true, false, false, false, false]);
    expect(kindRefusal(most, 0)).toBe(
      "a count here is a whole number from 1 to 100, and 0 is not",
    );
  });

  test("a length of time is kept in milliseconds, at least its least, and refused in hours and minutes", () => {
    const idle = { kind: "duration", least: 60_000 } as const;
    expect([
      canWrite(idle, 60_000),
      canWrite(idle, 7_200_000),
      canWrite(idle, 59_999),
      canWrite(idle, 90_000.5),
      canWrite(idle, "2h"),
    ]).toEqual([true, true, false, false, false]);
    expect([
      kindRefusal(idle, 30_000),
      kindRefusal(idle, 0),
      kindRefusal({ kind: "duration", least: 7_200_000 }, 5_400_000),
    ]).toEqual([
      "a length of time here is at least 1 minute, and 30 seconds is shorter",
      "a length of time here is at least 1 minute, and 0 seconds is shorter",
      "a length of time here is at least 2 hours, and 1 hour 30 minutes is shorter",
    ]);
    expect([
      lengthWords(60_000),
      lengthWords(7_200_000),
      lengthWords(5_400_000),
      lengthWords(120_000),
    ]).toEqual(["1 minute", "2 hours", "1 hour 30 minutes", "2 minutes"]);
  });

  test("an ssh host is one name, or left empty while none is chosen", () => {
    const host = { kind: "sshHost" } as const;
    expect([
      canWrite(host, ""),
      canWrite(host, "devbox"),
      canWrite(host, "dev box"),
      canWrite(host, "-oProxy"),
      canWrite(host, 1),
    ]).toEqual([true, true, false, false, false]);
    expect(kindRefusal(host, "dev box")).toBe(
      'an ssh host is one name from ~/.ssh/config, like devbox, and "dev box" is not one',
    );
  });

  test("each new kind decodes with what it needs and is refused without it", () => {
    const kinds = [
      { kind: "folder" },
      { kind: "repository" },
      { kind: "count", least: 1, most: 8 },
      { kind: "duration", least: 60_000 },
      { kind: "sshHost" },
    ];
    expect(kinds.map((one) => decodeWith(control, one).kind)).toEqual([
      "decoded",
      "decoded",
      "decoded",
      "decoded",
      "decoded",
    ]);
    expect(
      [
        { kind: "count", least: 1 },
        { kind: "count", most: 8 },
        { kind: "duration" },
      ].map((one) => decodeWith(control, one).kind),
    ).toEqual(["refused", "refused", "refused"]);
  });

  test("a list writes an array and nothing else, names the field that titles its rows, says what a new item starts as and the fields of its item", () => {
    const decisions = {
      kind: "list",
      titledBy: "says",
      shows: [],
      starts: { says: "" },
      fields: [
        {
          path: ["says"],
          label: "Says",
          control: { kind: "text", trims: false },
          when: null,
        },
      ],
    } as const;
    expect([
      canWrite(decisions, []),
      canWrite(decisions, [{ says: "a" }, 2]),
      canWrite(decisions, { says: "a" }),
      canWrite(decisions, null),
      canWrite(decisions, "[]"),
    ]).toEqual([true, true, false, false, false]);
    expect([
      decodeWith(control, decisions).kind,
      decodeWith(control, {
        kind: "list",
        titledBy: "says",
        shows: [],
        fields: [],
      }).kind,
      decodeWith(control, { kind: "list", starts: {}, fields: [] }).kind,
      decodeWith(control, {
        kind: "list",
        titledBy: "says",
        shows: [],
        starts: {},
      }).kind,
    ]).toEqual(["decoded", "refused", "refused", "refused"]);
    expect(decodeWith(control, decisions)).toEqual({
      kind: "decoded",
      value: decisions,
    } as never);
  });

  test("Tend's own kinds decode with the list or the options they carry, and are checked as that list or select", () => {
    const list = {
      kind: "list",
      titledBy: "says",
      shows: [],
      starts: { says: "" },
      fields: [
        {
          path: ["says"],
          label: "Says",
          control: { kind: "text", trims: false },
          when: null,
        },
      ],
    } as const;
    const options = [
      { value: "reviewing", words: "Reviews each call" },
      { value: "yolo", words: "Lets every call through" },
    ];
    const owned = [
      { kind: "programs", list },
      { kind: "carried", list },
      { kind: "starts", list },
      { kind: "fallbacks", list },
      { kind: "gate", options },
    ] as const;
    expect(owned.map((one) => decodeWith(control, one))).toEqual(
      owned.map((value) => ({ kind: "decoded", value })) as never,
    );
    expect(
      [
        { kind: "programs" },
        { kind: "carried", list: { kind: "select", options } },
        {
          kind: "starts",
          list: { kind: "list", titledBy: "says", shows: [], starts: {} },
        },
        { kind: "gate" },
        { kind: "gate", options: "yolo" },
      ].map((one) => decodeWith(control, one).kind),
    ).toEqual(["refused", "refused", "refused", "refused", "refused"]);
    expect(
      owned.map((one) => [
        canWrite(one, one.kind === "gate" ? "yolo" : [{ says: "a" }]),
        canWrite(one, one.kind === "gate" ? "maybe" : { says: "a" }),
      ]),
    ).toEqual(owned.map(() => [true, false]));
  });

  test("a machine is one name, or left empty while none is chosen", () => {
    const machine = { kind: "machine" } as const;
    expect([
      canWrite(machine, ""),
      canWrite(machine, "local"),
      canWrite(machine, "devbox"),
      canWrite(machine, "dev box"),
      canWrite(machine, 1),
    ]).toEqual([true, true, true, false, false]);
    expect(kindRefusal(machine, "dev box")).toBe(
      'a machine is local or the name of a linked machine, like devbox, and "dev box" is not one',
    );
  });

  test("a role is a role's id, or left empty while none is chosen, and none only where the field says what none means", () => {
    const role = { kind: "role", none: "Every role" } as const;
    const one = { kind: "role", none: null } as const;
    expect([
      canWrite(role, "builder"),
      canWrite(role, null),
      canWrite(one, "builder"),
      canWrite(one, null),
      canWrite(one, ""),
      canWrite(role, "Has Space"),
      canWrite(role, 7),
    ]).toEqual([true, true, true, false, true, false, false]);
    expect(kindRefusal(one, null)).toBe(
      "a role here is one of the roles Tend has, like builder, and null is not one",
    );
    expect(kindRefusal(role, "Has Space")).toBe(
      'a role here is one of the roles Tend has, like builder, or none, and "Has Space" is not one',
    );
  });

  test("a toolkit is a toolkit's id, or left empty while none is chosen, and its refusal says what an id looks like and claims no more", () => {
    const toolkit = { kind: "toolkit" } as const;
    expect([
      canWrite(toolkit, ""),
      canWrite(toolkit, "follow-ups"),
      canWrite(toolkit, "Pull requests"),
      canWrite(toolkit, null),
      canWrite(toolkit, 7),
    ]).toEqual([true, true, false, false, false]);
    expect(kindRefusal(toolkit, "Pull requests")).toBe(
      `a toolkit's id is ${ONE_WORD}, and "Pull requests" is not one`,
    );
    expect(kindRefusal(toolkit, "Pull requests")?.includes("loaded")).toBe(
      false,
    );
    expect([
      decodeWith(control, toolkit).kind,
      decodeWith(fieldControl, toolkit).kind,
      emptyWords(toolkit),
    ]).toEqual(["decoded", "decoded", "choose a toolkit"]);
  });

  test("a component is a toolkit's id, a dot and one of its components, or left empty while none is chosen; a toolkit's id may hold capitals, as its own id may, and its refusal says what one looks like and claims no more", () => {
    const component = { kind: "component" } as const;
    expect([
      canWrite(component, ""),
      canWrite(component, "board.garden"),
      canWrite(component, "pr.pull-request"),
      canWrite(component, "garden"),
      canWrite(component, "Board garden"),
      canWrite(component, null),
      canWrite(component, 7),
    ]).toEqual([true, true, true, false, false, false, false]);
    expect(
      [
        "board.garden.x",
        ".garden",
        "board.",
        "board garden.x",
        "Board.garden",
      ].map((value) => canWrite(component, value)),
    ).toEqual([false, false, false, false, true]);
    expect(kindRefusal(component, "garden")).toBe(
      'a component is a toolkit\'s id, a dot and one of its components, like board.garden, and "garden" is not one',
    );
    expect(kindRefusal(component, "garden")?.includes("loaded")).toBe(false);
    expect([
      decodeWith(control, component).kind,
      decodeWith(fieldControl, component).kind,
      emptyWords(component),
    ]).toEqual(["decoded", "decoded", "choose a component"]);
  });

  test("a moment is a date and time, or left empty while none is chosen", () => {
    const until = { kind: "moment" } as const;
    expect([
      canWrite(until, ""),
      canWrite(until, "2027-01-31T17:00:00.000Z"),
      canWrite(until, "next week"),
      canWrite(until, 1),
    ]).toEqual([true, true, false, false]);
    expect(kindRefusal(until, "next week")).toBe(
      'a moment is a date and a time with its zone, like 2027-01-31T17:00:00Z, and "next week" is not one',
    );
  });

  test("a moment names its zone, so the daemon and the page read the same instant wherever each runs", () => {
    const until = { kind: "moment" } as const;
    expect([
      canWrite(until, "2027-01-31T17:00:00+01:00"),
      canWrite(until, "2027-01-31T17:00Z"),
      canWrite(until, "2027-01-31T17:00:00"),
      canWrite(until, "2027"),
      canWrite(until, "Jan 31 2027 17:00"),
    ]).toEqual([true, true, false, false, false]);
  });

  test("a list's field is any kind a setting has, or one offered from another field of the same item", () => {
    const fields = [
      {
        path: ["machine"],
        label: "Machine",
        control: { kind: "machine" },
        when: null,
      },
      {
        path: ["kind"],
        label: "Kind",
        control: { kind: "programKind", machine: ["machine"] },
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
        path: ["name"],
        label: "Name",
        control: { kind: "text", trims: false },
        when: null,
      },
      {
        path: ["pinned"],
        label: "Pinned tools",
        control: { kind: "mcpTools", server: ["name"] },
        when: null,
      },
      {
        path: ["grants", "on"],
        label: "On",
        control: {
          kind: "select",
          options: [
            { value: "command", words: "Command" },
            { value: "tool", words: "Tool" },
          ],
        },
        when: null,
      },
    ];
    expect(
      decodeWith(control, {
        kind: "list",
        titledBy: "name",
        shows: [],
        starts: {},
        fields,
      }).kind,
    ).toBe("decoded");
    expect(
      [
        { kind: "list", titledBy: "x", shows: [], starts: {}, fields: [] },
        { kind: "secret" },
      ].map(
        (inner) =>
          decodeWith(control, {
            kind: "list",
            titledBy: "name",
            shows: [],
            starts: {},
            fields: [{ path: ["x"], label: "X", control: inner, when: null }],
          }).kind,
      ),
    ).toEqual(["refused", "refused"]);
    expect(
      ["programKind", "executable", "mcpTools"].map(
        (kind) =>
          decodeWith(control, {
            kind,
            machine: ["m"],
            program: ["p"],
            server: ["s"],
          }).kind,
      ),
    ).toEqual(["refused", "refused", "refused"]);
  });

  test("a program's path is named from the root, and pinned tools are a list of names", () => {
    const path = {
      kind: "executable",
      machine: ["machine"],
      program: ["kind"],
    } as const;
    const pinned = { kind: "mcpTools", server: ["name"] } as const;
    expect([
      canWrite(path, ""),
      canWrite(path, "/opt/pi"),
      canWrite(path, "pi"),
    ]).toEqual([true, true, false]);
    expect(kindRefusal(path, "pi")).toBe(
      "a program's path is named from the root, like /usr/local/bin/pi, and pi does not start at /",
    );
    expect([
      canWrite(pinned, []),
      canWrite(pinned, ["search"]),
      canWrite(pinned, [""]),
      canWrite(pinned, "search"),
    ]).toEqual([true, true, false, false]);
    expect(kindRefusal(pinned, "search")).toBe(
      'pinned tools are a list of the names a server lists, and "search" is not a list',
    );
    expect([
      canWrite({ kind: "programKind", machine: ["machine"] }, "pi"),
      canWrite({ kind: "programKind", machine: ["machine"] }, "has space"),
    ]).toEqual([true, false]);
  });

  test("a program's name is one word, said in plain words when it is not, and is filled from its kind", () => {
    const name = { kind: "programName", program: ["kind"] } as const;
    expect([
      canWrite(name, ""),
      canWrite(name, "claude-code"),
      canWrite(name, "work.pi_2"),
      canWrite(name, "Claude Code"),
      canWrite(name, "-pi"),
      canWrite(name, 7),
    ]).toEqual([true, true, true, false, false, false]);
    expect(kindRefusal(name, "Claude Code")).toBe(
      `a program's name is one word of letters, digits, '.', '_', ':' or '-', like claude-code, and "Claude Code" is not one`,
    );
    expect(emptyWords(name)).toBe("type a name, or choose its kind");
    const list = (program: readonly string[]): ListControl => ({
      kind: "list",
      titledBy: "name",
      shows: [],
      starts: { name: "", kind: "", machine: "" },
      fields: [
        {
          path: ["machine"],
          label: "Machine",
          control: { kind: "machine" },
          when: null,
        },
        {
          path: ["kind"],
          label: "Kind",
          control: { kind: "programKind", machine: ["machine"] },
          when: null,
        },
        {
          path: ["name"],
          label: "Name",
          control: { kind: "programName", program },
          when: null,
        },
      ],
    });
    expect([
      fieldsRefusal(list(["kind"])),
      fieldsRefusal(list(["name"])),
    ]).toEqual([
      null,
      "fields[2] is offered from name, which is not a programKind field",
    ]);
    expect(
      decodeWith(control, {
        kind: "list",
        titledBy: "name",
        shows: [],
        starts: {},
        fields: [{ path: ["name"], label: "Name", control: name, when: null }],
      }).kind,
    ).toBe("decoded");
  });

  const PROGRAMS: Control = {
    kind: "list",
    titledBy: "name",
    shows: [],
    starts: { name: "", machine: "", kind: "", executable: "", on: true },
    fields: [
      {
        path: ["name"],
        label: "Name",
        control: { kind: "text", trims: false },
        when: null,
      },
      {
        path: ["machine"],
        label: "Machine",
        control: { kind: "machine" },
        when: null,
      },
      {
        path: ["kind"],
        label: "Kind",
        control: { kind: "programKind", machine: ["machine"] },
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
    ],
  };

  test("a list refuses an item whose field is written outside its kind, naming the item and the field, and leaves a field an item does not hold to the list's own check", () => {
    const kept = {
      name: "pi",
      machine: "local",
      kind: "pi",
      executable: "/opt/pi",
      on: true,
    };
    expect(
      kindRefusal(PROGRAMS, [
        kept,
        { name: "far", machine: "local", kind: "pi", executable: "/opt/pi" },
      ]),
    ).toBeNull();
    expect(
      kindRefusal(PROGRAMS, [
        kept,
        { ...kept, name: "two", executable: "opt/pi" },
      ]),
    ).toBe(
      "item 2's Path: a program's path is named from the root, like /usr/local/bin/pi, and opt/pi does not start at /",
    );
    expect(kindRefusal(PROGRAMS, [{ ...kept, machine: "dev box" }])).toBe(
      'item 1\'s Machine: a machine is local or the name of a linked machine, like devbox, and "dev box" is not one',
    );
    expect(kindRefusal(PROGRAMS, [{ name: "pi" }, 7])).toBeNull();
    expect(kindRefusal(PROGRAMS, [{ name: 7 }])).toBe(
      "item 1's Name: its text field cannot write it",
    );
  });

  test("a list's fields are drawable: each names a place its new item holds, writable by its kind, and a field offered from another names one of the kind it needs", () => {
    expect(fieldsRefusal(PROGRAMS)).toBeNull();
    const list = PROGRAMS as Extract<Control, { readonly kind: "list" }>;
    const changed = (change: Partial<typeof list>): string | null =>
      fieldsRefusal({ ...list, ...change });
    expect(changed({ fields: [] })).toBe(
      "fields names none: a list says the fields of its item",
    );
    expect(changed({ starts: { name: "" } })).toBe(
      "fields[1] at machine names a place its new item, starts, does not hold",
    );
    expect(
      changed({ starts: { ...(list.starts as object), machine: "dev box" } }),
    ).toBe(
      'fields[1] at machine starts as "dev box", which its machine field cannot write',
    );
    expect(
      changed({
        fields: [
          ...list.fields,
          {
            path: ["name"],
            label: "Again",
            control: { kind: "text", trims: false },
            when: null,
          },
        ],
      }),
    ).toBe("fields names name twice");
    expect(
      changed({
        fields: [
          {
            path: [],
            label: "Whole",
            control: { kind: "text", trims: false },
            when: null,
          },
        ],
      }),
    ).toBe("fields[0] names no place in the item");
    expect(
      changed({
        fields: [
          list.fields[0]!,
          {
            path: ["kind"],
            label: "Kind",
            control: { kind: "programKind", machine: ["name"] },
            when: null,
          },
        ],
      }),
    ).toBe("fields[1] is offered from name, which is not a machine field");
    expect(
      changed({
        fields: [
          list.fields[0]!,
          list.fields[1]!,
          {
            path: ["executable"],
            label: "Path",
            control: {
              kind: "executable",
              machine: ["machine"],
              program: ["name"],
            },
            when: null,
          },
        ],
      }),
    ).toBe("fields[2] is offered from name, which is not a programKind field");
    expect(
      changed({
        fields: [
          list.fields[0]!,
          {
            path: ["pinned"],
            label: "Pinned",
            control: { kind: "mcpTools", server: ["nowhere"] },
            when: null,
          },
        ],
        starts: { name: "", pinned: [] },
      }),
    ).toBe("fields[1] is offered from nowhere, which is not a text field");
  });

  test("a list's field says when it applies: always, or while another field of the same item holds one of the values that field can write", () => {
    const GRANTS = {
      kind: "select",
      options: [
        { value: "allow", words: "Allow" },
        { value: "readOnlyGit", words: "Read-only git" },
      ],
    } as const;
    const list = (when: Json): Json => ({
      kind: "list",
      titledBy: "says",
      shows: [],
      starts: { says: "", grants: { kind: "allow", pattern: "" } },
      fields: [
        {
          path: ["says"],
          label: "Says",
          control: { kind: "text", trims: false },
          when: null,
        },
        {
          path: ["grants", "kind"],
          label: "Grants",
          control: GRANTS,
          when: null,
        },
        {
          path: ["grants", "pattern"],
          label: "Pattern",
          control: { kind: "text", trims: false },
          when,
        },
      ],
    });
    const decoded = (when: Json) => decodeWith(control, list(when));
    const refusal = (when: Json): string | null => {
      const read = decoded(when);
      return read.kind === "decoded" && read.value.kind === "list"
        ? fieldsRefusal(read.value)
        : read.kind;
    };
    expect([
      refusal(null),
      refusal({ path: ["grants", "kind"], is: ["allow"] }),
    ]).toEqual([null, null]);
    expect(
      decodeWith(control, {
        kind: "list",
        titledBy: "says",
        shows: [],
        starts: { says: "" },
        fields: [
          {
            path: ["says"],
            label: "Says",
            control: { kind: "text", trims: false },
          },
        ],
      }).kind,
    ).toBe("refused");
    expect(refusal({ path: ["grants", "on"], is: ["allow"] })).toBe(
      "fields[2] applies when grants.on is allow, and no field of the item is at grants.on",
    );
    expect(refusal({ path: ["grants", "kind"], is: ["always"] })).toBe(
      "fields[2] applies when grants.kind is always, which its select field cannot write",
    );
    expect(refusal({ path: ["grants", "kind"], is: [] })).toBe(
      "fields[2] applies when grants.kind is none of nothing: name a value it applies at, or write when: null",
    );
    expect(refusal({ path: ["grants", "pattern"], is: ["x"] })).toBe(
      "fields[2] applies when grants.pattern is x, which is itself",
    );
  });

  const DECISIONS: ListControl = {
    kind: "list",
    titledBy: "says",
    shows: [],
    starts: {
      says: "",
      grants: { kind: "allow", on: "command", pattern: "" },
      until: "",
    },
    fields: [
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
        path: ["grants", "on"],
        label: "On",
        control: {
          kind: "select",
          options: [{ value: "command", words: "Commands" }],
        },
        when: { path: ["grants", "kind"], is: ["allow"] },
      },
      {
        path: ["grants", "pattern"],
        label: "Pattern",
        control: { kind: "text", trims: false },
        when: { path: ["grants", "kind"], is: ["allow"] },
      },
      {
        path: ["until"],
        label: "Until",
        control: { kind: "moment" },
        when: null,
      },
    ],
  };

  test("a field applies by a field that always applies: one that depends on a field with its own when is refused, so there is no chain and no cycle", () => {
    expect(fieldsRefusal(DECISIONS)).toBeNull();
    const chained = DECISIONS.fields.map((field) =>
      field.label === "Pattern"
        ? { ...field, when: { path: ["grants", "on"], is: ["command"] } }
        : field,
    );
    expect(fieldsRefusal({ ...DECISIONS, fields: chained })).toBe(
      "fields[3] applies when grants.on is command, and grants.on applies only when grants.kind is allow: a field applies by one that always applies",
    );
  });

  test("an item holding nothing where its field applies is refused by that field, in words for its control; nothing where the field does not apply, or a field the item does not hold, is not", () => {
    const whole = {
      says: "make",
      grants: { kind: "allow", on: "command", pattern: "make *" },
      until: "2099-01-01T00:00:00Z",
    };
    expect(kindRefusal(DECISIONS, [whole])).toBeNull();
    expect(kindRefusal(DECISIONS, [whole, { ...whole, until: "" }])).toBe(
      "item 2's Until is empty: choose a date and a time",
    );
    expect(kindRefusal(DECISIONS, [{ ...whole, says: "" }])).toBe(
      "item 1's Says is empty: nothing is typed yet",
    );
    expect(
      kindRefusal(DECISIONS, [
        {
          ...whole,
          grants: { kind: "readOnlyGit", on: "command", pattern: "" },
        },
      ]),
    ).toBeNull();
    expect(
      kindRefusal(DECISIONS, [
        { says: "old", grants: { kind: "readOnlyGit" } },
      ]),
    ).toBeNull();
    expect(
      itemFieldRefusal(DECISIONS.fields[4]!, { ...whole, until: "" }),
    ).toEqual({ kind: "empty", words: "choose a date and a time" });
    expect(
      itemFieldRefusal(DECISIONS.fields[4]!, { ...whole, until: "soon" }),
    ).toEqual({
      kind: "wrong",
      words:
        'a moment is a date and a time with its zone, like 2027-01-31T17:00:00Z, and "soon" is not one',
    });
    expect(
      itemFieldRefusal(DECISIONS.fields[3]!, {
        ...whole,
        grants: { kind: "readOnlyGit", pattern: "" },
      }),
    ).toBeNull();
    expect(PROGRAM_EMPTIES.map((control) => emptyWords(control))).toEqual([
      "choose a machine",
      "choose a kind",
      "type its path, or use one found",
      "choose a role",
      "choose one",
      null,
      null,
    ]);
  });

  test("a choice not made yet says to choose one, not that its field cannot write it", () => {
    const program: ItemField = {
      path: ["program"],
      label: "Program",
      control: { kind: "select", options: [{ value: "pi", words: "Pi" }] },
      when: null,
    };
    expect([
      itemFieldRefusal(program, { program: "" }),
      itemFieldRefusal(program, { program: "gone" })?.kind,
      itemFieldRefusal(program, { program: "pi" }),
    ]).toEqual([{ kind: "empty", words: "choose one" }, "wrong", null]);
  });

  const PROGRAM_EMPTIES: readonly FieldControl[] = [
    { kind: "machine" },
    { kind: "programKind", machine: ["machine"] },
    { kind: "executable", machine: ["machine"], program: ["kind"] },
    { kind: "role", none: null },
    { kind: "select", options: [{ value: "a", words: "A" }] },
    { kind: "toggle" },
    { kind: "mcpTools", server: ["name"] },
  ];
});

test("automations offer each choice its decoder reads, in words, and no other", () => {
  expect(AUTOMATIONS_OPTIONS).toEqual([
    { value: "off", words: "Off" },
    { value: "on", words: "On" },
  ]);
  expect(
    AUTOMATIONS_OPTIONS.map((one) => decodeWith(automations, one.value).kind),
  ).toEqual(AUTOMATIONS_CHOICES.map(() => "decoded"));
});

describe("a listed setting", () => {
  const setting = {
    id: "hours.zone",
    path: [],
    label: "Time zone",
    value: "local",
    control: {
      kind: "select",
      options: [
        { value: "utc", words: "Utc" },
        { value: "local", words: "Local" },
      ],
    },
  };
  const kindOf = (value: unknown): string =>
    decodeWith(listedSetting, value).kind;

  test("says where its value comes from: chosen at a garden it names, or the default", () => {
    const home = { kind: "chosen", at: "t-home" };
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: false,
        from: home,
        above: home,
        critical: null,
        passes: null,
        aboveValue: "utc",
        default: "utc",
        items: null,
      }),
    ).toBe("decoded");
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: false,
        from: { kind: "default" },
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: "utc",
        default: "utc",
        items: null,
      }),
    ).toBe("decoded");
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: false,
        from: { kind: "chosen" },
        above: home,
        default: "utc",
      }),
    ).toBe("refused");
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: false,
        from: { kind: "above" },
        above: home,
        default: "utc",
      }),
    ).toBe("refused");
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: false,
        above: home,
        default: "utc",
      }),
    ).toBe("refused");
  });

  test("says where its value would come from without this garden's own choice, which is what clearing it gives", () => {
    const here = { kind: "chosen", at: "t-outer" };
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: true,
        from: here,
        above: { kind: "chosen", at: "t-home" },
        critical: null,
        passes: null,
        aboveValue: "utc",
        default: "utc",
        items: null,
      }),
    ).toBe("decoded");
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: true,
        from: here,
        default: "utc",
      }),
    ).toBe("refused");
  });

  test("carries its declared default, which may be null and is never left out", () => {
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: true,
        from: { kind: "chosen", at: "t-home" },
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: null,
        default: null,
        items: null,
      }),
    ).toBe("decoded");
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: true,
        from: { kind: "chosen", at: "t-home" },
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: null,
        items: null,
      }),
    ).toBe("refused");
  });

  test("a list says where each of its items was chosen; any other setting has no items, and says so", () => {
    const decisions = {
      id: "safety-rules.decisions",
      path: [],
      label: "Decisions",
      value: [{ says: "a" }, { says: "b" }],
      control: {
        kind: "list",
        titledBy: "says",
        shows: [],
        starts: { says: "" },
        fields: [
          {
            path: ["says"],
            label: "Says",
            control: { kind: "text", trims: false },
            when: null,
          },
        ],
      },
    };
    const items = [
      { value: { says: "a" }, from: { kind: "chosen", at: "t-outer" } },
      { value: { says: "b" }, from: { kind: "default" } },
    ];
    const here = { kind: "chosen", at: "t-outer" };
    expect(
      kindOf({
        setting: decisions,
        heading: "Safety rules",
        job: { id: "safety", name: "Safety" },
        chosen: true,
        from: here,
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: [{ says: "b" }],
        default: [{ says: "b" }],
        items,
      }),
    ).toBe("decoded");
    expect(
      kindOf({
        setting: decisions,
        heading: "Safety rules",
        job: { id: "safety", name: "Safety" },
        chosen: true,
        from: here,
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: [],
        default: [],
        items: [{ value: { says: "a" } }],
      }),
    ).toBe("refused");
    expect(
      kindOf({
        setting: decisions,
        heading: "Safety rules",
        job: { id: "safety", name: "Safety" },
        chosen: true,
        from: here,
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: [],
        default: [],
      }),
    ).toBe("refused");
  });

  test("carries the value its garden would take without its own choice, which may be null and is never left out", () => {
    const here = { kind: "chosen", at: "t-outer" };
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: true,
        from: here,
        above: { kind: "chosen", at: "t-home" },
        critical: null,
        passes: null,
        aboveValue: "local",
        default: "utc",
        items: null,
      }),
    ).toBe("decoded");
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: true,
        from: here,
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: null,
        default: null,
        items: null,
      }),
    ).toBe("decoded");
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: true,
        from: here,
        above: { kind: "chosen", at: "t-home" },
        default: "utc",
        items: null,
      }),
    ).toBe("refused");
  });

  test("says the words it is headed by, which are never left out", () => {
    expect(
      kindOf({
        setting,
        heading: "Working hours",
        job: { id: "gardens", name: "Gardens and roles" },
        chosen: false,
        from: { kind: "default" },
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: "utc",
        default: "utc",
        items: null,
      }),
    ).toBe("decoded");
    expect(
      kindOf({
        setting,
        chosen: false,
        from: { kind: "default" },
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: "utc",
        default: "utc",
        items: null,
      }),
    ).toBe("refused");
  });
});
