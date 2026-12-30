import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  BOARD_CALL_REGIONS,
  ComponentId,
  GARDENER,
  JobId,
  own,
  RoleId,
  type Region,
  type RolePalette,
  RESOURCES_REGION,
} from "../../../../packages/protocol/src/index";
import { CallName, ToolkitId } from "../../../../packages/tend/src/ids";
import {
  defineRole,
  defineToolkit,
  done,
  SDK_INTERFACE,
} from "../../../../packages/tend/src/index";
import type { RoleDeclaration } from "../../../../packages/tend/src/role";
import { boardOfRole, componentOf } from "../../../../packages/tend/src/starts";
import { memFiles } from "../../../../packages/world/src/fake";
import { realWorld } from "../../../../packages/world/src/real";
import { MAIN_REGIONS } from "../../../../packages/protocol/test-support/garden-boards";
import {
  entries,
  foldersOf,
  jobsHeld,
  loadRegistry,
  toolkitsPicked,
  type Folder,
  type Loaded,
  type Registry,
} from "./index";
import { DERIVED_PROVIDED } from "../settings/test-support/provided";

const ACCEPTANCE = resolve(
  import.meta.dir,
  "../../../../tests/acceptance/code",
);

const SHIPPED: Folder = { kind: "shipped", path: "/code" };

const SHIPPED_COLOURS: Readonly<Record<string, RolePalette>> = {
  builder: "role-1",
  fixer: "role-2",
  gardener: "home",
  reader: "role-3",
  reviewer: "role-4",
  "safety-reviewer": "role-5",
};

const registryOf = (loaded: Loaded): Registry => {
  if (loaded.kind === "refused") throw new Error(loaded.why);
  return loaded.registry;
};

const carrying = (
  id: string,
  tools: RoleDeclaration["tools"],
  carries: readonly string[],
) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries,
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const bare = (id: string, tools: RoleDeclaration["tools"]) =>
  carrying(id, tools, []);

