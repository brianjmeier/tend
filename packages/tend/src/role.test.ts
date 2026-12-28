import { describe, expect, test } from "bun:test";

import {
  refusesNothing,
  type ListenerDeclaration,
  type RoleDeclaration,
  type SupervisorDeclaration,
} from "tend";
import { defineRole } from "./role";

const greet: ListenerDeclaration<unknown> = {
  id: "greet",
  every: 60_000,
  when: async () => true,
  then: async () => ({ kind: "settled" }),
};

const role = (change: Partial<RoleDeclaration>): RoleDeclaration => ({
  id: "builder",
  tools: ["hours.now"],
  listens: [greet],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: ["builder"],
  carries: [],
  worksIn: { kind: "folder" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
  ...change,
});

describe("defineRole checks the declaration when the file loads", () => {
  test("a good declaration loads, frozen", () => {
    const loaded = defineRole(role({}));
    expect(loaded.listens.map((listener) => listener.id)).toEqual([
      "greet",
    ] as never);
    expect(Object.isFrozen(loaded.listens[0])).toBe(true);
  });

  test("each fault names the role and the field", () => {
    expect(() => defineRole(role({ id: "" }))).toThrow(
      'role "": id not a RoleId',
    );
    expect(() => defineRole(role({ tools: ["hours"] }))).toThrow(
      'role "builder": tools[0] not a CallName',
    );
    expect(() => defineRole(role({ tools: ["hours.now@noon"] }))).toThrow(
      'role "builder": tools[0] not a CallName',
    );
    expect(() =>
      defineRole(
        role({
          settings: [
            {
              shownOn: "page",
              job: "gardens",
              id: "hours.week",
              label: "Week",
              default: 1,
              control: { kind: "json" },
              critical: null,
              refuses: refusesNothing,
            },
          ],
        }),
      ),
    ).toThrow(
      'role "builder": settings[0].id hours.week is not declared under builder',
    );
  });

  test("a role names the component its board starts from with its toolkit; a name without its toolkit, or a role written before board, is kept as written for the registry to answer from what is loaded", () => {
    expect(
      ["board.garden", "pr.pull-request"].map(
        (board) => defineRole(role({ board })).board,
      ),
    ).toEqual(["board.garden", "pr.pull-request"] as never);
    expect(() => defineRole(role({ board: "board.two words" }))).toThrow(
      'role "builder": board "board.two words" names no component: must name the component the board starts from, with its toolkit, as board: "board.garden"',
    );
    const { board: _board, ...before } = role({});
    // @ts-expect-error
    const renamed = defineRole({ ...before, template: "pull-request" }).board;
    // @ts-expect-error
    expect(() => defineRole({ ...before, template: 3 })).toThrow(
      'role "builder": template is named board now, and names the component the board starts from with its toolkit, as board: "board.garden"',
    );
    expect([defineRole(role({ board: "garden" })).board, renamed]).toEqual([
      { kind: "unplaced", field: "board", written: "garden" },
      { kind: "unplaced", field: "template", written: "pull-request" },
    ]);
  });

  test("two listeners with one name are refused", () => {
    expect(() => defineRole(role({ listens: [greet, greet] }))).toThrow(
      'role "builder": listens names greet twice',
    );
  });

  test("a role that still declares supervises or supervisedBy is refused in words: supervising is a toolkit's", () => {
    const judge: SupervisorDeclaration<unknown> = {
      id: "judge",
      when: async () => true,
      then: async () => ({ kind: "allow", reason: "fine", words: null }),
    };
    const words =
      "is a toolkit's to declare, never a role's: a toolkit says what it supervises in its own supervises, and every role holds it";
    expect(() =>
      defineRole({ ...role({}), supervises: [judge] } as never),
    ).toThrow(`role "builder": supervises ${words}`);
    expect(() => defineRole({ ...role({}), supervises: [] } as never)).toThrow(
      `role "builder": supervises ${words}`,
    );
    expect(() =>
      defineRole({ ...role({}), supervisedBy: ["safety"] } as never),
    ).toThrow(`role "builder": supervisedBy ${words}`);
    // @ts-expect-error
    expect(() => defineRole(role({ supervisedBy: [] }))).toThrow(
      `role "builder": supervisedBy ${words}`,
    );
    expect(Object.keys(defineRole(role({})))).not.toContain("supervises");
  });

  test("a role says where its Tendies work: a folder of their own, a worktree of the repository chosen for the garden each starts in, or a checkout of its own garden's repository they read, and names no setting for it", () => {
    expect(defineRole(role({})).worksIn).toEqual({ kind: "folder" });
    expect(defineRole(role({ worksIn: { kind: "worktree" } })).worksIn).toEqual(
      { kind: "worktree" },
    );
    expect(defineRole(role({ worksIn: { kind: "reading" } })).worksIn).toEqual({
      kind: "reading",
    });
    expect(() =>
      defineRole(
        role({
          worksIn: {
            kind: "worktree",
            repository: "builder.repository",
          } as never,
        }),
      ),
    ).toThrow(
      'role "builder": worksIn.repository is chosen for each garden, on its board, and never named by a role: write { kind: "worktree" }',
    );
    expect(() =>
      defineRole(role({ worksIn: { kind: "desk" } as never })),
    ).toThrow(
      'role "builder": worksIn must be { kind: "folder" }, { kind: "worktree" } or { kind: "reading" }',
    );
    expect(() => defineRole(role({ worksIn: undefined as never }))).toThrow(
      'role "builder": worksIn must be { kind: "folder" }, { kind: "worktree" } or { kind: "reading" }',
    );
  });

  test("a role carries whole toolkits beside the tools it picks, each named once by its id", () => {
    expect(
      defineRole(role({ carries: ["hours", "follow-ups"] })).carries,
    ).toEqual(["hours", "follow-ups"] as never);
    expect(() => defineRole(role({ carries: ["hours", "hours"] }))).toThrow(
      'role "builder": carries names hours twice',
    );
    expect(() => defineRole(role({ carries: ["hours.now"] }))).toThrow(
      'role "builder": carries[0] not a ToolkitId',
    );
    const { carries: _carries, ...silent } = role({});
    // @ts-expect-error
    expect(() => defineRole(silent)).toThrow(
      'role "builder": carries must be a list of the toolkits the role carries whole: [] when it carries none',
    );
  });

  test("a role that names its tools as only picks them and no base toolkit's, each named once by its call", () => {
    const only = defineRole(role({ tools: { only: ["hours.now"] } }));
    expect([only.tools, only.baseTools]).toEqual([
      ["hours.now"],
      "none",
    ] as never);
    expect(defineRole(role({})).baseTools).toBe("all");
    expect(() => defineRole(role({ tools: { only: ["hours"] } }))).toThrow(
      'role "builder": tools.only[0] not a CallName',
    );
    expect(() =>
      defineRole(role({ tools: { only: ["hours.now", "hours.now"] } })),
    ).toThrow('role "builder": tools.only names hours.now twice');
    expect(() =>
      defineRole(role({ tools: { only: "hours.now" } as never })),
    ).toThrow('role "builder": tools.only must be a list');
    expect(() => defineRole(role({ tools: {} as never }))).toThrow(
      'role "builder": tools must be a list',
    );
  });

  test("a role says whether its Tendies hold all of their program's own tools or none of them, and one that does not say is refused in words naming the field and both spellings", () => {
    expect([
      defineRole(role({})).programTools,
      defineRole(
        role({ programTools: "none", palette: "role-1", offeredFirst: false }),
      ).programTools,
    ]).toEqual(["all", "none"]);
    const { programTools: _programTools, ...silent } = role({});
    // @ts-expect-error
    expect(() => defineRole(silent)).toThrow(
      'role "builder": programTools must say which of its program\'s own tools (reading files, a shell, the web) the role holds: "all", or "none" for a role whose Tendies call only Tend\'s tools',
    );
    expect(() => defineRole(role({ programTools: "some" as never }))).toThrow(
      'role "builder": programTools must say which of its program\'s own tools',
    );
  });

  test("a role written before it said its colours and whether New Tendy offers it first is refused once, in one sentence naming every field it lacks with a line to write for each", () => {
    const {
      palette: _palette,
      offeredFirst: _offeredFirst,
      ...before
    } = role({});
    expect([
      defineRole(role({})).palette,
      defineRole(role({ palette: "home", offeredFirst: true })).offeredFirst,
    ]).toEqual(["role-1", true]);
    const PALETTE_LINE =
      'the line palette: "role-1" for the colours its Tendies wear, with any one of "home", "role-1", "role-2", "role-3", "role-4", "role-5" or "role-6" in its quotes';
    const OFFERED_FIRST_LINE =
      "the line offeredFirst: false, or true when New Tendy offers this role first";
    expect(() => defineRole(before as never)).toThrow(
      `role "builder": palette and offeredFirst are needed: add ${PALETTE_LINE}, and ${OFFERED_FIRST_LINE}`,
    );
    expect(() => defineRole({ ...before, palette: "role-2" } as never)).toThrow(
      `role "builder": offeredFirst is needed: add ${OFFERED_FIRST_LINE}`,
    );
    expect(() => defineRole(role({ palette: "role-7" as never }))).toThrow(
      `role "builder": palette is needed: add ${PALETTE_LINE}`,
    );
  });

  test("a skill must be named in the skill grammar and say something", () => {
    expect(() =>
      defineRole(
        role({
          skills: [
            { name: "Counting", description: "When to count.", body: "Count." },
          ],
        }),
      ),
    ).toThrow('role "builder": skills[0].name not a SkillName');
    expect(() =>
      defineRole(
        role({
          skills: [
            { name: "counting", description: "When to count.", body: " " },
          ],
        }),
      ),
    ).toThrow('role "builder": skills[0].body must say something');
  });

  test("a skill says in one line when to read it, and a program is handed the skill as one file that opens with its name and that line", () => {
    const skills = defineRole(
      role({
        skills: [
          {
            name: "counting",
            description: 'How to count: "one, two". Read it first.',
            body: "Count.",
          },
        ],
      }),
    ).skills;
    expect(skills).toEqual([
      {
        name: "counting",
        body: '---\nname: counting\ndescription: "How to count: \\"one, two\\". Read it first."\n---\n\nCount.',
      },
    ] as never);
    expect(() =>
      defineRole(
        role({
          skills: [{ name: "counting", description: " ", body: "Count." }],
        }),
      ),
    ).toThrow('role "builder": skills[0].description must say something');
    expect(() =>
      defineRole(
        role({
          skills: [
            {
              name: "counting",
              description: "How to count.\nAnd more.",
              body: "Count.",
            },
          ],
        }),
      ),
    ).toThrow('role "builder": skills[0].description must be one line');
  });
});
