import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  isRecord,
  questionsOf,
  type Answer,
  type AskId,
  type Json,
  type Role,
  type Tend,
  type TendyId,
} from "tend";
import { RegionId } from "../../packages/protocol/src/index";
import { garden } from "tend/testing";
import { fakeWorld } from "../../packages/world/src/fake";

import builder from "../../roles/builder/index";
import fixer from "../../roles/fixer/index";
import gardener from "../../roles/gardener/index";
import {
  boardWithDatabases as board,
  pullRequestWithDatabases,
} from "./fixtures";
import pr from "../pr/index";
import databases, {
  BUILD_LOOK_MS,
  IDLE_LOOK_MS,
  SWEEP_GRACE_MS,
} from "./index";
import { BLOCK_BEGIN, BLOCK_END } from "./checkout";
import { LIVE_WAIT_MS } from "./lease";
import { ANSWER_WITHIN_MS, ASK_AFTER_MS, SPARED_MS } from "./room";
import {
  ANSWER_LIMIT_MS,
  LOGIN_CHECK,
  projectOf as actualProject,
  apiKeys,
  inspect,
  leaseUrl,
  leaseLogin,
  excludedFor,
  SEED_LIMIT_MS,
  START_LIMIT_MS,
  STOP_LIMIT_MS,
} from "./supabase";

const CALLS = [
  "databases.lease",
  "databases.held",
  "databases.release",
  "databases.releaseFor",
  "databases.keep",
  "databases.using",
];

const roleWith = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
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

const role = (id: string) => roleWith(id, CALLS);

const encoded = (words: string): Uint8Array => new TextEncoder().encode(words);

const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const ends = (code: number, stdout: string, stderr: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code },
      stdout: encoded(stdout),
      stderr: encoded(stderr),
    },
  }) as const;

const RUNS = { kind: "runs" } as const;

const MINUTE = 60_000;

const CONFIG = `project_id = "shop"

[api]
enabled = true
port = 54321

[db]
port = 54322
shadow_port = 54320

[db.seed]
enabled = true
sql_paths = ["./seed.sql"]

[studio]
port = 54323
`;

const DB_URL = "postgresql://postgres:postgres@127.0.0.1:35022/postgres";

const fixture = fakeWorld(0);
const firstToken = leaseLogin(fixture.world);
const FIRST_URL = leaseUrl(DB_URL, firstToken);
const secondToken = leaseLogin(fixture.world);
const SECOND_URL = leaseUrl(DB_URL, secondToken);
const thirdToken = leaseLogin(fixture.world);
const FOURTH_URL = leaseUrl(DB_URL, leaseLogin(fixture.world));
const keys = apiKeys(firstToken);
const apiStatus = (key: typeof keys) =>
  JSON.stringify({
    REST_URL: "http://127.0.0.1:35021/rest/v1",
    DB_URL,
    PUBLISHABLE_KEY: key.publishable_key,
    SECRET_KEY: key.secret_key,
  });
const STATUS = apiStatus(keys);

const signed = (role: string) => {
  const fields = [
    JSON.stringify({ alg: "HS256", typ: "JWT" }),
    JSON.stringify({ role }),
  ]
    .map((text) => btoa(text).replaceAll("=", ""))
    .join(".");
  return `${fields}.${new Bun.CryptoHasher("sha256", keys.jwt_secret).update(fields).digest("base64url")}`;
};

const ANON_2_105 = signed("anon");
const SERVICE_2_105 = signed("service_role");

const DB_ONLY_2_105 = `{\n  "DB_URL": "${DB_URL}"\n}\n`;

const DB_ONLY_STOPPED_2_105 =
  "Stopped services: [supabase_kong_x supabase_auth_x supabase_inbucket_x supabase_realtime_x supabase_rest_x supabase_storage_x supabase_imgproxy_x supabase_pg_meta_x supabase_studio_x supabase_edge_runtime_x supabase_analytics_x supabase_vector_x supabase_pooler_x]\n";

const AUTH_2_105 = `{
  "ANON_KEY": "${ANON_2_105}",
  "API_URL": "http://127.0.0.1:35021",
  "DB_URL": "${DB_URL}",
  "GRAPHQL_URL": "http://127.0.0.1:35021/graphql/v1",
  "INBUCKET_URL": "http://127.0.0.1:35024",
  "JWT_SECRET": "${keys.jwt_secret}",
  "MAILPIT_URL": "http://127.0.0.1:35024",
  "PUBLISHABLE_KEY": "${keys.publishable_key}",
  "REST_URL": "http://127.0.0.1:35021/rest/v1",
  "SECRET_KEY": "${keys.secret_key}",
  "SERVICE_ROLE_KEY": "${SERVICE_2_105}"
}
`;

const FOLDER = "/machines/mac/toolkits/databases";

type Planted = ReturnType<typeof garden>;

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const worktreeOf = (tendy: string): string => `/work/${tendy}`;

const workdirOf = (tendy: string): string => `${FOLDER}/${tendy}`;

const projectOf = (tendy: string): string => `databases-${tendy}`.slice(0, 40);

const writeProject = async (
  g: Planted,
  tendy: string,
  files: Files,
): Promise<void> => {
  for (const [path, words] of Object.entries(files))
    await g.world.files.writeAtomic(
      `${worktreeOf(tendy)}/supabase/${path}`,
      encoded(words),
    );
};

type Files = { readonly [path: string]: string };

const PROJECT: Files = {
  "config.toml": CONFIG,
  "migrations/20260101000000_init.sql": "create table orders (id int);",
  "seed.sql": "insert into orders values (1);",
  "functions/hello/index.ts": "export default 1",
};

const published = (tendy: string): string[] => [
  "ps",
  "--filter",
  `label=com.supabase.cli.project=${projectOf(tendy)}`,
  "--format",
  "{{.Names}}|{{.Ports}}",
];

const volumes = (tendy: string) => [
  "volume",
  "ls",
  "--filter",
  `label=com.supabase.cli.project=${projectOf(tendy)}`,
  "--format",
  "{{.Name}}",
];

const serve = (g: Planted, tendy: string, port: number): void => {
  const project = projectOf(tendy);
  const ports = `supabase_db_${project}|0.0.0.0:${port}->5432/tcp\nsupabase_kong_${project}|127.0.0.1:${port - 1}->8000/tcp\n`;
  g.world.processes.scriptArgs("docker", published(tendy), ends(0, ports, ""));
  g.world.processes.scriptArgs(
    "docker",
    volumes(tendy),
    ends(0, `supabase_db_${project}`, ""),
  );
  g.world.processes.scriptArgs(
    "supabase",
    ["status", "-o", "json", "--workdir", workdirOf(tendy)],
    ends(
      0,
      STATUS.replace("35022", String(port)).replace("35021", String(port - 1)),
      "",
    ),
  );
};

const placed = async (
  g: Planted,
  tend: Tend,
  files: Files,
): Promise<TendyId> => {
  const tendy = idOf(tend);
  const entry = g.roster.roster().entries.find((one) => one.id === tendy)!;
  g.roster.put({ ...entry, worktree: worktreeOf(tendy) });
  await writeProject(g, tendy, files);
  serve(g, tendy, 35022);
  return tendy;
};

const scriptUp = (g: Planted): void => {
  const processes = g.world.processes;
  processes.scriptArgs("supabase", ["status"], ends(0, STATUS, ""));
  processes.scriptArgs(
    "supabase",
    ["start"],
    ends(0, "Started supabase local development setup.\n", ""),
  );
  processes.scriptArgs(
    "supabase",
    ["stop"],
    ends(0, "Stopped supabase local development setup.\n", ""),
  );
  processes.scriptArgs(
    "docker",
    ["ps", "--format", "{{.Names}}|{{.Ports}}"],
    ends(0, "", ""),
  );
  processes.scriptArgs("docker", ["ps"], ends(0, "c1\nc2\n", ""));
  processes.scriptArgs("docker", ["container", "ls"], ends(0, "", ""));
  processes.scriptArgs("docker", ["volume", "ls", "--filter"], ends(0, "", ""));
  processes.scriptArgs(
    "docker",
    ["exec", "-i"],
    ends(0, "postgres|postgres|none\n", ""),
  );
  processes.scriptArgs("docker", ["update"], ends(0, "c1\nc2\n", ""));
  processes.scriptArgs("docker", ["rm"], ends(0, "", ""));
  processes.scriptArgs("docker", ["volume", "ls"], ends(0, "v1\n", ""));
  processes.scriptArgs("docker", ["volume", "rm"], ends(0, "", ""));
  processes.scriptArgs("docker", ["network", "ls"], ends(0, "n1\n", ""));
  processes.scriptArgs("docker", ["network", "rm"], ends(0, "", ""));
};

const notUpOnce = (g: Planted, tendy: string): void =>
  g.world.processes.scriptOnce(
    "supabase",
    ["status", "-o", "json", "--workdir", workdirOf(tendy)],
    ends(1, "", "supabase start is not running.\n"),
  );

const loginOutage = (
  g: Planted,
  id: TendyId,
  failure: "creation" | "verification",
) => {
  const command = ["exec", "-i", `supabase_db_${projectOf(id)}`];
  const unavailable = ends(2, "", "sensitive stderr");
  if (failure === "creation")
    g.world.processes.scriptArgs("docker", [...command, "psql"], unavailable);
  g.world.processes.scriptArgs("docker", [...command, "sh"], unavailable);
  return () => {
    g.world.processes.scriptArgs(
      "docker",
      [...command, "psql"],
      ends(0, "", ""),
    );
    g.world.processes.scriptArgs(
      "docker",
      [...command, "sh"],
      ends(0, "postgres|postgres|none\n", ""),
    );
    if (failure === "creation")
      g.world.processes.scriptOnce("docker", [...command, "sh"], unavailable);
  };
};

const leaveIdle = async (g: Planted) => {
  g.choose("databases.idleLimit", 3 * MINUTE);
  g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
  await look(g, 5 * MINUTE);
};

const loseStack = async (g: Planted, id: TendyId) => {
  g.world.processes.scriptArgs("docker", published(id), ends(0, "", ""));
  g.world.processes.scriptArgs("docker", ["exec"], ends(1, "", "no container"));
  await look(g, 2 * MINUTE);
};

const PR_BOARD = defineToolkit({
  id: "pr",
  name: "Pull requests",
  needs: "Needs nothing beside it.",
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
    "pull-request": pullRequestWithDatabases(pr).components["pull-request"]!,
  },
  results: [],
  ended: async () => {},
});

const planted = (roles: readonly Role[]) => {
  const g = garden({ toolkits: [databases, board, PR_BOARD], roles });
  scriptUp(g);
  return g;
};

const carryingDatabases = (
  roles: readonly Role[],
  shipped: readonly Role[],
) => {
  const g = planted(roles);
  for (const one of shipped)
    expect(g.carry(g.home, one.id, "databases").kind).toBe("done");
  return g;
};

const withBuilder = async (files: Files) => {
  const g = planted([role("builder")]);
  const tend = g.wear("builder");
  const tendy = await placed(g, tend, files);
  return { g, tend, tendy };
};

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const why = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";

const leaseOf = (answer: Answer): Json =>
  answer.kind === "done" ? (answer.done.lease ?? null) : null;

const stateOf = (answer: Answer): Json => {
  const lease = leaseOf(answer);
  return typeof lease === "object" && lease !== null && !Array.isArray(lease)
    ? ((lease as { readonly kind: Json }).kind ?? null)
    : null;
};

const look = async (g: Planted, ms: number): Promise<void> => {
  await g.advance(ms);
  await g.acted();
};

const SWEEP_LISTING =
  "docker ps -a --filter label=com.supabase.cli.project --format";

const argsSince = (g: Planted, from: number): (readonly string[])[] =>
  g.world.processes
    .ran()
    .slice(from)
    .map((one) => [one.program, ...one.args])
    .filter((args) => !args.join(" ").startsWith(SWEEP_LISTING));

const ranCount = (g: Planted): number => g.world.processes.ran().length;

const read = async (g: Planted, path: string): Promise<string> =>
  decoded(await g.world.files.read(path));

const mailsTo = (g: Planted, tendy: string): readonly string[] =>
  g
    .record()
    .mails.filter((one) => one.to === tendy)
    .map((one) => one.body);

const outcomes = async (g: Planted): Promise<string> =>
  JSON.stringify(await g.acted());

const builtUp = (
  tendy: string,
  needs: "db" | "auth" | "full",
): (readonly string[])[] => [
  ["supabase", "status", "-o", "json", "--workdir", workdirOf(tendy)],
  ...leftovers(tendy),
  [
    "docker",
    "logs",
    "--follow",
    "--tail",
    "400",
    `supabase_db_${projectOf(tendy)}`,
  ],
  [
    "supabase",
    "start",
    "-x",
    excludedFor(needs).join(","),
    "--workdir",
    workdirOf(tendy),
  ],
  [
    "docker",
    "ps",
    "-a",
    "-q",
    "--filter",
    `label=com.supabase.cli.project=${projectOf(tendy)}`,
  ],
  ["docker", "update", "--restart=no", "c1", "c2"],
  ["supabase", "status", "-o", "json", "--workdir", workdirOf(tendy)],
  ["docker", ...published(tendy)],
  [
    "docker",
    "exec",
    "-i",
    `supabase_db_${projectOf(tendy)}`,
    "psql",
    "-X",
    "-w",
    "-q",
    "-v",
    "ON_ERROR_STOP=1",
    "-U",
    "supabase_admin",
    "-d",
    "postgres",
  ],
  [
    "docker",
    "exec",
    "-i",
    `supabase_db_${projectOf(tendy)}`,
    "sh",
    "-c",
    LOGIN_CHECK,
  ],
];

const leftovers = (tendy: string) => [
  [
    "docker",
    "container",
    "ls",
    "-aq",
    "--filter",
    `label=com.supabase.cli.project=${projectOf(tendy)}`,
  ],
  [
    "docker",
    "volume",
    "ls",
    "--filter",
    `label=com.supabase.cli.project=${projectOf(tendy)}`,
    "-q",
  ],
];

const takenDown = (tendy: string): (readonly string[])[] => [
  [
    "docker",
    "ps",
    "-a",
    "-q",
    "--filter",
    `label=com.supabase.cli.project=${projectOf(tendy)}`,
  ],
  ["docker", "rm", "-f", "c1", "c2"],
  [
    "docker",
    "volume",
    "ls",
    "-q",
    "--filter",
    `label=com.supabase.cli.project=${projectOf(tendy)}`,
  ],
  ["docker", "volume", "rm", "v1"],
  [
    "docker",
    "network",
    "ls",
    "-q",
    "--filter",
    `label=com.supabase.cli.project=${projectOf(tendy)}`,
  ],
  ["docker", "network", "rm", "n1"],
  ...leftovers(tendy),
];

type Row = Json;

const rowId = (row: Row): string => (row as { readonly id: string }).id;

const rowsOn = (g: Planted, tendy: TendyId): readonly Row[] | null => {
  const read = g.reading(tendy, "databases.leases", {});
  return read === null || read.kind !== "read"
    ? null
    : (read.value as { readonly items: readonly Row[] }).items;
};

const releaseOf = (tendy: TendyId) => ({
  label: "Release",
  tool: "databases.releaseFor",
  input: { tendy },
  open: [],
  glyph: "trash",
});

const keepOf = (tendy: TendyId) => ({
  label: "Keep",
  tool: "databases.keep",
  input: { tendy, kept: true },
  open: [],
  glyph: "on",
});

const unkeepOf = (tendy: TendyId) => ({
  label: "Stop keeping",
  tool: "databases.keep",
  input: { tendy, kept: false },
  open: [],
  glyph: "off",
});

const askedOf = (name: string) => ({
  question: `Release ${name}'s database?`,
  says: `It is stopped and removed with all its data, and nothing of it is left. ${name} is not told; it asks for a new one when it needs one.`,
});

const readyOne = async (needs: "db" | "auth" | "full") => {
  const planting = await withBuilder(PROJECT);
  notUpOnce(planting.g, planting.tendy);
  await planting.tend.call("databases.lease", { needs });
  await look(planting.g, BUILD_LOOK_MS);
  return planting;
};

