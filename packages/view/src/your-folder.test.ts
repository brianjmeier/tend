import { describe, expect, test } from "bun:test";

import { RoleId, type YourFolder } from "../../protocol/src/index";
import { yourFolderView, yourPluginsView } from "./your-folder";

const FOLDER = "/Users/you/tend-code";

const read = (folder: YourFolder) => yourFolderView({ kind: "read", folder });

const roles = (...ids: string[]) => ids.map((id) => RoleId.spelled(id));

describe("your folder, as the settings page says it", () => {
  test("before the machine answers, the page says it is asking; a refused reading is said in the machine's words", () => {
    expect([
      yourFolderView({ kind: "reading" }),
      yourFolderView({
        kind: "refused",
        why: "this read waits for the link to devbox",
      }),
    ]).toEqual([
      { tone: "working", words: "Asking about your folder.", lines: [] },
      {
        tone: "refused",
        words: "this read waits for the link to devbox",
        lines: [],
      },
    ]);
  });

  test("with no folder named it says nothing, the field's own label says what naming one does; while the machine loads it, it says so with the folder", () => {
    expect([
      read({ kind: "unnamed", from: "here" }),
      read({ kind: "loading", from: "here", folder: FOLDER }),
    ]).toEqual([
      { tone: "quiet", words: null, lines: [] },
      { tone: "working", words: `Loading ${FOLDER}.`, lines: [] },
    ]);
  });

  test("loaded with words beside it, it says them after Loaded, and still names what came from it", () => {
    const view = read({
      kind: "current",
      plugins: [],
      from: "here",
      refused: [],
      notes: [
        "your tsconfig.json does not extend ./.tend/sdk/tsconfig.json",
        "the SDK carried in /code is not this daemon's",
      ],
      folder: FOLDER,
      roles: roles("lighter"),
      toolkits: [],
    });
    expect(view).toEqual({
      tone: "noted",
      words:
        "Loaded, but your tsconfig.json does not extend ./.tend/sdk/tsconfig.json; and the SDK carried in /code is not this daemon's.",
      lines: [
        { kind: "said", label: "Roles from your folder", names: "lighter" },
        {
          kind: "toolkits",
          label: "Toolkits from your folder",
          names: "none",
          toolkits: [],
        },
      ],
    });
  });

  test("each plugin in the folder is a row of its own, named with its version, where it came from, and whether its files are as placed or were changed by hand; the folder's lines name none of them", () => {
    const plugins = [
      {
        name: "Reviewers",
        version: "0.1.0",
        from: "https://example.com/someone/garden-tools.git, its folder tests/own, at commit 0123456789",
        state: "as-placed" as const,
      },
      {
        name: "Lamps",
        version: "1.0.0",
        from: "the folder /Users/someone/lamps",
        state: "changed" as const,
      },
    ];
    const reading = {
      kind: "read" as const,
      folder: {
        kind: "current" as const,
        plugins,
        from: "here" as const,
        refused: [],
        notes: [],
        folder: FOLDER,
        roles: [],
        toolkits: ["Reviewers", "Lamp"],
      },
    };
    expect([
      yourFolderView(reading).lines,
      yourPluginsView(reading),
      yourPluginsView({ kind: "reading" }),
    ]).toEqual([
      [
        { kind: "said", label: "Roles from your folder", names: "none" },
        {
          kind: "toolkits",
          label: "Toolkits from your folder",
          names: "Reviewers, Lamp",
          toolkits: ["Reviewers", "Lamp"],
        },
      ],
      [
        {
          name: "Reviewers",
          state: "as-placed",
          source: plugins[0]!.from,
          label: "Reviewers 0.1.0",
          names:
            "From https://example.com/someone/garden-tools.git, its folder tests/own, at commit 0123456789, as it was placed.",
        },
        {
          name: "Lamps",
          state: "changed",
          source: plugins[1]!.from,
          label: "Lamps 1.0.0",
          names:
            "From the folder /Users/someone/lamps, and changed by hand since it was placed.",
        },
      ],
      [],
    ] as never);
  });

  test("loaded, it names the roles and toolkits that came from it, none when one kind is missing; loaded with nothing in it, it says so", () => {
    expect([
      read({
        kind: "current",
        plugins: [],
        from: "here",
        refused: [],
        notes: [],
        folder: FOLDER,
        roles: roles("greeter", "lighter"),
        toolkits: [],
      }),
      read({
        kind: "current",
        plugins: [],
        from: "here",
        refused: [],
        notes: [],
        folder: FOLDER,
        roles: [],
        toolkits: [],
      }),
    ]).toEqual([
      {
        tone: "quiet",
        words: "Loaded.",
        lines: [
          {
            kind: "said",
            label: "Roles from your folder",
            names: "greeter, lighter",
          },
          {
            kind: "toolkits",
            label: "Toolkits from your folder",
            names: "none",
            toolkits: [],
          },
        ],
      },
      {
        tone: "quiet",
        words: "Loaded, and it holds no toolkit or role yet.",
        lines: [],
      },
    ]);
  });

  test("refused, it says the daemon's words whole, what still runs from it when anything does, and how much of Tend's own runs on", () => {
    const why = `${FOLDER}/roles/older.ts: role "older": listens must be a list`;
    const shipped = {
      roles: roles("builder"),
      toolkits: ["GitHub", "Pull requests"],
    };
    expect([
      read({
        kind: "refused",
        plugins: [],
        from: "here",
        folder: FOLDER,
        why,
        roles: roles("lighter"),
        toolkits: ["Lamp"],
        shipped,
      }),
      read({
        kind: "refused",
        plugins: [],
        from: "here",
        folder: FOLDER,
        why,
        roles: [],
        toolkits: [],
        shipped,
      }),
    ]).toEqual([
      {
        tone: "refused",
        words: `Refused: ${why}`,
        lines: [
          {
            kind: "said",
            label: "Roles still running from your folder",
            names: "lighter",
          },
          {
            kind: "toolkits",
            label: "Toolkits still running from your folder",
            names: "Lamp",
            toolkits: ["Lamp"],
          },
          {
            kind: "said",
            label: "Still running from Tend itself",
            names: "1 role and 2 toolkits",
          },
        ],
      },
      {
        tone: "refused",
        words: `Refused: ${why}`,
        lines: [
          {
            kind: "said",
            label: "Still running from Tend itself",
            names: "1 role and 2 toolkits",
          },
        ],
      },
    ]);
  });

  test("handed from the machine you sit at, it names the path chosen there above what came from it, and says when nothing is handed", () => {
    const why = `${FOLDER}/roles/older.ts: role "older": listens must be a list`;
    const shipped = { roles: roles("builder"), toolkits: [] };
    const handed = {
      kind: "said" as const,
      label: "Handed from the machine you sit at",
      names: FOLDER,
    };
    expect([
      read({ kind: "unnamed", from: "handed" }),
      read({ kind: "loading", from: "handed", folder: FOLDER }),
      read({
        kind: "current",
        plugins: [],
        from: "handed",
        refused: [],
        notes: [],
        folder: FOLDER,
        roles: roles("lighter"),
        toolkits: [],
      }),
      read({
        kind: "current",
        plugins: [],
        from: "handed",
        refused: [],
        notes: [],
        folder: FOLDER,
        roles: [],
        toolkits: [],
      }),
      read({
        kind: "refused",
        plugins: [],
        from: "handed",
        folder: FOLDER,
        why,
        roles: [],
        toolkits: [],
        shipped,
      }),
    ]).toEqual([
      {
        tone: "quiet",
        words: "Nothing is handed from the machine you sit at.",
        lines: [],
      },
      { tone: "working", words: "Loading.", lines: [handed] },
      {
        tone: "quiet",
        words: "Loaded.",
        lines: [
          handed,
          { kind: "said", label: "Roles from your folder", names: "lighter" },
          {
            kind: "toolkits",
            label: "Toolkits from your folder",
            names: "none",
            toolkits: [],
          },
        ],
      },
      {
        tone: "quiet",
        words: "Loaded, and it holds no toolkit or role yet.",
        lines: [handed],
      },
      {
        tone: "refused",
        words: `Refused: ${why}`,
        lines: [
          handed,
          {
            kind: "said",
            label: "Still running from Tend itself",
            names: "1 role and 0 toolkits",
          },
        ],
      },
    ]);
  });
});
