import { describe, expect, test } from "bun:test";
import { defineRole, type Tend, type Json } from "tend";
import { garden } from "tend/testing";
import { guests as guestBrowsers } from "../../toolkits/browsers/index";
import { guests as guestServers } from "../../toolkits/servers/index";
import { guests as guestDatabases } from "../../toolkits/databases/index";
import databases from "../../toolkits/databases/index";
import browsers from "../../toolkits/browsers/index";
import servers from "../../toolkits/servers/index";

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
      const g = garden({
        toolkits: [toolkit],
        roles: [worker],
        resources: (key) => (key === id ? client : undefined),
      });
      if (id === "servers")
        g.choose("servers.command", "npm run dev -- --port {{port}}");
      if (id === "databases")
        g.choose("databases.checkout", {
          envFile: ".env",
          env: { DATABASE_URL: "{dbUrl}" },
          seed: ["seed"],
          seedNeeds: "db",
          seedRequires: "",
        });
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