describe("database lease isolation", () => {
  test("the project used for health, release and sweep matches the label Supabase keeps for production-length IDs", () => {
    const tendy = "t-01234567-89ab-4abc-8def-001122334455";
    const label = `databases-${tendy}`.slice(0, 40);
    expect(actualProject(tendy)).toBe(label);
  });

  test("a failed build still reserves its block across a restart until its holder releases", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "supabase",
      ["start"],
      ends(1, "", "migration failed"),
    );
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("failed");
    g.restart();
    const other = g.wear("builder");
    const next = await placed(g, other, PROJECT);
    notUpOnce(g, next);
    serve(g, next, 35122);
    await other.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(await read(g, `${workdirOf(next)}/supabase/config.toml`)).toContain(
      "port = 35122",
    );
    expect(stateOf(await other.call("databases.held", {}))).toBe("ready");
  });

  test("a port released and reused never accepts the previous lease's login, even for the same holder", async () => {
    const { g, tend, tendy } = await readyOne("db");
    const urlOf = async (who: Tend) => {
      const held = leaseOf(await who.call("databases.held", {})) as {
        connect: { dbUrl: string };
      };
      return new URL(held.connect.dbUrl);
    };
    const first = await urlOf(tend);
    expect(Number(first.port)).toBeLessThan(55_000);
    const reopen = async (
      holder: Tend,
      next: Tend,
      id: string,
    ): Promise<URL> => {
      await holder.call("databases.release", {});
      await look(g, BUILD_LOOK_MS);
      notUpOnce(g, id);
      await next.call("databases.lease", { needs: "db" });
      await look(g, BUILD_LOOK_MS);
      return urlOf(next);
    };
    const second = await reopen(tend, tend, tendy);
    const other = g.wear("builder");
    const third = await reopen(tend, other, await placed(g, other, PROJECT));
    expect([second.port, third.port]).toEqual([first.port, first.port]);
    expect([first.username, second.username, third.username]).toEqual([
      "postgres",
      "postgres",
      "postgres",
    ]);
    expect(
      new Set([first.password, second.password, third.password]).size,
    ).toBe(3);
    expect(
      argsSince(g, 0).some((args) => args.join(" ").includes(first.password)),
    ).toBe(false);
  });

  test("the API keys and signing secret belong to the lease, even on the same ports", async () => {
    const { g, tend, tendy } = await readyOne("auth");
    const auth = async () =>
      (
        Bun.TOML.parse(
          await read(g, `${workdirOf(tendy)}/supabase/config.toml`),
        ) as { auth: Record<string, string> }
      ).auth;
    const first = await auth();
    expect(first?.jwt_secret?.length).toBeGreaterThan(32);
    await tend.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "full" });
    await look(g, BUILD_LOOK_MS);
    const second = await auth();
    for (const key of ["jwt_secret", "secret_key", "publishable_key"])
      expect(second[key]).not.toBe(first[key]);
    expect(await read(g, `${worktreeOf(tendy)}/supabase/config.toml`)).toBe(
      CONFIG,
    );
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
  });

  test("a returned service token for a different stack is never passed to checkout", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    notUpOnce(g, tendy);
    const stale = AUTH_2_105.replace(SERVICE_2_105, "stale.service.token");
    g.world.processes.scriptOnce("supabase", ["status"], ends(0, stale, ""));
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      seeds(g).length,
      mailsTo(g, tendy),
    ]).toEqual(["building", 0, []]);
  });

  test("an unconfirmed connection cannot be mailed or passed to a seed even after creating its login", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "docker",
      ["exec", "-i", `supabase_db_${projectOf(tendy)}`, "sh"],
      ends(1, "", "private input"),
    );
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      seeds(g).length,
      mailsTo(g, tendy),
    ]).toEqual(["building", 0, []]);
    expect(await outcomes(g)).not.toContain("private input");
    await look(g, BUILD_LOOK_MS);
    expect(seeds(g).length).toBe(1);
    expect(
      argsSince(g, 0).filter(
        (one) => one.includes("psql") && one.includes("-i"),
      ),
    ).toHaveLength(1);
  });

  test("only provisioning runs as the local Supabase administrator, and its secrets pass over stdin", async () => {
    const { g, tend } = await readyOne("db");
    const commands = g.world.processes.ran();
    const admin = commands.filter((one) => one.args.includes("supabase_admin"));
    expect(admin).toHaveLength(1);
    expect(admin[0]!.args.slice(-4)).toEqual([
      "-U",
      "supabase_admin",
      "-d",
      "postgres",
    ]);
    const login = new URL(
      (
        leaseOf(await tend.call("databases.held", {})) as {
          connect: { dbUrl: string };
        }
      ).connect.dbUrl,
    );
    expect(login.username).toBe("postgres");
    expect(login.password).toHaveLength(48);
    const sql = new TextDecoder().decode(admin[0]!.stdin);
    expect(sql).toContain(`ALTER ROLE postgres PASSWORD '${login.password}'`);
    expect(sql).not.toContain("SUPERUSER");
    expect(LOGIN_CHECK).toContain("session_user");
    expect(LOGIN_CHECK).not.toContain("127.0.0.1");
    expect(sql).not.toContain("supabase_admin");
    expect(
      new TextDecoder().decode(
        commands.find((one) => one.args.includes(LOGIN_CHECK))!.stdin,
      ),
    ).toBe(`${login.username}\n${login.password}\n`);
    expect(
      commands.some((one) => one.args.join(" ").includes(login.password)),
    ).toBe(false);
  });

  test("a refused lease login publishes no address, runs no seed and leaves the volume intact", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "docker",
      ["exec", "-i"],
      ends(1, "", "private input"),
    );
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      seeds(g).length,
      argsSince(g, 0).some((args) => args.includes("rm")),
    ]).toEqual(["building", 0, false]);
    expect(JSON.stringify(await outcomes(g))).not.toContain("private input");
  });

  test("a refused grant on a running auth stack is retried after restart without changing its identity or rebuilding", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    notUpOnce(g, tendy);
    const container = `supabase_db_${projectOf(tendy)}`;
    g.world.processes.scriptOnce(
      "docker",
      ["exec", "-i", container, "psql"],
      ends(3, "", "permission denied to grant role"),
    );
    g.world.processes.scriptOnce(
      "docker",
      ["exec", "-i", container, "sh"],
      ends(2, "", "login missing"),
    );
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
    g.restart();
    await look(g, BUILD_LOOK_MS);
    const held = await g.tendOf(tendy).call("databases.held", {});
    const grants = g.world.processes
      .ran()
      .filter((one) => one.args.includes("supabase_admin"));
    expect(grants).toHaveLength(2);
    expect(grants[0]!.stdin).toEqual(grants[1]!.stdin);
    expect([stateOf(held), seeds(g).length, mailsTo(g, tendy).length]).toEqual([
      "ready",
      1,
      1,
    ]);
    expect(
      argsSince(g, 0)
        .filter((one) => ["start", "rm", "stop"].includes(one[1]!))
        .map((one) => one[1]),
    ).toEqual(["start"]);
  });

  test("an interrupted grant can already have committed, so the next poll checks that login before creating any role", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce("docker", ["exec", "-i"], RUNS);
    await tend.call("databases.lease", { needs: "db" });
    await g.advance(BUILD_LOOK_MS);
    for (
      let n = 0;
      n < 2000 &&
      !argsSince(g, 0).some((one) => one.includes("supabase_admin"));
      n++
    )
      await Promise.resolve();
    expect(argsSince(g, 0).some((one) => one.includes("supabase_admin"))).toBe(
      true,
    );
    g.restart();
    await look(g, BUILD_LOOK_MS);
    expect(
      argsSince(g, 0).filter((one) => one.includes("supabase_admin")),
    ).toHaveLength(1);
    expect(argsSince(g, 0).some((one) => one.includes("rm"))).toBe(false);
    expect(
      leaseOf(await g.tendOf(tendy).call("databases.held", {})),
    ).toMatchObject({ kind: "ready", connect: { dbUrl: FIRST_URL } });
  });

  test.each(["grant", "probe"])(
    "a persistent %s failure reaches one actionable failure, and a re-ask resumes the same volume",
    async (step) => {
      const { g, tend, tendy } = await withRecipe(RECIPE);
      notUpOnce(g, tendy);
      const recover = loginOutage(
        g,
        tendy,
        step === "grant" ? "creation" : "verification",
      );
      await tend.call("databases.lease", { needs: "auth" });
      await look(g, BUILD_LOOK_MS);
      g.restart();
      await look(g, 4 * BUILD_LOOK_MS);
      const holder = g.tendOf(tendy);
      const held = leaseOf(await holder.call("databases.held", {}));
      expect(held).toMatchObject({ kind: "failed", needs: "auth" });
      expect(JSON.stringify(held)).toContain(
        step === "grant" ? "create" : "verify",
      );
      expect(JSON.stringify(held)).toContain("databases.lease");
      expect(JSON.stringify(held)).not.toContain("sensitive stderr");
      expect(mailsTo(g, tendy)).toHaveLength(1);
      expect(seeds(g)).toHaveLength(0);
      const before = ranCount(g);
      await look(g, BUILD_LOOK_MS * 3);
      expect(ranCount(g)).toBe(before);
      recover();
      await holder.call("databases.lease", { needs: "auth" });
      await look(g, BUILD_LOOK_MS);
      expect(stateOf(await holder.call("databases.held", {}))).toBe("ready");
      expect(seeds(g)).toHaveLength(1);
      expect(
        argsSince(g, 0)
          .filter((one) => ["start", "rm", "stop"].includes(one[1]!))
          .map((one) => one[1]),
      ).toEqual(["start"]);
    },
  );

  test("the same project prefix can never authorize a second Tendy to acquire the first stack", async () => {
    const { g, tendy } = await withBuilder(PROJECT);
    const same = `t-01234567-89ab-4abc-8def-001122334455`;
    const sibling = `t-01234567-89ab-4abc-8def-001122334456`;
    expect(actualProject(same)).toBe(actualProject(sibling));
    const entry = g.roster.roster().entries.find((one) => one.id === tendy)!;
    for (const id of [same, sibling]) {
      g.roster.put({ ...entry, id: id as TendyId, worktree: worktreeOf(id) });
      await writeProject(g, id, PROJECT);
    }
    const first = await g
      .tendOf(same as TendyId)
      .call("databases.lease", { needs: "db" });
    const other = await g
      .tendOf(sibling as TendyId)
      .call("databases.lease", { needs: "db" });
    expect([stateOf(first), kindOf(other)]).toEqual(["building", "denied"]);
  });

  test("unrecognised bindings withhold addresses without destroying a serving stack", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptArgs(
      "docker",
      published(tendy),
      ends(0, "cannot interpret this listing", ""),
    );
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      argsSince(g, 0).some((one) => one.includes("rm")),
    ]).toEqual(["building", false]);
    serve(g, tendy, 35022);
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("a health read that cannot verify an active database neither rebuilds nor stops it", async () => {
    const { g, tend, tendy } = await readyOne("db");
    const letters = mailsTo(g, tendy);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "43|2", ""));
    g.world.processes.scriptArgs(
      "docker",
      published(tendy),
      ends(0, `supabase_db_${projectOf(tendy)}|0.0.0.0:35922->5432/tcp`, ""),
    );
    const before = ranCount(g);
    await look(g, IDLE_LOOK_MS * 2);
    expect(kindOf(await tend.call("databases.lease", { needs: "db" }))).toBe(
      "unreachable",
    );
    await look(g, BUILD_LOOK_MS);
    expect(
      argsSince(g, before).filter((one) =>
        ["rm", "start", "stop"].includes(one[1]!),
      ),
    ).toEqual([]);
    serve(g, tendy, 35022);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
    expect(mailsTo(g, tendy)).toEqual(letters);
  });
});

describe("the running stack is the authority on its ports", () => {
  test("published ports alone never make an unreachable or replaced PostgreSQL server ready", async () => {
    const { g, tend, tendy } = await readyOne("auth");
    const probe = ["exec", "-i", `supabase_db_${projectOf(tendy)}`, "sh"];
    const before = ranCount(g);
    for (const failure of [
      ends(1, "", "no such container"),
      ends(2, "", "credentials omitted"),
      ends(0, "wrong_role", ""),
      ends(0, "tend_old|postgres|postgres", ""),
      ends(0, "postgres|postgres|postgres", ""),
    ]) {
      g.world.processes.scriptOnce("docker", probe, failure);
      const reply = await tend.call("databases.held", {});
      expect(kindOf(reply)).toBe("unreachable");
      expect(why(reply)).toContain("login");
      expect(why(reply)).not.toContain("credentials omitted");
      expect(JSON.stringify(reply)).not.toContain("postgresql://");
      g.world.processes.scriptOnce("docker", probe, failure);
      expect(
        kindOf(await tend.call("databases.lease", { needs: "auth" })),
      ).toBe("unreachable");
      await look(g, BUILD_LOOK_MS);
    }
    expect(
      argsSince(g, before).some(
        (args) =>
          args.includes("supabase_admin") ||
          ["rm", "stop", "start"].includes(args[1]!),
      ),
    ).toBe(false);
    expect(leaseOf(await tend.call("databases.held", {}))).toMatchObject({
      kind: "ready",
      connect: { dbUrl: SECOND_URL },
    });
    expect(mailsTo(g, tendy)).toHaveLength(1);
  });

  test("a timed-out ready check withholds the address without discarding a healthy lease", async () => {
    const { g, tend, tendy } = await readyOne("db");
    g.world.processes.scriptOnce(
      "docker",
      ["exec", "-i", `supabase_db_${projectOf(tendy)}`, "sh"],
      RUNS,
    );
    const checked = tend.call("databases.held", {});
    for (let n = 0; n < 500; n++) await Promise.resolve();
    g.clock.advance(10_000);
    expect(kindOf(await checked)).toBe("unreachable");
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("empty listings cannot override activity from the project's running server", async () => {
    const { g, tend, tendy } = await readyOne("db");
    g.world.processes.scriptArgs("docker", published(tendy), ends(0, "", ""));
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "43|2", ""));
    const before = ranCount(g);
    expect(kindOf(await tend.call("databases.held", {}))).toBe("unreachable");
    expect(kindOf(await tend.call("databases.lease", { needs: "db" }))).toBe(
      "unreachable",
    );
    await look(g, IDLE_LOOK_MS * 2);
    expect(
      argsSince(g, before).filter((one) =>
        ["rm", "start", "stop"].includes(one[1]!),
      ),
    ).toEqual([]);
    serve(g, tendy, 35022);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("a status read after start can be retried without discarding the running stack", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce("supabase", ["status"], ends(0, "{}", ""));
    g.world.processes.scriptOnce("supabase", ["status"], ends(0, "{", ""));
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS * 3);
    expect(
      argsSince(g, 0)
        .filter((one) => ["rm", "start"].includes(one[1]!))
        .map((one) => one[1]),
    ).toEqual(["start"]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("a project publishing in a different lease's block gets no login and no seed", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    serve(g, tendy, 35122);
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect(seeds(g)).toHaveLength(0);
    expect(argsSince(g, 0).some((one) => one.includes("-i"))).toBe(false);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
  });

  test("a vanished kept stack has no ready address and asking again rebuilds it", async () => {
    const { g, tend, tendy } = await readyOne("db");
    await tend.call("databases.keep", { tendy, kept: true });
    g.world.processes.scriptArgs("docker", published(tendy), ends(0, "", ""));
    g.world.processes.scriptArgs(
      "docker",
      ["exec"],
      ends(1, "", "no container"),
    );
    expect(stateOf(await tend.call("databases.held", {}))).toBe("failed");
    expect(stateOf(await tend.call("databases.lease", { needs: "db" }))).toBe(
      "building",
    );
    serve(g, tendy, 35022);
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("a neighbour on the advertised port never receives a seed or a ready letter", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    notUpOnce(g, tendy);
    g.world.processes.scriptArgs(
      "docker",
      published(tendy),
      ends(
        0,
        `supabase_db_${projectOf(tendy)}|0.0.0.0:35622->5432/tcp\nsupabase_kong_${projectOf(tendy)}|0.0.0.0:35021->8000/tcp\n`,
        "",
      ),
    );
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect([
      seeds(g).length,
      stateOf(await tend.call("databases.held", {})),
      mailsTo(g, tendy).some((letter) => letter.includes("is ready")),
    ]).toEqual([0, "building", false]);
  });

  test("a failed port read refuses the answer and leaves the stack alone", async () => {
    const { g, tend, tendy } = await readyOne("auth");
    g.world.processes.scriptOnce(
      "docker",
      published(tendy),
      ends(1, "", "engine busy"),
    );
    expect(
      why(await tend.call("databases.lease", { needs: "auth" })),
    ).toContain("engine busy");
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("a fresh lease replaces a stack left running with the old migration", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    const [status, ...start] = builtUp(tendy, "db");
    expect(argsSince(g, 0)).toEqual([
      status!,
      ...takenDown(tendy),
      ...start.slice(2),
    ]);
  });

  test("the watch drops the address and warns its holder once when the stack disappears", async () => {
    const { g, tendy } = await readyOne("auth");
    const before = mailsTo(g, tendy).length;
    g.world.processes.scriptArgs("docker", published(tendy), ends(0, "", ""));
    g.world.processes.scriptArgs(
      "docker",
      ["exec"],
      ends(1, "", "no container"),
    );
    await look(g, IDLE_LOOK_MS * 2);
    expect(
      rowsOn(g, g.home)?.find((one) => rowId(one) === tendy),
    ).toMatchObject({ tone: "warn", address: null });
    await look(g, IDLE_LOOK_MS);
    const warnings = mailsTo(g, tendy).slice(before);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("databases.lease");
    expect(warnings[0]).not.toContain("postgresql://");
  });

  test("a stopped leftover volume is removed before a fresh start, and a failed removal stays visible", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "docker",
      leftovers(tendy)[1]!.slice(1),
      ends(0, "v1", ""),
    );
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    const commands = argsSince(g, 0).map((one) => one.slice(0, 3).join(" "));
    expect(commands.indexOf("docker volume rm")).toBeGreaterThan(0);
    expect(commands.indexOf("docker volume rm")).toBeLessThan(
      commands.indexOf("supabase start -x"),
    );
    g.world.processes.scriptArgs(
      "docker",
      leftovers(tendy)[1]!.slice(1),
      ends(0, "v1", ""),
    );
    await tend.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("leaving");
  });

  test("a failed migration and cleanup cannot become ready on a retry without another start", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "supabase",
      ["start"],
      ends(1, "", "migration failed"),
    );
    g.world.processes.scriptOnce("docker", ["rm"], ends(1, "", "engine busy"));
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("failed");
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, 0).filter((args) => args[1] === "start")).toHaveLength(
      2,
    );
  });

  test("the first uncertain port check holds the running database until it can seed safely", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "docker",
      published(tendy),
      ends(1, "", "engine busy"),
    );
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect(seeds(g)).toHaveLength(0);
    await look(g, BUILD_LOOK_MS);
    expect([
      seeds(g).length,
      stateOf(await tend.call("databases.held", {})),
      argsSince(g, 0).some((args) => args.includes("rm")),
    ]).toEqual([1, "ready", false]);
  });

  test("a successful seed must leave the login usable before the first ready letter, even on retry", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    notUpOnce(g, tendy);
    const probe = ["exec", "-i", `supabase_db_${projectOf(tendy)}`, "sh"];
    g.world.processes.scriptOnce(
      "docker",
      probe,
      ends(0, "postgres|postgres|none\n", ""),
    );
    g.world.processes.scriptOnce(
      "docker",
      probe,
      ends(2, "", "login unavailable"),
    );
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect(mailsTo(g, tendy).some((line) => line.includes("is ready"))).toBe(
      false,
    );
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
    await look(g, BUILD_LOOK_MS);
    expect([
      seeds(g).length,
      stateOf(await tend.call("databases.held", {})),
    ]).toEqual([1, "ready"]);
  });

  test("an uncertain port check after seeding retries without dropping the volume or running the seed twice", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "docker",
      published(tendy),
      ends(
        0,
        `supabase_db_${projectOf(tendy)}|0.0.0.0:35022->5432/tcp\nsupabase_kong_${projectOf(tendy)}|0.0.0.0:35021->8000/tcp`,
        "",
      ),
    );
    g.world.processes.scriptOnce(
      "docker",
      published(tendy),
      ends(1, "", "engine busy"),
    );
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
    await look(g, BUILD_LOOK_MS);
    expect([
      seeds(g).length,
      stateOf(await tend.call("databases.held", {})),
      argsSince(g, 0).some((args) => args.includes("rm")),
    ]).toEqual([1, "ready", false]);
  });

  test("asking during release cannot cancel the removal or reuse old data", async () => {
    const { g, tend } = await readyOne("db");
    await tend.call("databases.release", {});
    expect(stateOf(await tend.call("databases.lease", { needs: "db" }))).toBe(
      "leaving",
    );
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("none");
  });
});

