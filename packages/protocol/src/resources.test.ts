import { expect, test } from "bun:test";

import { withoutLogin } from "./resources";

test("an address keeps where it leads and loses what can hold a password", () => {
  const given = [
    "127.0.0.1:5432",
    "http://localhost:3000",
    "http://localhost:3000/@scope/page",
    "postgres://moss:hunter2@db.test:5432/app?sslmode=off&password=hunter2",
    "http://localhost:8888/lab?token=hunter2#hunter2",
    "moss:hunter2@db.test:5432/app",
    "postgres://moss:hun/ter2@db.test/app",
    "postgres://moss:hun?ter2@db.test/app",
  ];
  expect(given.map(withoutLogin)).toEqual([
    "127.0.0.1:5432",
    "http://localhost:3000",
    "http://localhost:3000/@scope/page",
    "postgres://db.test:5432/app",
    "http://localhost:8888/lab",
    "db.test:5432/app",
    "postgres://db.test/app",
    "postgres://db.test/app",
  ]);
});
