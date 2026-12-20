import { expect, test } from "bun:test";

import { done, type Hand, type TendyId } from "tend";
import {
  fixtureRole,
  fixtureSupervisor,
  fixtureToolkit,
  garden,
} from "tend/testing";

const DAY = 86_400_000;
const HOUR = 3_600_000;

const planted = () =>
  garden({ toolkits: [fixtureToolkit], roles: [fixtureRole] });

const tendyOf = (who: Hand): TendyId => {
  if (who.kind !== "tendy") throw new Error("the test wore no Tendy");
  return who.tendy;
};

test("a builder leases a database and gets the same one back until it gives it back", async () => {
  const builder = planted().wear("builder");
  expect(await builder.call("databases.lease", {})).toEqual(
    done("database", "db-1"),
  );
  expect(await builder.call("databases.lease", {})).toEqual(
    done("database", "db-1"),
  );
  expect(await builder.call("databases.held", {})).toEqual(
    done("database", "db-1"),
  );
  await builder.call("databases.release", {});
  expect(await builder.call("databases.held", {})).toEqual(
    done("database", null),
  );
});

test("the databases toolkit takes back a lease left idle past its limit, looking as the Builder that picks it", async () => {
  const g = planted();
  const builder = g.wear("builder");
  await builder.call("databases.lease", {});
  await g.advance(DAY);
  expect(await builder.call("databases.held", {})).toEqual(
    done("database", "db-1"),
  );
  const looked = await g.advance(HOUR);
  expect(looked).toContainEqual({
    listener: "take-back-idle" as never,
    for: builder.caller.who,
    seen: "acting",
  });
  await g.acted();
  expect(await builder.call("databases.held", {})).toEqual(
    done("database", null),
  );
});

test("the idle limit is the person's to choose", async () => {
  const g = planted();
  g.choose("databases.idleLimit", HOUR / 2);
  const builder = g.wear("builder");
  await builder.call("databases.lease", {});
  await g.advance(HOUR);
  await g.acted();
  expect(await builder.call("databases.held", {})).toEqual(
    done("database", null),
  );
});

test("Home's board reads the leases the databases toolkit publishes by name", async () => {
  const g = planted();
  const builder = g.wear("builder");
  await builder.call("databases.lease", {});
  expect(g.published("databases.leases")).toBeNull();
  await g.advance(60_000);
  const holder = tendyOf(builder.caller.who);
  expect(g.published("databases.leases")).toEqual({
    from: "databases",
    groups: [{ name: "databases", waits: false }],
    items: [
      {
        id: "db-1",
        title: "db-1",
        end: holder,
        word: null,
        tone: "plain",
        group: "databases",
        tags: [],
        progress: null,
      },
    ],
  });
  expect(g.sources()).toEqual({
    "databases.leases": { shape: "list", params: [] },
  });
});

test("a builder holding a database is reminded every hour to give it back, by mail to itself", async () => {
  const g = planted();
  const builder = g.wear("builder");
  await g.advance(HOUR);
  expect(g.record().mails).toEqual([]);
  await builder.call("databases.lease", {});
  await g.advance(HOUR);
  await g.acted();
  const holder = tendyOf(builder.caller.who);
  expect(g.record().mails).toEqual([
    {
      by: { kind: "tendy", tendy: holder },
      to: holder,
      body: "You still hold db-1. Give it back with `databases.release` once the tests pass.",
    },
  ]);
});

test("safety, a supervising toolkit, lets a read through and refuses a write in its own words, without asking the person, with nothing picked", async () => {
  const g = garden({
    toolkits: [fixtureToolkit, fixtureSupervisor],
    roles: [fixtureRole],
  });
  const builder = g.wear("builder");
  expect(await builder.call("databases.held", {})).toEqual(
    done("database", null),
  );
  const write = await builder.call("databases.lease", {});
  expect([
    write.kind === "refused" && write.refusal.why,
    g.record().asks,
    g.record().mails,
  ]).toEqual([
    "safety refused databases.lease: databases.lease changes something",
    [],
    [],
  ]);
  expect(await builder.call("databases.held", {})).toEqual(
    done("database", null),
  );
});

test("a Tendy that leaves gives its database back", async () => {
  const g = planted();
  const builder = g.wear("builder");
  const other = g.wear("builder");
  await builder.call("databases.lease", {});
  await g.leave(tendyOf(builder.caller.who), { kind: "person" });
  expect(await other.call("databases.lease", {})).toEqual(
    done("database", "db-1"),
  );
});