describe("databases.lease", () => {
  test("a caller that is no Tendy is refused, and nothing is kept", async () => {
    const g = planted([role("builder")]);
    const person = g.press(g.home);
    const answer = await person.call("databases.lease", { needs: "db" });
    expect([kindOf(answer), why(answer)]).toEqual([
      "denied",
      "a database is built for a Tendy, from the worktree it works in: the person and a toolkit's own hand hold none",
    ]);
    expect(stateOf(await person.call("databases.held", {}))).toBe("none");
  });

  test("a Tendy with no worktree is refused, naming it", async () => {
    const g = planted([role("builder")]);
    const tend = g.wear("builder");
    const answer = await tend.call("databases.lease", { needs: "db" });
    expect(kindOf(answer)).toBe("invalid");
    expect(why(answer)).toContain("works in no worktree on this machine");
  });

  test("a worktree with no supabase/config.toml is refused: Tend has no database to build for it, and the Tendy follows the repository's own instructions", async () => {
    const { g, tend, tendy } = await withBuilder({
      "migrations/20260101000000_init.sql": "select 1;",
    });
    const answer = await tend.call("databases.lease", { needs: "db" });
    expect(kindOf(answer)).toBe("invalid");
    expect(why(answer)).toBe(
      `Tend has no database to build for this repository: your worktree ${worktreeOf(tendy)} holds no supabase/config.toml. Follow the repository's own test instructions, and ask the person with messages.ask before you start, stop or change anything another Tendy on this machine would share, such as a fixed port or a named stack.`,
    );
    expect(stateOf(await tend.call("databases.held", {}))).toBe("none");
    expect(g.world.processes.ran()).toEqual([]);
  });

  test("two migrations with one version are refused, naming both", async () => {
    const { tend } = await withBuilder({
      ...PROJECT,
      "migrations/20260101000000_again.sql": "select 2;",
    });
    const answer = await tend.call("databases.lease", { needs: "db" });
    expect(kindOf(answer)).toBe("invalid");
    expect(why(answer)).toContain(
      "more than one migration with version 20260101000000: 20260101000000_again.sql and 20260101000000_init.sql",
    );
  });

  test("a config that keeps a project or a port of its own is refused, saying how to write it", async () => {
    const { g, tend } = await withBuilder({
      ...PROJECT,
      "config.toml": `"project_id" = "databases-t-2"\n[db]\nport = 54322\n`,
    });
    const answer = await tend.call("databases.lease", { needs: "db" });
    expect([
      kindOf(answer),
      stateOf(await tend.call("databases.held", {})),
    ]).toEqual(["invalid", "none"]);
    expect(why(answer)).toContain(
      "supabase/config.toml does not name its project on a plain line: write project_id and every port",
    );
    expect(g.world.processes.ran()).toEqual([]);
  });

  test("a supabase folder or a config that is a link is refused: only plain files and folders are read", async () => {
    const linked = async (
      link: (g: Planted, tendy: string) => Promise<void>,
    ): Promise<string> => {
      const { g, tend, tendy } = await withBuilder({});
      await link(g, tendy);
      return why(await tend.call("databases.lease", { needs: "db" }));
    };
    const elsewhere = async (g: Planted): Promise<void> => {
      for (const [path, words] of Object.entries(PROJECT))
        await g.world.files.writeAtomic(
          `/elsewhere/supabase/${path}`,
          encoded(words),
        );
    };
    const folder = await linked(async (g, tendy) => {
      await elsewhere(g);
      await g.world.files.createDirAll(worktreeOf(tendy));
      await g.world.files.symlink(
        "/elsewhere/supabase",
        `${worktreeOf(tendy)}/supabase`,
      );
    });
    const config = await linked(async (g, tendy) => {
      await elsewhere(g);
      await g.world.files.createDirAll(`${worktreeOf(tendy)}/supabase`);
      await g.world.files.symlink(
        "/elsewhere/supabase/config.toml",
        `${worktreeOf(tendy)}/supabase/config.toml`,
      );
    });
    expect(
      [folder, config].map((words) =>
        words.includes("is a link or passes through one"),
      ),
    ).toEqual([true, true]);
  });

  test("with automations off in its garden it is refused, saying nothing would build it and where to turn them on, and nothing is kept or run", async () => {
    const { g, tend } = await withBuilder(PROJECT);
    g.choose("automations", "off");
    const answer = await tend.call("databases.lease", { needs: "db" });
    expect([kindOf(answer), why(answer)]).toEqual([
      "invalid",
      "automations are off in this garden, so nothing would build a database: the Tendy heading it proposes Automations on with settings.change, so mail it if it is not you",
    ]);
    expect([
      leaseOf(await tend.call("databases.held", {})),
      g.world.processes.ran(),
    ]).toEqual([{ kind: "none" }, []]);
  });

  test("a first ask is being built, and runs nothing until the listener looks", async () => {
    const { g, tend } = await withBuilder(PROJECT);
    expect(
      leaseOf(await tend.call("databases.lease", { needs: "db" })),
    ).toEqual({ kind: "building", needs: "db", waits: null });
    expect(leaseOf(await tend.call("databases.held", {}))).toEqual({
      kind: "building",
      needs: "db",
      waits: null,
    });
    expect(g.world.processes.ran()).toEqual([]);
  });

  test("the same ask again on a ready database checks the ports and login and builds nothing", async () => {
    const { g, tend, tendy } = await readyOne("db");
    const before = ranCount(g);
    expect(stateOf(await tend.call("databases.lease", { needs: "db" }))).toBe(
      "ready",
    );
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual([
      ["docker", ...published(tendy)],
      [
        "docker",
        "exec",
        "-i",
        `supabase_db_${projectOf(tendy)}`,
        "sh",
        "-c",
        LOGIN_CHECK,
      ],
    ]);
  });

  test("a changed migration asks again: the old one is taken down without its data and the new one built", async () => {
    const { g, tend, tendy } = await readyOne("db");
    await writeProject(g, tendy, {
      "migrations/20260101000000_init.sql": "create table orders (id bigint);",
    });
    expect(stateOf(await tend.call("databases.lease", { needs: "db" }))).toBe(
      "building",
    );
    const before = ranCount(g);
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual([
      ...takenDown(tendy),
      ...builtUp(tendy, "db"),
    ]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("other needs ask again and build again with their own services", async () => {
    const { g, tend, tendy } = await readyOne("db");
    expect(stateOf(await tend.call("databases.lease", { needs: "auth" }))).toBe(
      "building",
    );
    const before = ranCount(g);
    g.world.processes.scriptArgs(
      "supabase",
      ["status", "-o", "json", "--workdir", workdirOf(tendy)],
      ends(0, apiStatus(apiKeys(secondToken)), ""),
    );
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual([
      ...takenDown(tendy),
      ...builtUp(tendy, "auth"),
    ]);
  });

  test("a Fixer's Tendy gets one as a Builder's does", async () => {
    const g = carryingDatabases([builder, fixer], [builder, fixer]);
    const answers: Json[] = [];
    for (const worn of ["builder", "fixer"]) {
      const tend = g.wear(worn);
      const tendy = await placed(g, tend, PROJECT);
      if (worn === "fixer") serve(g, tendy, 35122);
      notUpOnce(g, tendy);
      await tend.call("databases.lease", { needs: "db" });
      await look(g, BUILD_LOOK_MS);
      answers.push(leaseOf(await tend.call("databases.held", {})));
    }
    expect(answers).toEqual([
      {
        kind: "ready",
        needs: "db",
        connect: { needs: "db", dbUrl: FIRST_URL },
        checkout: { envFile: null, seeded: null },
      },
      {
        kind: "ready",
        needs: "db",
        connect: { needs: "db", dbUrl: SECOND_URL.replace("35022", "35122") },
        checkout: { envFile: null, seeded: null },
      },
    ]);
  });
});

describe("the digest", () => {
  const digestAfter = async (
    change: Files,
  ): Promise<{ readonly first: number; readonly rebuilt: boolean }> => {
    const { g, tend, tendy } = await readyOne("db");
    await writeProject(g, tendy, change);
    const answer = await tend.call("databases.lease", { needs: "db" });
    return { first: ranCount(g), rebuilt: stateOf(answer) === "building" };
  };

  test("is the same for the same folder", async () => {
    expect((await digestAfter({})).rebuilt).toBe(false);
  });

  test("changes with a migration's content, a seed file and a function", async () => {
    const changed = [
      await digestAfter({
        "migrations/20260101000000_init.sql": "create table orders (id text);",
      }),
      await digestAfter({
        "migrations/20260102000000_more.sql": "create table lines (id int);",
      }),
      await digestAfter({ "seed.sql": "insert into orders values (2);" }),
      await digestAfter({ "functions/hello/index.ts": "export default 2" }),
    ];
    expect(changed.map((one) => one.rebuilt)).toEqual([true, true, true, true]);
  });

  test("does not change with the project id, a port, or a file it does not read", async () => {
    const same = [
      await digestAfter({
        "config.toml": CONFIG.replace(
          'project_id = "shop"',
          'project_id = "elsewhere"',
        ),
      }),
      await digestAfter({
        "config.toml": CONFIG.replace("port = 54322", "port = 64322"),
      }),
      await digestAfter({ "notes.md": "anything" }),
    ];
    expect(same.map((one) => one.rebuilt)).toEqual([false, false, false]);
  });
});

describe("the build", () => {
  test("runs status, start without the services db leaves out, turns restart off and reads status, in that order", async () => {
    const { g, tendy } = await readyOne("db");
    expect(argsSince(g, 0)).toEqual(builtUp(tendy, "db"));
  });

  test("a stack of its project running only the database is taken down first, since start would leave it as it is and status would name no API", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    const status = ["status", "-o", "json", "--workdir", workdirOf(tendy)];
    g.world.processes.scriptOnce(
      "supabase",
      status,
      ends(0, DB_ONLY_2_105, DB_ONLY_STOPPED_2_105),
    );
    g.world.processes.scriptOnce("supabase", status, ends(0, AUTH_2_105, ""));
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    const [first, ...rest] = builtUp(tendy, "auth");
    expect(argsSince(g, 0)).toEqual([
      first!,
      ...takenDown(tendy),
      ...rest.slice(2),
    ]);
    expect(leaseOf(await tend.call("databases.held", {}))).toEqual({
      kind: "ready",
      needs: "auth",
      connect: {
        needs: "auth",
        dbUrl: SECOND_URL,
        apiUrl: "http://127.0.0.1:35021",
        anonKey: ANON_2_105,
        serviceRoleKey: SERVICE_2_105,
      },
      checkout: { envFile: null, seeded: null },
    });
  });

  test("auth and full each keep their own services", async () => {
    const auth = await readyOne("auth");
    const full = await readyOne("full");
    expect(argsSince(auth.g, 0)).toEqual(builtUp(auth.tendy, "auth"));
    expect(argsSince(full.g, 0)).toEqual(builtUp(full.tendy, "full"));
    expect(excludedFor("db")).toEqual([
      "gotrue",
      "realtime",
      "storage-api",
      "imgproxy",
      "kong",
      "mailpit",
      "postgrest",
      "postgres-meta",
      "studio",
      "edge-runtime",
      "logflare",
      "vector",
      "supavisor",
    ]);
    expect(excludedFor("auth")).toEqual([
      "realtime",
      "storage-api",
      "imgproxy",
      "postgres-meta",
      "studio",
      "edge-runtime",
      "logflare",
      "vector",
      "supavisor",
    ]);
    expect(excludedFor("full")).toEqual([
      "storage-api",
      "imgproxy",
      "postgres-meta",
      "studio",
      "edge-runtime",
      "logflare",
      "vector",
      "supavisor",
    ]);
  });

  test("writes its own folder from the worktree, with the project id and every port in its block", async () => {
    const { g, tendy } = await readyOne("db");
    const config = await read(g, `${workdirOf(tendy)}/supabase/config.toml`);
    expect(config).toContain(`project_id = "${projectOf(tendy)}"`);
    expect(
      [
        "port = 35021",
        "port = 35022",
        "shadow_port = 35020",
        "port = 35023",
      ].filter((line) => !config.includes(line)),
    ).toEqual([]);
    expect(config).not.toContain("5432");
    expect(
      await read(
        g,
        `${workdirOf(tendy)}/supabase/migrations/20260101000000_init.sql`,
      ),
    ).toBe("create table orders (id int);");
    expect(
      await read(g, `${workdirOf(tendy)}/supabase/functions/hello/index.ts`),
    ).toBe("export default 1");
  });

  test("is ready with what connects to it, read from status, and its Tendy is told once", async () => {
    const { g, tend, tendy } = await readyOne("auth");
    expect(leaseOf(await tend.call("databases.held", {}))).toEqual({
      kind: "ready",
      needs: "auth",
      connect: {
        needs: "auth",
        dbUrl: SECOND_URL,
        apiUrl: "http://127.0.0.1:35021",
        anonKey: keys.publishable_key,
        serviceRoleKey: keys.secret_key,
      },
      checkout: { envFile: null, seeded: null },
    });
    await look(g, BUILD_LOOK_MS * 4);
    const told = mailsTo(g, tendy);
    expect(told.length).toBe(1);
    expect(told[0]).toContain("Your auth database is ready.");
    expect(told[0]).toContain(`Database: ${SECOND_URL}`);
    expect(told[0]).toContain(`Service role key: ${keys.secret_key}`);
  });

  test("two Tendies never share a block", async () => {
    const g = planted([role("builder")]);
    const first = g.wear("builder");
    const second = g.wear("builder");
    const ids = [
      await placed(g, first, PROJECT),
      await placed(g, second, PROJECT),
    ];
    ids.forEach((tendy) => notUpOnce(g, tendy));
    serve(g, ids[1]!, 35122);
    await first.call("databases.lease", { needs: "db" });
    await second.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    const ports = await Promise.all(
      ids.map(
        async (tendy) =>
          /\[db\]\nport = (\d+)/.exec(
            await read(g, `${workdirOf(tendy)}/supabase/config.toml`),
          )?.[1],
      ),
    );
    expect(ports).toEqual(["35022", "35122"]);
    expect(leaseOf(await second.call("databases.held", {}))).toMatchObject({
      connect: { dbUrl: SECOND_URL.replace("35022", "35122") },
    });
  });

  test("at the most running, a third waits, saying so, and is built once one leaves", async () => {
    const g = planted([role("builder")]);
    g.choose("databases.maxRunning", 2);
    const tends = [g.wear("builder"), g.wear("builder"), g.wear("builder")];
    const ids: TendyId[] = [];
    for (const tend of tends) ids.push(await placed(g, tend, PROJECT));
    serve(g, ids[1]!, 35122);
    for (const tend of tends.slice(0, 2)) {
      notUpOnce(g, idOf(tend));
      await tend.call("databases.lease", { needs: "db" });
    }
    await look(g, BUILD_LOOK_MS);
    expect(
      leaseOf(await tends[2]!.call("databases.lease", { needs: "db" })),
    ).toEqual({
      kind: "building",
      needs: "db",
      waits: { running: 2, kept: 0, ahead: 0, most: 2 },
    });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tends[2]!.call("databases.held", {}))).toBe(
      "building",
    );
    expect(
      g.world.processes
        .ran()
        .some((one) => one.args.includes(workdirOf(ids[2]!))),
    ).toBe(false);
    await tends[0]!.call("databases.release", {});
    notUpOnce(g, ids[2]!);
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tends[2]!.call("databases.held", {}))).toBe("ready");
    expect(
      await read(g, `${workdirOf(ids[2]!)}/supabase/config.toml`),
    ).toContain("port = 35022");
  });

  test("D2: a database waiting for room is the shipped toolkit's own standing: its row says what it waits for from the leases as kept, it builds once room frees, a failed build is named, and the waiter's letters and asks go out as before", async () => {
    const run = async (failing: boolean) => {
      const g = garden({
        toolkits: [databases, board, PR_BOARD],
        roles: [roleWith("builder", CALLS)],
      });
      scriptUp(g);
      g.choose("databases.maxRunning", 2);
      const tends = [g.wear("builder"), g.wear("builder"), g.wear("builder")];
      const ids: TendyId[] = [];
      for (const tend of tends) ids.push(await placed(g, tend, PROJECT));
      serve(g, ids[1]!, 35122);
      for (const tend of tends.slice(0, 2)) {
        notUpOnce(g, idOf(tend));
        await tend.call("databases.lease", { needs: "db" });
      }
      await look(g, BUILD_LOOK_MS);
      await tends[2]!.call("databases.lease", { needs: "db" });
      await look(g, BUILD_LOOK_MS);
      const word = (): Json =>
        (
          (rowsOn(g, g.home) ?? []).find((one) => rowId(one) === ids[2]) as
            { readonly word?: Json } | undefined
        )?.word ?? null;
      await look(g, IDLE_LOOK_MS);
      const waiting = [
        word(),
        stateOf(await tends[2]!.call("databases.held", {})),
      ];
      await look(g, ASK_AFTER_MS + 2 * MINUTE);
      const asked = g
        .record()
        .mails.some(
          (one) =>
            ids.indexOf(one.to) !== 2 &&
            one.body.includes("is waiting for a database"),
        );
      await tends[0]!.call("databases.release", {});
      notUpOnce(g, ids[2]!);
      if (failing)
        g.world.processes.scriptOnce(
          "supabase",
          ["start"],
          ends(
            1,
            "",
            "Applying migration 1.sql...\nERROR: the shelf table is missing\n",
          ),
        );
      await look(g, BUILD_LOOK_MS);
      await look(g, BUILD_LOOK_MS);
      await look(g, IDLE_LOOK_MS);
      return [waiting, asked, word()];
    };
    expect([await run(false), await run(true)]).toEqual([
      [["Waiting for room: 2 of 2 are running", "building"], true, "ready"],
      [
        ["Waiting for room: 2 of 2 are running", "building"],
        true,
        "Applying migration 1.sql...\nERROR: the shelf table is missing",
      ],
    ] as never);
  });

  test("a port clash moves it to another block and builds there", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    serve(g, tendy, 35122);
    notUpOnce(g, tendy);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "supabase",
      ["start"],
      ends(
        1,
        "",
        "failed to start docker container: Bind for 0.0.0.0:35022 failed: port is already allocated\n",
      ),
    );
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
    expect(await read(g, `${workdirOf(tendy)}/supabase/config.toml`)).toContain(
      "port = 35122",
    );
    const starts = g.world.processes
      .ran()
      .filter((one) => one.args[0] === "start" || one.args[0] === "rm");
    expect(
      starts.map((one) => (one.args[0] === "start" ? "start" : "down")),
    ).toEqual(["start", "down", "start"]);
  });

  test("a failed start is failed with the database's own lines, is taken down, and its Tendy is told once", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    const logs = [
      "2026-10-16 01:50:00.000 UTC [1] LOG:  starting PostgreSQL 17.6",
      '2026-10-16 01:50:00.500 UTC [88] postgres@postgres ERROR:  relation "x" does not exist at character 15',
      "2026-10-16 01:50:01.000 UTC [1] FATAL:  could not map anonymous shared memory: Cannot allocate memory",
    ].join("\n");
    g.world.processes.scriptArgs("docker", ["logs"], ends(0, "", logs));
    g.world.processes.scriptArgs(
      "supabase",
      ["start"],
      ends(
        1,
        "",
        "WARNING: something\nsupabase_db_x container is not running: exited\nTry rerunning the command with --debug to troubleshoot the error.\n",
      ),
    );
    await tend.call("databases.lease", { needs: "db" });
    const before = ranCount(g);
    await look(g, BUILD_LOOK_MS);
    const held = leaseOf(await tend.call("databases.held", {})) as {
      readonly kind: string;
      readonly why: string;
    };
    expect(held.kind).toBe("failed");
    expect(held.why).toBe(
      "the database said: 2026-10-16 01:50:01.000 UTC [1] FATAL:  could not map anonymous shared memory: Cannot allocate memory",
    );
    expect(argsSince(g, before).slice(-takenDown(tendy).length)).toEqual(
      takenDown(tendy),
    );
    await look(g, BUILD_LOOK_MS * 3);
    const told = mailsTo(g, tendy);
    expect(told.length).toBe(1);
    expect(told[0]).toContain(
      "Your database could not be built: the database said:",
    );
  });

  test("a failed start with no database lines is failed with the CLI's own error", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptArgs(
      "supabase",
      ["start"],
      ends(
        1,
        "",
        'Applying migration 20260101000000_init.sql...\nERROR: syntax error at or near "tabel" (SQLSTATE 42601)\n',
      ),
    );
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    const held = leaseOf(await tend.call("databases.held", {})) as {
      readonly why: string;
    };
    expect(held.why).toBe(
      'Applying migration 20260101000000_init.sql...\nERROR: syntax error at or near "tabel" (SQLSTATE 42601)',
    );
  });

  test("a template the config names is copied beside the folder, and never one reached through a link", async () => {
    const templated = `${CONFIG}\n[auth.email.template.invite]\ncontent_path = "./templates/invite.html"\n\n[auth.email.template.recovery]\ncontent_path = "./linked/secret.html"\n`;
    const { g, tend, tendy } = await withBuilder({
      ...PROJECT,
      "config.toml": templated,
    });
    await g.world.files.writeAtomic(
      `${worktreeOf(tendy)}/templates/invite.html`,
      encoded("<p>come in</p>"),
    );
    await g.world.files.writeAtomic(
      "/elsewhere/secret.html",
      encoded("not yours"),
    );
    await g.world.files.symlink("/elsewhere", `${worktreeOf(tendy)}/linked`);
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
    expect(await read(g, `${workdirOf(tendy)}/templates/invite.html`)).toBe(
      "<p>come in</p>",
    );
    expect(
      (await g.world.files.kind(`${workdirOf(tendy)}/linked/secret.html`)).kind,
    ).toBe("missing");
  });

  test("a start that does not finish within its limit is stopped: the lease is failed saying so, taken down, and its Tendy is told once", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptArgs("docker", ["logs"], RUNS);
    g.world.processes.scriptOnce("supabase", ["start"], RUNS);
    await tend.call("databases.lease", { needs: "db" });
    await g.advance(BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
    const before = ranCount(g);
    await look(g, START_LIMIT_MS);
    const held = leaseOf(await tend.call("databases.held", {})) as {
      readonly kind: string;
      readonly why: string;
    };
    expect([held.kind, held.why]).toEqual([
      "failed",
      "supabase start did not finish within 15 min, so it was stopped",
    ]);
    expect(argsSince(g, before)).toEqual(takenDown(tendy));
    expect(g.world.processes.live()).toEqual([]);
    await look(g, BUILD_LOOK_MS * 3);
    expect(mailsTo(g, tendy).length).toBe(1);
  });

  test("a digest changed during the build is not ready: what was built is taken down and it builds again", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptArgs("supabase", ["start"], RUNS);
    await tend.call("databases.lease", { needs: "db" });
    await g.advance(BUILD_LOOK_MS);
    await writeProject(g, tendy, {
      "migrations/20260101000000_init.sql": "create table orders (id uuid);",
    });
    expect(stateOf(await tend.call("databases.lease", { needs: "db" }))).toBe(
      "building",
    );
    const cut = ranCount(g);
    g.world.processes.scriptArgs("supabase", ["start"], ends(0, "", ""));
    await g.acted();
    expect(argsSince(g, cut)).toEqual([
      ...builtUp(tendy, "db").slice(5, -2),
      ...takenDown(tendy),
    ]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
    expect(mailsTo(g, tendy)).toEqual([]);
    const before = ranCount(g);
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual(builtUp(tendy, "db"));
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
    expect(
      await read(
        g,
        `${workdirOf(tendy)}/supabase/migrations/20260101000000_init.sql`,
      ),
    ).toBe("create table orders (id uuid);");
  });

  test("a build interrupted before status cannot claim a previous stack as its own", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    g.world.processes.scriptOnce("supabase", ["status"], RUNS);
    await tend.call("databases.lease", { needs: "db" });
    await g.advance(BUILD_LOOK_MS);
    g.restart();
    notUpOnce(g, tendy);
    const before = ranCount(g);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual([
      ...takenDown(tendy),
      ...builtUp(tendy, "db"),
    ]);
  });

  test("a build cut off before start confirmed the migrations starts clean on the next look", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce("supabase", ["start"], RUNS);
    await tend.call("databases.lease", { needs: "db" });
    await g.advance(BUILD_LOOK_MS);
    g.restart();
    notUpOnce(g, tendy);
    const before = ranCount(g);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual([
      ...takenDown(tendy),
      ...builtUp(tendy, "db"),
    ]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });
});

