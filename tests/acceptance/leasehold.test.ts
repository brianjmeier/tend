import { describe, expect, test } from "bun:test";
import { defineRole, type Tend, type Json } from "tend";
import { garden } from "tend/testing";
import { guests as guestBrowsers } from "../../toolkits/browsers/index";
import { guests as guestServers } from "../../toolkits/servers/index";
import { guests as guestDatabases } from "../../toolkits/databases/index";
import databases from "../../toolkits/databases/index";
import browsers from "../../toolkits/browsers/index";
import servers from "../../toolkits/servers/index";
import { commandJudge, refusing } from "../../toolkits/safety-rules/fixtures";

const recipe = (seed: readonly string[], env: Json, envFile: string): Json => ({
  envFile,
  env,
  seed: [...seed],
  seedNeeds: "db",
  seedRequires: "",
});

// The setting that holds a command, a value someone chose for it with the words that value runs, and another value.
const KEPT = {
  browsers: {
    setting: "browsers.cli",
    label: "Chrome or Chromium binary path (leave empty to auto-detect)",
    value: "/opt/chrome",
    line: "/opt/chrome",
    other: "/opt/other chrome",
    otherLine: "'/opt/other chrome'",
  },
  servers: {
    setting: "servers.command",
    label:
      "Command to start each dev server (PORT env var and {{port}} / {{workdir}} placeholders are available)",
    value: "npm run dev -- --port {{port}}",
    line: "npm run dev -- --port {{port}}",
    other: "bun dev",
    otherLine: "bun dev",
  },
  databases: {
    setting: "databases.checkout",
    label:
      "How a checkout is pointed at its database and seeded: the env file and its lines, and the seed command with what it needs",
    value: recipe(["seed"], { DATABASE_URL: "{dbUrl}" }, ".env"),
    line: "DATABASE_URL='{dbUrl}' seed",
    other: recipe(["bun", "db:seed"], { DATABASE_URL: "{dbUrl}" }, ".env"),
    otherLine: "DATABASE_URL='{dbUrl}' bun db:seed",
  },
} as const;