const shelf = defineToolkit({
  id: "shelf",
  name: "Shelf",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    peek: {
      says: "The items on the shelf.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () => ({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: "unused" },
      }),
    },
  },
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const baseToolkit = (id: string, name: string) =>
  defineToolkit({
    id,
    name,
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      dim: {
        says: "Dims the lamp.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async () => done("lit", false),
      },
      light: {
        says: "Lights the lamp.",
        input: {},
        onlyReads: false,
        calledBy: "anyone",
        call: async () => done("lit", true),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: true,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const lamp = baseToolkit("lamp", "Lamp");

const supervisingToolkit = (id: string, helpers: readonly string[]) =>
  defineToolkit({
    id,
    name: `Toolkit ${id}`,
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {
      rules: {
        says: "What it rules on.",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("rules", id),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: {
      covers: "owner",
      supervisors: [
        {
          id: "all",
          when: async () => true,
          then: async () => ({ kind: "allow", reason: "watched", words: null }),
        },
      ],
      helpers,
    },
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const boardKit = (components: Readonly<Record<string, readonly Region[]>>) =>
  defineToolkit({
    id: "board",
    name: "Board",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components,
    results: [],
    ended: async () => {},
  });

const BOARD = boardKit({
  garden: [
    {
      id: "asks",
      title: "Needs you",
      component: "needs-you",
      source: own("garden.asks"),
    },
  ],
});

const BOARD_FILE = "/code/toolkits/board.ts";

const planted = async (modules: Readonly<Record<string, unknown>>) => {
  const files = memFiles();
  const all: Readonly<Record<string, unknown>> = {
    [BOARD_FILE]: { default: BOARD },
    ...modules,
  };
  await files.createDirAll("/code/toolkits");
  await files.createDirAll("/code/roles");
  for (const path of Object.keys(all))
    await files.writeAtomic(path, new Uint8Array());
  return { files, load: async (path: string) => all[path] };
};

describe("the registry", () => {
  test("reads the code folder's roles and tools once, each by its id, each wearing the colours it says, the Gardener Home's, pickable as any role is", async () => {
    const registry = registryOf(
      await loadRegistry(
        realWorld().files,
        (path) => import(path),
        [ACCEPTANCE],
        DERIVED_PROVIDED,
      ),
    );
    expect(
      registry
        .roles()
        .map((role): readonly (string | boolean)[] => [
          role.id,
          role.palette,
          role.pickable,
        ]),
    ).toEqual([
      ["builder", "role-1", true],
      ["fixer", "role-2", true],
      ["gardener", "home", true],
      ["reviewer", "role-3", true],
      ["safety-reviewer", "role-4", false],
    ]);
    expect(registry.tool(CallName.spelled("shelf.put"))?.says).toBe(
      "Puts an item on the garden's shelf.",
    );
  });

  test("the shipped folder redefines one MCP server, Slack's, through the slack toolkit", async () => {
    const root = resolve(import.meta.dir, "../../../..");
    const shipped = registryOf(
      await loadRegistry(
        realWorld().files,
        (path) => import(path),
        [root],
        DERIVED_PROVIDED,
      ),
    );
    expect(
      shipped
        .toolkits()
        .flatMap((toolkit) =>
          toolkit.redefines === null
            ? []
            : [[String(toolkit.id), toolkit.redefines.host]],
        ),
    ).toEqual([["slack", "mcp.slack.com"]]);
  });

  test("the shipped folder holds Reviewers, Review approval and Reading, so a garden turns reviews on by name: approval's tools for the Reviewer, draft checks for the Reader", async () => {
    const root = resolve(import.meta.dir, "../../../..");
    const shipped = registryOf(
      await loadRegistry(
        realWorld().files,
        (path) => import(path),
        [root],
        DERIVED_PROVIDED,
      ),
    );
    const named = ["reviewers", "review-approval", "reading"].map(
      (id) => shipped.toolkit(ToolkitId.spelled(id))?.name ?? null,
    );
    const calls = [
      "review-approval.hold",
      "review-approval.progress",
      "reading.waiting",
      "reading.answer",
      "reviewers.setUp",
    ].map((call) => shipped.tool(CallName.spelled(call)) !== null);
    expect([named, calls]).toEqual([
      ["Reviewers", "Review approval", "Reading"],
      [true, true, true, true, true],
    ]);
  });

  test("every shipped role wears the colours it wore when they came from its place among the roles, and a folder whose role ids sort before, between and after theirs changes none of them", async () => {
    const root = resolve(import.meta.dir, "../../../..");
    const worn = async (folders: readonly string[]) => {
      const roles = registryOf(
        await loadRegistry(
          realWorld().files,
          (path) => import(path),
          folders,
          DERIVED_PROVIDED,
        ),
      ).roles();
      return Object.fromEntries(
        roles
          .filter((role) => Object.hasOwn(SHIPPED_COLOURS, role.id))
          .map((role) => [role.id, role.palette]),
      );
    };
    const alone = await worn([root]);
    const beside = await worn([root, resolve(root, "tests/own")]);
    expect([alone, beside]).toEqual([SHIPPED_COLOURS, SHIPPED_COLOURS]);
  });

  test("the Builder says it is the role New Tendy offers first, and no other shipped or folder role says so", async () => {
    const root = resolve(import.meta.dir, "../../../..");
    const roles = registryOf(
      await loadRegistry(
        realWorld().files,
        (path) => import(path),
        [root, resolve(root, "tests/own")],
        DERIVED_PROVIDED,
      ),
    ).roles();
    expect(roles).toMatchObject(
      roles.map((role) => ({
        id: role.id,
        offeredFirst: role.id === "builder",
      })),
    );
  });

  test("a role a supervising toolkit lists as a helper is one a started Tendy cannot wear; one only a role lists still is", async () => {
    const watch = supervisingToolkit("watch", ["aide"]);
    const lead = defineRole({
      id: "lead",
      tools: [],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "board.garden",
      helpers: ["lead"],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/watch.ts": { default: watch },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/aide.ts": { default: bare("aide", []) },
      "/code/roles/lead.ts": { default: lead },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    expect(
      registry
        .roles()
        .map((role): readonly (string | boolean)[] => [role.id, role.pickable]),
    ).toEqual([
      ["aide", false],
      ["gardener", true],
      ["lead", true],
    ]);
  });

  test("a role Tend gives only the gardens it keeps itself is one a started Tendy cannot wear", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/settings-keeper.ts": {
        default: bare("settings-keeper", []),
      },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    expect(
      registry
        .roles()
        .map((role): readonly (string | boolean)[] => [role.id, role.pickable]),
    ).toEqual([
      ["gardener", true],
      ["settings-keeper", false],
    ]);
  });

  test("a role is named by its id's words, the first one capitalized", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/shelf-keeper.ts": { default: bare("shelf-keeper", []) },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    expect(registry.roles().map((role) => role.name)).toEqual([
      "Gardener",
      "Shelf keeper",
    ]);
  });

  test("lists a role's calls under the names a program sees, each with what it says and its input", async () => {
    const registry = registryOf(
      await loadRegistry(
        realWorld().files,
        (path) => import(path),
        [ACCEPTANCE],
        DERIVED_PROVIDED,
      ),
    );
    const listed = registry.listing(RoleId.spelled("builder"));
    expect(listed.map((one): readonly string[] => [one.call, one.mcp])).toEqual(
      [
        ["crew.start", "crew_start"],
        ["crew.mail", "crew_mail"],
        ["crew.takeRole", "crew_takeRole"],
        ["files.give", "files_give"],
        ["shelf.peek", "shelf_peek"],
        ["shelf.put", "shelf_put"],
      ],
    );
    expect(listed[5]!.input).toMatchObject({
      type: "object",
      properties: { item: { type: "string" } },
      required: ["item"],
    });
  });

  test("every role holds every tool of a base toolkit without picking it, after its own picks, and lists them", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/lamp.ts": { default: lamp },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/keeper.ts": { default: bare("keeper", ["shelf.peek"]) },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    expect([
      registry.role(RoleId.spelled(GARDENER))?.tools,
      registry.role(RoleId.spelled("keeper"))?.tools,
    ]).toEqual([
      ["lamp.dim", "lamp.light"],
      ["shelf.peek", "lamp.dim", "lamp.light"],
    ] as never);
    expect(
      registry.listing(RoleId.spelled("keeper")).map((one) => one.mcp),
    ).toEqual(["shelf_peek", "lamp_dim", "lamp_light"]);
    expect(toolkitsPicked(registry)).toEqual(["lamp", "shelf"] as never);
  });

  test("a base toolkit without a tool is in use, though no role can pick it", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/lamp.ts": { default: { ...lamp, tools: {} } },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    expect(toolkitsPicked(registry)).toEqual(["lamp"] as never);
  });

  test("a role that names its tools as only is listed those alone, one of a base toolkit too, and may carry a base toolkit whole", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/lamp.ts": { default: lamp },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/judge.ts": {
        default: bare("judge", { only: ["shelf.peek", "lamp.dim"] }),
      },
      "/code/roles/keeper.ts": {
        default: carrying("keeper", { only: ["shelf.peek"] }, ["lamp"]),
      },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    const listed = (role: string): readonly string[] =>
      registry.listing(RoleId.spelled(role)).map((one) => one.mcp);
    expect([listed("judge"), listed("keeper"), listed(GARDENER)]).toEqual([
      ["shelf_peek", "lamp_dim"],
      ["shelf_peek", "lamp_dim", "lamp_light"],
      ["lamp_dim", "lamp_light"],
    ]);
  });

  test.each(["lamp.light", "lamp.gone"])(
    "refuses a role that picks %s of a base toolkit, there or gone, naming the file, the role and the tool",
    async (call) => {
      const { files, load } = await planted({
        "/code/toolkits/lamp.ts": { default: lamp },
        "/code/roles/gardener.ts": { default: bare(GARDENER, [call]) },
      });
      expect(await loadRegistry(files, load, ["/code"], [])).toEqual({
        kind: "refused",
        why: `/code/roles/gardener.ts: gardener picks ${call}, and lamp is a base toolkit: every role holds all of it without picking it`,
      });
    },
  );

  test("refuses a second toolkit that redefines an MCP server another already redefines, naming both, and loads two that redefine different servers", async () => {
    const over = (id: string, host: string) =>
      defineToolkit({
        id,
        name: id,
        needs: "Needs nothing beside it.",
        jobs: [],
        settings: [],
        secrets: [],
        tools: {
          ask: {
            says: "Asks.",
            input: {},
            onlyReads: true,
            calledBy: "anyone",
            call: async () => done("asked", true),
          },
        },
        listens: [],
        words: {},
        publishes: {},
        base: false,
        supervises: null,
        skills: [],
        components: {},
        results: [],
        ended: async () => {},
        redefines: {
          host,
          tools: { run_query: { kind: "changed", to: "ask" } },
        },
      });
    const twice = await planted({
      "/code/toolkits/kettle.ts": { default: over("kettle", "notes.example") },
      "/code/toolkits/urn.ts": { default: over("urn", "notes.example") },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    const apart = await planted({
      "/code/toolkits/kettle.ts": { default: over("kettle", "notes.example") },
      "/code/toolkits/urn.ts": { default: over("urn", "tea.example") },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    expect(await loadRegistry(twice.files, twice.load, ["/code"], [])).toEqual({
      kind: "refused",
      why: "/code/toolkits/urn.ts: urn redefines the MCP server at notes.example, which kettle already redefines: one toolkit redefines a server",
    });
    expect(
      registryOf(await loadRegistry(apart.files, apart.load, ["/code"], []))
        .toolkits()
        .flatMap((toolkit) => toolkit.redefines?.host ?? []),
    ).toEqual(["notes.example", "tea.example"]);
  });

  test("a role that carries a toolkit lists every tool of it after its own picks, and the toolkit is picked", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/watch.ts": { default: supervisingToolkit("watch", []) },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/keeper.ts": {
        default: carrying("keeper", ["watch.rules"], ["shelf"]),
      },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    expect(
      registry.listing(RoleId.spelled("keeper")).map((one) => one.call),
    ).toEqual(["watch.rules", "shelf.peek"].map(CallName.spelled));
    expect(toolkitsPicked(registry)).toEqual(["watch", "shelf"] as never);
  });

  test("a Tendy starts with the tools its role picks, the ones that leave a result, the ones meant to be called unasked and the ones its skills name; it searches for the rest of what a toolkit brings", async () => {
    const tool = (says: string) => ({
      says,
      input: {},
      onlyReads: true,
      calledBy: "anyone" as const,
      call: async () => done("rung", true),
    });
    const bell = defineToolkit({
      id: "bell",
      name: "Bell",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        ring: tool("Rings the bell."),
        ringAll: tool("Rings every bell."),
        polish: tool("Polishes the bell."),
        rang: tool("Leaves how the ringing went."),
        chime: { ...tool("Chimes on the hour."), calledUnasked: true },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [
        {
          name: "ringing",
          description: "How to ring.",
          body: "Ring with `bell.ring`. Dim the light first: lamp.dim.",
        },
      ],
      components: {},
      results: ["rang"],
      ended: async () => {},
    });
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/lamp.ts": { default: lamp },
      "/code/toolkits/bell.ts": { default: bell },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/keeper.ts": {
        default: carrying("keeper", ["shelf.peek"], ["bell"]),
      },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    expect(
      registry
        .listing(RoleId.spelled("keeper"))
        .map((one): readonly [string, boolean] => [one.mcp, one.upfront]),
    ).toEqual([
      ["shelf_peek", true],
      ["lamp_dim", false],
      ["lamp_light", false],
      ["bell_ring", true],
      ["bell_ringAll", false],
      ["bell_polish", false],
      ["bell_rang", true],
      ["bell_chime", true],
    ]);
  });

  test("refuses a role that carries a toolkit no folder holds, or a base toolkit, naming the role's file", async () => {
    const missing = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/keeper.ts": { default: carrying("keeper", [], ["shelve"]) },
    });
    const based = await planted({
      "/code/toolkits/lamp.ts": { default: lamp },
      "/code/roles/gardener.ts": { default: carrying(GARDENER, [], ["lamp"]) },
    });
    expect([
      await loadRegistry(missing.files, missing.load, ["/code"], []),
      await loadRegistry(based.files, based.load, ["/code"], []),
    ]).toEqual([
      {
        kind: "refused",
        why: "/code/roles/keeper.ts: keeper carries shelve, which no toolkit is: the closest is shelf, board",
      },
      {
        kind: "refused",
        why: "/code/roles/gardener.ts: gardener carries lamp, and lamp is a base toolkit: every role holds all of it without carrying it",
      },
    ]);
  });

  test("a name a file or a caller wrote reads only what its toolkit declares: constructor, toString and hasOwnProperty are no tool", async () => {
    const crew = defineToolkit({
      id: "crew",
      name: "Crew",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        review: {
          says: "Reviews the change.",
          input: { change: "string" },
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("reviewed", true),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const plain = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/crew.ts": { default: crew },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    const picking = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/crew.ts": { default: crew },
      "/code/roles/gardener.ts": {
        default: bare(GARDENER, ["shelf.toString", "crew.hasOwnProperty"]),
      },
    });
    const registry = registryOf(
      await loadRegistry(plain.files, plain.load, ["/code"], []),
    );
    expect([
      [
        "shelf.constructor",
        "shelf.toString",
        "crew.hasOwnProperty",
        "crew.constructor",
      ].map((call) => registry.tool(CallName.spelled(call))),
      await loadRegistry(picking.files, picking.load, ["/code"], []),
    ]).toEqual([
      [null, null, null, null],
      {
        kind: "refused",
        why: "/code/roles/gardener.ts: gardener picks shelf.toString, which no toolkit has; /code/roles/gardener.ts: gardener picks crew.hasOwnProperty, which no toolkit has",
      },
    ]);
  });

  test("refuses a role that picks a tool only toolkits call, and lists no such tool to a role that carries its toolkit", async () => {
    const vault = defineToolkit({
      id: "vault",
      name: "Vault",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        open: {
          says: "Opens the vault.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("opened", true),
        },
        inside: {
          says: "What the vault holds.",
          input: {},
          onlyReads: true,
          calledBy: "toolkits",
          call: async () => done("held", []),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const picking = await planted({
      "/code/toolkits/vault.ts": { default: vault },
      "/code/roles/gardener.ts": { default: bare(GARDENER, ["vault.inside"]) },
    });
    const carried = await planted({
      "/code/toolkits/vault.ts": { default: vault },
      "/code/roles/gardener.ts": { default: carrying(GARDENER, [], ["vault"]) },
    });
    expect([
      await loadRegistry(picking.files, picking.load, ["/code"], []),
      registryOf(await loadRegistry(carried.files, carried.load, ["/code"], []))
        .listing(GARDENER)
        .map((one) => String(one.call)),
    ]).toEqual([
      {
        kind: "refused",
        why: "/code/roles/gardener.ts: gardener picks vault.inside, and vault.inside is called only from toolkits' own code, never directly",
      },
      ["vault.open"],
    ]);
  });

  test("refuses a code folder with no Gardener", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/builder.ts": { default: bare("builder", ["shelf.peek"]) },
    });
    expect(await loadRegistry(files, load, ["/code"], [])).toEqual({
      kind: "refused",
      why: `/code/roles holds no ${GARDENER}: Home's Tendy wears it`,
    });
  });

  const LOOKS = "use computer.windows and computer.look in its place";
  test.each([
    ["computer.screen", LOOKS],
    ["computer.move", LOOKS],
    [
      "garden.proposeDeletion",
      "Tend now asks the person itself whether to delete or keep a Tendy that ended",
    ],
  ])(
    "a role that still picks %s, which is gone, is refused with what stands in its place, though garden is a base toolkit",
    async (gone, instead) => {
      const { files, load } = await planted({
        "/code/toolkits/garden.ts": {
          default: baseToolkit("garden", "Garden"),
        },
        "/code/roles/gardener.ts": { default: bare("gardener", [gone]) },
      });
      expect(await loadRegistry(files, load, ["/code"], [])).toEqual({
        kind: "refused",
        why: `/code/roles/gardener.ts: gardener picks ${gone}, which no toolkit has: ${instead}`,
      });
    },
  );

  test.each([
    [
      "only the picks of a base toolkit",
      ["vault.inside", "shelf.nope", "computer.screen", "lamp.dim"],
      ["lamp.light"],
      [
        "/code/roles/gardener.ts: gardener picks lamp.dim, and lamp is a base toolkit: every role holds all of it without picking it",
        "/code/roles/keeper.ts: keeper picks lamp.light, and lamp is a base toolkit: every role holds all of it without picking it",
      ],
    ],
    [
      "only the picks no toolkit has, gone or never there, in the order picked",
      ["vault.inside", "shelf.nope", "computer.screen"],
      ["vault.inside", "garden.proposeDeletion"],
      [
        "/code/roles/gardener.ts: gardener picks shelf.nope, which no toolkit has",
        `/code/roles/gardener.ts: gardener picks computer.screen, which no toolkit has: ${LOOKS}`,
        "/code/roles/keeper.ts: keeper picks garden.proposeDeletion, which no toolkit has: Tend now asks the person itself whether to delete or keep a Tendy that ended",
      ],
    ],
  ])(
    "roles with several kinds of refused picks are told %s",
    async (_, gardener, keeping, why) => {
      const { files, load } = await planted({
        "/code/toolkits/shelf.ts": { default: shelf },
        "/code/toolkits/lamp.ts": { default: lamp },
        "/code/toolkits/garden.ts": {
          default: baseToolkit("garden", "Garden"),
        },
        "/code/toolkits/vault.ts": {
          default: {
            ...shelf,
            id: ToolkitId.spelled("vault"),
            name: "Vault",
            tools: { inside: { ...shelf.tools.peek!, calledBy: "toolkits" } },
          },
        },
        "/code/roles/gardener.ts": { default: bare(GARDENER, gardener) },
        "/code/roles/keeper.ts": { default: bare("keeper", keeping) },
      });
      expect(await loadRegistry(files, load, ["/code"], [])).toEqual({
        kind: "refused",
        why: why.join("; "),
      });
    },
  );

  test("refuses a role that picks a call no tool has, and a file whose default export is not a role made by defineRole", async () => {
    const picking = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare("gardener", ["shelf.nope"]) },
    });
    const empty = await planted({
      "/code/roles/gardener.ts": { default: "hello" },
    });
    const older = await planted({
      "/code/roles/gardener.ts": { default: { id: "gardener" } },
    });
    expect([
      await loadRegistry(picking.files, picking.load, ["/code"], []),
      await loadRegistry(empty.files, empty.load, ["/code"], []),
      await loadRegistry(older.files, older.load, ["/code"], []),
    ]).toEqual([
      {
        kind: "refused",
        why: "/code/roles/gardener.ts: gardener picks shelf.nope, which no toolkit has",
      },
      {
        kind: "refused",
        why: "/code/roles/gardener.ts does not default-export a role made by defineRole",
      },
      {
        kind: "refused",
        why: "/code/roles/gardener.ts does not default-export a role made by defineRole",
      },
    ]);
  });

  test("holds every toolkit that supervises, by id, whichever role picks it or none; a toolkit that supervises nothing is not among them", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/toolkits/watch.ts": { default: supervisingToolkit("watch", []) },
      "/code/toolkits/audit.ts": { default: supervisingToolkit("audit", []) },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));
    expect(registry.supervising().map((toolkit) => toolkit.id)).toEqual([
      "audit",
      "watch",
    ] as never);
    expect(toolkitsPicked(registry)).toEqual(["audit", "watch"] as never);
  });

  test("refuses a toolkit file whose tool does not say what it supervises", async () => {
    const { supervises: _, ...silent } = shelf;
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: silent },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    expect(await loadRegistry(files, load, ["/code"], [])).toEqual({
      kind: "refused",
      why: "/code/toolkits/shelf.ts does not default-export a toolkit made by defineToolkit",
    });
  });

  test("refuses a toolkit file whose toolkit has no name, in words that say what to give it", async () => {
    const { name: _, ...unnamed } = shelf;
    const blank = { ...shelf, name: " " };
    const refusalOf = async (toolkit: unknown) => {
      const { files, load } = await planted({
        "/code/toolkits/shelf.ts": { default: toolkit },
        "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      });
      return loadRegistry(files, load, ["/code"], []);
    };
    const why =
      '/code/toolkits/shelf.ts default-exports the toolkit shelf with no name: give defineToolkit the toolkit\'s name in the words a person reads, as name: "Pull requests"';
    expect([await refusalOf(unnamed), await refusalOf(blank)]).toEqual([
      { kind: "refused", why },
      { kind: "refused", why },
    ]);
  });

  test("a tool in a folder of its own is read from its index.ts, and the files beside it are not tools", async () => {
    const gardener = bare("gardener", ["shelf.peek"]);
    const { files, load } = await planted({
      "/code/toolkits/shelf/index.ts": { default: shelf },
      "/code/toolkits/shelf/items.ts": {},
      "/code/toolkits/shelf/index.test.ts": {},
      "/code/roles/gardener.ts": { default: gardener },
    });
    await files.writeAtomic("/code/toolkits/notes.md", new Uint8Array());

    const registry = registryOf(await loadRegistry(files, load, ["/code"], []));

    expect(
      registry.listing(RoleId.spelled("gardener")).map((listed) => listed.call),
    ).toEqual([CallName.spelled("shelf.peek")]);
    expect(await entries(files, SHIPPED)).toEqual([
      BOARD_FILE,
      "/code/toolkits/shelf/index.ts",
      "/code/roles/gardener.ts",
    ]);
  });

  test("a base toolkit the daemon provides is held and listed by every role, after its own picks, and its tool is found by call name", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/keeper.ts": { default: bare("keeper", ["shelf.peek"]) },
    });
    const registry = registryOf(
      await loadRegistry(files, load, ["/code"], [lamp]),
    );
    expect([
      registry.role(RoleId.spelled(GARDENER))?.tools,
      registry.role(RoleId.spelled("keeper"))?.tools,
    ]).toEqual([
      ["lamp.dim", "lamp.light"],
      ["shelf.peek", "lamp.dim", "lamp.light"],
    ] as never);
    expect(
      registry.listing(RoleId.spelled("keeper")).map((one) => one.mcp),
    ).toEqual(["shelf_peek", "lamp_dim", "lamp_light"]);
    expect([
      registry.tool(CallName.spelled("lamp.light"))?.says,
      registry.toolkit("lamp" as never)?.id,
      toolkitsPicked(registry),
    ]).toEqual(["Lights the lamp.", "lamp", ["lamp", "shelf"]] as never);
  });

  test("refuses a code folder whose tool has the id of one the daemon provides, naming both", async () => {
    const { files, load } = await planted({
      "/code/toolkits/lamp.ts": { default: { ...shelf, id: "lamp" } },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    expect(await loadRegistry(files, load, ["/code"], [lamp])).toEqual({
      kind: "refused",
      why: "/code/toolkits/lamp.ts is the toolkit lamp, and the daemon provides a toolkit lamp of its own: rename the one in /code/toolkits/lamp.ts",
    });
  });

  test("refuses a code folder that still keeps its toolkits in tools/, naming the folder's new name", async () => {
    const files = memFiles();
    await files.writeAtomic("/code/tools/shelf.ts", new Uint8Array());
    await files.writeAtomic("/code/roles/gardener.ts", new Uint8Array());
    const why =
      "/code/tools is named toolkits now: rename the folder to /code/toolkits";
    expect([
      await loadRegistry(
        files,
        async () => ({ default: shelf }),
        ["/code"],
        [],
      ),
      await entries(files, SHIPPED).catch((error: Error) => error.message),
    ]).toEqual([{ kind: "refused", why }, why]);
  });

  test("a code folder that holds both toolkits/ and a tools/ of its own is read from toolkits/", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/tools/notes.ts": {},
      "/code/roles/gardener.ts": { default: bare(GARDENER, ["shelf.peek"]) },
    });
    expect(
      registryOf(await loadRegistry(files, load, ["/code"], []))
        .listing(RoleId.spelled(GARDENER))
        .map((listed) => listed.call),
    ).toEqual([CallName.spelled("shelf.peek")]);
  });

  test("a role's board starts from the component it names, which a toolkit declares; every shipped role starts with the board it started with before components, with no Databases region on any, Home's with the Safety region below, and a Gardener's Home's with a canvas below that", async () => {
    const shipped = registryOf(
      await loadRegistry(
        realWorld().files,
        (path) => import(path),
        [resolve(import.meta.dir, "../../../..")],
        DERIVED_PROVIDED,
      ),
    );
    const safety: Region = {
      id: "safety",
      title: "Safety",
      component: "bound-list",
      source: own("safety-rules.refused"),
    };
    const [home, garden, pull] = [
      [...MAIN_REGIONS.home, safety],
      MAIN_REGIONS.garden,
      MAIN_REGIONS["pull-request"],
    ];
    const before: Readonly<Record<string, readonly Region[]>> = {
      agent: garden,
      builder: garden,
      fixer: pull,
      gardener: [
        ...home,
        {
          id: "canvas",
          title: null,
          component: "canvas",
          source: own("garden.canvas"),
        },
      ],
      reader: garden,
      reviewer: garden,
      "safety-reviewer": garden,
      "settings-keeper": garden,
      "swarm-garden": [
        {
          id: "tasks",
          title: "Tasks",
          component: "bound-columns",
          source: own("swarm.tasks"),
        },
        {
          id: "feed",
          title: "Feed",
          component: "bound-list",
          source: own("swarm.feed"),
        },
        {
          id: "tendies",
          title: "Subgardens",
          component: "tendies",
          source: own("garden.tendies"),
        },
        {
          id: "canvas",
          title: null,
          component: "canvas",
          source: own("garden.canvas"),
        },
        ...BOARD_CALL_REGIONS,
        {
          id: "conversation",
          title: null,
          component: "conversation",
          source: own("garden.conversation"),
        },
      ],
    };
    const after = Object.fromEntries(
      shipped
        .roles()
        .map((info) => [
          info.id,
          componentOf(shipped, boardOfRole(shipped.role(info.id)!)!),
        ]),
    );
    expect(after).toEqual(before);
    expect(
      ["home", "garden", "blank", "agent", "code-tendy", "pull-request"].map(
        (name) =>
          componentOf(
            shipped,
            ComponentId.spelled(
              name === "pull-request" ? "pr.pull-request" : `board.${name}`,
            ),
          ),
      ),
    ).toEqual([
      [...home, RESOURCES_REGION],
      garden,
      MAIN_REGIONS.blank,
      MAIN_REGIONS.agent,
      MAIN_REGIONS["code-tendy"],
      pull,
    ]);
  });

  test("refuses a component that binds a source no loaded toolkit publishes, and a role that names a component nothing declares, naming each file", async () => {
    const unbound = await planted({
      "/code/toolkits/board.ts": {
        default: boardKit({
          garden: [
            {
              id: "landable",
              title: null,
              component: "bound-list",
              source: own("shelf.landed"),
            },
          ],
        }),
      },
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    const unnamed = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/code/roles/keeper.ts": {
        default: defineRole({
          id: "keeper",
          tools: [],
          listens: [],
          skills: [],
          settings: [],
          secrets: [],
          board: "board.gardn",
          helpers: [],
          carries: [],
          worksIn: { kind: "folder" },
          programTools: "all",
          palette: "role-1",
          offeredFirst: false,
        }),
      },
    });
    expect([
      await loadRegistry(unbound.files, unbound.load, ["/code"], []),
      await loadRegistry(unnamed.files, unnamed.load, ["/code"], []),
    ]).toEqual([
      {
        kind: "refused",
        why: `${BOARD_FILE}: the component board.garden binds shelf.landed in its region "landable", which no loaded toolkit publishes: the closest are garden.tendy, garden.tendies, garden.asks`,
      },
      {
        kind: "refused",
        why: "/code/roles/keeper.ts: keeper starts its board from board.gardn, which no toolkit declares: the closest are board.garden",
      },
    ]);
  });

  test("a role whose board names a component without its toolkit, or that still says template, is told to write the loaded ids whose name it wrote, or that none is loaded, naming the file", async () => {
    const desk = (id: string) =>
      defineToolkit({
        id,
        name: `Toolkit ${id}`,
        needs: "Needs nothing beside it.",
        jobs: [],
        settings: [],
        secrets: [],
        tools: {},
        listens: [],
        words: {},
        publishes: {},
        base: false,
        supervises: null,
        skills: [],
        components: { desk: [], "pull-request": [] },
        results: [],
        ended: async () => {},
      });
    const { board: _board, ...before } = bare("keeper", []);
    const keeper = (
      written: { readonly board: string } | { readonly template: string },
    ) => ({ ...before, ...written }) as never;
    const answer = async (
      written: { readonly board: string } | { readonly template: string },
    ): Promise<string> => {
      const { files, load } = await planted({
        "/code/toolkits/pr.ts": { default: desk("pr") },
        "/code/toolkits/shop.ts": {
          default: {
            ...desk("shop"),
            components: { desk: { params: [], regions: [] } },
          },
        },
        "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
        "/code/roles/keeper.ts": { default: defineRole(keeper(written)) },
      });
      const read = await loadRegistry(files, load, ["/code"], []);
      return read.kind === "refused" ? read.why : read.kind;
    };
    expect(
      await Promise.all(
        [
          { board: "pull-request" },
          { board: "desk" },
          { board: "lamp" },
          { template: "garden" },
          { template: "pull-request" },
          { template: "lamp" },
        ].map(answer),
      ),
    ).toEqual([
      '/code/roles/keeper.ts: role "keeper": board "pull-request" names a component without its toolkit: write board: "pr.pull-request"',
      '/code/roles/keeper.ts: role "keeper": board "desk" names a component without its toolkit: write board: "pr.desk" or board: "shop.desk"',
      '/code/roles/keeper.ts: role "keeper": board "lamp" names a component without its toolkit, and no loaded toolkit declares one called lamp: write board: "<toolkit>.lamp", naming the toolkit that declares it',
      '/code/roles/keeper.ts: role "keeper": template is named board now, and names the component the board starts from with its toolkit: write board: "board.garden" where you wrote template: "garden"',
      '/code/roles/keeper.ts: role "keeper": template is named board now, and names the component the board starts from with its toolkit: write board: "pr.pull-request" where you wrote template: "pull-request"',
      '/code/roles/keeper.ts: role "keeper": template is named board now, and names the component the board starts from with its toolkit, and no loaded toolkit declares one called lamp: write board: "<toolkit>.lamp" where you wrote template: "lamp", naming the toolkit that declares it',
    ]);
  });

  test("a role whose board names what every object answers to but no toolkit declares, as board.constructor, is refused at load like any name nothing declares", async () => {
    const keeper = (board: string) =>
      planted({
        "/code/toolkits/shelf.ts": { default: shelf },
        "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
        "/code/roles/keeper.ts": {
          default: defineRole({
            id: "keeper",
            tools: [],
            listens: [],
            skills: [],
            settings: [],
            secrets: [],
            board,
            helpers: [],
            carries: [],
            worksIn: { kind: "folder" },
            programTools: "all",
            palette: "role-1",
            offeredFirst: false,
          }),
        },
      });
    const names = [
      "board.constructor",
      "board.toString",
      "board.hasOwnProperty",
    ];
    const read = await Promise.all(
      names.map(async (board) => {
        const { files, load } = await keeper(board);
        const answer = await loadRegistry(files, load, ["/code"], []);
        return answer.kind === "refused"
          ? answer.why.split(",")[0]
          : answer.kind;
      }),
    );
    expect(read).toEqual(
      names.map(
        (board) =>
          `/code/roles/keeper.ts: keeper starts its board from ${board}`,
      ),
    );
  });

  test("refuses a component the board cannot lay out, naming the file and the region", async () => {
    const crowded = boardKit({
      garden: [
        {
          id: "asks",
          title: null,
          component: "needs-you",
          source: own("garden.asks"),
        },
        {
          id: "asks",
          title: null,
          component: "needs-you",
          source: own("garden.asks"),
        },
      ],
    });
    const { files, load } = await planted({
      "/code/toolkits/board.ts": { default: crowded },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    expect(await loadRegistry(files, load, ["/code"], [])).toEqual({
      kind: "refused",
      why: `${BOARD_FILE}: the component board.garden is no board: Two regions are called "asks".`,
    });
  });

  test("a component may show components other toolkits declare, the same small one from two places, and is refused when it shows one nothing declares", async () => {
    const shows = (component: string, column: number): Region => ({
      id: `shows-${column}`,
      title: null,
      component: ComponentId.spelled(component),
    });
    const kits = (garden: readonly Region[]) => ({
      "/code/toolkits/board.ts": {
        default: boardKit({
          garden,
          small: [
            {
              id: "asks",
              title: null,
              component: "needs-you",
              source: own("garden.asks"),
            },
          ],
          wide: [shows("board.small", 7)],
        }),
      },
      "/code/toolkits/shelf.ts": {
        default: {
          ...shelf,
          components: {
            desk: { params: [], regions: [shows("board.small", 1)] },
          },
        },
      },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    const fine = await planted(
      kits([shows("board.wide", 1), shows("shelf.desk", 7)]),
    );
    expect(
      (await loadRegistry(fine.files, fine.load, ["/code"], [])).kind,
    ).toBe("loaded");
    const unknown = await planted(kits([shows("board.smal", 1)]));
    expect(
      await loadRegistry(unknown.files, unknown.load, ["/code"], []),
    ).toEqual({
      kind: "refused",
      why: `${BOARD_FILE}: the component board.garden is no board: Region "shows-1": no loaded toolkit declares the component "board.smal": the components declared are board.small, board.garden, board.wide, shelf.desk.`,
    });
  });

  test("refuses a component that shows itself, straight or through another toolkit's, and one nested more than three deep, naming the file and the chain", async () => {
    const shows = (component: string): readonly Region[] => [
      { id: "inner", title: null, component: ComponentId.spelled(component) },
    ];
    const refusedWith = async (
      board: Readonly<Record<string, readonly Region[]>>,
      shelfs: Readonly<Record<string, readonly Region[]>>,
    ): Promise<string> => {
      const { files, load } = await planted({
        "/code/toolkits/board.ts": {
          default: boardKit({ garden: [], ...board }),
        },
        "/code/toolkits/shelf.ts": {
          default: {
            ...shelf,
            components: Object.fromEntries(
              Object.keys(shelfs).map((name) => [
                name,
                { params: [], regions: shelfs[name]! },
              ]),
            ),
          },
        },
        "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      });
      const answer = await loadRegistry(files, load, ["/code"], []);
      return answer.kind === "refused" ? answer.why : "loaded";
    };
    expect(await refusedWith({ loop: shows("board.loop") }, {})).toBe(
      `${BOARD_FILE}: the component board.loop shows itself: board.loop shows board.loop`,
    );
    expect(
      await refusedWith(
        { desk: shows("shelf.wall") },
        { wall: shows("board.desk") },
      ),
    ).toBe(
      `${BOARD_FILE}: the component board.desk shows itself: board.desk shows shelf.wall shows board.desk; /code/toolkits/shelf.ts: the component shelf.wall shows itself: shelf.wall shows board.desk shows shelf.wall`,
    );
    expect(
      await refusedWith(
        {
          one: shows("board.two"),
          two: shows("board.three"),
          three: shows("shelf.four"),
        },
        { four: [] },
      ),
    ).toBe(
      `${BOARD_FILE}: the component board.one nests 4 components deep: board.one shows board.two shows board.three shows shelf.four, and a component shows others at most 3 deep, counting itself`,
    );
    expect(
      await refusedWith(
        { one: shows("board.two"), two: shows("shelf.three") },
        { three: [] },
      ),
    ).toBe("loaded");
  });

  test("reads every region a component shows: one whose second region shows itself is refused", async () => {
    const desk: readonly Region[] = [
      {
        id: "fine",
        title: null,
        component: ComponentId.spelled("board.small"),
      },
      { id: "loop", title: null, component: ComponentId.spelled("board.desk") },
    ];
    const { files, load } = await planted({
      "/code/toolkits/board.ts": {
        default: boardKit({ garden: [], small: [], desk }),
      },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    expect(await loadRegistry(files, load, ["/code"], [])).toEqual({
      kind: "refused",
      why: `${BOARD_FILE}: the component board.desk shows itself: board.desk shows board.desk`,
    });
  });

  test("refuses a component that draws more than 48 regions, counting those inside the components it shows, and loads one that draws 48", async () => {
    const asks = (count: number, from: number): readonly Region[] =>
      Array.from({ length: count }, (_, index) => ({
        id: `asks-${from + index}`,
        title: null,
        component: "needs-you",
        source: own("garden.asks"),
      }));
    const sevens: readonly Region[] = Array.from({ length: 6 }, (_, index) => ({
      id: `seven-${index}`,
      title: null,
      component: ComponentId.spelled("board.seven"),
    }));
    const loading = async (extra: number) => {
      const { files, load } = await planted({
        "/code/toolkits/board.ts": {
          default: boardKit({
            garden: [],
            seven: asks(7, 1),
            wide: [...sevens, ...asks(extra, 7)],
          }),
        },
        "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      });
      return loadRegistry(files, load, ["/code"], []);
    };
    expect((await loading(0)).kind).toBe("loaded");
    expect(await loading(1)).toEqual({
      kind: "refused",
      why: `${BOARD_FILE}: the component board.wide draws 49 regions, counting those inside the components it shows, and a component draws at most 48`,
    });
  });

  test("a component and a source take parameters: what a region does not give, a parameter a component does not declare, and a role starting from a component that takes some are refused at load, naming the file, the component and the region", async () => {
    const listed = (kind: string): Region => ({
      id: "list",
      title: null,
      component: "bound-list",
      source: { name: "notes.kept", params: { kind } },
    });
    const shows = (
      id: string,
      column: number,
      params: Readonly<Record<string, string>> | null,
    ): Region => {
      const placed = {
        id,
        title: null,
        component: ComponentId.spelled("notes.kind"),
      };
      return params === null ? placed : { ...placed, params };
    };
    const notes = (components: object) =>
      defineToolkit({
        id: "notes",
        name: "Notes",
        needs: "Needs nothing beside it.",
        jobs: [],
        settings: [],
        secrets: [],
        tools: {},
        listens: [],
        words: {},
        publishes: {
          kept: {
            shape: "list",
            every: 60_000,
            params: ["kind"],
            read: async () => [],
          },
        },
        base: false,
        supervises: null,
        skills: [],
        components: components as never,
        results: [],
        ended: async () => {},
      });
    const kind = { params: ["kind"], regions: [listed("{kind}")] };
    const loading = async (
      components: object,
      keeper: string,
    ): Promise<string> => {
      const { files, load } = await planted({
        "/code/toolkits/notes.ts": { default: notes(components) },
        "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
        "/code/roles/keeper.ts": {
          default: defineRole({
            id: "keeper",
            tools: [],
            listens: [],
            skills: [],
            settings: [],
            secrets: [],
            board: keeper,
            helpers: [],
            carries: [],
            worksIn: { kind: "folder" },
            programTools: "all",
            palette: "role-1",
            offeredFirst: false,
          }),
        },
      });
      const answer = await loadRegistry(files, load, ["/code"], []);
      return answer.kind === "refused" ? answer.why : answer.kind;
    };
    expect(
      await Promise.all([
        loading(
          {
            kind,
            desk: [
              shows("todo", 1, { kind: "todo" }),
              shows("done", 7, { kind: "done" }),
            ],
          },
          "notes.desk",
        ),
        loading(
          { kind: { params: ["kind"], regions: [listed("{shelf}")] } },
          "board.garden",
        ),
        loading(
          {
            bare: [
              { ...listed(""), source: { name: "notes.kept", params: {} } },
            ],
          },
          "board.garden",
        ),
        loading({ kind, desk: [shows("todo", 1, null)] }, "board.garden"),
        loading({ kind }, "notes.kind"),
      ]),
    ).toEqual([
      "loaded",
      '/code/toolkits/notes.ts: the component notes.kind\'s region "list" takes the parameter shelf with "{shelf}", and notes.kind declares only kind',
      '/code/toolkits/notes.ts: the component notes.bare is no board: Region "list": notes.kept needs kind. Missing: kind.',
      '/code/toolkits/notes.ts: the component notes.desk is no board: Region "todo": notes.kind needs kind. Missing: kind.',
      "/code/roles/keeper.ts: keeper starts its board from notes.kind, which takes the parameter kind, and a role's board is given none: start it from a component that takes none",
    ]);
  });

  test("holds the toolkits the daemon provides to the same components rules as the ones in a folder", async () => {
    const given = defineToolkit({
      id: "given",
      name: "Given",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {
        loop: [{ id: "inner", title: null, component: "given.loop" }],
      },
      results: [],
      ended: async () => {},
    });
    const { files, load } = await planted({
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    expect(await loadRegistry(files, load, ["/code"], [given])).toEqual({
      kind: "refused",
      why: "the toolkit given the daemon provides: the component given.loop shows itself: given.loop shows given.loop",
    });
  });

  test("refuses a code folder that is not there", async () => {
    expect(
      await loadRegistry(memFiles(), async () => null, ["/nowhere"], []),
    ).toEqual({
      kind: "refused",
      why: "/nowhere/toolkits does not exist: the code folder holds toolkits/ and roles/",
    });
  });
});

describe("the registry over several folders", () => {
  const keeper = bare("keeper", ["shelf.peek", "lamp.light"]);
  const lit = { ...lamp, base: false };

  test("a toolkit and a role in the second folder are listed beside the first folder's, and the toolkit's tool is callable", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/mine/toolkits/lamp.ts": { default: lit },
      "/mine/roles/keeper.ts": { default: keeper },
    });
    const registry = registryOf(
      await loadRegistry(files, load, ["/code", "/mine"], []),
    );
    expect(registry.roles().map((role) => role.id)).toEqual([
      "gardener",
      "keeper",
    ] as never);
    expect(
      registry.listing(RoleId.spelled("keeper")).map((one) => one.call),
    ).toEqual(["shelf.peek", "lamp.light"] as never);
    expect(
      await registry
        .tool(CallName.spelled("lamp.light"))
        ?.call({} as never, {}),
    ).toEqual(done("lit", true));
    expect([
      await entries(files, SHIPPED),
      await entries(files, { kind: "yours", path: "/mine" }),
    ]).toEqual([
      [BOARD_FILE, "/code/toolkits/shelf.ts", "/code/roles/gardener.ts"],
      ["/mine/toolkits/lamp.ts", "/mine/roles/keeper.ts"],
    ]);
  });

  test.each([
    ["pr.block", "pr.agree", "pr.waitFor"],
    ["build-and-land.merge", "pr.agree", "lands by itself"],
    ["build-and-land.mergeAdr", "the person's yes", "own card"],
    ["pr.train", "pr.waitFor", "pr.agree"],
    ["pr.trainAdd", "pr.waitFor", "pr.agree"],
    ["pr.trainEdge", "pr.waitFor", "pr.agree"],
    ["pr.trainUnedge", "pr.waitFor", "pr.agree"],
    ["pr.trainOff", "pr.waitFor", "pr.agree"],
  ])(
    "a role of the second folder that still picks %s, which is gone, works with the rest of its tools, and its folder is noted with what to use in its place",
    async (gone, first, second) => {
      const { files, load } = await planted({
        "/code/toolkits/shelf.ts": { default: shelf },
        "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
        "/mine/roles/keeper.ts": {
          default: bare("keeper", [gone, "shelf.peek"]),
        },
      });
      const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
      if (loaded.kind === "refused") throw new Error(loaded.why);
      const { notes } = loaded.from("/mine");
      expect([
        loaded.registry
          .listing(RoleId.spelled("keeper"))
          .map((one) => String(one.call)),
        loaded.refused,
        notes.length,
        [gone, first, second].every((words) => notes[0]?.includes(words)),
        loaded.from("/code").notes,
      ]).toEqual([["shelf.peek"], [], 1, true, []]);
    },
  );

  test("what came from each folder is its roles by id and its toolkits by name and by id, and a toolkit the daemon provides came from none", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/mine/toolkits/lamp.ts": { default: lit },
      "/mine/toolkits/clock/index.ts": {
        default: { ...shelf, id: ToolkitId.spelled("clock"), name: "Clock" },
      },
      "/mine/roles/keeper.ts": { default: keeper },
    });
    const loaded = await loadRegistry(
      files,
      load,
      ["/code", "/mine"],
      [{ ...shelf, id: ToolkitId.spelled("proxy") }],
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    expect([
      loaded.from("/code"),
      loaded.from("/mine"),
      loaded.from("/elsewhere"),
    ]).toEqual([
      {
        names: { roles: [GARDENER], toolkits: ["Board", "Shelf"] },
        toolkits: ["board", "shelf"],
        notes: [],
      },
      {
        names: { roles: ["keeper"], toolkits: ["Clock", "Lamp"] },
        toolkits: ["clock", "lamp"],
        notes: [],
      },
      { names: { roles: [], toolkits: [] }, toolkits: [], notes: [] },
    ] as never);
  });

  test("two roles that both say New Tendy offers them first are each named in a note on your folder that holds one of them, saying only one role can be offered first; one role saying it is no note", async () => {
    const first = (id: string) => ({ ...bare(id, []), offeredFirst: true });
    const notesOf = async (mine: Readonly<Record<string, unknown>>) => {
      const { files, load } = await planted({
        "/code/toolkits/shelf.ts": { default: shelf },
        "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
        "/code/roles/keeper.ts": { default: first("keeper") },
        ...mine,
      });
      const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
      if (loaded.kind === "refused") throw new Error(loaded.why);
      return [loaded.from("/code"), loaded.from("/mine")].map(
        (came) =>
          (came as unknown as { readonly notes: readonly string[] }).notes,
      );
    };
    expect([
      await notesOf({
        "/mine/roles/planner.ts": { default: first("planner") },
      }),
      await notesOf({
        "/mine/roles/planner.ts": { default: bare("planner", []) },
      }),
    ]).toEqual([
      [
        [],
        [
          "Keeper and Planner both say New Tendy offers them first, and only one role can be offered first: New Tendy asks you to choose a role until one of them stops saying so",
        ],
      ],
      [[], []],
    ]);
  });

  test("a toolkit of yours named exactly as a shipped one is told apart by its id", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/mine/toolkits/cupboard.ts": {
        default: { ...shelf, id: ToolkitId.spelled("cupboard") },
      },
    });
    const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
    if (loaded.kind === "refused") throw new Error(loaded.why);
    expect([
      loaded.from("/code").toolkits,
      loaded.from("/mine").toolkits,
      loaded.from("/mine").names.toolkits,
    ]).toEqual([["board", "shelf"], ["cupboard"], ["Shelf"]] as never);
  });

  test("a folder of yours may hold only toolkits/ or only roles/", async () => {
    const only = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/tools-only/toolkits/lamp.ts": { default: lit },
      "/roles-only/roles/peeker.ts": {
        default: bare("peeker", ["shelf.peek"]),
      },
    });
    const toolkits = registryOf(
      await loadRegistry(only.files, only.load, ["/code", "/tools-only"], []),
    );
    const roles = registryOf(
      await loadRegistry(only.files, only.load, ["/code", "/roles-only"], []),
    );
    expect([
      toolkits.tool(CallName.spelled("lamp.dim"))?.says,
      roles.listing(RoleId.spelled("peeker")).map((one) => one.call),
    ]).toEqual(["Dims the lamp.", ["shelf.peek"]] as never);
  });

  test("an id in your folder that the shipped folder holds is refused for yours alone, naming it, for a toolkit and for a role", async () => {
    const toolkit = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/mine/toolkits/shelf/index.ts": { default: shelf },
    });
    const role = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/mine/roles/gardener.ts": { default: bare(GARDENER, ["shelf.peek"]) },
    });
    const refusedIn = (loaded: Loaded) =>
      loaded.kind === "loaded" ? loaded.refused : loaded.why;
    expect([
      refusedIn(
        await loadRegistry(toolkit.files, toolkit.load, ["/code", "/mine"], []),
      ),
      refusedIn(
        await loadRegistry(role.files, role.load, ["/code", "/mine"], []),
      ),
    ]).toEqual([
      [
        {
          entry: "/mine/toolkits/shelf/index.ts",
          name: "toolkits/shelf",
          why: "has the id shelf, as a toolkit of Tend's own does: give it an id of its own",
          needs: null,
        },
      ],
      [
        {
          entry: "/mine/roles/gardener.ts",
          name: "roles/gardener.ts",
          why: "has the id gardener, as a role of Tend's own does: give it an id of its own",
          needs: null,
        },
      ],
    ] as never);
  });

  test("a toolkit of yours with a setting that names no job is refused for yours alone, naming the setting", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/mine/toolkits/lamp/index.ts": {},
    });
    const jobless = async (path: string): Promise<unknown> =>
      path === "/mine/toolkits/lamp/index.ts"
        ? {
            default: defineToolkit({
              id: "lamp",
              name: "Lamp",
              needs: "Needs nothing beside it.",
              jobs: [],
              settings: [
                {
                  id: "lamp.glow",
                  label: "Glow",
                  shownOn: "page",
                  critical: null,
                  default: "warm",
                  control: { kind: "text", trims: true },
                  refuses: () => null,
                } as never,
              ],
              secrets: [],
              tools: {
                dim: {
                  says: "Dims the lamp.",
                  input: {},
                  onlyReads: false,
                  calledBy: "anyone",
                  call: async () => done("lit", false),
                },
              },
              listens: [],
              words: {},
              publishes: {},
              base: false,
              supervises: null,
              skills: [],
              components: {},
              results: [],
              ended: async () => {},
            }),
          }
        : load(path);
    const loaded = await loadRegistry(files, jobless, ["/code", "/mine"], []);
    expect(loaded.kind === "loaded" ? loaded.refused : loaded.why).toEqual([
      {
        entry: "/mine/toolkits/lamp/index.ts",
        name: "toolkits/lamp",
        why: `toolkit "lamp": settings[0].job lamp.glow names no job: name the one it does, one of Tend's (models, safety, pullRequests, gardens, machines or look) or one a toolkit declares`,
        needs: null,
      },
    ] as never);
  });

  const holding = (
    id: string,
    name: string,
    jobs: readonly { readonly id: string; readonly name: string }[],
    job: string,
  ) =>
    defineToolkit({
      id,
      name,
      needs: "Needs nothing beside it.",
      jobs: jobs.map((one) => ({
        ...one,
        skill: {
          name: "keeping",
          description: `Keeps ${one.name}.`,
          body: `Read and propose ${one.name}.`,
        },
      })),
      settings: [
        {
          id: `${id}.mode`,
          label: "Mode",
          job,
          shownOn: "page",
          critical: null,
          default: "on",
          control: { kind: "text", trims: true },
          refuses: () => null,
        },
      ],
      secrets: [],
      tools: {
        look: {
          says: "Looks.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("looked", true),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });

  const pots = holding(
    "pots",
    "Pots",
    [{ id: "pots", name: "Watering" }],
    "pots",
  );

  const notesWith = async (mine: Readonly<Record<string, unknown>>) => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      ...mine,
    });
    const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
    if (loaded.kind === "refused") throw new Error(loaded.why);
    return {
      toolkits: loaded.from("/mine").toolkits,
      notes: loaded.from("/mine").notes,
      refused: loaded.refused,
    };
  };

  test("a setting of yours that names a job no loaded toolkit declares loads, and a note on your folder names the setting and the job; with the toolkit that declares it, no note", async () => {
    const lamp = holding("lamp", "Lamp", [], "pots");
    expect([
      await notesWith({ "/mine/toolkits/lamp.ts": { default: lamp } }),
      await notesWith({
        "/mine/toolkits/lamp.ts": { default: lamp },
        "/mine/toolkits/pots.ts": { default: pots },
      }),
    ]).toEqual([
      {
        toolkits: ["lamp"],
        notes: [
          "lamp.mode of Lamp names the job pots, which no loaded toolkit declares: it is listed under Garden settings until a toolkit that declares pots loads",
        ],
        refused: [],
      },
      { toolkits: ["lamp", "pots"], notes: [], refused: [] },
    ] as never);
  });

  test("the notes of settings whose job no toolkit declares come in the order of their toolkits' ids, whatever their files are named", async () => {
    const held = await notesWith({
      "/mine/toolkits/a.ts": {
        default: holding("zinnia", "Zinnia", [], "pots"),
      },
      "/mine/toolkits/b.ts": { default: holding("aster", "Aster", [], "pots") },
    });
    expect(held.notes).toEqual([
      "aster.mode of Aster names the job pots, which no loaded toolkit declares: it is listed under Garden settings until a toolkit that declares pots loads",
      "zinnia.mode of Zinnia names the job pots, which no loaded toolkit declares: it is listed under Garden settings until a toolkit that declares pots loads",
    ]);
  });

  const heldWith = async (mine: Readonly<Record<string, unknown>>) => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      ...mine,
    });
    const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const held = jobsHeld(loaded.registry.toolkits());
    return {
      toolkits: loaded.from("/mine").toolkits,
      notes: loaded.from("/mine").notes,
      refused: loaded.refused,
      named: (job: string) => held.jobs.get(JobId.spelled(job))?.name ?? null,
    };
  };

  test("a toolkit whose id is one of Tend's jobs and declares that job loads, Tend's job keeps its name, and a note on its folder names the toolkit and the job", async () => {
    const look = holding(
      "look",
      "Look",
      [{ id: "look", name: "My look" }],
      "look",
    );
    const held = await heldWith({
      "/mine/toolkits/look.ts": { default: look },
    });
    expect([
      held.toolkits,
      held.notes,
      held.refused,
      held.named("look"),
    ]).toEqual([
      ["look"],
      [
        "Look (look) declares the job look, which Tend already declares: a job has one owner, so this declaration of it is not taken",
      ],
      [],
      "Appearance and shortcuts",
    ] as never);
  });

  test("a toolkit of yours built by copying another under a new id declares that one's job again: the job stays with the toolkit whose id it is under, whichever id sorts first, and the copy is named in a note", async () => {
    const copy = { ...pots, id: ToolkitId.spelled("planter"), name: "Planter" };
    const held = await heldWith({
      "/mine/toolkits/pots.ts": { default: pots },
      "/mine/toolkits/planter.ts": { default: copy },
    });
    expect([held.toolkits, held.notes, held.refused]).toEqual([
      ["planter", "pots"],
      [
        "Planter (planter) declares the job pots, which Pots (pots) already declares: a job has one owner, so this declaration of it is not taken",
      ],
      [],
    ] as never);
  });

  test("a job of yours whose skill is named like one the gardens Tend keeps for Settings already hold loads, and a note names the job, the skill and what holds it", async () => {
    const kit = defineToolkit({
      id: "kit",
      name: "Kit",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        peek: {
          says: "Peeks.",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("peeked", true),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [
        {
          name: "keeping",
          description: "Keeps the kit.",
          body: "Use the kit.",
        },
      ],
      components: {},
      results: [],
      ended: async () => {},
    });
    const held = await heldWith({
      "/code/toolkits/kit.ts": { default: kit },
      "/code/roles/settings-keeper.ts": {
        default: carrying("settings-keeper", [], ["kit"]),
      },
      "/mine/toolkits/pots.ts": { default: pots },
    });
    expect([held.toolkits, held.notes, held.refused]).toEqual([
      ["pots"],
      [
        "Watering (pots), a job of Pots (pots), gives its Tendy the skill keeping, which the gardens Tend keeps for Settings already hold from Kit (kit): they keep that one, so give the job's skill another name for its Tendy to get it",
      ],
      [],
    ] as never);
  });

  test("a toolkit or role of yours holding a file that is a copy of one Tend ships is refused for yours alone, naming the file it copies, under any id", async () => {
    const helper = new TextEncoder().encode(
      "export const shelved = (item: string): string => `${item} is on the shelf`\n",
    );
    const { files, load } = await planted({
      "/code/toolkits/shelf/index.ts": { default: shelf },
      "/code/toolkits/shelf/words.ts": {},
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/mine/toolkits/cupboard/index.ts": {
        default: { ...shelf, id: ToolkitId.spelled("cupboard") },
      },
      "/mine/toolkits/cupboard/words.ts": {},
      "/mine/toolkits/lamp/index.ts": { default: lit },
      "/mine/roles/peeker.ts": { default: bare("peeker", ["shelf.peek"]) },
    });
    await files.writeAtomic("/code/toolkits/shelf/words.ts", helper);
    await files.writeAtomic("/mine/toolkits/cupboard/words.ts", helper);
    const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
    if (loaded.kind === "refused") throw new Error(loaded.why);
    expect([
      loaded.refused,
      loaded.from("/mine").toolkits,
      loaded.from("/mine").names.roles,
    ]).toEqual([
      [
        {
          entry: "/mine/toolkits/cupboard/index.ts",
          name: "toolkits/cupboard",
          why: "holds toolkits/cupboard/words.ts, a copy of Tend's toolkits/shelf/words.ts: Tend ships it, so load Tend's by name and keep only your settings and skills here",
          needs: null,
        },
      ],
      ["lamp"],
      ["peeker"],
    ] as never);
  });

  test("the Gardener is looked for over every folder: one in yours alone loads, one in none is refused naming each roles folder", async () => {
    const yours = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/keeper.ts": { default: bare("keeper", []) },
      "/mine/roles/gardener.ts": { default: bare(GARDENER, ["shelf.peek"]) },
    });
    const none = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/keeper.ts": { default: bare("keeper", []) },
      "/mine/roles/peeker.ts": { default: bare("peeker", []) },
    });
    expect(
      registryOf(
        await loadRegistry(yours.files, yours.load, ["/code", "/mine"], []),
      )
        .listing(RoleId.spelled(GARDENER))
        .map((one) => one.call),
    ).toEqual(["shelf.peek"] as never);
    expect(
      await loadRegistry(none.files, none.load, ["/code", "/mine"], []),
    ).toEqual({
      kind: "refused",
      why: `/code/roles and /mine/roles hold no ${GARDENER}: Home's Tendy wears it`,
    });
  });

  test("a folder of yours that is not there, or holds neither toolkits/ nor roles/, is refused naming it", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
    });
    await files.writeAtomic("/empty/notes.md", new Uint8Array());
    expect([
      await loadRegistry(files, load, ["/code", "/gone"], []),
      await loadRegistry(files, load, ["/code", "/empty"], []),
    ]).toEqual([
      {
        kind: "refused",
        why: "/gone does not exist: your folder holds toolkits/, roles/ or both",
      },
      {
        kind: "refused",
        why: "/empty holds neither toolkits/ nor roles/ yet, so Tend loads nothing from it: install a plugin into it, or make toolkits/ or roles/ in it",
      },
    ]);
  });

  test("the first folder is the shipped one and must hold both, as one folder alone does", async () => {
    const files = memFiles();
    await files.writeAtomic("/code/roles/gardener.ts", new Uint8Array());
    await files.writeAtomic("/mine/toolkits/lamp.ts", new Uint8Array());
    expect([
      foldersOf(["/code", "/mine"]),
      await loadRegistry(
        files,
        async () => ({ default: bare(GARDENER, []) }),
        ["/code", "/mine"],
        [],
      ),
    ]).toEqual([
      [
        { kind: "shipped", path: "/code" },
        { kind: "yours", path: "/mine" },
      ],
      {
        kind: "refused",
        why: "/code/toolkits does not exist: the code folder holds toolkits/ and roles/",
      },
    ]);
  });

  test("a folder of yours still keeping its toolkits in tools/ is refused with the folder's new name", async () => {
    const { files, load } = await planted({
      "/code/toolkits/shelf.ts": { default: shelf },
      "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
      "/mine/tools/lamp.ts": { default: lit },
    });
    expect(await loadRegistry(files, load, ["/code", "/mine"], [])).toEqual({
      kind: "refused",
      why: "/mine/tools is named toolkits now: rename the folder to /mine/toolkits",
    });
  });
});