describe("taken back when unused", () => {
  const IDLE_LIMIT = 3 * IDLE_LOOK_MS;

  const idleReady = async () => {
    const planting = await readyOne("db");
    planting.g.choose("databases.idleLimit", IDLE_LIMIT);
    return planting;
  };

  const probe = (tendy: string): readonly string[] => [
    "docker",
    "exec",
    `supabase_db_${projectOf(tendy)}`,
    "psql",
    "-X",
    "-U",
    "postgres",
    "-d",
    "template1",
    "-tA",
    "-c",
    "select xact_commit + xact_rollback, numbackends from pg_stat_database where datname = 'postgres'",
  ];

  test("counters still for the limit, with the Tendy at rest, stop it keeping its data", async () => {
    const { g, tend, tendy } = await idleReady();
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    const before = ranCount(g);
    await look(g, IDLE_LIMIT + IDLE_LOOK_MS);
    const ran = argsSince(g, before);
    expect(ran[0]).toEqual(probe(tendy));
    expect(ran.at(-1)).toEqual([
      "supabase",
      "stop",
      "--workdir",
      workdirOf(tendy),
    ]);
    expect(ran.some((one) => one.includes("rm"))).toBe(false);
    const held = leaseOf(await tend.call("databases.held", {})) as {
      readonly kind: string;
      readonly unusedFor: number;
    };
    expect([
      held.kind,
      held.unusedFor >= IDLE_LIMIT,
      held.unusedFor < IDLE_LIMIT + IDLE_LOOK_MS,
    ]).toEqual(["stopped", true, true]);
    expect(mailsTo(g, tendy).length).toBe(1);
  });

  test("a Tendy that stalled owing its result is at rest, so counters still for the limit stop its database", async () => {
    const { g, tend, tendy } = await idleReady();
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    const entry = g.roster.roster().entries.find((one) => one.id === tendy)!;
    g.roster.put({
      ...entry,
      state: {
        kind: "missed",
        owes: "garden.leaveResult",
        owedTo: "Yarrow",
        failure: "it went idle again with no result after its reminder",
        at: "2026-12-14T09:00:00.000Z" as never,
      },
    });
    await look(g, IDLE_LIMIT + IDLE_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("stopped");
  });

  test("counters that moved, open connections, a working Tendy or a failed read keep it", async () => {
    const kept = async (
      arrange: (g: Planted, tendy: TendyId) => void,
    ): Promise<Json> => {
      const { g, tend, tendy } = await idleReady();
      g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
      arrange(g, tendy);
      await look(g, IDLE_LIMIT + IDLE_LOOK_MS);
      return stateOf(await tend.call("databases.held", {}));
    };
    const moving = (g: Planted): void => {
      ["10|0\n", "11|0\n", "12|0\n", "13|0\n"].forEach((said) =>
        g.world.processes.scriptOnce("docker", ["exec"], ends(0, said, "")),
      );
    };
    const connected = (g: Planted): void =>
      g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|1\n", ""));
    const working = (g: Planted, tendy: TendyId): void => {
      const entry = g.roster.roster().entries.find((one) => one.id === tendy)!;
      g.roster.put({
        ...entry,
        state: { kind: "working", verb: "testing", silentFor: null },
      });
    };
    const failing = (g: Planted): void =>
      g.world.processes.scriptArgs(
        "docker",
        ["exec"],
        ends(1, "", "Error response from daemon: container is not running\n"),
      );
    expect([
      await kept(moving),
      await kept(connected),
      await kept(working),
      await kept(failing),
    ]).toEqual(["ready", "ready", "ready", "ready"]);
  });

  test("a counter read that does not answer within its limit is stopped and counts as used, and the next look reads again", async () => {
    const { g, tend, tendy } = await idleReady();
    g.world.processes.scriptOnce("docker", ["exec"], RUNS);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    const before = ranCount(g);
    await g.advance(IDLE_LOOK_MS);
    await look(g, ANSWER_LIMIT_MS);
    await look(g, IDLE_LIMIT - IDLE_LOOK_MS);
    const reads = argsSince(g, before);
    expect([
      reads[0],
      reads.length > 1,
      reads.every((one) => one[1] === "exec" || one[1] === "ps"),
    ]).toEqual([probe(tendy), true, true]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("a stop that does not finish within its limit is stopped: the database stays ready and the next look tries again", async () => {
    const { g, tend, tendy } = await idleReady();
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    g.world.processes.scriptOnce("supabase", ["stop"], RUNS);
    const before = ranCount(g);
    await g.advance(IDLE_LIMIT + IDLE_LOOK_MS);
    await look(g, STOP_LIMIT_MS);
    await look(g, IDLE_LOOK_MS);
    expect(await outcomes(g)).toContain(
      "supabase stop did not finish within 3 min, so it was stopped",
    );
    expect(argsSince(g, before).filter((one) => one[1] === "stop")).toEqual([
      ["supabase", "stop", "--workdir", workdirOf(tendy)],
      ["supabase", "stop", "--workdir", workdirOf(tendy)],
    ]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("stopped");
  });

  test("asking again starts it with its data, without a rebuild", async () => {
    const { g, tend, tendy } = await idleReady();
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    await look(g, IDLE_LIMIT + IDLE_LOOK_MS);
    expect(stateOf(await tend.call("databases.lease", { needs: "db" }))).toBe(
      "building",
    );
    const before = ranCount(g);
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    const [status, , , ...restart] = builtUp(tendy, "db");
    expect(argsSince(g, before)).toEqual([
      status!,
      [
        "docker",
        "container",
        "ls",
        "-q",
        "--filter",
        `label=com.supabase.cli.project=${projectOf(tendy)}`,
      ],
      ["docker", ...volumes(tendy)],
      ...restart.slice(0, -2),
      restart.at(-1)!,
    ]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });
});

describe("release and ended", () => {
  test("release removes it: stopped without a backup, its containers, volumes and network removed, its folder and record gone, its block free", async () => {
    const { g, tend, tendy } = await readyOne("db");
    expect(stateOf(await tend.call("databases.release", {}))).toBe("leaving");
    const before = ranCount(g);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual(takenDown(tendy));
    expect((await g.world.files.kind(workdirOf(tendy))).kind).toBe("missing");
    expect(stateOf(await tend.call("databases.held", {}))).toBe("none");
    const other = g.wear("builder");
    const next = await placed(g, other, PROJECT);
    notUpOnce(g, next);
    await other.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(await read(g, `${workdirOf(next)}/supabase/config.toml`)).toContain(
      "port = 35022",
    );
  });

  test("a removal that does not finish within its limit is stopped and tried again a minute later, and a release while it runs starts no second one", async () => {
    const { g, tend, tendy } = await readyOne("db");
    g.world.processes.scriptOnce("docker", ["ps"], RUNS);
    await tend.call("databases.release", {});
    const before = ranCount(g);
    await g.advance(BUILD_LOOK_MS);
    expect([
      argsSince(g, before),
      stateOf(await tend.call("databases.held", {})),
    ]).toEqual([[takenDown(tendy)[0]!], "leaving"]);
    await tend.call("databases.release", {});
    await look(g, ANSWER_LIMIT_MS);
    await look(g, BUILD_LOOK_MS);
    expect(await outcomes(g)).toContain(
      "your database could not be removed, and it is tried again in 1 min: docker ps did not finish within 1 min, so it was stopped",
    );
    expect(argsSince(g, before)).toEqual([takenDown(tendy)[0]!]);
    await look(g, ANSWER_LIMIT_MS);
    expect(argsSince(g, before)).toEqual([
      takenDown(tendy)[0]!,
      ...takenDown(tendy),
    ]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("none");
  });

  test("a database that cannot be removed is tried again 1, 2, 4, 8 and 16 min after each failure and then no more: held and its row say why, and releasing it again removes it", async () => {
    const { g, tend, tendy } = await readyOne("db");
    g.world.processes.scriptArgs(
      "docker",
      ["ps"],
      ends(1, "", "Cannot connect to the Docker daemon.\n"),
    );
    await tend.call("databases.release", {});
    const before = ranCount(g);
    const triesAfter = async (ms: number): Promise<number> => {
      await look(g, ms);
      return argsSince(g, before).length;
    };
    const tries = [await triesAfter(BUILD_LOOK_MS)];
    for (const minutes of [1, 2, 4, 8, 16])
      tries.push(
        await triesAfter(minutes * MINUTE - BUILD_LOOK_MS * 3),
        await triesAfter(BUILD_LOOK_MS * 3),
      );
    tries.push(await triesAfter(60 * MINUTE));
    const gaveUp = `it could not be removed after 6 tries, so Tend stopped trying until it is released again: ${takenDown(tendy)[0]!.join(" ")} failed: Cannot connect to the Docker daemon.`;
    const row = rowsOn(g, g.home)!.find((one) => rowId(one) === tendy) as {
      readonly word: string;
      readonly tone: string;
    };
    expect([
      tries,
      leaseOf(await tend.call("databases.held", {})),
      row.word,
      row.tone,
    ]).toEqual([
      [1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6],
      { kind: "failed", needs: "db", why: gaveUp },
      gaveUp,
      "warn",
    ]);
    g.world.processes.scriptArgs("docker", ["ps"], ends(0, "c1\nc2\n", ""));
    expect(stateOf(await tend.call("databases.release", {}))).toBe("leaving");
    await look(g, BUILD_LOOK_MS);
    expect([
      argsSince(g, before).slice(6),
      stateOf(await tend.call("databases.held", {})),
    ]).toEqual([takenDown(tendy), "none"]);
  });

  test("releasing it again while Tend waits to try again tries at once", async () => {
    const { g, tend, tendy } = await readyOne("db");
    g.world.processes.scriptOnce(
      "docker",
      ["ps"],
      ends(1, "", "Cannot connect to the Docker daemon.\n"),
    );
    await tend.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    const before = ranCount(g);
    await look(g, BUILD_LOOK_MS * 3);
    const waited = argsSince(g, before);
    await tend.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    expect([
      waited,
      argsSince(g, before),
      stateOf(await tend.call("databases.held", {})),
    ]).toEqual([[], takenDown(tendy), "none"]);
  });

  test("a database its ended Tendy could not take with it is tried on that one count however many Tendies look, and the person's Release on its row tries again once Tend has stopped", async () => {
    const { g, tendy } = await readyOne("db");
    g.wear("builder");
    const other = g.wear("builder");
    g.world.processes.scriptArgs(
      "docker",
      ["ps"],
      ends(1, "", "Cannot connect to the Docker daemon.\n"),
    );
    const before = ranCount(g);
    await g.leave(tendy, { kind: "person" });
    await look(g, 32 * MINUTE);
    const tried = argsSince(g, before).length;
    await look(g, 60 * MINUTE);
    const row = rowsOn(g, g.home)!.find((one) => rowId(one) === tendy) as {
      readonly word: string;
    };
    expect([tried, argsSince(g, before).length, row.word]).toEqual([
      6,
      6,
      `it could not be removed after 6 tries, so Tend stopped trying until it is released again: ${takenDown(tendy)[0]!.join(" ")} failed: Cannot connect to the Docker daemon.`,
    ]);
    g.world.processes.scriptArgs("docker", ["ps"], ends(0, "c1\nc2\n", ""));
    const byATendy = kindOf(
      await other.call("databases.releaseFor", { tendy }),
    );
    const released = await g.pressOn(g.home, {
      region: RegionId.spelled("databases"),
      at: 0,
      label: "Release",
      tool: "databases.releaseFor",
      input: { tendy },
    });
    await look(g, IDLE_LOOK_MS);
    expect([
      byATendy,
      stateOf(released),
      argsSince(g, before).slice(6),
      rowsOn(g, g.home),
    ]).toEqual(["denied", "leaving", takenDown(tendy), []]);
  });

  test("a Tendy that ends takes its database with it, and leaves nothing behind", async () => {
    const { g, tendy } = await readyOne("db");
    const before = ranCount(g);
    await g.leave(tendy, { kind: "person" });
    expect(argsSince(g, before)).toEqual(takenDown(tendy));
    expect((await g.world.files.kind(workdirOf(tendy))).kind).toBe("missing");
    await look(g, IDLE_LOOK_MS);
    expect(rowsOn(g, g.home)).toEqual([]);
  });

  test("release with nothing held answers none", async () => {
    const { tend } = await withBuilder(PROJECT);
    expect(stateOf(await tend.call("databases.release", {}))).toBe("none");
  });
});

describe("databases.leases", () => {
  test("names each lease's Tendy, what it needs, its state in words and its address once it has one, as it moves through every state", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    const itemOf = (id: string): Row | null =>
      (rowsOn(g, g.home) ?? []).find((one) => rowId(one) === id) ?? null;
    const said = (): Row | null => itemOf(tendy);
    const row = (
      end: string,
      word: string,
      tone: string,
      address: string | null,
      also: Json | null,
    ) => ({
      id: tendy,
      title: "sprout 1",
      end,
      word,
      tone,
      address,
      opens: tendy,
      asks: askedOf("sprout 1"),
      press: releaseOf(tendy),
      also,
      group: "Databases",
      tags: [],
      progress: null,
    });
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce("supabase", ["start"], RUNS);
    await tend.call("databases.lease", { needs: "db" });
    await g.advance(IDLE_LOOK_MS);
    expect(said()).toEqual(
      row("database only", "being built", "plain", null, null),
    );
    g.world.processes.scriptArgs("supabase", ["start"], ends(0, "", ""));
    await g.acted();
    await look(g, IDLE_LOOK_MS);
    expect(said()).toEqual(
      row("database only", "ready", "ok", "127.0.0.1:35022", keepOf(tendy)),
    );
    g.choose("databases.maxRunning", 1);
    const other = g.wear("builder");
    const waiting = await placed(g, other, PROJECT);
    await other.call("databases.lease", { needs: "auth" });
    await look(g, IDLE_LOOK_MS);
    const name = g.roster
      .roster()
      .entries.find((one) => one.id === waiting)!.name;
    expect(itemOf(waiting)).toEqual({
      id: waiting,
      title: name,
      end: "database, API and sign-in",
      word: "Waiting for room: 1 of 1 are running",
      tone: "waits",
      address: null,
      opens: waiting,
      asks: askedOf(name),
      press: releaseOf(waiting),
      also: null,
      group: "Databases",
      tags: [],
      progress: null,
    });
    await other.call("databases.release", {});
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    await look(g, 2 * 3_600_000 + 2 * IDLE_LOOK_MS);
    expect(said()).toEqual(
      row(
        "database only",
        "stopped after 2 h unused",
        "plain",
        null,
        keepOf(tendy),
      ),
    );
    g.world.processes.scriptArgs(
      "supabase",
      ["start"],
      ends(
        1,
        "",
        "Applying migration 20260101000000_init.sql...\nERROR: the migration broke\n",
      ),
    );
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "full" });
    await look(g, IDLE_LOOK_MS);
    expect(said()).toEqual(
      row(
        "database, API, sign-in and realtime",
        "Applying migration 20260101000000_init.sql...\nERROR: the migration broke",
        "warn",
        null,
        null,
      ),
    );
    g.world.processes.scriptOnce("docker", ["ps"], RUNS);
    await tend.call("databases.release", {});
    await g.advance(IDLE_LOOK_MS);
    expect(said()).toEqual(
      row(
        "database, API, sign-in and realtime",
        "being removed",
        "plain",
        null,
        null,
      ),
    );
  });

  test("the list is named Databases, the toolkit's own name", async () => {
    const g = planted([role("builder")]);
    await look(g, IDLE_LOOK_MS);
    const read = g.reading(g.home, "databases.leases", {});
    expect(
      read !== null && read.kind === "read"
        ? (read.value as { readonly from: string }).from
        : null,
    ).toBe("Databases");
  });

  test("Home lists every database, and a garden only those held in its own tree", async () => {
    const g = planted([role("builder")]);
    const [lead, under, apart] = [
      g.wear("builder"),
      g.wear("builder"),
      g.wear("builder"),
    ];
    const ids = [
      await placed(g, lead, PROJECT),
      await placed(g, under, PROJECT),
      await placed(g, apart, PROJECT),
    ];
    const [leadId, underId, apartId] = ids as [TendyId, TendyId, TendyId];
    g.roster.put({
      ...g.roster.roster().entries.find((one) => one.id === underId)!,
      parent: leadId,
    });
    ids.forEach((tendy) => notUpOnce(g, tendy));
    await lead.call("databases.lease", { needs: "db" });
    await under.call("databases.lease", { needs: "db" });
    await look(g, IDLE_LOOK_MS);
    const idsOn = (tendy: TendyId): readonly string[] | null =>
      rowsOn(g, tendy)?.map(rowId) ?? null;
    expect([
      idsOn(g.home),
      idsOn(leadId),
      idsOn(underId),
      idsOn(apartId),
    ]).toEqual([
      [leadId, underId].sort(),
      [leadId, underId].sort(),
      [underId],
      null,
    ]);
  });

  test("a garden in whose tree none is held answers that its list is not here, and Home holding none answers an empty list", async () => {
    const g = planted([role("builder")]);
    const apart = await placed(g, g.wear("builder"), PROJECT);
    await look(g, IDLE_LOOK_MS);
    const valueOn = (tendy: TendyId): Json | null => {
      const read = g.reading(tendy, "databases.leases", {});
      return read === null || read.kind !== "read" ? null : read.value;
    };
    expect([valueOn(g.home), valueOn(apart)]).toEqual([
      {
        from: "Databases",
        groups: [{ name: "Databases", waits: false }],
        items: [],
      },
      { from: "Databases", kind: "not here" },
    ]);
  });

  test("Home, where no role holds a database tool, answers that its list is not here until a garden carries databases for one", async () => {
    const g = planted([roleWith("builder", [])]);
    const valueOn = (): Json | null => {
      const read = g.reading(g.home, "databases.leases", {});
      return read === null || read.kind !== "read" ? null : read.value;
    };
    await look(g, IDLE_LOOK_MS);
    const before = valueOn();
    expect(g.carry(g.home, "builder", "databases").kind).toBe("done");
    await look(g, IDLE_LOOK_MS);
    expect([before, valueOn()]).toEqual([
      { from: "Databases", kind: "not here" },
      {
        from: "Databases",
        groups: [{ name: "Databases", waits: false }],
        items: [],
      },
    ]);
  });
});

describe("databases.keep", () => {
  const IDLE_LIMIT = 3 * IDLE_LOOK_MS;

  const idle = async () => {
    const planting = await readyOne("db");
    planting.g.choose("databases.idleLimit", IDLE_LIMIT);
    planting.g.world.processes.scriptArgs(
      "docker",
      ["exec"],
      ends(0, "42|0\n", ""),
    );
    return planting;
  };

  const rowOf = (g: Planted, tendy: TendyId): Row | null =>
    (rowsOn(g, g.home) ?? []).find((one) => rowId(one) === tendy) ?? null;

  test("the person's Keep on a row stops the idle take-back for that one database, the row says it is kept, and Stop keeping lets the next look stop it", async () => {
    const { g, tend, tendy } = await idle();
    await look(g, IDLE_LOOK_MS);
    const keeping = await g.pressOn(g.home, {
      region: RegionId.spelled("databases"),
      at: 1,
      label: "Keep",
      tool: "databases.keep",
      input: { tendy, kept: true },
    });
    await look(g, IDLE_LIMIT + IDLE_LOOK_MS);
    const kept = stateOf(await tend.call("databases.held", {}));
    const row = rowOf(g, tendy) as {
      readonly end: string;
      readonly also: Json;
    };
    const unkeeping = await g.pressOn(g.home, {
      region: RegionId.spelled("databases"),
      at: 1,
      label: "Stop keeping",
      tool: "databases.keep",
      input: { tendy, kept: false },
    });
    await look(g, IDLE_LOOK_MS);
    expect([keeping, kept, row.end, row.also]).toEqual([
      { kind: "done", done: { tendy, kept: true } },
      "ready",
      "database only; kept, so it is not stopped when unused",
      unkeepOf(tendy),
    ]);
    expect([
      unkeeping,
      stateOf(await tend.call("databases.held", {})),
      (rowOf(g, tendy) as { readonly end: string }).end,
    ]).toEqual([
      { kind: "done", done: { tendy, kept: false } },
      "stopped",
      "database only",
    ]);
  });

  test("a Tendy's keep does what the press does for its own database, and a Tendy that holds none is told so", async () => {
    const { g, tend, tendy } = await idle();
    const own = await tend.call("databases.keep", { tendy, kept: true });
    await look(g, IDLE_LIMIT + IDLE_LOOK_MS);
    const apart = g.wear("builder");
    const apartId = await placed(g, apart, PROJECT);
    const none = await apart.call("databases.keep", {
      tendy: apartId,
      kept: true,
    });
    const name = g.roster
      .roster()
      .entries.find((one) => one.id === apartId)!.name;
    expect([
      own,
      stateOf(await tend.call("databases.held", {})),
      kindOf(none),
      why(none),
    ]).toEqual([
      { kind: "done", done: { tendy, kept: true } },
      "ready",
      "invalid",
      `${name} holds no database you can see, so none was kept`,
    ]);
  });

  test("a Tendy cannot keep or stop keeping a database it does not hold, even one in its own garden, and the person's press still can", async () => {
    const { g, tendy } = await idle();
    const sibling = g.wear("builder");
    const siblingId = await placed(g, sibling, PROJECT);
    const siblingName = g.roster
      .roster()
      .entries.find((one) => one.id === siblingId)!.name;
    const name = g.roster
      .roster()
      .entries.find((one) => one.id === tendy)!.name;
    const keeping = await sibling.call("databases.keep", { tendy, kept: true });
    const unkeeping = await sibling.call("databases.keep", {
      tendy,
      kept: false,
    });
    await look(g, IDLE_LOOK_MS);
    const row = rowOf(g, tendy) as { readonly end: string };
    const pressed = await g.pressOn(g.home, {
      region: RegionId.spelled("databases"),
      at: 1,
      label: "Keep",
      tool: "databases.keep",
      input: { tendy, kept: true },
    });
    expect([
      kindOf(keeping),
      why(keeping),
      why(unkeeping),
      row.end,
      kindOf(pressed),
    ]).toEqual([
      "denied",
      `${siblingName} keeps only its own database, and ${name}'s is not its own, so it was not kept: the person keeps any database with Keep on its row in Databases.`,
      `${siblingName} keeps only its own database, and ${name}'s is not its own, so it is kept as it was: the person stops keeping any database with Stop keeping on its row in Databases.`,
      "database only",
      "done",
    ]);
  });

  test("a database waiting for room says how many of those running are kept, so the person sees where room can come from", async () => {
    const { g, tend, tendy } = await readyOne("db");
    await tend.call("databases.keep", { tendy, kept: true });
    g.choose("databases.maxRunning", 1);
    const other = g.wear("builder");
    const waiting = await placed(g, other, PROJECT);
    await other.call("databases.lease", { needs: "db" });
    await look(g, IDLE_LOOK_MS);
    expect((rowOf(g, waiting) as { readonly word: string }).word).toBe(
      "Waiting for room: 1 of 1 are running, 1 of them kept",
    );
  });
});

describe("databases.releaseFor", () => {
  test("the person's Release on a row removes that Tendy's database, as its own release would, and tells it nothing", async () => {
    const { g, tendy } = await readyOne("db");
    await look(g, IDLE_LOOK_MS);
    const mailed = mailsTo(g, tendy).length;
    const answer = await g.pressOn(g.home, {
      region: RegionId.spelled("databases"),
      at: 0,
      label: "Release",
      tool: "databases.releaseFor",
      input: { tendy },
    });
    expect(stateOf(answer)).toBe("leaving");
    const before = ranCount(g);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual(takenDown(tendy));
    await look(g, IDLE_LOOK_MS);
    expect([rowsOn(g, g.home), mailsTo(g, tendy).length]).toEqual([[], mailed]);
  });

  test("a Tendy is refused it, even for its own, and its database is kept: its own release is databases.release", async () => {
    const { tend, tendy } = await readyOne("db");
    const answer = await tend.call("databases.releaseFor", { tendy });
    expect([
      kindOf(answer),
      why(answer),
      stateOf(await tend.call("databases.held", {})),
    ]).toEqual([
      "denied",
      "databases.releaseFor is the person's Release press on a database's row, or the Gardener's answer for a Tendy in its garden; a Tendy gives its own back with databases.release",
      "ready",
    ]);
  });

  test("a press a Tendy drew acts as that Tendy: its Release, Keep and Still using on a database outside its garden are refused and the database stays as it was, while the row's own Release still releases it", async () => {
    const { g, tend, tendy } = await readyOne("db");
    const drawer = g.wear("builder");
    const presses: readonly {
      readonly label: string;
      readonly tool: string;
      readonly input: Json;
    }[] = [
      { label: "Release", tool: "databases.releaseFor", input: { tendy } },
      { label: "Keep", tool: "databases.keep", input: { tendy, kept: true } },
      { label: "Still using", tool: "databases.using", input: { tendy } },
    ];
    await drawer.draw(
      RegionId.spelled("canvas"),
      {
        kind: "stack",
        items: presses.map((one) => ({
          kind: "press",
          ...one,
          open: [],
          glyph: null,
        })),
      },
      "own",
    );
    const pressed: string[] = [];
    for (const [at, one] of presses.entries())
      pressed.push(
        kindOf(
          await g.pressOn(idOf(drawer), {
            region: RegionId.spelled("canvas"),
            at,
            ...one,
          }),
        ),
      );
    await look(g, IDLE_LOOK_MS);
    const row = rowsOn(g, g.home)!.find((one) => rowId(one) === tendy) as {
      readonly also: { readonly label: string };
    };
    expect([
      pressed,
      stateOf(await tend.call("databases.held", {})),
      row.also.label,
    ]).toEqual([["denied", "denied", "denied"], "ready", "Keep"]);
    const released = await g.pressOn(g.home, {
      region: RegionId.spelled("databases"),
      at: 0,
      label: "Release",
      tool: "databases.releaseFor",
      input: { tendy },
    });
    expect(stateOf(released)).toBe("leaving");
  });

  test("a press the Gardener drew for a Tendy in its garden acts as that Gardener: its Still using keeps the database and its Release releases it", async () => {
    const { g, tend, tendy } = await readyOne("db");
    const drawer = g.wear("builder");
    g.roster.put({
      ...g.roster.roster().entries.find((one) => one.id === tendy)!,
      parent: idOf(drawer),
    });
    const presses: readonly {
      readonly label: string;
      readonly tool: string;
      readonly input: Json;
    }[] = [
      { label: "Still using", tool: "databases.using", input: { tendy } },
      { label: "Release", tool: "databases.releaseFor", input: { tendy } },
    ];
    await drawer.draw(
      RegionId.spelled("canvas"),
      {
        kind: "stack",
        items: presses.map((one) => ({
          kind: "press",
          ...one,
          open: [],
          glyph: null,
        })),
      },
      "own",
    );
    const used = kindOf(
      await g.pressOn(idOf(drawer), {
        region: RegionId.spelled("canvas"),
        at: 0,
        ...presses[0]!,
      }),
    );
    const released = await g.pressOn(idOf(drawer), {
      region: RegionId.spelled("canvas"),
      at: 1,
      ...presses[1]!,
    });
    expect([
      used,
      stateOf(released),
      stateOf(await tend.call("databases.held", {})),
    ]).toEqual(["done", "leaving", "leaving"]);
  });

  test("naming a Tendy that holds no database answers none, and naming none on the roster is refused", async () => {
    const { g, tendy } = await withBuilder(PROJECT);
    const person = g.press(g.home);
    expect(stateOf(await person.call("databases.releaseFor", { tendy }))).toBe(
      "none",
    );
    const unknown = await person.call("databases.releaseFor", {
      tendy: "t-nobody",
    });
    expect([kindOf(unknown), why(unknown)]).toEqual([
      "invalid",
      "t-nobody is no Tendy on the roster, so no database was released",
    ]);
  });
});

describe("where a database is kept", () => {
  const startedIn = (g: Planted): readonly string[] =>
    g.world.processes
      .ran()
      .filter((one) => one.args[0] === "start")
      .map((one) => one.args[one.args.indexOf("--workdir") + 1]!);

  test("with nothing set, a Tendy's database is built in a folder of its own inside the toolkit's folder on its machine", async () => {
    const { g, tend, tendy } = await readyOne("db");
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
    expect(startedIn(g)).toEqual([`/machines/mac/toolkits/databases/${tendy}`]);
  });

  test("two Tendies get two folders", async () => {
    const g = planted([role("builder")]);
    const first = g.wear("builder");
    const second = g.wear("builder");
    const tendies = [
      await placed(g, first, PROJECT),
      await placed(g, second, PROJECT),
    ];
    tendies.forEach((tendy) => notUpOnce(g, tendy));
    await first.call("databases.lease", { needs: "db" });
    await second.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect([...startedIn(g)].sort()).toEqual(
      tendies
        .map((tendy) => `/machines/mac/toolkits/databases/${tendy}`)
        .sort(),
    );
  });

  test("on a far machine the folder is that machine's own, with nothing heard from Home", async () => {
    const g = planted([role("builder")]);
    const worn = g.wear("builder");
    const tendy = await placed(g, worn, PROJECT);
    g.roster.put({
      ...g.roster.roster().entries.find((one) => one.id === tendy)!,
      machine: "devbox" as never,
    });
    const far = g.tendOf(tendy);
    g.world.processes.scriptOnce(
      "supabase",
      [
        "status",
        "-o",
        "json",
        "--workdir",
        `/machines/devbox/toolkits/databases/${tendy}`,
      ],
      ends(1, "", "supabase start is not running.\n"),
    );
    await far.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await far.call("databases.held", {})),
      startedIn(g),
    ]).toEqual(["ready", [`/machines/devbox/toolkits/databases/${tendy}`]]);
  });

  test("a database built under a folder chosen before is still reached there", async () => {
    const chosen = (tendy: string): string => `/chosen/${tendy}`;
    const before = defineToolkit({
      id: "databases",
      name: "Databases",
      needs: "Needs nothing beside it.",
      settings: [],
      secrets: [],
      tools: {
        lease: {
          says: "Keeps a lease as an older Tend kept it.",
          input: { needs: "string" },
          onlyReads: false,
          calledBy: "anyone",
          call: async (tend, input) => {
            const tendy = idOf(tend);
            const kept: Json = {
              [tendy]: {
                tendy,
                needs: input.needs,
                wanted: "older",
                built: {
                  digest: "older",
                  needs: input.needs,
                  seeded: null,
                  login: firstToken,
                },
                block: 7,
                workdir: chosen(tendy),
                envFile: null,
                usedAt: 0,
                kept: false,
                state: { kind: "stopped", unusedFor: 7_200_000 },
              },
            };
            await tend.store.update("leases", () => kept);
            return done("kept", true);
          },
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
    const g = garden({
      toolkits: [before, board, PR_BOARD],
      roles: [
        defineRole({
          id: "builder",
          tools: ["databases.lease"],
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
        }),
      ],
    });
    scriptUp(g);
    const tend = g.wear("builder");
    const tendy = await placed(g, tend, PROJECT);
    await tend.call("databases.lease", { needs: "db" });
    g.swap({ kind: "toolkit", toolkit: databases });
    g.swap({ kind: "role", role: role("builder") });
    g.world.processes.scriptOnce(
      "supabase",
      ["status", "-o", "json", "--workdir", chosen(tendy)],
      ends(1, "", "supabase start is not running.\n"),
    );
    serve(g, tendy, 35722);
    g.world.processes.scriptArgs(
      "supabase",
      ["status", "-o", "json", "--workdir", chosen(tendy)],
      ends(0, STATUS.replace("35022", "35722"), ""),
    );
    await g.tendOf(tendy).call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await g.tendOf(tendy).call("databases.held", {})),
      startedIn(g),
    ]).toEqual(["ready", [chosen(tendy)]]);
  });
});

describe("what a machine lacks", () => {
  const failedWith = async (
    g: Planted,
    tend: Tend,
    tendy: TendyId,
  ): Promise<readonly [string, readonly string[]]> => {
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    const held = leaseOf(await tend.call("databases.held", {})) as {
      readonly kind: string;
      readonly why: string;
    };
    await look(g, BUILD_LOOK_MS);
    return [held.kind === "failed" ? held.why : held.kind, mailsTo(g, tendy)];
  };

  const askThePerson =
    "Ask the person with messages.ask to mend this on mac, then ask again with databases.lease. Never start, stop or reconfigure a database stack yourself, and never use the repository's shared one.";

  test("no Supabase program on the machine is said by name and machine, nothing is taken down, and the Tendy is told to ask the person", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    g.choose("databases.cli", "supabase-elsewhere");
    const [held, told] = await failedWith(g, tend, tendy);
    const words =
      "the Supabase program supabase-elsewhere is not installed on mac, or databases.cli names the wrong program, so no database can be built there";
    expect([held, told]).toEqual([
      words,
      [`Your database could not be built: ${words}\n\n${askThePerson}`],
    ]);
    expect(
      g.world.processes.ran().filter((one) => one.args.includes("rm")),
    ).toEqual([]);
  });

  test("no container runtime answering is said by machine, and the Tendy is told to ask the person", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptArgs(
      "supabase",
      ["start"],
      ends(
        1,
        "",
        "failed to inspect service: Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?\n",
      ),
    );
    const [held, told] = await failedWith(g, tend, tendy);
    const words =
      "no container runtime answers on mac: Docker, or the runtime Supabase builds with, is not installed or not running there, so no database can be built";
    expect([held, told]).toEqual([
      words,
      [`Your database could not be built: ${words}\n\n${askThePerson}`],
    ]);
  });

  test("no room left on the machine's disk is said by machine, and the Tendy is told to ask the person", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptArgs(
      "supabase",
      ["start"],
      ends(
        1,
        "",
        "failed to create docker volume: write /var/lib/docker/volumes: no space left on device\n",
      ),
    );
    const [held, told] = await failedWith(g, tend, tendy);
    const words =
      "mac has no room left on its disk, so no database can be built there";
    expect([held, told]).toEqual([
      words,
      [`Your database could not be built: ${words}\n\n${askThePerson}`],
    ]);
  });

  test("the database's own disk-full line, in any letter case, and a runtime that refuses in other case are said as the machine's", async () => {
    const said = async (line: string): Promise<string> => {
      const { g, tend, tendy } = await withBuilder(PROJECT);
      notUpOnce(g, tendy);
      g.world.processes.scriptArgs("supabase", ["start"], ends(1, "", line));
      return (await failedWith(g, tend, tendy))[0];
    };
    expect([
      await said(
        'ERROR: could not extend file "base/5/16384": No space left on device\n',
      ),
      await said("FAILED TO CREATE VOLUME: NO SPACE LEFT ON DEVICE\n"),
      await said(
        "error: cannot connect to the docker daemon at unix:///var/run/docker.sock\n",
      ),
      await said(
        "ERROR DURING CONNECT: this error may indicate that the docker daemon is not running\n",
      ),
    ]).toEqual([
      "mac has no room left on its disk, so no database can be built there",
      "mac has no room left on its disk, so no database can be built there",
      "no container runtime answers on mac: Docker, or the runtime Supabase builds with, is not installed or not running there, so no database can be built",
      "no container runtime answers on mac: Docker, or the runtime Supabase builds with, is not installed or not running there, so no database can be built",
    ]);
  });

  test("a container runtime the daemon's user may not use is said as the machine's, and the Tendy is told to ask the person", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    notUpOnce(g, tendy);
    g.world.processes.scriptArgs(
      "supabase",
      ["start"],
      ends(
        1,
        "",
        "failed to inspect service: permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock\n",
      ),
    );
    const [held, told] = await failedWith(g, tend, tendy);
    const words =
      "Tend's user on mac may not use the container runtime there, so no database can be built: a person gives it that right";
    expect([held, told]).toEqual([
      words,
      [`Your database could not be built: ${words}\n\n${askThePerson}`],
    ]);
  });

  test("the Databases row shows what the machine lacks, in the same words", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    g.choose("databases.cli", "supabase-elsewhere");
    await failedWith(g, tend, tendy);
    await look(g, IDLE_LOOK_MS);
    const row = rowsOn(g, g.home)!.find((one) => rowId(one) === tendy) as {
      readonly word: string;
      readonly tone: string;
    };
    expect([row.word, row.tone]).toEqual([
      "the Supabase program supabase-elsewhere is not installed on mac, or databases.cli names the wrong program, so no database can be built there",
      "warn",
    ]);
  });
});

