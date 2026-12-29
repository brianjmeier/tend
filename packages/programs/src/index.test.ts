import { attachedFileLine, withAttachmentManifest } from "./attachments";
import { describe, expect, test } from "bun:test";

import { ModelId, ProgramName } from "../../protocol/src/index";
import {
  callsInCode,
  CredentialName,
  NONE,
  gated,
  providerReason,
  readOwnCall,
  shownCall,
  renderGuidance,
  sameRoute,
  servedOf,
  servedTitle,
  sharedTakes,
  type CallTable,
  type Route,
} from "./index";

const route = (credential: Route["credential"]): Route => ({
  program: ProgramName.spelled("fake"),
  credential,
  model: ModelId.spelled("provider-a:large"),
  effort: null,
});

describe("capabilities", () => {
  test("a program is gated by a blocking hook or by its own asks, and by nothing else", () => {
    expect(gated(NONE)).toBe(false);
    expect(gated({ ...NONE, blockingHook: true })).toBe(true);
    expect(gated({ ...NONE, ownApprovalAsks: true })).toBe(true);
    expect(
      gated({
        ...NONE,
        steer: true,
        queue: true,
        followUp: true,
        fork: true,
        toolsListChanged: true,
      }),
    ).toBe(false);
  });
});

describe("rendering the launch plan", () => {
  test("every item reaches the program in order, then the tool location", () => {
    expect(
      renderGuidance(
        { items: ["Read the ledger.", "Your brief: find the total"] },
        "PLACE",
      ),
    ).toBe(
      "Read the ledger.\n\nYour brief: find the total\n\nTend's tools are at PLACE.\n",
    );
  });

  test("an empty plan adds only the program's tool location", () => {
    expect(renderGuidance({ items: [] }, "PLACE")).toBe(
      "Tend's tools are at PLACE.\n",
    );
  });
});

describe("routes", () => {
  test("a move that keeps the model on another credential is another route", () => {
    const work = route({ kind: "home", name: CredentialName.spelled("work") });
    const personal = route({
      kind: "home",
      name: CredentialName.spelled("personal"),
    });
    expect(
      sameRoute(
        work,
        route({ kind: "home", name: CredentialName.spelled("work") }),
      ),
    ).toBe(true);
    expect(sameRoute(work, personal)).toBe(false);
    expect(
      sameRoute(
        work,
        route({ kind: "tag", name: CredentialName.spelled("work") }),
      ),
    ).toBe(false);
    expect(
      sameRoute(route({ kind: "own" }), {
        ...route({ kind: "own" }),
        effort: null,
      }),
    ).toBe(true);
  });
});

describe("a delivery's files", () => {
  test("the manifest names each file with its type, size and path after the words, under one header, and words alone stay as they are", () => {
    const file = {
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
      path: "/claimed/notes.txt",
      base64: null,
    };
    expect(withAttachmentManifest("look", [])).toBe("look");
    expect(withAttachmentManifest("look", [attachedFileLine(file)])).toBe(
      'look\n\n[tend attachments]\n[Attached file "notes.txt" (text/plain, 5 bytes) is saved at: /claimed/notes.txt]',
    );
    expect(withAttachmentManifest("", [attachedFileLine(file)])).toBe(
      '[tend attachments]\n[Attached file "notes.txt" (text/plain, 5 bytes) is saved at: /claimed/notes.txt]',
    );
  });
});

