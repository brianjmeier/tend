import { describe, expect, test } from "bun:test";
import { defineRole, type Tend, type Json } from "tend";
import { garden } from "tend/testing";
import { guests as guestBrowsers } from "../../toolkits/browsers/index";
import { guests as guestServers } from "../../toolkits/servers/index";
import { guests as guestDatabases } from "../../toolkits/databases/index";
import databases from "../../toolkits/databases/index";
import browsers from "../../toolkits/browsers/index";
import servers from "../../toolkits/servers/index";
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

// The setting that holds a command, a value someone chose for it with the words that value runs, and another value.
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
      // The other leases a Tendy can hold, which two calls made at once leave it with.
      let older: Json[] = [];
      let newer: Json[] = [];
      let reading = (): void => {};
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
        // Leasehold's own record, which runs nothing.
        if (name === "saved") {
          reading();
          return active
            ? [...older, { id: "l-11223344", state, variant, launch }, ...newer]
            : [];
        }
        calls.push({ name, args, context });
        if (name === "held") return active ? [record()] : [];
        if (name === "release") {
          active = false;
          return [];
        }
        active = true;
        if (name === "lease") launch = context.launch as Json;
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
        meanwhile: (work: () => void) => {
          reading = work;
        },
        // A lease started before Safety judged what it runs.
        started: (fields: Record<string, Json>) => {
          active = true;
          launch = { workspace: "/work/" + owner, ...fields };
        },
        // A second lease of the same Tendy.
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
    // Leasehold starts a stopped lease again on the command it was given, whatever the setting says by then.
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
        // Leasehold runs the program from the top of the disk and names the worktree to it.
        expect(judge.folders["/opt/supabase"]).toBe("/");
      });
      // Leasehold runs the program a ready database was started with to answer anything about it.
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
          const { g, w, owner, calls, judge, started, besides, ranSince } =
            fixture();
          const entry = g.roster
            .roster()
            .entries.find((one) => one.id === owner)!;
          g.roster.put({
            ...entry,
            state: { kind: "working", verb: "testing", silentFor: null },
          });
          judge.rules.now = () => refusing("it sends keys away");
          started({ checkout: null });
          besides("auth", "stopped", KEPT.databases.started, stopped);
          const before = calls.length;
          await g.advance(5000);
          await g.acted();
          const looked = [ranSince(before), [...judge.judged]];
          const { kind } = await w.call("databases.using", { tendy: owner });
          return [looked, kind, judge.judged];
        };
        const looked = [["using"], []];
        expect([await uses("newer"), await uses("older")]).toEqual([
          [looked, "done", []],
          // The call names the oldest one it holds, so here it would start the stopped one.
          [looked, "refused", [KEPT.databases.line]],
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
      test("Tend checks on a ready database only with a program Safety allowed, wakes no reviewer for it, and tells its Tendy once", async () => {
        const { g, w, owner, calls, started, judge, ranSince } = fixture();
        const entry = g.roster
          .roster()
          .entries.find((one) => one.id === owner)!;
        g.roster.put({
          ...entry,
          state: { kind: "working", verb: "testing", silentFor: null },
        });
        g.choose("databases.cli", OLD);
        started({ executable: OLD });
        const looks = async () => {
          const before = calls.length;
          for (let i = 0; i < 3; i++) {
            await g.advance(5000);
            await g.acted();
          }
          return ranSince(before);
        };
        const unjudged = [await looks(), [...judge.judged]];
        const mails = g.record().mails.map((mail) => mail.body);
        await w.call("databases.held", {});
        expect([unjudged, mails, await looks()]).toEqual([
          [[], []],
          [
            "Tend no longer checks on your database. Call databases.held to see whether you can still use it.\n\nSafety has not reviewed the command kept in The Supabase program that builds each database (databases.cli, set in Home), so Tend did not run it: Safety reviews it the first time a Tendy's own call needs it",
          ],
          ["using", "using", "using"],
        ]);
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