describe("two builders sharing room for one database", () => {
  const request = async (who: Tend) =>
    leaseOf(await who.call("databases.lease", { needs: "db" }));
  const held = async (who: Tend) =>
    leaseOf(await who.call("databases.held", {}));

  const outcome = async (g: Planted, who: Tend) => {
    const deadline = g.clock.now() + MINUTE;
    let lease = await held(who);
    while (
      isRecord(lease) &&
      lease.kind === "building" &&
      g.clock.now() < deadline
    ) {
      await look(g, BUILD_LOOK_MS);
      lease = await held(who);
    }
    return lease;
  };

  const address = async (g: Planted, who: Tend) => {
    const lease = await outcome(g, who);
    expect(lease).toMatchObject({ kind: "ready" });
    if (
      !isRecord(lease) ||
      !isRecord(lease.connect) ||
      typeof lease.connect.dbUrl !== "string"
    )
      throw new Error("Ready without a database address");
    return new URL(lease.connect.dbUrl).href;
  };

  const expectWaiting = (lease: Json) => {
    expect(lease).toMatchObject({
      kind: "building",
      waits: { running: 1, most: 1 },
    });
    expect(lease).not.toHaveProperty("connect");
  };

  const waitingBuilder = async (
    g: Planted,
    availability: "after release" | "while stopped",
  ) => {
    const who = g.wear("builder");
    const id = await placed(g, who, PROJECT);
    if (availability === "while stopped") serve(g, id, 35122);
    notUpOnce(g, id);
    return who;
  };

  const waitingForLogin = async (failure: "creation" | "verification") => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    g.choose("databases.maxRunning", 1);
    notUpOnce(g, tendy);
    const recover = loginOutage(g, tendy, failure);
    const next = await waitingBuilder(g, "after release");
    await request(tend);
    const failed = await outcome(g, tend);
    expect(failed).toMatchObject({
      kind: "failed",
      why: expect.stringContaining("databases.lease"),
    });
    expect(failed).not.toHaveProperty("connect");
    expectWaiting(await request(next));
    return { g, owner: tend, next, recover };
  };

  test.each(["creation", "verification"] as const)(
    "after login %s fails, the holder can retry across a restart without another builder taking its place",
    async (failure) => {
      const { g, owner, next, recover } = await waitingForLogin(failure);
      g.restart();
      const first = g.tendOf(idOf(owner));
      const second = g.tendOf(idOf(next));
      await look(g, MINUTE);
      expectWaiting(await held(second));

      const retry = await request(first);
      expect(retry).not.toHaveProperty("connect");
      expectWaiting(await held(second));
      recover();
      const original = await address(g, first);
      expectWaiting(await held(second));
      expect(mailsTo(g, idOf(second)).join(" ")).not.toContain("postgresql://");

      await first.call("databases.release", {});
      expect(await address(g, second)).not.toBe(original);
      expect(await held(first)).toEqual({ kind: "none" });
    },
  );

  test("a builder can give up a failed lease instead of retrying, and the waiting builder gets a connection", async () => {
    const { g, owner, next } = await waitingForLogin("verification");
    await owner.call("databases.release", {});
    await address(g, next);
    expect(await held(owner)).toEqual({ kind: "none" });
  });

  const otherBuilderGetsRoom = async (g: Planted, owner: Tend) => {
    const next = await waitingBuilder(g, "while stopped");
    await request(next);
    const current = await address(g, next);
    expectWaiting(await request(owner));
    await look(g, MINUTE);
    expectWaiting(await held(owner));
    expect(await address(g, next)).toBe(current);
  };

  test("a database stopped for inactivity frees room, and resuming it waits for the new holder", async () => {
    const { g, tend } = await readyOne("db");
    g.choose("databases.maxRunning", 1);
    await leaveIdle(g);
    expect(await held(tend)).toMatchObject({ kind: "stopped" });
    await otherBuilderGetsRoom(g, tend);
  });

  test("a confirmed shutdown frees room even though the former holder still has a failed lease", async () => {
    const { g, tend, tendy } = await readyOne("db");
    g.choose("databases.maxRunning", 1);
    await loseStack(g, tendy);
    expect(await held(tend)).toMatchObject({ kind: "failed" });
    await otherBuilderGetsRoom(g, tend);
  });
});