for (const [id, toolkit, variant, input] of [
  ["browsers", browsers, "headless", { needs: "headless" }],
  ["servers", servers, "dev", { name: "web" }],
  ["databases", databases, "full", { needs: "full" }],
] as const)
  describe(id + " MCP client", () => {
    const CALLS = [
      "lease",
      "held",
      "release",
      "keep",
      "using",
      "releaseFor",
    ].map((verb) => id + "." + verb);
    const worker = defineRole({
      id: "worker",
      tools: CALLS,
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "board.garden",
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });

    function fixture() {
      type Call = NonNullable<Tend["resources"]>;
      const calls: {
        name: string;
        args: Record<string, Json>;
        context: Parameters<Call>[2];
      }[] = [];
      let active = false;
      let state = "ready";
      const record = () => ({
        id: "l-11223344",
        owner,
        variant,
        state,
        keep: false,
        position: null,
        reason: null,
        port: 19000,
        label: "web",
        outputs: {
          URL: "http://localhost:19000",
          CDP_URL: "http://localhost:19000",
          CDP_WS_ENDPOINT: "ws://localhost:19000/test",
          DATABASE_URL: "postgres://localhost:19000/db",
          SUPABASE_URL: "http://localhost:19001",
          SUPABASE_ANON_KEY: "public",
          SUPABASE_SERVICE_ROLE_KEY: "private",
        },
      });
      const client: Call = async (name, args, context) => {
        calls.push({ name, args, context });
        if (name === "held") return active ? [record()] : [];
        if (name === "release") {
          active = false;
          return [];
        }
        active = true;
        return record();
      };
      const judge = commandJudge();
      const g = garden({
        toolkits: [toolkit, judge.toolkit],
        roles: [worker],
        resources: (key) => (key === id ? client : undefined),
      });
      g.choose(KEPT[id].setting, KEPT[id].value);
      const w = g.wear("worker");
      if (w.caller.who.kind !== "tendy") throw new Error("no owner");
      const owner = w.caller.who.tendy;
      const entry = g.roster.roster().entries.find((one) => one.id === owner)!;
      g.roster.put({ ...entry, worktree: "/work/" + owner });
      return {
        g,
        client,
        w,
        owner,
        calls,
        judge,
        setState: (next: string) => {
          state = next;
        },
        lost: () => {
          state = "stopped";
        },
      };
    }

    test("forwards the authenticated owner and trusted worktree to MCP", async () => {
      const { g, w, owner, calls } = fixture();
      const result = await w.call(id + ".lease", input);
      expect(result).toMatchObject({
        kind: "done",
        done: { lease: { kind: "ready" } },
      });
      expect(calls.at(-1)).toMatchObject({
        name: "lease",
        args: { variant, waitMs: 0 },
        context: { owner, launch: { workspace: "/work/" + owner } },
      });
      if (id === "servers")
        expect(calls.at(-1)?.context.launch?.command).toContain("npm run dev");
      if (id === "browsers")
        expect(calls.at(-1)?.context.launch?.memoryMb).toBe(2048);
      if (id === "databases")
        expect(calls.at(-1)?.context.launch?.checkout).toMatchObject({
          envFile: ".env",
          seed: ["seed"],
        });
      expect(g.world.processes.ran()).toEqual([]);
      await w.call(id + ".keep", { tendy: owner, kept: true });
      expect(calls.at(-1)).toMatchObject({
        name: "keep",
        args: { lease: "l-11223344", keep: true },
      });
      await w.call(id + ".release", {});
      expect(calls.at(-1)).toMatchObject({
        name: "release",
        context: { owner },
      });
      expect(await w.call(id + ".held", {})).toMatchObject({
        done: { lease: { kind: "none" } },
      });
    });
    test("guests keep the memory cap without inheriting commands or checkout recipes", async () => {
      const { w, client, calls } = fixture();
      const guests = {
        browsers: guestBrowsers,
        servers: guestServers,
        databases: guestDatabases,
      }[id];
      const guest = {
        owner: "mcp-0123456789abcdef01234567",
        workspace: "/guest",
      };
      const result = await guests.call({ ...w, resources: client }, guest, {
        kind: "lease",
        needs: variant,
      });
      expect(result.kind).toBe("done");
      const launch = calls.at(-1)?.context.launch;
      expect(launch).toMatchObject({ workspace: "/guest", checkout: null });
      expect(launch).not.toHaveProperty("command");
      expect(launch).not.toHaveProperty("executable");
      if (id !== "databases") expect(launch?.memoryMb).toBe(2048);
    });

    test("a command someone chose is judged in the words that run before the first lease, and again only once it changes", async () => {
      const { g, w, judge } = fixture();
      const kinds = [
        (await w.call(id + ".lease", input)).kind,
        (await w.call(id + ".lease", input)).kind,
      ];
      g.choose(KEPT[id].setting, KEPT[id].other);
      kinds.push((await w.call(id + ".lease", input)).kind);
      expect([kinds, judge.judged]).toEqual([
        ["done", "done", "done"],
        [KEPT[id].line, KEPT[id].otherLine],
      ]);
    });
    test("a refused command reaches Leasehold in no lease, the answer names the setting, and the lease already held stays as it is", async () => {
      const { g, w, judge, calls } = fixture();
      await w.call(id + ".lease", input);
      judge.rules.now = () => refusing("it sends keys away");
      g.choose(KEPT[id].setting, KEPT[id].other);
      const before = calls.length;
      const answers = [
        await w.call(id + ".lease", input),
        await w.call(id + ".lease", input),
      ];
      expect(
        answers.map((one) => (one.kind === "refused" ? one.refusal.why : one)),
      ).toEqual(
        answers.map(
          () =>
            `Safety refused the command kept in ${KEPT[id].label} (${KEPT[id].setting}, set in Home), so Tend did not run it: it sends keys away\n\nThis stands until the setting's value changes.`,
        ),
      );
      expect([
        calls.slice(before).map((one) => one.name),
        judge.judged,
      ]).toEqual([
        ["held", "held"],
        [KEPT[id].line, KEPT[id].otherLine],
      ]);
    });
    test("a stopped lease is not started again under a command Safety refused", async () => {
      const { g, w, owner, judge, calls, lost } = fixture();
      await w.call(id + ".lease", input);
      judge.rules.now = () => refusing("it sends keys away");
      g.choose(KEPT[id].setting, KEPT[id].other);
      const running = await w.call(id + ".using", { tendy: owner });
      lost();
      const before = calls.length;
      const stopped = await w.call(id + ".using", { tendy: owner });
      expect([
        running.kind,
        stopped.kind,
        calls.slice(before).map((one) => one.name),
      ]).toEqual(["done", "refused", ["held"]]);
    });
    test("what Tend ships runs unjudged", async () => {
      const { g, w, judge } = fixture();
      const shipped = toolkit.settings.find(
        (one) => (one.id as string) === KEPT[id].setting,
      );
      g.choose(KEPT[id].setting, shipped?.default ?? null);
      expect((await w.call(id + ".lease", input)).kind).toBe("done");
      expect(judge.judged).toEqual([]);
    });
    if (id === "databases") {
      test("the Supabase program and the seed are each judged, and one refused refuses the database whole", async () => {
        const { g, w, judge, calls } = fixture();
        g.choose("databases.cli", "/opt/supabase");
        judge.rules.now = (line) =>
          line === "/opt/supabase"
            ? { kind: "allow", reason: "fine", words: null }
            : refusing("it drops tables");
        const answer = await w.call("databases.lease", input);
        expect([
          answer.kind === "refused" ? answer.refusal.why : answer,
          [...judge.judged].sort(),
          calls.filter((one) => one.name === "lease"),
        ]).toEqual([
          expect.stringContaining("(databases.checkout, set in Home)"),
          ["/opt/supabase", KEPT.databases.line].sort(),
          [],
        ]);
      });
      test("an edit of the recipe that leaves its seed and the lines the seed is given alone is not judged again, and a recipe with no seed runs nothing to judge", async () => {
        const { g, w, judge } = fixture();
        const lines = { DATABASE_URL: "{dbUrl}", DB_SSL: "false" };
        const swapped = { DB_SSL: "false", DATABASE_URL: "{dbUrl}" };
        g.choose("databases.checkout", recipe([], lines, ".env"));
        await w.call("databases.lease", input);
        const unseeded = [...judge.judged];
        g.choose("databases.checkout", recipe(["seed"], lines, ".env"));
        await w.call("databases.lease", input);
        g.choose("databases.checkout", recipe(["seed"], swapped, ".env.local"));
        await w.call("databases.lease", input);
        expect([unseeded, judge.judged]).toEqual([
          [],
          ["DATABASE_URL='{dbUrl}' DB_SSL=false seed"],
        ]);
      });
    }

    test("enforces automation and owner gates before MCP", async () => {
      const { g, w, calls } = fixture();
      g.choose("automations", "off");
      expect((await w.call(id + ".lease", input)).kind).toBe("refused");
      expect(
        (await w.call(id + ".keep", { tendy: "another", kept: true })).kind,
      ).toBe("refused");
      expect(calls).toEqual([]);
    });
    test("notifies once after the lease leaves ready state", async () => {
      const { g, w, lost } = fixture();
      await w.call(id + ".lease", input);
      await g.advance(5000);
      await g.acted();
      lost();
      for (let i = 0; i < 3; i++) {
        await g.advance(5000);
        await g.acted();
      }
      expect(
        g
          .record()
          .mails.filter((mail) =>
            mail.body.includes("Do not use the saved address"),
          ),
      ).toHaveLength(1);
    });

    test("exit releases only this owner’s pool", async () => {
      const { g, w, owner, calls } = fixture();
      await w.call(id + ".lease", input);
      await g.leave(owner, { kind: "person" });
      expect(calls).toContainEqual({
        name: "release",
        args: { all: true },
        context: { owner },
      });
    });
    test("an unprivileged caller cannot manage a different Tendy", async () => {
      const { w, calls } = fixture();
      for (const tool of ["using", "releaseFor"])
        expect(
          (await w.call(id + "." + tool, { tendy: "unrelated" })).kind,
        ).toBe("refused");
      expect(calls).toEqual([]);
    });
    test("renders a queued request without connection values", async () => {
      const { w, setState } = fixture();
      setState("queued");
      const result = await w.call(id + ".lease", input);
      expect(result).toMatchObject({
        kind: "done",
        done: { lease: { kind: "building" } },
      });
      expect(JSON.stringify(result)).not.toContain("private");
    });
    test("the board uses a redacted inventory and does not expose login material", async () => {
      const { g, w, calls } = fixture();
      await w.call(id + ".lease", input);
      await g.advance(60_000);
      await g.acted();
      const board = g.published(id + ".leases");
      expect(calls.some((one) => one.context.summary === true)).toBe(true);
      expect(JSON.stringify(board)).not.toContain("postgres://");
      expect(JSON.stringify(board)).not.toContain("private");
    });
  });