describe("a program's own calls", () => {
  const TABLE: CallTable = [
    [
      "Bash",
      { does: "shell", gist: "command", gated: "command", absent: null },
    ],
    [
      "Write",
      { does: "write", gist: "file_path", gated: "file_path", absent: null },
    ],
    ["Grep", { does: "search", gist: "pattern", gated: "path", absent: "." }],
    ["Skill", { does: "skill", gist: "skill", gated: "skill", absent: null }],
  ];

  test("a call reads by its tool, and one naming its subject unreadably is unread", () => {
    expect(readOwnCall(TABLE, "Bash", { command: "ls" })).toEqual({
      kind: "command",
      line: "ls",
    });
    expect(readOwnCall(TABLE, "Write", { file_path: "/w/a" })).toEqual({
      kind: "tool",
      call: "edit",
      subject: "/w/a",
    });
    expect(readOwnCall(TABLE, "Grep", { pattern: "x" })).toEqual({
      kind: "tool",
      call: "read",
      subject: ".",
    });
    expect(readOwnCall(TABLE, "Write", { file_path: 3 })).toEqual({
      kind: "tool",
      call: "edit",
      subject: null,
    });
    expect(readOwnCall(TABLE, "Write", { content: "hi" })).toEqual({
      kind: "tool",
      call: "edit",
      subject: null,
    });
    expect(readOwnCall(TABLE, "Grep", { path: ["."] })).toEqual({
      kind: "tool",
      call: "read",
      subject: null,
    });
    expect(readOwnCall(TABLE, "Bash", { cmd: "ls" })).toEqual({
      kind: "tool",
      call: "other",
      subject: null,
    });
    expect(readOwnCall(TABLE, "mcp__slack__send", {})).toEqual({
      kind: "tool",
      call: "mcp",
      subject: "mcp__slack__send {}",
    });
    expect(readOwnCall(TABLE, "Task", {})).toEqual({
      kind: "tool",
      call: "other",
      subject: "Task {}",
    });
    expect(readOwnCall(TABLE, "Skill", { skill: "tdd" })).toEqual({
      kind: "tool",
      call: "other",
      subject: 'Skill {"skill":"tdd"}',
    });
  });

  test("a call is shown by what it does and its gist: the field its table names, and a tool the table does not know by the first words it was given", () => {
    expect(
      shownCall(TABLE, "Bash", { command: "ls -la", description: "list" }),
    ).toEqual({
      kind: "call",
      does: "shell",
      name: "Bash",
      title: "Bash",
      gist: "ls -la",
    });
    expect(
      shownCall(TABLE, "Grep", { pattern: "NEEDLE", path: "src" }),
    ).toEqual({
      kind: "call",
      does: "search",
      name: "Grep",
      title: "Grep",
      gist: "NEEDLE",
    });
    expect(shownCall(TABLE, "Bash", { cwd: "/w" })).toEqual({
      kind: "call",
      does: "shell",
      name: "Bash",
      title: "Bash",
      gist: "",
    });
    expect(
      shownCall(TABLE, "mcp__linear__get_issue", {
        id: "ABC-1",
        team: "core",
        limit: 3,
      }),
    ).toEqual({
      kind: "call",
      does: "mcp",
      name: "mcp__linear__get_issue",
      title: "linear · get_issue",
      gist: "ABC-1 · core",
    });
    expect(shownCall(TABLE, "Teapot", null)).toEqual({
      kind: "call",
      does: "other",
      name: "Teapot",
      title: "Teapot",
      gist: "",
    });
  });

  test("a program's code is read for the calls it makes, in order, by tool(name), tools.name and tools[name], and nothing else", () => {
    const code = [
      'const a = await tool("Read", { file_path: "a" })',
      "await tools.tend_0011.pr_reply({ body: 'x' })",
      'for (const n of [1, 2]) await tools["mcp__tend_00__pr_reply"]({ n })',
      "const tools2 = mytool('Write'); log(tools.length)",
      "await tool(`Bash`, {})",
    ].join("\n");
    expect(callsInCode(code)).toEqual([
      { tool: "Read", given: { file_path: "a" } },
      { tool: "tend_0011.pr_reply", given: { body: "x" } },
      { tool: "mcp__tend_00__pr_reply", given: {} },
      { tool: "Bash", given: {} },
    ]);
    expect(callsInCode("return 1")).toEqual([]);
  });

  test("a served tool is named by its server, Tend's own server as Tend under any launch's name, then the tool", () => {
    expect(
      [
        "mcp__tend_c760616877896d14__garden.peers",
        "mcp__tend_00__pr_reply",
        "mcp__tend__shelf_put",
        "tend_0011.pr_reply",
        "tend.shelf_put",
        "mcp__github__get_issue",
        "mcp__codemode__run",
        "mcp__plugin_slack_slack__send",
      ].map(servedTitle),
    ).toEqual([
      "Tend · garden.peers",
      "Tend · pr_reply",
      "Tend · shelf_put",
      "Tend · pr_reply",
      "Tend · shelf_put",
      "github · get_issue",
      "codemode · run",
      "plugin_slack_slack · send",
    ]);
  });

  test("a tool no server serves is named as it came", () => {
    expect(
      [
        "Read",
        "garden.peers",
        "messages_mail",
        "tender.put",
        "github/create_issue",
      ].map(servedOf),
    ).toEqual([null, null, null, null, null]);
    expect(servedTitle("garden.peers")).toBe("garden.peers");
  });

  test("a call in a program's code names an MCP server and tool, and is given only the words written in its own braces", () => {
    const code =
      'await tool("mcp__github__get_issue", { repo: "acme/web", number: 42 })\nawait tools.messages_mail({ to: "Fern", body: note }); await tools.pr_reply({ body: "LGTM" })';
    expect(callsInCode(code)).toEqual([
      { tool: "mcp__github__get_issue", given: { repo: "acme/web" } },
      { tool: "messages_mail", given: { to: "Fern" } },
      { tool: "pr_reply", given: { body: "LGTM" } },
    ]);
  });
});

describe("what a provider said", () => {
  test("a refusal keeps the provider's first clause", () => {
    expect(
      providerReason("You have hit your weekly limit. It resets Monday."),
    ).toBe("You have hit your weekly limit");
    expect(providerReason("  Five-hour limit reached · resets 3pm")).toBe(
      "Five-hour limit reached",
    );
    expect(providerReason("Usage limit reached; try later")).toBe(
      "Usage limit reached",
    );
  });

  test("text that does not open with words says nothing", () => {
    expect(providerReason("429 Too Many Requests")).toBeNull();
    expect(providerReason("")).toBeNull();
  });

  test("a long clause is cut at a word and marked", () => {
    const long = `Limit ${"word ".repeat(60)}`.trim();
    const kept = providerReason(long);
    expect(kept?.endsWith("…")).toBe(true);
    expect([...(kept ?? "")].length).toBeLessThanOrEqual(121);
    expect(kept?.slice(0, -1).endsWith(" ")).toBe(false);
  });
});

describe("account homes", () => {
  test("a home shares every entry but the named ones, a star in a name standing for any run of characters", () => {
    const unshared = [".credentials.json", "statsig*", "*.sqlite*"];
    const taken = [
      "settings.json",
      "statsig.cache",
      "state_5.sqlite",
      "logs_2.sqlite-wal",
      ".sqlite-maintenance.lock",
      ".credentials.json",
      "credentials.json",
      "sqlite",
    ].filter((entry) => sharedTakes(unshared, entry));
    expect(taken).toEqual(["settings.json", "credentials.json", "sqlite"]);
  });
});
