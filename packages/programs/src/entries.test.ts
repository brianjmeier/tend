import { describe, expect, test } from "bun:test";

import {
  fieldsRefusal,
  kindRefusal,
  ProgramName,
  type Json,
} from "../../protocol/src/index";
import { parseMachineId, type MachineId } from "../../world/src/index";
import {
  chosenEntry,
  entriesIn,
  KINDS,
  programsRefusal,
  PROGRAMS_LIST,
  readPrograms,
  shownNameOf,
  type ProgramEntry,
} from "./entries";

const machine = (name: string): MachineId => parseMachineId(name) as MachineId;

const LOCAL = machine("local");
const DEVBOX = machine("devbox");

const claude = {
  name: "claude",
  kind: "claude-code",
  machine: "local",
  executable: "/opt/claude",
  on: true,
};
const pi = {
  name: "pi",
  kind: "pi",
  machine: "devbox",
  executable: "/usr/bin/pi",
  on: false,
};

const opencode = {
  name: "opencode",
  kind: "opencode",
  machine: "local",
  executable: "/opt/opencode/bin/opencode",
  on: true,
};
const antigravity = {
  name: "antigravity",
  kind: "antigravity",
  machine: "local",
  executable: "/opt/agy/bin/agy",
  on: true,
};

const read = (value: Json): readonly ProgramEntry[] => {
  const answer = readPrograms(value);
  if (answer.kind === "refused") throw new Error(answer.why);
  return answer.entries;
};

const why = (value: Json): string | null => {
  const answer = readPrograms(value);
  return answer.kind === "refused" ? answer.why : null;
};

describe("the person's list of programs", () => {
  test("a list of each kind reads as entries of that kind, in the order given; an empty list reads as none", () => {
    expect(read([claude, pi, opencode, antigravity])).toEqual([
      {
        kind: "claude-code",
        name: ProgramName.spelled("claude"),
        machine: LOCAL,
        executable: "/opt/claude",
        on: true,
      },
      {
        kind: "pi",
        name: ProgramName.spelled("pi"),
        machine: DEVBOX,
        executable: "/usr/bin/pi",
        on: false,
      },
      {
        kind: "opencode",
        name: ProgramName.spelled("opencode"),
        machine: LOCAL,
        executable: "/opt/opencode/bin/opencode",
        on: true,
      },
      {
        kind: "antigravity",
        name: ProgramName.spelled("antigravity"),
        machine: LOCAL,
        executable: "/opt/agy/bin/agy",
        on: true,
      },
    ]);
    expect(read([])).toEqual([]);
    expect(KINDS).toEqual(["claude-code", "pi", "opencode", "antigravity"]);
  });

  test("each refusal names the entry and what is wrong with it", () => {
    expect(why({ programs: [claude] })).toBe(
      "programs is a list of programs, each with its name, kind, machine, executable and on",
    );
    expect(why([claude, "pi"])).toBe(
      "program 2 is not a program: programs is a list of programs, each with its name, kind, machine, executable and on",
    );
    expect(why([{ ...claude, kind: "made-up" }])).toBe(
      'program 1 is of the kind "made-up", and Tend has an adapter for claude-code, pi, opencode and antigravity only',
    );
    expect(
      why([
        { name: "bare", machine: "local", executable: "/bin/bare", on: true },
      ]),
    ).toBe(
      "program 1 is of the kind null, and Tend has an adapter for claude-code, pi, opencode and antigravity only",
    );
    expect(why([{ ...claude, executable: "claude" }])).toBe(
      "the program claude's executable claude is not an absolute path",
    );
    expect(why([claude, { ...pi, name: "claude" }])).toBe(
      "two programs are named claude: give each its own name",
    );
    expect(why([{ ...claude, machine: "not a machine" }])).toStartWith(
      "program 1 does not read: ",
    );
    expect(why([{ ...claude, machine: "not a machine" }])).toContain(
      "must be a machine's name: letters, digits, dots and dashes, at most 64",
    );
    expect(
      [claude, pi, opencode, antigravity].map((entry) =>
        why([{ ...entry, passes: ["PATH"] }]),
      ),
    ).toEqual(
      Array(4).fill(
        'program 1 does not read: value carries an unknown key "passes"',
      ),
    );
    expect(why([{ ...claude, on: "yes" }])).toStartWith(
      "program 1 does not read: ",
    );
  });

  test("a refusal where the setting is typed is the reading's refusal, and a list that reads is refused nothing", () => {
    expect(programsRefusal([claude, { ...pi, name: "claude" }])).toBe(
      "two programs are named claude: give each its own name",
    );
    expect(programsRefusal([claude, pi])).toBeNull();
  });

  test("the entries in a kept value leave out those that do not read and keep the first of two with one name", () => {
    expect(
      entriesIn([
        { ...claude, kind: "made-up" },
        pi,
        { ...claude, executable: "claude" },
        claude,
        { ...claude, executable: "/opt/second" },
      ]).map((entry) => [entry.name, entry.executable]),
    ).toEqual([
      ["pi", "/usr/bin/pi"],
      ["claude", "/opt/claude"],
    ]);
    expect(entriesIn({ programs: [claude] })).toEqual([]);
  });
});