describe("making room", () => {
  const nameOf = (g: Planted, tendy: TendyId): string =>
    g.roster.roster().entries.find((one) => one.id === tendy)!.name;

  const full = async () => {
    const g = carryingDatabases(
      [
        role("builder"),
        roleWith(
          "lead",
          CALLS.filter((call) => call !== "databases.releaseFor"),
        ),
        gardener,
      ],
      [gardener],
    );
    const holder = g.wear("builder");
    const holderId = await placed(g, holder, PROJECT);
    notUpOnce(g, holderId);
    await holder.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    g.choose("databases.maxRunning", 1);
    const waiting = g.wear("builder");
    const waiterId = await placed(g, waiting, PROJECT);
    await waiting.call("databases.lease", { needs: "db" });
    return { g, holder, holderId, waiting, waiterId };
  };

  const asked = async (g: Planted) => look(g, ASK_AFTER_MS + IDLE_LOOK_MS);

  const leased = async (g: Planted, port = 35022) => {
    const tend = g.wear("builder");
    const tendy = await placed(g, tend, PROJECT);
    serve(g, tendy, port);
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    return { tend, tendy };
  };

  const twoHeld = async () => {
    const g = carryingDatabases([role("builder"), gardener], [gardener]);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    const first = await leased(g);
    await look(g, IDLE_LOOK_MS);
    const second = await leased(g, 35122);
    g.choose("databases.maxRunning", 2);
    return { g, first, second };
  };

  const askingLetters = (g: Planted, tendy: TendyId): number =>
    mailsTo(g, tendy).filter((one) => one.includes("is waiting for a database"))
      .length;

  const askedOfThePerson = (g: Planted, waiter: TendyId): readonly string[] =>
    g
      .record()
      .asks.filter((one) => one.from === waiter && one.askedBy === "proposal")
      .flatMap((one) => questionsOf(one).map((asked) => asked.question));

  const personAsk = (g: Planted, waiter: TendyId): AskId =>
    g
      .record()
      .asks.filter((one) => one.from === waiter && one.askedBy === "proposal")
      .at(-1)!.id;

  const stuck = async () => {
    const room = await full();
    await asked(room.g);
    await room.holder.call("databases.using", { tendy: room.holderId });
    await look(room.g, IDLE_LOOK_MS * 2);
    return room;
  };

  test("room that opens goes to the Tendy that waited longest, not the one that asked last", async () => {
    const { g, holder, waiting, waiterId } = await full();
    await look(g, IDLE_LOOK_MS);
    const later = g.wear("builder");
    await placed(g, later, PROJECT);
    await later.call("databases.lease", { needs: "db" });
    const behind = leaseOf(await later.call("databases.held", {}));
    await holder.call("databases.release", {});
    notUpOnce(g, waiterId);
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect([
      behind,
      stateOf(await waiting.call("databases.held", {})),
      stateOf(await later.call("databases.held", {})),
    ]).toEqual([
      {
        kind: "building",
        needs: "db",
        waits: { running: 1, kept: 0, ahead: 1, most: 1 },
      },
      "ready",
      "building",
    ]);
  });

  test("nobody is asked before the wait is long enough, and then the holder is asked once, its work first", async () => {
    const { g, holderId, waiterId } = await full();
    const before = mailsTo(g, holderId).length;
    await look(g, ASK_AFTER_MS - IDLE_LOOK_MS);
    const early = mailsTo(g, holderId).length;
    await asked(g);
    await look(g, IDLE_LOOK_MS * 3);
    const letters = mailsTo(g, holderId).slice(before);
    expect([early - before, letters.length]).toEqual([0, 1]);
    expect(letters[0]).toContain(
      `${nameOf(g, waiterId)} is waiting for a database`,
    );
    expect(letters[0]).toContain(
      "Only give it back if you are done with it: your work comes first.",
    );
    expect(letters[0]).toContain(`${nameOf(g, g.home)} is asked instead`);
  });

  test("a holder that gives it back makes room for the waiter", async () => {
    const { g, holder, waiting, waiterId } = await full();
    await asked(g);
    await holder.call("databases.release", {});
    notUpOnce(g, waiterId);
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await waiting.call("databases.held", {}))).toBe("ready");
  });

  test("a holder that still uses it keeps it, is not asked again for a while, and the person is asked in the waiter's name whether to release it", async () => {
    const { g, holder, holderId, waiterId } = await full();
    await asked(g);
    const said = await holder.call("databases.using", { tendy: holderId });
    const holderMails = mailsTo(g, holderId).length;
    const waiterMails = mailsTo(g, waiterId).length;
    await look(g, IDLE_LOOK_MS * 2);
    await look(g, SPARED_MS - IDLE_LOOK_MS * 4);
    expect([
      said,
      stateOf(await holder.call("databases.held", {})),
      mailsTo(g, holderId).length - holderMails,
      mailsTo(g, waiterId).length - waiterMails,
    ]).toEqual([
      { kind: "done", done: { tendy: holderId, sparedFor: SPARED_MS } },
      "ready",
      0,
      0,
    ]);
    expect(askedOfThePerson(g, waiterId)).toEqual([
      `${nameOf(g, waiterId)} is waiting for a database, and every one on this machine is in use. Release ${nameOf(g, holderId)}'s? ${nameOf(g, holderId)} was asked once and kept it.`,
    ]);
  });

  test("the person's Release gives the holder's database back and the waiter gets the room", async () => {
    const { g, holder, waiting, waiterId } = await stuck();
    const answered = await g.answer(personAsk(g, waiterId), "Release");
    notUpOnce(g, waiterId);
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect([
      kindOf(answered),
      stateOf(await holder.call("databases.held", {})),
      stateOf(await waiting.call("databases.held", {})),
    ]).toEqual(["done", "none", "ready"]);
  });

  test("the person's Keep leaves the holder its database and the person is not asked again before the holder is", async () => {
    const { g, holder, holderId, waiterId } = await stuck();
    await g.answer(personAsk(g, waiterId), "Keep");
    const asks = askedOfThePerson(g, waiterId).length;
    await look(g, SPARED_MS - IDLE_LOOK_MS * 2);
    expect([
      stateOf(await holder.call("databases.held", {})),
      askedOfThePerson(g, waiterId).length - asks,
      askingLetters(g, holderId),
    ]).toEqual(["ready", 0, 1]);
  });

  test("a holder that does not answer is asked of its Gardener, who can give it back for it, and nothing is taken before", async () => {
    const { g, holder, holderId, waiting, waiterId } = await full();
    await asked(g);
    const gardenerMails = mailsTo(g, g.home).length;
    await look(g, ANSWER_WITHIN_MS);
    const toGardener = mailsTo(g, g.home).slice(gardenerMails);
    const untaken = stateOf(await holder.call("databases.held", {}));
    const released = await g
      .tendOf(g.home)
      .call("databases.releaseFor", { tendy: holderId });
    notUpOnce(g, waiterId);
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect([
      toGardener.length,
      untaken,
      stateOf(released),
      stateOf(await waiting.call("databases.held", {})),
    ]).toEqual([1, "ready", "leaving", "ready"]);
    expect(toGardener[0]).toContain(
      `${nameOf(g, holderId)}, in your garden, did not answer`,
    );
  });

  test("the person's questions are withdrawn when room opens another way, and a waiter asking again is not shown them before its holders are asked", async () => {
    const { g, waiting, waiterId } = await stuck();
    const shown = personAsk(g, waiterId);
    g.choose("databases.maxRunning", 2);
    serve(g, waiterId, 35122);
    notUpOnce(g, waiterId);
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    await look(g, IDLE_LOOK_MS);
    const served = stateOf(await waiting.call("databases.held", {}));
    const withdrawn = kindOf(await g.answer(shown, "Release"));
    await waiting.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    g.choose("databases.maxRunning", 1);
    const asks = askedOfThePerson(g, waiterId).length;
    await waiting.call("databases.lease", { needs: "db" });
    await look(g, IDLE_LOOK_MS * 2);
    expect([
      served,
      withdrawn,
      askedOfThePerson(g, waiterId).length - asks,
    ]).toEqual(["ready", "unknown", 0]);
  });

  test("a holder whose parent cannot give a database back is spared at its silence, and that parent is never asked", async () => {
    const { g, holder, holderId, waiterId } = await full();
    g.roster.put({
      ...g.roster.roster().entries.find((one) => one.id === holderId)!,
      parent: idOf(g.wear("lead")),
    });
    const parentId = g.roster
      .roster()
      .entries.find((one) => one.id === holderId)!.parent!;
    await asked(g);
    await look(g, ANSWER_WITHIN_MS + IDLE_LOOK_MS);
    expect([
      mailsTo(g, parentId).length,
      stateOf(await holder.call("databases.held", {})),
      askedOfThePerson(g, waiterId).length,
    ]).toEqual([0, "ready", 1]);
  });

  test("silence from the holder and its Gardener keeps the database, and the person is asked", async () => {
    const { g, holder, waiterId } = await full();
    await asked(g);
    await look(g, ANSWER_WITHIN_MS * 2 + IDLE_LOOK_MS * 2);
    expect([
      stateOf(await holder.call("databases.held", {})),
      askedOfThePerson(g, waiterId).length,
    ]).toEqual(["ready", 1]);
  });

  test("a kept database is never asked for, and a Tendy outside the holder and its Gardener cannot answer for it", async () => {
    const { g, holder, holderId, waiting, waiterId } = await full();
    const sibling = await waiting.call("databases.using", { tendy: holderId });
    const releasing = await waiting.call("databases.releaseFor", {
      tendy: holderId,
    });
    await holder.call("databases.keep", { tendy: holderId, kept: true });
    const holderMails = mailsTo(g, holderId).length;
    await asked(g);
    expect([
      kindOf(sibling),
      kindOf(releasing),
      mailsTo(g, holderId).length - holderMails,
      askedOfThePerson(g, waiterId).some((one) =>
        one.endsWith(`You kept ${nameOf(g, holderId)}'s database.`),
      ),
    ]).toEqual(["denied", "denied", 0, true]);
  });

  test("with two holders, the one longest without database activity is asked first, and only it", async () => {
    const { g, first, second } = await twoHeld();
    const waiting = g.wear("builder");
    await placed(g, waiting, PROJECT);
    await waiting.call("databases.lease", { needs: "db" });
    await asked(g);
    expect([
      askingLetters(g, first.tendy),
      askingLetters(g, second.tendy),
    ]).toEqual([1, 0]);
  });

  test("a holder asked again after keeping it is spared twice as long", async () => {
    const { g, holder, holderId } = await full();
    await asked(g);
    const once = await holder.call("databases.using", { tendy: holderId });
    await look(g, SPARED_MS + IDLE_LOOK_MS);
    const twice = await holder.call("databases.using", { tendy: holderId });
    expect([once, twice, askingLetters(g, holderId)] as Json).toEqual([
      { kind: "done", done: { tendy: holderId, sparedFor: SPARED_MS } },
      { kind: "done", done: { tendy: holderId, sparedFor: 2 * SPARED_MS } },
      2,
    ]);
  });

  test("an ask left over from a waiter that got its room another way is not carried to the holder's Gardener for the next waiter", async () => {
    const { g, first, second } = await twoHeld();
    const waiting = g.wear("builder");
    const waiterId = await placed(g, waiting, PROJECT);
    await waiting.call("databases.lease", { needs: "db" });
    await asked(g);
    await second.tend.call("databases.release", {});
    serve(g, waiterId, 35122);
    notUpOnce(g, waiterId);
    await look(g, BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    const served = stateOf(await waiting.call("databases.held", {}));
    const gardenerMails = mailsTo(g, g.home).length;
    const next = g.wear("builder");
    await placed(g, next, PROJECT);
    await next.call("databases.lease", { needs: "db" });
    await asked(g);
    expect([
      served,
      mailsTo(g, g.home).length - gardenerMails,
      askingLetters(g, first.tendy),
    ]).toEqual(["ready", 0, 2]);
  });

  test("a waiter ahead whose old database cannot be taken down stops holding back the one behind it within a minute", async () => {
    const { g, first } = await twoHeld();
    g.world.processes.scriptArgs(
      "docker",
      [
        "volume",
        "ls",
        "-q",
        "--filter",
        `label=com.supabase.cli.project=${projectOf(first.tendy)}`,
      ],
      ends(1, "", "cannot list\n"),
    );
    await writeProject(g, first.tendy, {
      "migrations/20260101000000_init.sql": "create table orders (id bigint);",
    });
    await first.tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    const behind = g.wear("builder");
    const behindId = await placed(g, behind, PROJECT);
    await behind.call("databases.lease", { needs: "db" });
    const held = leaseOf(await behind.call("databases.held", {}));
    serve(g, behindId, 35222);
    notUpOnce(g, behindId);
    await look(g, LIVE_WAIT_MS + BUILD_LOOK_MS);
    await look(g, BUILD_LOOK_MS);
    expect([held, stateOf(await behind.call("databases.held", {}))]).toEqual([
      {
        kind: "building",
        needs: "db",
        waits: { running: 1, kept: 0, ahead: 1, most: 2 },
      },
      "ready",
    ]);
  });
});

