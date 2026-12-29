import { describe, expect, test } from "bun:test";
import { defineRole, type Answer, type Json, type Tend } from "tend";
import { garden } from "tend/testing";

import { commandJudge } from "../safety-rules/fixtures";
import resources from "../resources/index";
import databases from "./index";

const worker = defineRole({
  id: "worker",
  tools: ["databases.lease", "databases.release", "databases.held"],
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

type Leased = "starting" | "ready" | "failed" | "gone" | "stopped";

const promisedAt = (now: number) => [
  {
    toolkit: "databases",
    key: "lease",
    words: "its database",
    until: new Date(now + 30 * 60_000).toISOString(),
    excuses: "everything",
  },
];

const fixture = (first: Leased) => {
  type Call = NonNullable<Tend["resources"]>;
  let now: Leased = first;
  const record = () => ({
    id: "l-11223344",
    owner,
    variant: "db",
    state: now,
    keep: false,
    position: null,
    reason: now === "failed" ? "the image could not be pulled" : null,
    port: 19000,
    outputs: Object.fromEntries(
      now === "ready"
        ? [["DATABASE_URL", "postgres://localhost:19000/db"]]
        : [],
    ),
  });
  const client: Call = async (name) => {
    if (name === "saved") return [];
    if (name === "held") return now === "gone" ? [] : [record()];
    if (name === "release") {
      now = "gone";
      return [];
    }
    return record();
  };
  const judge = commandJudge();
  const g = garden({
    toolkits: [resources, databases, judge.toolkit],
    roles: [worker],
    resources: (key) => (key === "databases" ? client : undefined),
  });
  const w = g.wear("worker");
  if (w.caller.who.kind !== "tendy") throw new Error("no owner");
  const owner = w.caller.who.tendy;
  const entry = g.roster.roster().entries.find((one) => one.id === owner)!;
  g.roster.put({ ...entry, worktree: "/work/" + owner });
  return {
    g,
    w,
    owner,
    becomes: (next: Leased) => {
      now = next;
    },
    mails: () =>
      g
        .record()
        .mails.filter((one) => one.to === owner)
        .map((one) => one.body),
  };
};

const leaseOf = (answer: Answer): Json => {
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
  return (answer.done as unknown as { readonly lease: { readonly kind: Json } })
    .lease.kind;
};

describe("databases.lease promises its holder the mail it says it sends", () => {
  test("a database still building is promised to its holder until the mail that it is ready ends the promise", async () => {
    const { g, w, owner, becomes, mails } = fixture("starting");
    const asked = g.clock.now();
    const kind = leaseOf(await w.call("databases.lease", { needs: "db" }));
    const building = g.promised(owner);
    becomes("ready");
    await g.advance(5_000);
    expect([kind, building, g.promised(owner), mails()]).toEqual([
      "building",
      promisedAt(asked),
      [],
      [
        "Your database is ready. Call databases.held for the connection details.",
      ],
    ]);
  });

  test("a database that fails to build ends the promise with the mail that says so", async () => {
    const { g, w, owner, becomes, mails } = fixture("starting");
    await w.call("databases.lease", { needs: "db" });
    becomes("failed");
    await g.advance(5_000);
    expect([g.promised(owner), mails()]).toEqual([
      [],
      [
        "Your database failed. Do not use the saved address. Ask again with databases.lease.",
      ],
    ]);
  });

  test("a database asked again under the same lease id that fails again still ends its new promise with the mail that says so", async () => {
    const { g, w, owner, becomes, mails } = fixture("starting");
    await w.call("databases.lease", { needs: "db" });
    becomes("failed");
    await g.advance(5_000);
    becomes("starting");
    await w.call("databases.lease", { needs: "db" });
    const again = g.promised(owner).length;
    becomes("failed");
    await g.advance(5_000);
    expect([again, g.promised(owner), mails().length]).toEqual([1, [], 2]);
  });

  test("a database given back while it builds ends the promise with no mail", async () => {
    const { g, w, owner, mails } = fixture("starting");
    await w.call("databases.lease", { needs: "db" });
    await w.call("databases.release", {});
    await g.advance(5_000);
    expect([g.promised(owner), mails()]).toEqual([[], []]);
  });

  test("a building database Leasehold no longer holds ends the promise with no mail", async () => {
    const { g, w, owner, becomes, mails } = fixture("starting");
    await w.call("databases.lease", { needs: "db" });
    becomes("gone");
    await g.advance(5_000);
    expect([g.promised(owner), mails()]).toEqual([[], []]);
  });

  test("a database ready at once promises nothing", async () => {
    const { g, w, owner } = fixture("ready");
    const kind = leaseOf(await w.call("databases.lease", { needs: "db" }));
    expect([kind, g.promised(owner)]).toEqual(["ready", []]);
  });
});

test("a stopped database leaves one FYI for the next work, with no wake-producing mail", async () => {
  const { g, w, owner, becomes, mails } = fixture("ready");
  await w.call("databases.lease", { needs: "db" });
  await g.advance(5_000);
  const before = mails();
  becomes("stopped");
  await g.advance(5_000);
  await g.advance(5_000);
  expect(mails()).toEqual(before);
  expect(g.record().fyis.map(({ to, body }) => ({ to, body }))).toEqual([
    {
      to: owner,
      body: "Your database was stopped and its data is kept. Do not use the saved address. Once you need it again, databases.lease brings it back.",
    },
  ]);
  expect(g.promised(owner)).toEqual([]);
});

test("the lease guidance distinguishes resuming kept data from deleting it", () => {
  expect(databases.tools.lease.says).toContain(
    "An idle database can stop automatically with its data kept",
  );
  expect(databases.tools.lease.says).toContain(
    "do not release it just to wait",
  );
  expect(databases.tools.release.says).toContain("remove its data");
  expect(databases.tools.lease.says).toContain("if it was stopped");
  expect(databases.tools.lease.says).toContain(
    "databases.release removes its data",
  );
  expect(databases.tools.lease.says).not.toContain("it stops by itself");
});