describe("the registry refuses one entry of your folder, not the folder", () => {
  const SHIPPED_CODE = {
    "/code/toolkits/shelf.ts": { default: shelf },
    "/code/roles/gardener.ts": { default: bare(GARDENER, []) },
  };
  const lit = { ...lamp, base: false };
  const NAMELESS =
    'default-exports the toolkit kettle with no name: give defineToolkit the toolkit\'s name in the words a person reads, as name: "Pull requests"';

  test("a toolkit whose declaration is faulty is refused by name with its reason, and the toolkit beside it serves its tool", async () => {
    const { files, load } = await planted({
      ...SHIPPED_CODE,
      "/mine/toolkits/lamp.ts": { default: lit },
      "/mine/toolkits/kettle.ts": {
        default: { ...lit, id: ToolkitId.spelled("kettle"), name: "" },
      },
    });
    const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
    if (loaded.kind === "refused") throw new Error(loaded.why);
    expect([
      loaded.refused,
      await loaded.registry
        .tool(CallName.spelled("lamp.light"))
        ?.call({} as never, {}),
      loaded.registry.toolkit(ToolkitId.spelled("kettle")),
    ]).toEqual([
      [
        {
          entry: "/mine/toolkits/kettle.ts",
          name: "toolkits/kettle.ts",
          why: NAMELESS,
          needs: null,
        },
      ],
      done("lit", true),
      null,
    ] as never);
  });

  test("a role that carries or picks a tool of a refused toolkit is refused naming the toolkit's entry, and a role that needs nothing refused still loads", async () => {
    const { files, load } = await planted({
      ...SHIPPED_CODE,
      "/mine/toolkits/kettle.ts": {
        default: { ...lit, id: ToolkitId.spelled("kettle"), name: "" },
      },
      "/mine/roles/brewer.ts": { default: carrying("brewer", [], ["kettle"]) },
      "/mine/roles/pourer.ts": { default: bare("pourer", ["kettle.light"]) },
      "/mine/roles/peeker.ts": { default: bare("peeker", ["shelf.peek"]) },
    });
    const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
    if (loaded.kind === "refused") throw new Error(loaded.why);
    expect([
      loaded.refused.map((one) => [one.name, one.why]),
      loaded.registry.roles().map((role) => role.id),
    ]).toEqual([
      [
        [
          "roles/brewer.ts",
          "brewer carries kettle, and toolkits/kettle.ts, which holds it, is refused",
        ],
        [
          "roles/pourer.ts",
          "pourer picks kettle.light, and toolkits/kettle.ts, which holds it, is refused",
        ],
        ["toolkits/kettle.ts", NAMELESS],
      ],
      [GARDENER, "peeker"],
    ] as never);
  });

  test("two entries of yours with one id are both refused naming both and a third serves; one of yours with the id of one Tend ships, or one the daemon provides, is refused and Tend's serves", async () => {
    const proxy = { ...shelf, id: ToolkitId.spelled("proxy"), name: "Proxy" };
    const { files, load } = await planted({
      ...SHIPPED_CODE,
      "/mine/toolkits/one.ts": {
        default: { ...lit, id: ToolkitId.spelled("twin"), name: "One" },
      },
      "/mine/toolkits/two/index.ts": {
        default: { ...lit, id: ToolkitId.spelled("twin"), name: "Two" },
      },
      "/mine/toolkits/lamp.ts": { default: lit },
      "/mine/toolkits/shelf.ts": { default: { ...shelf, name: "My shelf" } },
      "/mine/toolkits/proxy.ts": { default: proxy },
      "/mine/roles/gardener.ts": { default: bare(GARDENER, ["lamp.light"]) },
    });
    const loaded = await loadRegistry(files, load, ["/code", "/mine"], [proxy]);
    if (loaded.kind === "refused") throw new Error(loaded.why);
    expect([
      loaded.refused.map((one) => [one.name, one.why]),
      loaded.registry.toolkits().map((toolkit) => toolkit.name),
      loaded.registry.listing(RoleId.spelled(GARDENER)).map((one) => one.call),
    ]).toEqual([
      [
        [
          "roles/gardener.ts",
          "has the id gardener, as a role of Tend's own does: give it an id of its own",
        ],
        [
          "toolkits/one.ts",
          "toolkits/one.ts and toolkits/two both have the id twin: give each an id of its own",
        ],
        [
          "toolkits/proxy.ts",
          "has the id proxy, as a toolkit the daemon provides does: give it an id of its own",
        ],
        [
          "toolkits/shelf.ts",
          "has the id shelf, as a toolkit of Tend's own does: give it an id of its own",
        ],
        [
          "toolkits/two",
          "toolkits/one.ts and toolkits/two both have the id twin: give each an id of its own",
        ],
      ],
      ["Board", "Lamp", "Proxy", "Shelf"],
      [],
    ]);
  });
  test("the entries a plugin placed are refused by name when its line in plugins.lock says it is written for a newer version of Tend's toolkit interface, and the rest serve", async () => {
    const newer = SDK_INTERFACE + 1;
    const line = (
      name: string,
      writtenFor: number,
      files: readonly string[],
    ) => ({
      name,
      version: "1.0.0",
      writtenFor,
      source: { kind: "folder", path: "/plugins/" + name },
      toolkits: [],
      roles: [],
      files,
      sha256: "ab".repeat(32),
    });
    const { files, load } = await planted({
      ...SHIPPED_CODE,
      "/mine/toolkits/kettle.ts": {
        default: { ...lit, id: ToolkitId.spelled("kettle"), name: "Kettle" },
      },
      "/mine/roles/boiler.ts": { default: bare("boiler", ["shelf.peek"]) },
      "/mine/toolkits/lamp.ts": { default: lit },
      "/mine/roles/peeker.ts": { default: bare("peeker", ["shelf.peek"]) },
    });
    await files.writeAtomic(
      "/mine/plugins.lock",
      new TextEncoder().encode(
        JSON.stringify({
          plugins: [
            line("Kettles", newer, ["toolkits/kettle.ts", "roles/boiler.ts"]),
            line("Lamps", SDK_INTERFACE, ["toolkits/lamp.ts"]),
          ],
        }),
      ),
    );
    const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const words = `is written for version ${newer} of Tend's toolkit interface, and this Tend has version ${SDK_INTERFACE}: update Tend to load it, or use a copy written for version ${SDK_INTERFACE}`;
    expect([
      loaded.refused.map((one) => [one.name, one.why]),
      loaded.registry.toolkits().map((toolkit) => toolkit.name),
      loaded.registry.roles().map((role) => role.id),
    ]).toEqual([
      [
        ["roles/boiler.ts", words],
        ["toolkits/kettle.ts", words],
      ],
      ["Board", "Lamp", "Shelf"],
      [GARDENER, "peeker"],
    ]);
  });

  test("a malformed plugins.lock is said in words and refuses nothing else, and a folder with no plugins.lock loads as it did", async () => {
    const modules = {
      ...SHIPPED_CODE,
      "/mine/toolkits/lamp.ts": { default: lit },
      "/mine/roles/peeker.ts": { default: bare("peeker", ["shelf.peek"]) },
    };
    const broken = await planted(modules);
    await broken.files.writeAtomic(
      "/mine/plugins.lock",
      new TextEncoder().encode("{}"),
    );
    const none = await planted(modules);
    const read = async (files: typeof none.files, load: typeof none.load) => {
      const loaded = await loadRegistry(files, load, ["/code", "/mine"], []);
      if (loaded.kind === "refused") throw new Error(loaded.why);
      return [
        loaded.refused.map((one) => [one.name, one.why]),
        loaded.registry.toolkits().map((toolkit) => toolkit.name),
      ];
    };
    expect([
      await read(broken.files, broken.load),
      await read(none.files, none.load),
    ]).toEqual([
      [[["plugins.lock", 'is missing "plugins"']], ["Board", "Lamp", "Shelf"]],
      [[], ["Board", "Lamp", "Shelf"]],
    ]);
  });
});