describe("the settings", () => {
  const refusesOf = (id: string) =>
    databases.settings.find((one) => one.id === id)!.refuses;

  test("say what each accepts: the program by its own words, the count and the length of time by their kind", () => {
    expect([
      refusesOf("databases.cli")("supabase"),
      refusesOf("databases.cli")("/opt/bin/supabase"),
    ]).toEqual([null, null]);
    expect(refusesOf("databases.cli")("  ")).toContain("cannot be empty");
    expect(
      ["databases.maxRunning", "databases.idleLimit"].map(
        (id) => databases.settings.find((one) => one.id === id)!.control,
      ),
    ).toEqual([
      { kind: "count", least: 1, most: 100 },
      { kind: "duration", least: 60_000 },
    ]);
  });

  test("default to the supabase program, eight running and two hours", () => {
    expect(databases.settings.map((one) => [one.id, one.default])).toEqual([
      ["databases.cli", "supabase"],
      ["databases.maxRunning", 8],
      ["databases.idleLimit", 7_200_000],
      [
        "databases.checkout",
        { envFile: "", env: {}, seed: [], seedNeeds: "db", seedRequires: "" },
      ],
    ]);
  });
});

const RECIPE = {
  envFile: ".env",
  env: {
    SUPABASE_DB_URL: "{dbUrl}",
    DB_PORT: "{dbPort}",
    API_URL: "{apiUrl}",
    DB_SSL: "false",
  },
  seed: ["bun", "run", "db:seed"],
  seedNeeds: "auth",
  seedRequires: "node_modules",
};

const ENV_BEFORE = "# mine\nSUPABASE_DB_URL=postgresql://elsewhere\nOTHER=1\n";

const SEED = ["bun", "run", "db:seed"];

const envPathOf = (tendy: string): string => `${worktreeOf(tendy)}/.env`;

const blockFor = (lines: readonly string[]): string =>
  [BLOCK_BEGIN, ...lines, BLOCK_END].join("\n");

const DB_LINES = [
  `SUPABASE_DB_URL=${FIRST_URL}`,
  "DB_PORT=35022",
  "DB_SSL=false",
];

const AUTH_LINES = [
  `SUPABASE_DB_URL=${SECOND_URL}`,
  "DB_PORT=35022",
  "API_URL=http://127.0.0.1:35021",
  "DB_SSL=false",
];

const isMissing = async (g: Planted, path: string): Promise<boolean> =>
  (await g.world.files.kind(path)).kind === "missing";

const seeds = (
  g: Planted,
): readonly {
  readonly program: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: readonly (readonly [string, string])[];
}[] => g.world.processes.ran().filter((one) => one.program === "bun");

const untilSeeding = async (g: Planted): Promise<boolean> => {
  for (let turn = 0; turn < 10_000 && seeds(g).length === 0; turn += 1)
    await Promise.resolve();
  return seeds(g).length > 0;
};

const withRecipe = async (recipe: Json) => {
  const planting = await withBuilder(PROJECT);
  const { g, tendy } = planting;
  g.choose("databases.checkout", recipe);
  g.world.env.set("PATH", "/usr/bin");
  g.world.env.set("HOME", "/home/someone");
  await g.world.files.writeAtomic(envPathOf(tendy), encoded(ENV_BEFORE));
  await g.world.files.writeAtomic(
    `${worktreeOf(tendy)}/node_modules/.keep`,
    encoded(""),
  );
  g.world.processes.scriptArgs(
    "bun",
    ["run", "db:seed"],
    ends(0, "seeded 3 rows\n", ""),
  );
  return planting;
};

const readyWith = async (recipe: Json, needs: "db" | "auth" | "full") => {
  const planting = await withRecipe(recipe);
  notUpOnce(planting.g, planting.tendy);
  await planting.tend.call("databases.lease", { needs });
  await look(planting.g, BUILD_LOOK_MS);
  return planting;
};

const NO_SEED = { ...RECIPE, seed: [] };

describe("the checkout's env file", () => {
  test("a lease that becomes ready has the block at the end of the worktree's file, with the real values, and the letter and held name the file", async () => {
    const { g, tend, tendy } = await readyWith(NO_SEED, "db");
    expect(await read(g, envPathOf(tendy))).toBe(
      `${ENV_BEFORE}${blockFor(DB_LINES)}\n`,
    );
    const held = leaseOf(await tend.call("databases.held", {})) as {
      readonly checkout: Json;
    };
    expect(held.checkout).toEqual({ envFile: envPathOf(tendy), seeded: null });
    await look(g, BUILD_LOOK_MS);
    const told = mailsTo(g, tendy);
    expect(told.length).toBe(1);
    expect(told[0]).toContain(`${envPathOf(tendy)} now points at it`);
    expect(told[0]).not.toContain("seeded");
  });

  test("an auth lease writes the lines that use the API too", async () => {
    const { g, tendy } = await readyWith(NO_SEED, "auth");
    expect(await read(g, envPathOf(tendy))).toBe(
      `${ENV_BEFORE}${blockFor(AUTH_LINES)}\n`,
    );
  });

  test("a file that is not there is made, and removed again with the lease", async () => {
    const { g, tend, tendy } = await withRecipe(NO_SEED);
    await g.world.files.remove(envPathOf(tendy));
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(await read(g, envPathOf(tendy))).toBe(`${blockFor(DB_LINES)}\n`);
    await tend.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    expect(await isMissing(g, envPathOf(tendy))).toBe(true);
  });

  test("an env file that is a link is not written through: the lease is ready and the letter says so", async () => {
    const { g, tend, tendy } = await withRecipe(NO_SEED);
    await g.world.files.remove(envPathOf(tendy));
    await g.world.files.writeAtomic("/elsewhere/.env", encoded("THEIRS=1\n"));
    await g.world.files.symlink("/elsewhere/.env", envPathOf(tendy));
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      await read(g, "/elsewhere/.env"),
      (await g.world.files.kind(envPathOf(tendy))).kind,
    ]).toEqual(["ready", "THEIRS=1\n", "symlink"]);
    await look(g, BUILD_LOOK_MS);
    expect(mailsTo(g, tendy)[0]).toContain(
      `${envPathOf(tendy)} could not be written to point at it: it is a link or passes through one`,
    );
    await tend.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    expect([
      await read(g, "/elsewhere/.env"),
      (await g.world.files.kind(envPathOf(tendy))).kind,
    ]).toEqual(["THEIRS=1\n", "symlink"]);
  });

  test("release takes the block out and leaves the file as it was, byte for byte", async () => {
    const { g, tend, tendy } = await readyWith(NO_SEED, "db");
    await tend.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      await read(g, envPathOf(tendy)),
    ]).toEqual(["none", ENV_BEFORE]);
  });

  test("a file that no longer holds the block is left as it is when the lease is removed, an empty one too", async () => {
    const { g, tend, tendy } = await readyWith(NO_SEED, "db");
    await g.world.files.writeAtomic(envPathOf(tendy), encoded(""));
    await tend.call("databases.release", {});
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      (await g.world.files.kind(envPathOf(tendy))).kind,
    ]).toEqual(["none", "file"]);
  });

  test("a Tendy that ends takes the block out", async () => {
    const { g, tendy } = await readyWith(NO_SEED, "db");
    await g.leave(tendy, { kind: "person" });
    expect(await read(g, envPathOf(tendy))).toBe(ENV_BEFORE);
  });

  test("a rebuild that fails takes the block out, and the letter says why it failed", async () => {
    const { g, tend, tendy } = await readyWith(NO_SEED, "db");
    await writeProject(g, tendy, {
      "migrations/20260101000000_init.sql": "create tabel orders (id int);",
    });
    g.world.processes.scriptArgs(
      "supabase",
      ["start"],
      ends(1, "", 'ERROR: syntax error at or near "tabel"\n'),
    );
    await tend.call("databases.lease", { needs: "db" });
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("failed");
    expect(await read(g, envPathOf(tendy))).toBe(ENV_BEFORE);
  });

  test("a database stopped while unused keeps the block, and starting it again writes the same lines", async () => {
    const { g, tend, tendy } = await readyWith(NO_SEED, "db");
    g.choose("databases.idleLimit", 3 * IDLE_LOOK_MS);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    await look(g, 4 * IDLE_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("stopped");
    expect(await read(g, envPathOf(tendy))).toBe(
      `${ENV_BEFORE}${blockFor(DB_LINES)}\n`,
    );
    await tend.call("databases.lease", { needs: "db" });
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect(await read(g, envPathOf(tendy))).toBe(
      `${ENV_BEFORE}${blockFor(DB_LINES)}\n`,
    );
  });

  test("with no env file chosen, no file is touched", async () => {
    const { g, tend, tendy } = await withRecipe({ ...NO_SEED, envFile: "" });
    await g.world.files.remove(envPathOf(tendy));
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      await isMissing(g, envPathOf(tendy)),
    ]).toEqual(["ready", true]);
    expect(
      (
        leaseOf(await tend.call("databases.held", {})) as {
          readonly checkout: Json;
        }
      ).checkout,
    ).toEqual({ envFile: null, seeded: null });
  });

  test("a file that cannot be written does not fail the lease: the letter says it could not be written and why", async () => {
    const { g, tend, tendy } = await withRecipe({
      ...NO_SEED,
      envFile: "config",
    });
    await g.world.files.createDirAll(`${worktreeOf(tendy)}/config`);
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
    await look(g, BUILD_LOOK_MS);
    expect(mailsTo(g, tendy)[0]).toContain(
      `${worktreeOf(tendy)}/config could not be written to point at it: `,
    );
  });
});

describe("the seed", () => {
  test("a lease that asks for less than the seed needs is refused in words, and nothing is kept or run", async () => {
    const { g, tend } = await withRecipe(RECIPE);
    const answer = await tend.call("databases.lease", { needs: "db" });
    expect([kindOf(answer), why(answer)]).toEqual([
      "invalid",
      "the seed here (bun run db:seed) needs auth: ask with needs auth or full",
    ]);
    expect([
      stateOf(await tend.call("databases.held", {})),
      g.world.processes.ran().length,
    ]).toEqual(["none", 0]);
  });

  test("a worktree without what the seed needs is refused in words, and nothing is kept or run", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    await g.world.files.remove(`${worktreeOf(tendy)}/node_modules`);
    const answer = await tend.call("databases.lease", { needs: "auth" });
    expect([kindOf(answer), why(answer)]).toEqual([
      "invalid",
      `Your worktree ${worktreeOf(tendy)} has no node_modules, which the seed (bun run db:seed) needs. Make it, then ask again.`,
    ]);
    expect([
      stateOf(await tend.call("databases.held", {})),
      g.world.processes.ran().length,
    ]).toEqual(["none", 0]);
  });

  test("runs once after a build from nothing, after the block is written: its words, in the worktree, with the driver's environment and the block's lines", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    g.world.env.set("DOCKER_HOST", "unix:///docker.sock");
    g.world.env.set("DOCKER_CONFIG", "/home/someone/.docker");
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, 0)).toEqual([
      ...builtUp(tendy, "auth"),
      SEED,
      ["docker", ...published(tendy)],
      [
        "docker",
        "exec",
        "-i",
        `supabase_db_${projectOf(tendy)}`,
        "sh",
        "-c",
        LOGIN_CHECK,
      ],
    ]);
    expect(seeds(g)).toEqual([
      {
        program: "bun",
        args: ["run", "db:seed"],
        cwd: worktreeOf(tendy),
        env: [
          ["PATH", "/usr/bin"],
          ["HOME", "/home/someone"],
          ["SUPABASE_DB_URL", SECOND_URL],
          ["DB_PORT", "35022"],
          ["API_URL", "http://127.0.0.1:35021"],
          ["DB_SSL", "false"],
        ],
        stdin: new Uint8Array(),
      } as never,
    ]);
    expect(
      (
        leaseOf(await tend.call("databases.held", {})) as {
          readonly checkout: Json;
        }
      ).checkout,
    ).toEqual({ envFile: envPathOf(tendy), seeded: SEED });
    await look(g, BUILD_LOOK_MS);
    expect(mailsTo(g, tendy)[0]).toContain(
      "It is seeded with bun run db:seed: do not seed it again.",
    );
  });

  test("with no env file chosen, it runs with the driver's environment alone", async () => {
    await readyWith({ ...RECIPE, envFile: "" }, "auth").then(({ g }) =>
      expect(seeds(g).map((one) => one.env)).toEqual([
        [
          ["PATH", "/usr/bin"],
          ["HOME", "/home/someone"],
        ],
      ]),
    );
  });

  test("a seeded volume that disappeared during an idle stop gets its seed on the replacement", async () => {
    const { g, tend, tendy } = await readyWith(RECIPE, "auth");
    g.choose("databases.idleLimit", 3 * IDLE_LOOK_MS);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    await look(g, 4 * IDLE_LOOK_MS);
    await tend.call("databases.lease", { needs: "auth" });
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "docker",
      volumes(tendy),
      ends(0, "other", ""),
    );
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      seeds(g).length,
    ]).toEqual(["ready", 2]);
  });

  test("a short status on resume never removes or reseeds a retained stack, even across restart", async () => {
    const { g, tend } = await readyWith(RECIPE, "auth");
    g.choose("databases.idleLimit", 3 * IDLE_LOOK_MS);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    await look(g, 4 * IDLE_LOOK_MS);
    g.world.processes.scriptOnce(
      "supabase",
      ["status"],
      ends(0, DB_ONLY_2_105, ""),
    );
    const before = ranCount(g);
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
    g.restart();

    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      seeds(g).length,
      argsSince(g, before).some((args) => args.includes("rm")),
    ]).toEqual(["ready", 1, false]);
  });

  test("is not run again for a database started again from stopped, nor for one found ready", async () => {
    const { g, tend, tendy } = await readyWith(RECIPE, "auth");
    expect(stateOf(await tend.call("databases.lease", { needs: "auth" }))).toBe(
      "ready",
    );
    g.choose("databases.idleLimit", 3 * IDLE_LOOK_MS);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "42|0\n", ""));
    await look(g, 4 * IDLE_LOOK_MS);
    expect(stateOf(await tend.call("databases.lease", { needs: "auth" }))).toBe(
      "building",
    );
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect([
      stateOf(await tend.call("databases.held", {})),
      seeds(g).length,
    ]).toEqual(["ready", 1]);
  });

  test("a failed seed reports only the exit status and keeps output and credentials off boards and mail", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    g.world.processes.scriptArgs(
      "bun",
      ["run", "db:seed"],
      ends(1, "postgres://user:example@localhost/db", "service_role=example"),
    );
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    const held = leaseOf(await tend.call("databases.held", {})) as {
      readonly kind: string;
      readonly why: string;
    };
    expect([held.kind, held.why]).toEqual([
      "failed",
      "the seed failed with exit 1",
    ]);
    expect(argsSince(g, 0)).toEqual([
      ...builtUp(tendy, "auth"),
      SEED,
      ...takenDown(tendy),
    ]);
    expect(await read(g, envPathOf(tendy))).toBe(ENV_BEFORE);
    await look(g, BUILD_LOOK_MS);
    expect(mailsTo(g, tendy)).toEqual([
      `Your database could not be built: ${held.why}\n\nFix what it says, then ask again with databases.lease.`,
    ]);
  });

  test("a seed over its limit is stopped: the lease is failed saying so and the database taken down", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    g.world.processes.scriptOnce("bun", ["run"], RUNS);
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "auth" });
    await g.advance(BUILD_LOOK_MS);
    expect(await untilSeeding(g)).toBe(true);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("building");
    const before = ranCount(g);
    await look(g, SEED_LIMIT_MS);
    const held = leaseOf(await tend.call("databases.held", {})) as {
      readonly kind: string;
      readonly why: string;
    };
    expect([held.kind, held.why]).toEqual([
      "failed",
      "the seed did not finish within 10 min, so it was stopped",
    ]);
    expect(argsSince(g, before)).toEqual(takenDown(tendy));
    expect(g.world.processes.live()).toEqual([]);
  });

  test("asking again after a failed seed builds from nothing and seeds again", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    g.world.processes.scriptOnce("bun", ["run"], ends(1, "", "boom\n"));
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "auth" });
    await look(g, BUILD_LOOK_MS);
    expect(stateOf(await tend.call("databases.lease", { needs: "auth" }))).toBe(
      "building",
    );
    const before = ranCount(g);
    g.world.processes.scriptArgs(
      "supabase",
      ["status", "-o", "json", "--workdir", workdirOf(tendy)],
      ends(0, apiStatus(apiKeys(thirdToken)), ""),
    );
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual([
      ...builtUp(tendy, "auth"),
      SEED,
      ["docker", ...published(tendy)],
      [
        "docker",
        "exec",
        "-i",
        `supabase_db_${projectOf(tendy)}`,
        "sh",
        "-c",
        LOGIN_CHECK,
      ],
    ]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
  });

  test("a build cut off before its seed finished is taken down, built from nothing and seeded", async () => {
    const { g, tend, tendy } = await withRecipe(RECIPE);
    g.world.processes.scriptOnce("bun", ["run"], RUNS);
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "auth" });
    await g.advance(BUILD_LOOK_MS);
    expect(await untilSeeding(g)).toBe(true);
    g.restart();
    const before = ranCount(g);
    g.world.processes.scriptArgs(
      "supabase",
      ["status", "-o", "json", "--workdir", workdirOf(tendy)],
      ends(0, apiStatus(apiKeys(thirdToken)), ""),
    );
    notUpOnce(g, tendy);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual([
      ...takenDown(tendy),
      ...builtUp(tendy, "auth"),
      SEED,
      ["docker", ...published(tendy)],
      [
        "docker",
        "exec",
        "-i",
        `supabase_db_${projectOf(tendy)}`,
        "sh",
        "-c",
        LOGIN_CHECK,
      ],
    ]);
    expect(stateOf(await tend.call("databases.held", {}))).toBe("ready");
    expect(await read(g, envPathOf(tendy))).toBe(
      `${ENV_BEFORE}${blockFor(AUTH_LINES.map((line) => line.replace(SECOND_URL, FOURTH_URL)))}\n`,
    );
  });
});