describe("the entry chosen for a machine and a name", () => {
  const entries = read([
    claude,
    pi,
    { ...claude, name: "far-claude", machine: "devbox" },
  ]);
  const named = (name: string) => ProgramName.spelled(name);
  const on = (machine: typeof LOCAL) => ({
    machine,
    words: (one: typeof LOCAL): string =>
      one === LOCAL ? "the machine you sit at" : one,
    called: (kind: ProgramEntry["kind"]): string =>
      kind === "pi" ? "Pi" : "Claude Code",
  });

  test("a listed entry that is on and on this machine is chosen", () => {
    expect(chosenEntry(entries, on(LOCAL), named("claude"))).toEqual({
      kind: "chosen",
      entry: entries[0]!,
    });
  });

  test("an entry that is off is refused on its own machine and elsewhere on any other", () => {
    expect(chosenEntry(entries, on(DEVBOX), named("pi"))).toEqual({
      kind: "refused",
      why: "Pi is turned off: turn it on under Programs in the garden's settings",
    });
    expect(chosenEntry(entries, on(LOCAL), named("pi"))).toEqual({
      kind: "elsewhere",
      why: "Pi is listed for devbox, not for the machine you sit at, where this Tendy runs",
    });
  });

  test("an entry listed for another machine is elsewhere, naming both machines as a person reads them", () => {
    expect(chosenEntry(entries, on(LOCAL), named("far-claude"))).toEqual({
      kind: "elsewhere",
      why: "Claude Code is listed for devbox, not for the machine you sit at, where this Tendy runs",
    });
    expect(chosenEntry(entries, on(DEVBOX), named("far-claude")).kind).toBe(
      "chosen",
    );
  });

  test("a name that is not listed is refused, saying where to list it", () => {
    expect(chosenEntry(entries, on(LOCAL), named("opencode"))).toEqual({
      kind: "refused",
      why: "the program opencode is not listed: list it under Programs in the garden's settings",
    });
    expect(chosenEntry([], on(LOCAL), named("claude")).kind).toBe("refused");
  });
});

describe("a program's fields", () => {
  test("say what each is: a machine, a kind offered from that machine, a name filled from the kind, a path offered from what it has, and on or off", () => {
    expect(fieldsRefusal(PROGRAMS_LIST)).toBeNull();
    expect(
      PROGRAMS_LIST.fields.map((field) => [
        field.path.join("."),
        field.control.kind,
      ]),
    ).toEqual([
      ["machine", "machine"],
      ["kind", "programKind"],
      ["name", "programName"],
      ["executable", "executable"],
      ["on", "toggle"],
    ]);
  });

  test("take every program kept before they were declared, and refuse a path not from the root by its field before the programs' own check", () => {
    expect(
      kindRefusal(PROGRAMS_LIST, [
        claude,
        { ...claude, name: "far", machine: "devbox" },
      ]),
    ).toBeNull();
    expect(
      kindRefusal(PROGRAMS_LIST, [
        claude,
        { ...claude, name: "two", executable: "claude" },
      ]),
    ).toBe(
      "item 2's Path: a program's path is named from the root, like /usr/local/bin/pi, and claude does not start at /",
    );
  });

  test("refuse a name that is not one word by its field, in plain words, before the programs' own check", () => {
    expect(
      kindRefusal(PROGRAMS_LIST, [{ ...claude, name: "Claude Code" }]),
    ).toBe(
      `item 1's Name: a program's name is one word of letters, digits, '.', '_', ':' or '-', like claude-code, and "Claude Code" is not one`,
    );
  });
});

describe("the name a person reads for a program", () => {
  const CALLED = {
    "claude-code": "Claude Code",
    pi: "Pi",
    opencode: "OpenCode",
    antigravity: "Antigravity",
  } as const;
  const entry = (
    name: string,
    kind: ProgramEntry["kind"],
    on: string,
  ): ProgramEntry => ({
    name: ProgramName.spelled(name),
    kind,
    machine: machine(on),
    executable: "/opt/bin/program",
    on: true,
  });
  const shown = (entries: readonly ProgramEntry[], name: string): string =>
    shownNameOf(entries, (kind) => CALLED[kind])(ProgramName.spelled(name));

  test("is its kind's own name when it is the only one of its kind on its machine", () => {
    const entries = [
      entry("claude-code", "claude-code", "mac"),
      entry("pi", "pi", "mac"),
    ];
    expect(shown(entries, "claude-code")).toBe("Claude Code");
    expect(shown(entries, "pi")).toBe("Pi");
  });

  test("is the kept name for each of two of one kind on one machine, the only thing that tells them apart", () => {
    const entries = [
      entry("pi", "pi", "mac"),
      entry("pi-lab", "pi", "mac"),
      entry("claude-code", "claude-code", "mac"),
    ];
    expect(shown(entries, "pi")).toBe("pi");
    expect(shown(entries, "pi-lab")).toBe("pi-lab");
    expect(shown(entries, "claude-code")).toBe("Claude Code");
  });

  test("is its kind's own name on each machine when two machines hold one of a kind each", () => {
    const entries = [
      entry("claude-code", "claude-code", "mac"),
      entry("claude-code-box", "claude-code", "box"),
    ];
    expect(shown(entries, "claude-code")).toBe("Claude Code");
    expect(shown(entries, "claude-code-box")).toBe("Claude Code");
  });

  test("is the name as given when no program is listed by it", () => {
    expect(shown([entry("pi", "pi", "mac")], "gone")).toBe("gone");
  });
});
