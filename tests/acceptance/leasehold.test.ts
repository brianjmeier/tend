import { describe, expect, test } from "bun:test";
import { defineRole, type Answer, type Tend, type Json } from "tend";
import { garden } from "tend/testing";
import { guests as guestBrowsers } from "../../toolkits/browsers/index";
import { guests as guestServers } from "../../toolkits/servers/index";
import { guests as guestDatabases } from "../../toolkits/databases/index";
import databases from "../../toolkits/databases/index";
import browsers from "../../toolkits/browsers/index";
import servers from "../../toolkits/servers/index";
import resources from "../../toolkits/resources/index";
import {
  ALLOWED,
  commandJudge,
  refusing,
} from "../../toolkits/safety-rules/fixtures";

const recipe = (seed: readonly string[], env: Json, envFile: string): Json => ({
  envFile,
  env,
  seed: [...seed],
  seedNeeds: "db",
  seedRequires: "",
});

const KEPT = {
  browsers: {
    setting: "browsers.cli",
    label: "Chrome or Chromium binary path (leave empty to auto-detect)",
    value: "/opt/chrome",
    line: "/opt/chrome",
    launched: { executable: "/opt/chrome" },
    started: { executable: "/opt/chrome" },
    other: "/opt/other chrome",
    otherLine: "'/opt/other chrome'",
  },
  servers: {
    setting: "servers.command",
    label:
      "Command to start each dev server (PORT env var and {{port}} / {{workdir}} placeholders are available)",
    value: "npm run dev -- --port {{port}}",
    line: "npm run dev -- --port {{port}}",
    launched: { command: "npm run dev -- --port {{port}}" },
    started: { command: "npm run dev -- --port {{port}}" },
    other: "bun dev",
    otherLine: "bun dev",
  },
  databases: {
    setting: "databases.checkout",
    label:
      "How a checkout is pointed at its database and seeded: the env files and their lines, and the seed command with what it needs",
    value: recipe(["seed"], { DATABASE_URL: "{dbUrl}" }, ".env"),
    line: "DATABASE_URL='{dbUrl}' seed",
    launched: { checkout: { seed: ["seed"] } },
    started: {
      checkout: recipe(["seed"], { DATABASE_URL: "{dbUrl}" }, ".env"),
    },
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
      let launch: Json = {};
      let older: Json[] = [];
      let newer: Json[] = [];
      let reading = (): void => {};
      let alsoReads: Record<string, Json> = {};
      let looked = async (): Promise<void> => {};
      let reached = async (_name: string): Promise<void> => {};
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
        ...alsoReads,
      });
      const client: Call = async (name, args, context) => {
        if (name === "saved") {
          reading();
          return active
            ? [...older, { id: "l-11223344", state, variant, launch }, ...newer]
            : [];
        }
        calls.push({ name, args, context });
        if (name === "held") {
          const rows = active ? [record()] : [];
          if (context.summary === true) await looked();
          return rows;
        }
        await reached(name);
        if (name === "release") {
          active = false;
          return [];
        }
        if (name === "lease" && !active) launch = context.launch as Json;
        active = true;
        return record();
      };
      const judge = commandJudge();
      const g = garden({
        toolkits: [resources, toolkit, judge.toolkit],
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
        reads: (fields: Record<string, Json>) => {
          alsoReads = fields;
        },
        ends: () => {
          active = false;
        },
        rightAfterLooking: (call: () => Promise<unknown>) => {
          looked = async () => {
            looked = async () => {};
            await call();
          };
        },
        whileLooking: async (name: string, call: () => Promise<Answer>) => {
          const arrived = Promise.withResolvers<void>();
          const goesOn = Promise.withResolvers<void>();
          let made: Promise<Answer> | null = null;
          reached = async (asked) => {
            if (asked !== name) return;
            arrived.resolve();
            await goesOn.promise;
          };
          looked = async () => {
            made ??= call();
            await arrived.promise;
          };
          await g.advance(5000);
          await g.settle();
          goesOn.resolve();
          await made;
          await g.acted();
        },
        meanwhile: (work: () => void) => {
          reading = work;
        },
        started: (fields: Record<string, Json>) => {
          active = true;
          launch = { workspace: "/work/" + owner, ...fields };
        },
        besides: (
          of: string,
          stands: string,
          fields: Record<string, Json>,
          asked: "newer" | "older" = "newer",
        ) => {
          const second = {
            id: "l-55667788",
            state: stands,
            variant: of,
            launch: { workspace: "/work/" + owner, ...fields },
          };
          if (asked === "newer") newer = [second];
          else older = [second];
        },
        ranSince: (before: number) =>
          calls
            .slice(before)
            .filter((one) => one.context.summary !== true)
            .map((one) => one.name),
      };
    }

    const listed = async (
      w: ReturnType<typeof fixture>["w"],
      client: ReturnType<typeof fixture>["client"],
    ): Promise<string> =>
      JSON.stringify(
        await toolkit.publishes
          .find((one) => one.lists === "leases")!
          .read({ ...w, resources: client }, {}),
      );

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
    test("the machine's limits go with each lease, and a database has none on its cores and memory unless someone sets one", async () => {
      const { g, w, calls } = fixture();
      const asked = async (): Promise<Json> => {
        await w.call(id + ".lease", input);
        const { limit, launch } = calls.at(-1)!.context;
        const { idleMs, memoryMb = null, cores = null } = launch!;
        return { limit: limit!, idleMs: idleMs!, memoryMb, cores };
      };
      const untouched = await asked();
      g.choose(`resources.${id}.maxRunning`, 2);
      g.choose(`resources.${id}.idleLimit`, 600_000);
      g.choose(`resources.${id}.maxMemoryMb`, 4096);
      if (id === "databases") g.choose("resources.databases.maxCores", 3);
      expect([untouched, await asked()]).toEqual([
        {
          browsers: { limit: 4, idleMs: 900_000, memoryMb: 2048, cores: null },
          servers: { limit: 4, idleMs: 1_800_000, memoryMb: 2048, cores: null },
          databases: {
            limit: 8,
            idleMs: 7_200_000,
            memoryMb: null,
            cores: null,
          },
        }[id],
        {
          limit: 2,
          idleMs: 600_000,
          memoryMb: 4096,
          cores: id === "databases" ? 3 : null,
        },
      ]);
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
    test("a value changed while its review is open is judged too before it is launched, and one refused then launches nothing", async () => {
      const leases = async (allows: boolean) => {
        const { g, w, judge, calls } = fixture();
        g.choose(KEPT[id].setting, KEPT[id].other);
        judge.rules.now = (line) => {
          g.choose(KEPT[id].setting, KEPT[id].value);
          return allows || line === KEPT[id].otherLine
            ? ALLOWED
            : refusing("it sends keys away");
        };
        await w.call(id + ".lease", input);
        return [judge.judged, calls.map((one) => one.context.launch)];
      };
      const judged = [KEPT[id].otherLine, KEPT[id].line];
      expect([await leases(true), await leases(false)]).toEqual([
        [judged, [expect.objectContaining(KEPT[id].started)]],
        [judged, []],
      ]);
    });
    test("a value that goes back to what Tend ships while Leasehold's record is read is never launched unjudged", async () => {
      const { g, w, judge, calls, meanwhile } = fixture();
      const { setting, launched } = KEPT[id];
      const { default: shipped } = toolkit.settings.find(
        (one) => (one.id as string) === setting,
      )!;
      meanwhile(() => g.choose(setting, shipped));
      await w.call(id + ".lease", input);
      expect(judge.judged).toEqual([]);
      expect(calls.at(-1)?.name).toBe("lease");
      expect(calls.at(-1)?.context.launch).not.toMatchObject(launched);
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
      ]).toEqual([[], [KEPT[id].line, KEPT[id].otherLine]]);
    });
    const GONE = {
      "still holds": (value: Json) => value,
      "no longer holds": () => KEPT[id].other,
      "no longer holds, back at what Tend ships": () =>
        toolkit.settings.find((one) => (one.id as string) === KEPT[id].setting)!
          .default,
    };
    for (const [how, now] of Object.entries(GONE))
      test(`using a stopped lease starts a command the setting ${how} only when Safety allowed that command`, async () => {
        const starts = async (verdict: "allowed" | "refused" | "none") => {
          const { g, w, owner, judge, calls, lost, started, ranSince } =
            fixture();
          if (verdict === "refused")
            judge.rules.now = () => refusing("it sends keys away");
          if (verdict !== "none") await w.call(id + ".lease", input);
          started(KEPT[id].started);
          lost();
          judge.rules.now = () => refusing("nothing new is allowed");
          g.choose(KEPT[id].setting, now(KEPT[id].value));
          const before = calls.length;
          const used = await w.call(id + ".using", { tendy: owner });
          return [used.kind, ranSince(before)];
        };
        expect([
          await starts("allowed"),
          await starts("refused"),
          await starts("none"),
        ]).toEqual([
          ["done", ["using"]],
          ["refused", []],
          ["refused", []],
        ]);
      });
    test("a lease on a command its setting no longer holds and Safety never allowed says which setting, and to give it back", async () => {
      const { g, w, owner, lost, started } = fixture();
      started(KEPT[id].started);
      lost();
      g.choose(KEPT[id].setting, KEPT[id].other);
      const used = await w.call(id + ".using", { tendy: owner });
      const singular = id.slice(0, -1);
      expect(used.kind === "refused" && used.refusal.why).toBe(
        `This lease was started with a command that ${KEPT[id].label} (${KEPT[id].setting}) no longer holds, and Safety has not allowed that command, so Tend did not run it again. Give the ${singular} back with ${id}.release, which removes its data, and ask again with ${id}.lease.`,
      );
      expect((await w.call(id + ".release", {})).kind).toBe("done");
      expect((await w.call(id + ".lease", input)).kind).toBe("done");
    });
    test("a stopped lease on what Tend shipped starts again unjudged after the setting changed", async () => {
      const { w, owner, calls, judge, lost, started, ranSince } = fixture();
      started({});
      lost();
      const before = calls.length;
      const used = await w.call(id + ".using", { tendy: owner });
      expect([used.kind, ranSince(before), judge.judged]).toEqual([
        "done",
        ["using"],
        [],
      ]);
    });
    test("Safety is told the folder the command runs in: the worktree, or a new one for each browser", async () => {
      const { w, owner, judge } = fixture();
      await w.call(id + ".lease", input);
      expect(judge.folders).toEqual({
        [KEPT[id].line]:
          id === "browsers"
            ? "a new folder made for each run"
            : "/work/" + owner,
      });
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
        expect(judge.folders["/opt/supabase"]).toBe("/");
      });
      const OLD = "/opt/old supabase";
      const asks = [
        ["held", () => ({})],
        ["using", (owner: string) => ({ tendy: owner })],
        ["keep", (owner: string) => ({ tendy: owner, kept: true })],
        ["lease", () => input],
      ] as const;
      test("a ready database started with a program the setting no longer holds answers nothing, so that program does not run, unless Safety allowed it", async () => {
        const answers = async (allowed: boolean) => {
          const { g, w, owner, calls, started, judge, ranSince } = fixture();
          if (allowed) {
            g.choose("databases.cli", OLD);
            await w.call("databases.lease", input);
          }
          g.choose("databases.cli", "supabase");
          const judged = judge.judged.length;
          const kinds: string[] = [];
          const ran: string[][] = [];
          for (const [verb, asked] of asks) {
            started({ executable: OLD, ...KEPT.databases.started });
            const before = calls.length;
            kinds.push(
              (await w.call("databases." + verb, asked(owner) as Json)).kind,
            );
            ran.push(ranSince(before));
          }
          return [
            kinds,
            ran,
            judge.judged.slice(judged).filter((line) => line.includes("old")),
          ];
        };
        expect([await answers(false), await answers(true)]).toEqual([
          [["refused", "refused", "refused", "refused"], [[], [], [], []], []],
          [
            ["done", "done", "done", "done"],
            [["held"], ["using"], ["keep"], ["lease"]],
            [],
          ],
        ]);
      });
      test("a Tendy with two databases runs neither on a program Safety refused, whichever of them was started with it", async () => {
        const answers = async (
          stands: "ready" | "stopped",
          call: string,
          asked: (owner: string) => Json,
        ) => {
          const { g, w, owner, calls, started, besides, judge, ranSince } =
            fixture();
          g.choose("databases.cli", OLD);
          judge.rules.now = (line) =>
            line === "'/opt/old supabase'"
              ? refusing("it sends keys away")
              : ALLOWED;
          await w.call("databases.lease", input);
          g.choose("databases.cli", "supabase");
          started({ executable: "supabase", checkout: null });
          besides("auth", stands, { executable: OLD, checkout: null });
          const before = calls.length;
          const { kind } = await w.call("databases." + call, asked(owner));
          return [kind, ranSince(before)];
        };
        expect([
          await answers("ready", "held", () => ({})),
          await answers("stopped", "lease", () => ({ needs: "auth" })),
        ]).toEqual([
          ["refused", []],
          ["refused", []],
        ]);
      });
      test("a stopped database on a seed nobody allowed stops no use of the ready one beside it, and is itself judged only by a call that would start it", async () => {
        const uses = async (stopped: "newer" | "older") => {
          const { w, owner, judge, started, besides } = fixture();
          judge.rules.now = () => refusing("it sends keys away");
          started({ checkout: null });
          besides("auth", "stopped", KEPT.databases.started, stopped);
          const { kind } = await w.call("databases.using", { tendy: owner });
          return [kind, judge.judged];
        };
        expect([await uses("newer"), await uses("older")]).toEqual([
          ["done", []],
          ["refused", [KEPT.databases.line]],
        ]);
      });
      test("one still being built is treated as ready, since it can be by the time Leasehold answers", async () => {
        const { g, w, calls, started, setState, ranSince } = fixture();
        g.choose("databases.cli", "supabase");
        started({ executable: OLD });
        const before = calls.length;
        const kinds: string[] = [];
        for (const state of ["queued", "starting"]) {
          setState(state);
          kinds.push((await w.call("databases.held", {})).kind);
        }
        expect([kinds, ranSince(before)]).toEqual([["refused", "refused"], []]);
      });
      test("one that failed runs nothing again, so asking for another starts it on what the setting holds now", async () => {
        const { g, w, calls, started, setState, ranSince } = fixture();
        g.choose("databases.cli", "supabase");
        started({ executable: OLD });
        setState("failed");
        const before = calls.length;
        await w.call("databases.lease", input);
        expect(ranSince(before)).toEqual(["lease"]);
        expect(calls.at(-1)?.context.launch?.executable).toBe("supabase");
      });
      test("a ready database started with the program the setting still holds, which Safety never judged, has it judged at its Tendy's first call and before that program runs", async () => {
        const { g, w, calls, started, judge, ranSince } = fixture();
        g.choose("databases.cli", OLD);
        started({ executable: OLD });
        const before = calls.length;
        const ranWhenJudged: string[][] = [];
        judge.rules.now = () => {
          ranWhenJudged.push(ranSince(before));
          return ALLOWED;
        };
        const kind = (await w.call("databases.held", {})).kind;
        expect([kind, judge.judged, ranWhenJudged, ranSince(before)]).toEqual([
          "done",
          ["'/opt/old supabase'"],
          [[]],
          ["held"],
        ]);
      });
      test("Tend's look at a ready database runs no program, whatever Safety says of it, and tells its Tendy once that it is ready", async () => {
        const { g, calls, started, judge, ranSince } = fixture();
        g.choose("databases.cli", OLD);
        judge.rules.now = () => refusing("it sends keys away");
        started({ executable: OLD });
        const before = calls.length;
        for (let i = 0; i < 3; i++) {
          await g.advance(5000);
          await g.acted();
        }
        expect([
          ranSince(before),
          judge.judged,
          g.record().mails.map((mail) => mail.body),
        ]).toEqual([
          [],
          [],
          [
            "Your database is ready. Call databases.held for the connection details.",
          ],
        ]);
      });
      test("asking again for a stopped database, which starts it on the recipe it was made with, runs a seed the setting no longer holds only when Safety allowed it", async () => {
        const asks = async (allowed: boolean) => {
          const { g, w, calls, started, lost, judge, ranSince } = fixture();
          if (allowed) await w.call("databases.lease", input);
          started(KEPT.databases.started);
          lost();
          judge.rules.now = (line) =>
            line === KEPT.databases.line
              ? refusing("it sends keys away")
              : ALLOWED;
          g.choose("databases.checkout", KEPT.databases.other);
          const before = calls.length;
          const { kind } = await w.call("databases.lease", input);
          return [kind, ranSince(before)];
        };
        expect([await asks(true), await asks(false)]).toEqual([
          ["done", ["lease"]],
          ["refused", []],
        ]);
      });
      test("asking for other needs refuses, says what would be lost and how to go on, and releases nothing until the holder does", async () => {
        const { w, client, calls, ranSince } = fixture();
        await w.call("databases.lease", input);
        const before = calls.length;
        const other = await w.call("databases.lease", { needs: "db" });
        const guest = await guestDatabases.call(
          { ...w, resources: client },
          { owner: "mcp-0123456789abcdef01234567", workspace: "/guest" },
          { kind: "lease", needs: "db" },
        );
        const why = (answer: Answer) =>
          answer.kind === "refused" ? answer.refusal.why : answer;
        expect([why(other), why(guest), ranSince(before)]).toEqual([
          "You hold a database with full, and one with db would take its place and delete its data, so nothing changed. Go on with the one you hold, or give it back first with databases.release, which deletes its data, and ask again.",
          "You hold a database with full, and one with db would take its place and delete its data, so nothing changed. Go on with the one you hold, or give it back first with release, which deletes its data, and ask again.",
          [],
        ]);
        await w.call("databases.release", {});
        expect((await w.call("databases.lease", { needs: "db" })).kind).toBe(
          "done",
        );
      });
      test("a guest whose ready database could not be checked just now is refused other needs too", async () => {
        const { w, client, reads, calls, ranSince } = fixture();
        await w.call("databases.lease", input);
        reads({ state: "failed" });
        const before = calls.length;
        const { kind } = await guestDatabases.call(
          { ...w, resources: client },
          { owner: "mcp-0123456789abcdef01234567", workspace: "/guest" },
          { kind: "lease", needs: "db" },
        );
        expect([kind, ranSince(before)]).toEqual(["refused", []]);
      });
      test("a database made on another recipe than the setting holds now says that the project changed, which Leasehold does not see", async () => {
        const { g, w } = fixture();
        const changed = async (call: string, asked: Json) => {
          const answer = await w.call(call, asked);
          return JSON.stringify(answer).includes('"projectChanged":true');
        };
        await w.call("databases.lease", input);
        const before = [
          await changed("databases.lease", input),
          await changed("databases.held", {}),
        ];
        g.choose("databases.checkout", KEPT.databases.other);
        expect([
          before,
          await changed("databases.held", {}),
          await changed("databases.lease", input),
        ]).toEqual([[false, false], true, true]);
      });
      test("the FYI about a stopped database says that its data is kept and how it comes back", async () => {
        const { g, w, lost } = fixture();
        await w.call("databases.lease", input);
        await g.advance(5000);
        await g.acted();
        lost();
        await g.advance(5000);
        await g.acted();
        expect(g.record().fyis.at(-1)?.body).toBe(
          "Your database was stopped and its data is kept. Do not use the saved address. Once you need it again, databases.lease brings it back.",
        );
      });
      test("a database that failed holds nothing to lose, so other needs are asked for at once", async () => {
        const { w, setState, calls, ranSince } = fixture();
        await w.call("databases.lease", input);
        setState("failed");
        const before = calls.length;
        await w.call("databases.lease", { needs: "db" });
        expect(ranSince(before)).toEqual(["lease"]);
      });
      test("every answer about a database whose project changed says so and what to do, to its Tendy and to a guest, ready or stopped", async () => {
        const { w, owner, client, reads, lost } = fixture();
        await w.call("databases.lease", input);
        const note =
          "The project changed since this database was made, and it is as it was, without the newer migrations, seeds and settings. Apply them to it, or give it back with databases.release, which deletes its data, and ask again for a fresh one.";
        const answers = async () => [
          await w.call("databases.lease", input),
          await w.call("databases.held", {}),
          await w.call("databases.using", { tendy: owner }),
          await w.call("databases.keep", { tendy: owner, kept: true }),
          await guestDatabases.call(
            { ...w, resources: client },
            { owner: "mcp-0123456789abcdef01234567", workspace: "/guest" },
            { kind: "held" },
          ),
        ];
        const before = await answers();
        reads({ projectChanged: true });
        const after = await answers();
        lost();
        const stopped = await w.call("databases.held", {});
        const changed = expect.objectContaining({ projectChanged: true, note });
        const told = [changed, changed];
        expect(JSON.stringify(before)).not.toContain("projectChanged");
        expect(after.map((one) => one.kind === "done" && one.done)).toEqual([
          { lease: changed },
          { lease: changed },
          ...told,
          {
            lease: expect.objectContaining({
              projectChanged: true,
              note: note.replace("databases.release", "release"),
            }),
          },
        ]);
        expect(stopped).toMatchObject({
          done: { lease: { kind: "stopped", projectChanged: true, note } },
        });
      });
      test("Resources says of a stopped database how long ago it stopped and what its data takes, and its press starts it again", async () => {
        const { w, owner, client, reads, lost } = fixture();
        await w.call("databases.lease", input);
        const DAY = 24 * 60 * 60_000;
        const shown = async (stoppedForMs: Json, diskMb: Json) => {
          reads({ stoppedForMs, diskMb });
          const { items } = (await toolkit.publishes
            .find((one) => one.lists === "leases")!
            .read({ ...w, resources: client }, {})) as {
            items: { word: string; also: Json }[];
          };
          return [items[0]!.word, items[0]!.also] as const;
        };
        const [running, keep] = await shown(null, null);
        lost();
        const rows = [
          await shown(27 * DAY, 1536),
          await shown(3 * 60 * 60_000, 512),
          await shown(null, null),
        ];
        expect([running, keep]).toEqual([
          "ready",
          expect.objectContaining({ label: "Keep" }),
        ]);
        expect(rows.map(([word]) => word)).toEqual([
          "stopped 27 days ago · its data takes 1.5 GB",
          "stopped 3 hours ago · its data takes 512 MB",
          "stopped · its data is kept",
        ]);
        expect(rows[0]![1]).toEqual({
          label: "Start again",
          tool: "databases.using",
          input: { tendy: owner },
          open: [],
          glyph: "play",
        });
      });
      test("a database that stops while a review is open is not started again on a seed nobody allowed", async () => {
        const { g, w, owner, calls, started, lost, judge, ranSince } =
          fixture();
        g.choose("databases.cli", OLD);
        g.choose("databases.checkout", KEPT.databases.other);
        started({ executable: OLD, ...KEPT.databases.started });
        judge.rules.now = () => {
          lost();
          return ALLOWED;
        };
        const before = calls.length;
        const used = await w.call("databases.using", { tendy: owner });
        expect([used.kind, ranSince(before)]).toEqual(["refused", []]);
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

    test("with listeners off a Tendy can still request its own lease", async () => {
      const { g, w, calls } = fixture();
      g.choose("listeners", "off");
      expect(await w.call(id + ".lease", input)).toMatchObject({
        kind: "done",
        done: { lease: { kind: "ready" } },
      });
      expect(calls.at(-1)?.name).toBe("lease");
    });

    test("a queued lease with listeners off directs its holder to check instead of waiting for mail", async () => {
      const { g, w, owner, setState, reads } = fixture();
      g.setListeners(w.caller.garden, "off");
      setState("queued");
      reads({ position: 2 });
      const answer = await w.call(id + ".lease", input);
      expect(g.promised(owner)).toEqual([]);
      expect(answer).toMatchObject({
        kind: "done",
        done: {
          lease: {
            kind: "building",
            waits: { ahead: 1 },
            next: expect.stringContaining(id + ".held"),
          },
        },
      });
      expect(toolkit.tools.lease.says).toContain(id + ".held");
    });

    for (const state of ["ready", "failed"]) {
      test(`a ${state} lease checked by hand while paused is not announced again on resume`, async () => {
        const { g, w, setState } = fixture();
        g.choose("listeners", "off");
        setState("starting");
        await w.call(id + ".lease", input);
        setState(state);
        await g.advance(5000);
        expect(await w.call(id + ".held", {})).toMatchObject({
          done: { lease: { kind: state } },
        });
        g.choose("listeners", "on");
        await g.advance(10000);
        expect(g.record().mails).toEqual([]);
      });
    }

    test("asking again while paused drops an earlier promise and an unseen result is mailed once on resume", async () => {
      const { g, w, owner, setState } = fixture();
      setState("starting");
      await w.call(id + ".lease", input);
      expect(g.promised(owner)).toHaveLength(1);
      g.choose("listeners", "off");
      await w.call(id + ".lease", input);
      expect(g.promised(owner)).toEqual([]);
      setState("ready");
      await g.advance(5000);
      expect(g.record().mails).toEqual([]);
      g.choose("listeners", "on");
      await g.advance(10000);
      expect(g.record().mails.map((mail) => mail.body)).toEqual([
        expect.stringContaining(id + ".held"),
      ]);
    });

    for (const end of ["released", "gone"]) {
      test(`a building lease ${end} while paused leaves no promise or notice`, async () => {
        const { g, w, owner, setState, ends } = fixture();
        setState("starting");
        await w.call(id + ".lease", input);
        g.choose("listeners", "off");
        if (end === "released") await w.call(id + ".release", {});
        else ends();
        expect(await w.call(id + ".held", {})).toMatchObject({
          done: { lease: { kind: "none" } },
        });
        expect(g.promised(owner)).toEqual([]);
        g.choose("listeners", "on");
        await g.advance(5000);
        expect(g.record().mails).toEqual([]);
        expect(g.record().fyis).toEqual([]);
      });
    }

    test("enforces ownership before MCP", async () => {
      const { w, calls } = fixture();
      expect(
        (await w.call(id + ".keep", { tendy: "another", kept: true })).kind,
      ).toBe("refused");
      expect(calls).toEqual([]);
    });
    test("a stop while paused leaves one quiet FYI only after listeners resume", async () => {
      const { g, w, lost } = fixture();
      await w.call(id + ".lease", input);
      await g.advance(5000);
      await g.acted();
      g.choose("listeners", "off");
      lost();
      await g.advance(5000);
      expect(g.record().fyis).toEqual([]);
      g.choose("listeners", "on");
      for (let i = 0; i < 3; i++) {
        await g.advance(5000);
        await g.acted();
      }
      expect(
        g
          .record()
          .fyis.filter((notice) =>
            notice.body.includes("Do not use the saved address"),
          ),
      ).toHaveLength(1);
    });

    describe("a lease that ended", () => {
      const singular = id.slice(0, -1);
      const ENDED = `Your ${singular} has ended. Do not use its saved address: another Tendy can be given it. Once you need one again, ask with ${id}.lease.`;
      const seen = (g: ReturnType<typeof fixture>["g"]) => ({
        fyis: g.record().fyis.map((one) => [one.to, one.body]),
        mails: g.record().mails.length,
      });
      const looks = async (g: ReturnType<typeof fixture>["g"], times = 1) => {
        for (let i = 0; i < times; i++) {
          await g.advance(5000);
          await g.acted();
        }
      };

      test("is told to its holder once, as an fyi that wakes nobody, and again for the next one", async () => {
        const { g, w, owner, ends } = fixture();
        await w.call(id + ".lease", input);
        await looks(g);
        const before = seen(g);
        ends();
        await looks(g, 3);
        const once = seen(g);
        await w.call(id + ".lease", input);
        await looks(g);
        ends();
        await looks(g, 3);
        expect([before, once, seen(g)]).toEqual([
          { fyis: [], mails: 1 },
          { fyis: [[owner, ENDED]], mails: 1 },
          {
            fyis: [
              [owner, ENDED],
              [owner, ENDED],
            ],
            mails: 2,
          },
        ]);
      });
      test("is not told to a holder that gave it back itself, also when it does so between Tend's look and its words", async () => {
        const plain = fixture();
        await plain.w.call(id + ".lease", input);
        await looks(plain.g);
        await plain.w.call(id + ".release", {});
        await looks(plain.g, 3);
        const raced = fixture();
        await raced.w.call(id + ".lease", input);
        await looks(raced.g);
        raced.ends();
        await raced.whileLooking("release", () =>
          raced.w.call(id + ".release", {}),
        );
        expect([seen(plain.g).fyis, seen(raced.g).fyis]).toEqual([[], []]);
      });
      test("is not told to a holder that asks for a new one between Tend's look and its words", async () => {
        const { g, w, ends, reads, whileLooking } = fixture();
        await w.call(id + ".lease", input);
        await looks(g);
        ends();
        reads({ id: "l-99887766" });
        await whileLooking("lease", () => w.call(id + ".lease", input));
        expect(seen(g).fyis).toEqual([]);
      });
      test("is not told to a holder that gave it back just as Tend said that it was ready", async () => {
        const { g, w, rightAfterLooking } = fixture();
        await w.call(id + ".lease", input);
        rightAfterLooking(() => w.call(id + ".release", {}));
        await looks(g, 3);
        expect(seen(g)).toEqual({ fyis: [], mails: 1 });
      });
      test("is told once ready and once ended also when Leasehold does not answer right after the first", async () => {
        const { g, w, owner, ends, rightAfterLooking } = fixture();
        await w.call(id + ".lease", input);
        rightAfterLooking(async () =>
          rightAfterLooking(async () => {
            throw new Error("Connection closed");
          }),
        );
        await looks(g, 3);
        ends();
        await looks(g, 3);
        expect(seen(g)).toEqual({ fyis: [[owner, ENDED]], mails: 1 });
      });
      test("is told to its holder when the person released it", async () => {
        const { g, w, owner } = fixture();
        await w.call(id + ".lease", input);
        await looks(g);
        const { kind } = await g
          .press(g.home)
          .call(id + ".releaseFor", { tendy: owner });
        await looks(g);
        expect([kind, seen(g).fyis]).toEqual(["done", [[owner, ENDED]]]);
      });
      test("stays untold while listeners are off", async () => {
        const { g, w, ends } = fixture();
        await w.call(id + ".lease", input);
        await looks(g);
        g.choose("listeners", "off");
        ends();
        await looks(g, 3);
        expect(seen(g)).toEqual({ fyis: [], mails: 1 });
      });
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
    test("a row's Release names the lease it was drawn for, so a newer one of the same Tendy is left alone", async () => {
      const { client, w, owner, calls } = fixture();
      await w.call(id + ".lease", input);
      expect(await listed(w, client)).toContain(
        JSON.stringify({ tendy: owner, lease: "l-11223344" }),
      );
      await w.call(id + ".releaseFor", { tendy: owner, lease: "l-11223344" });
      expect(calls.at(-1)).toMatchObject({
        name: "release",
        args: { lease: "l-11223344" },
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
    test("one that waits says how many of its kind are ahead, or that the machine is full when that is what holds it back", async () => {
      const { w, setState, reads } = fixture();
      const waits = async (lacks: Record<string, string>): Promise<unknown> => {
        reads({ position: 2, ...lacks });
        const { done } = (await w.call(id + ".held", {})) as unknown as {
          readonly done: { readonly lease: { readonly waits: unknown } };
        };
        return done.lease.waits;
      };
      setState("queued");
      await w.call(id + ".lease", input);
      expect([
        await waits({}),
        await waits({ lacks: "memory" }),
        await waits({ lacks: "processor" }),
      ]).toEqual([
        { ahead: 1 },
        {
          why: "This machine has too little memory free to start more, whatever its kind.",
        },
        {
          why: "This machine has too little of its processor free to start more, whatever its kind.",
        },
      ]);
    });
    test("its promise outlasts the five minutes a full machine can hold it back, while the switch is on", async () => {
      const promisedFor = async (isOn: boolean): Promise<number> => {
        const { g, w, owner, setState } = fixture();
        if (isOn) g.choose("resources.queue", true);
        setState("queued");
        const asked = g.clock.now();
        await w.call(id + ".lease", input);
        return Date.parse(g.promised(owner)[0]!.until) - asked;
      };
      const usual = { browsers: 5, servers: 15, databases: 30 }[id] * 60_000;
      expect(await promisedFor(false)).toBe(usual);
      expect(await promisedFor(true)).toBeGreaterThan(usual + 5 * 60_000);
    });
    test("the board uses a redacted inventory and does not expose login material", async () => {
      const { client, w, calls } = fixture();
      await w.call(id + ".lease", input);
      const board = await listed(w, client);
      expect(board).toContain("127.0.0.1:19000");
      expect(calls.some((one) => one.context.summary === true)).toBe(true);
      expect(board).not.toContain("postgres://");
      expect(board).not.toContain("private");
    });
  });