describe("what a Tendy that is gone still holds", () => {
  const twoWith = async () => {
    const g = planted([role("builder")]);
    g.choose("databases.checkout", NO_SEED);
    const gone = g.wear("builder");
    const others = [g.wear("builder"), g.wear("builder")];
    const tendy = await placed(g, gone, PROJECT);
    await g.world.files.writeAtomic(envPathOf(tendy), encoded(ENV_BEFORE));
    notUpOnce(g, tendy);
    await gone.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    return { g, gone, tendy, others };
  };

  const itemsOf = (g: Planted): readonly Row[] => rowsOn(g, g.home) ?? [];

  test("a removal that fails when its Tendy ends does not fail the ending: the lease stays leaving, and the other Tendies' listeners remove it a minute later and no sooner, with no crash", async () => {
    const { g, tendy } = await twoWith();
    g.world.processes.scriptOnce(
      "docker",
      ["rm"],
      ends(1, "", "Error: the docker daemon is not answering\n"),
    );
    await g.leave(tendy, { kind: "person" });
    expect(await read(g, envPathOf(tendy))).toBe(
      `${ENV_BEFORE}${blockFor(DB_LINES)}\n`,
    );
    const before = ranCount(g);
    const acts = (await g.acted()).length;
    await look(g, MINUTE - BUILD_LOOK_MS * 3);
    const sooner = argsSince(g, before);
    await look(g, BUILD_LOOK_MS * 4);
    const after = await g.acted();
    expect(
      after.slice(acts).filter((one) => one.outcome.kind === "crashed"),
    ).toEqual([]);
    expect(sooner).toEqual([]);
    expect(argsSince(g, before)).toContainEqual(takenDown(tendy)[1]!);
    await look(g, IDLE_LOOK_MS);
    expect(itemsOf(g)).toEqual([]);
    expect([
      await isMissing(g, workdirOf(tendy)),
      await read(g, envPathOf(tendy)),
    ]).toEqual([true, ENV_BEFORE]);
  });

  test("its port block is free again for the next one", async () => {
    const { g, tendy, others } = await twoWith();
    g.world.processes.scriptOnce(
      "docker",
      ["rm"],
      ends(1, "", "Error: no answer\n"),
    );
    await g.leave(tendy, { kind: "person" });
    await look(g, MINUTE);
    const next = await placed(g, others[0]!, PROJECT);
    notUpOnce(g, next);
    await others[0]!.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(await read(g, `${workdirOf(next)}/supabase/config.toml`)).toContain(
      "port = 35022",
    );
  });

  test("a leaving lease of a living Tendy is left to that Tendy", async () => {
    const { g, gone, tendy } = await twoWith();
    g.world.processes.scriptOnce("docker", ["ps"], RUNS);
    const before = ranCount(g);
    await gone.call("databases.release", {});
    await g.advance(BUILD_LOOK_MS);
    await g.advance(BUILD_LOOK_MS);
    await g.advance(BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual([takenDown(idOf(gone))[0]!]);
    expect(stateOf(await gone.call("databases.held", {}))).toBe("leaving");
    expect(tendy === idOf(gone)).toBe(true);
  });
});

const SEVENTH_DEC = (tendy: string): Json => ({
  tendy,
  needs: "db",
  wanted: "older",
  built: { digest: "older", needs: "db", seeded: null },
  block: 0,
  workdir: workdirOf(tendy),
  envFile: null,
  usedAt: 0,
  touchedAt: 0,
  kept: false,
  asking: { who: "holder", at: 0 },
  askedTimes: 1,
  sparedUntil: 0,
  state: {
    kind: "ready",
    connect: { needs: "db", dbUrl: FIRST_URL },
    counted: null,
  },
});

const olderWrote = async (shape: (tendy: string) => Json) => {
  const writer = defineToolkit({
    id: "databases",
    name: "Databases",
    needs: "Needs nothing beside it.",
    settings: [],
    secrets: [],
    tools: {
      lease: {
        says: "Keeps a lease as another Tend kept it.",
        input: { needs: "string" },
        onlyReads: false,
        calledBy: "anyone",
        call: async (tend) => {
          const tendy = idOf(tend);
          await tend.store.update("leases", () => ({ [tendy]: shape(tendy) }));
          return done("kept", true);
        },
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
  const g = garden({
    toolkits: [writer, board, PR_BOARD],
    roles: [roleWith("builder", ["databases.lease"])],
  });
  scriptUp(g);
  const older = g.wear("builder");
  const other = g.wear("builder");
  const tendy = await placed(g, older, PROJECT);
  await older.call("databases.lease", { needs: "db" });
  g.swap({ kind: "toolkit", toolkit: databases });
  g.swap({ kind: "role", role: role("builder") });
  return { g, tendy, other };
};

describe("a lease another Tend wrote", () => {
  for (const state of ["ready", "stopped", "failed"] as const)
    test(`an old ${state} record without a login cannot take over another stack on the same ports`, async () => {
      const { g: source, tendy: id } = await withBuilder(PROJECT);
      const read = await inspect(source.world.world, worktreeOf(id));
      if (read.kind !== "inspected") throw new Error(read.why);
      const retained: Json =
        state === "ready"
          ? {
              kind: state,
              connect: { needs: "db", dbUrl: FIRST_URL },
              counted: null,
            }
          : state === "stopped"
            ? { kind: state, unusedFor: 1000 }
            : { kind: state, why: "offline", resume: true };
      const { g, tendy } = await olderWrote((who) => ({
        ...(SEVENTH_DEC(who) as Record<string, Json>),
        wanted: read.digest,
        asking: null,
        state: retained,
        built: { digest: read.digest, needs: "db", seeded: null },
      }));
      const holder = g.tendOf(tendy);
      const answer = await holder.call("databases.lease", { needs: "db" });
      await look(g, BUILD_LOOK_MS);
      expect(
        argsSince(g, 0).some(
          (args) => args.includes("supabase_admin") || args.includes("rm"),
        ),
      ).toBe(false);
      expect(why(answer)).toContain("databases.release");
    });

  test("asking again upgrades the previous login on its own volume only after proving its password", async () => {
    const { g: source, tendy: id } = await withBuilder(PROJECT);
    const read = await inspect(source.world.world, worktreeOf(id));
    if (read.kind !== "inspected") throw new Error(read.why);
    const role = `tend_${new Bun.CryptoHasher("sha256").update(firstToken).digest("hex").slice(0, 32)}`;
    const { g, tendy } = await olderWrote((who) => ({
      ...(SEVENTH_DEC(who) as Record<string, Json>),
      wanted: read.digest,
      asking: null,
      built: {
        digest: read.digest,
        needs: "db",
        seeded: null,
        login: firstToken,
        admission: null,
        apiSeed: null,
      },
      state: {
        kind: "ready",
        connect: {
          needs: "db",
          dbUrl: FIRST_URL.replace("postgres:", role + ":"),
        },
        counted: null,
      },
    }));
    const holder = g.tendOf(tendy);
    expect(why(await holder.call("databases.held", {}))).toContain(
      "databases.lease",
    );
    expect(stateOf(await holder.call("databases.lease", { needs: "db" }))).toBe(
      "building",
    );
    const probe = ["exec", "-i", `supabase_db_${projectOf(tendy)}`, "sh"];
    const missing = ends(2, "", "login missing");
    g.world.processes.scriptOnce("docker", probe, missing);
    g.world.processes.scriptOnce("docker", probe, missing);
    await look(g, BUILD_LOOK_MS);
    expect(
      argsSince(g, 0).some((args) => args.includes("supabase_admin")),
    ).toBe(false);
    g.world.processes.scriptOnce("docker", probe, missing);
    g.world.processes.scriptOnce(
      "docker",
      probe,
      ends(0, `${role}|postgres|postgres\n`, ""),
    );
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await holder.call("databases.held", {}))).toMatchObject({
      kind: "ready",
      connect: { dbUrl: FIRST_URL },
    });
    expect(
      argsSince(g, 0).filter((args) => args.includes("supabase_admin")),
    ).toHaveLength(1);
    expect(
      argsSince(g, 0).some((args) =>
        ["rm", "stop", "start"].includes(args[1]!),
      ),
    ).toBe(false);
  });

  test("a lease the 7 Dec Tend wrote is kept when another Tendy leases, and its block stays its own", async () => {
    const { g, tendy, other } = await olderWrote(SEVENTH_DEC);
    const next = await placed(g, other, PROJECT);
    notUpOnce(g, next);
    await g.tendOf(next).call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(await read(g, `${workdirOf(next)}/supabase/config.toml`)).toContain(
      "port = 35122",
    );
    expect((rowsOn(g, g.home) ?? []).map(rowId).sort()).toEqual(
      [tendy, next].sort(),
    );
  });

  test("a lease that cannot be read says so on its row, and the person's Release takes its stack down", async () => {
    const { g, tendy } = await olderWrote(SEVENTH_DEC);
    await look(g, IDLE_LOOK_MS);
    const row = (rowsOn(g, g.home) ?? []).find(
      (one) => rowId(one) === tendy,
    ) as { readonly word: string; readonly tone: string } | undefined;
    expect([
      row?.tone,
      row?.word.startsWith("its record was written by another version of Tend"),
    ]).toEqual(["warn", true]);
    const answer = await g
      .press(g.home)
      .call("databases.releaseFor", { tendy });
    expect(stateOf(answer)).toBe("leaving");
    const before = ranCount(g);
    await look(g, BUILD_LOOK_MS);
    expect(argsSince(g, before)).toEqual(takenDown(tendy));
    await look(g, IDLE_LOOK_MS);
    expect(rowsOn(g, g.home)).toEqual([]);
  });
});

describe("a stack no lease names", () => {
  test("a port clash moves past every block a running stack holds, so orphans never stall a lease", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    serve(g, tendy, 35322);
    notUpOnce(g, tendy);
    notUpOnce(g, tendy);
    g.world.processes.scriptOnce(
      "supabase",
      ["start"],
      ends(
        1,
        "",
        "failed to start docker container: Bind for 0.0.0.0:35022 failed: port is already allocated\n",
      ),
    );
    g.world.processes.scriptArgs(
      "docker",
      ["ps", "--format"],
      ends(
        0,
        "0.0.0.0:35022->5432/tcp, 0.0.0.0:35021->8000/tcp\n0.0.0.0:35122->5432/tcp\n\n127.0.0.1:35222->5432/tcp\n0.0.0.0:54322->5432/tcp\n",
        "",
      ),
    );
    await tend.call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    expect(leaseOf(await tend.call("databases.held", {}))).toMatchObject({
      connect: { dbUrl: FIRST_URL.replace("35022", "35322") },
    });
    expect(await read(g, `${workdirOf(tendy)}/supabase/config.toml`)).toContain(
      "port = 35322",
    );
  });
});

describe("stacks no lease names", () => {
  const LISTED = SWEEP_LISTING.split(" ").slice(1);

  const listing = (g: Planted, projects: readonly string[]): void =>
    g.world.processes.scriptArgs(
      "docker",
      LISTED,
      ends(0, projects.map((one) => `${one}\n`).join(""), ""),
    );

  const sweptOf = (g: Planted, project: string): boolean =>
    g.world.processes
      .ran()
      .some(
        (one) =>
          one.program === "docker" &&
          one.args.join(" ") ===
            `volume ls -q --filter label=com.supabase.cli.project=${project}`,
      );

  test("the CLI's shortened label stays leased throughout the sweep grace period", async () => {
    const { g, tendy } = await withBuilder(PROJECT);
    const id = "t-12345678-aaaa-4444-8888-123456789abc" as TendyId;
    const entry = g.roster.roster().entries.find((one) => one.id === tendy)!;
    g.roster.put({ ...entry, id, worktree: worktreeOf(id) });
    await writeProject(g, id, PROJECT);
    const label = projectOf(id).slice(0, 40);
    serve(g, id, 35022);
    notUpOnce(g, id);
    const holder = g.tendOf(id);
    await holder.call("databases.lease", { needs: "db" });
    listing(g, [label]);
    g.world.processes.scriptArgs("docker", ["exec"], ends(0, "43|2", ""));
    await look(g, SWEEP_GRACE_MS + 10 * MINUTE);
    expect(sweptOf(g, label)).toBe(false);
    expect(stateOf(await holder.call("databases.held", {}))).toBe("ready");
  });

  test("an orphan is taken down once no lease has named it for the grace window, while leased, unreadable and other projects' stacks are left alone, and Home's list says what was swept", async () => {
    const { g, tendy: unread, other } = await olderWrote(SEVENTH_DEC);
    const leased = await placed(g, other, PROJECT);
    notUpOnce(g, leased);
    await g.tendOf(leased).call("databases.lease", { needs: "db" });
    await look(g, BUILD_LOOK_MS);
    const orphan = projectOf("t-gone");
    const kept = [
      projectOf(unread),
      projectOf(leased),
      "monorepo",
      "databases",
    ];
    listing(g, [...kept, orphan, orphan]);
    await look(g, SWEEP_GRACE_MS - 1_000);
    expect(sweptOf(g, orphan)).toBe(false);
    await look(g, 2 * 5 * MINUTE);
    expect([
      sweptOf(g, orphan),
      ...kept.map((project) => sweptOf(g, project)),
    ]).toEqual([true, false, false, false, false]);
    const swept = (
      (rowsOn(g, g.home) ?? []) as readonly {
        readonly group: string;
        readonly title: string;
        readonly word: string;
        readonly press: Json;
      }[]
    ).filter((row) => row.group === "Swept");
    expect(
      swept.map((row) => [
        row.title,
        row.word.startsWith("taken down: no lease named it for"),
        row.press,
      ]),
    ).toEqual([[orphan, true, null]]);
  });

  test("a lease arriving while a previous project is being swept spares its stack", async () => {
    const { g } = await withBuilder(PROJECT);
    const second = g.wear("builder");
    const id = await placed(g, second, PROJECT);
    listing(g, [projectOf("t-gone"), projectOf(id)]);
    g.world.processes.scriptOnce(
      "docker",
      takenDown("t-gone")[0]!.slice(1),
      RUNS,
    );
    await g.advance(30 * MINUTE);
    notUpOnce(g, id);
    await second.call("databases.lease", { needs: "db" });
    await g.advance(BUILD_LOOK_MS * 6);
    expect(stateOf(await second.call("databases.held", {}))).toBe("ready");
    g.world.processes.scriptArgs(
      "docker",
      takenDown("t-gone")[0]!.slice(1),
      ends(0, "", ""),
    );
    await g.acted();
    expect([
      sweptOf(g, projectOf("t-gone")),
      sweptOf(g, projectOf(id)),
    ]).toEqual([true, false]);
  });

  test("a stack its Tendy leases again inside the grace window is never taken down", async () => {
    const { g, tend, tendy } = await withBuilder(PROJECT);
    listing(g, [projectOf(tendy)]);
    await look(g, 10 * MINUTE);
    notUpOnce(g, tendy);
    await tend.call("databases.lease", { needs: "db" });
    await look(g, SWEEP_GRACE_MS + 10 * MINUTE);
    expect([
      sweptOf(g, projectOf(tendy)),
      stateOf(await tend.call("databases.held", {})),
    ]).toEqual([false, "ready"]);
  });
});
