import { expect, test } from "bun:test";
import { client, faultWords } from "./client";
import { drive, ends, GRAPHQL, ok, planted, status } from "./fixtures";

const path = "/repos/o/r/pulls/1/reviews";
const target = "https://api.github.com" + path;
const moved = "https://api.github.com/repos/o/r/pulls/2/reviews";
const payload = { body: "A review.", event: "COMMENT" };
const denied = status(401, [], "{}");
const signInFault = {
  kind: "fault",
  fault: { kind: "sign-in-refused", status: 401 },
} as const;

function setup() {
  const g = planted("replacement");
  g.world.processes.scriptOnce("gh", ["auth", "token"], ends(0, "original"));
  const tend = g.wear("lander");
  const http = g.world.http;
  const sent = () =>
    http
      .sent()
      .map((r) => [
        r.method,
        r.url,
        r.headers.find(([k]) => k === "authorization")?.[1],
      ]);
  return { g, tend, github: client(tend), http, sent };
}

for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
  test(
    method + " stops at the first 401 even with a fresh credential available",
    async () => {
      const { g, tend, github, http, sent } = setup();
      http.respond(method, target, denied);
      http.respond(method, target, ok({ id: 42 }));
      expect(
        await github.restWrite(method, path, payload, { kind: "safe" }),
      ).toEqual(signInFault);
      expect(github.signInRefused()).toBe(true);
      expect(await github.rest(method, path, payload)).toEqual(signInFault);
      expect(g.world.processes.ran()).toHaveLength(1);
      expect(sent()).toEqual([[method, target, "bearer original"]]);
      expect(await client(tend).rest(method, path, payload)).toEqual({
        kind: "read",
        value: { id: 42 },
      });
      expect(sent().at(-1)).toEqual([method, target, "bearer replacement"]);
    },
  );
}

for (const [url, query] of [
  [target, null],
  [GRAPHQL, "# A comment\n mutation { act }"],
] as const) {
  for (const code of [301, 302, 303, 307, 308]) {
    test(
      "HTTP " +
        code +
        " cannot redirect a " +
        (query ? "GraphQL" : "REST") +
        " write",
      async () => {
        const { http, github, sent } = setup();
        http.respond("POST", url, status(code, [["location", moved]], ""));
        http.respond("POST", moved, ok({ data: { id: 1 } }));
        http.respond("GET", moved, ok({ data: { id: 1 } }));
        const result = query
          ? await github.graphql(query, {})
          : await github.rest("POST", path, payload);
        expect(result).toEqual({
          kind: "fault",
          fault: { kind: "status", status: code, message: null },
        });
        expect(sent()).toEqual([["POST", url, "bearer original"]]);
        expect(http.sent()[0]?.redirects).toBe("answer");
        if (result.kind === "fault")
          expect(faultWords(result.fault)).toContain("redirect");
      },
    );
  }
}

for (const query of [
  "mutation { act }",
  "# first\n,mutation { act }",
  "fragment F on T { x } mutation { act }",
]) {
  test(
    "GraphQL refuses a replacement credential for " +
      query.replaceAll("\n", " "),
    async () => {
      const { github, http, sent } = setup();
      http.respond("POST", GRAPHQL, denied);
      http.respond("POST", GRAPHQL, ok({ data: { id: 1 } }));
      expect(await github.graphqlWrite(query, {}, { kind: "safe" })).toEqual(
        signInFault,
      );
      expect(sent()).toEqual([["POST", GRAPHQL, "bearer original"]]);
    },
  );
}

for (const [url, query] of [
  [target, null],
  [GRAPHQL, "query { found }"],
  [GRAPHQL, "{ found }"],
] as const) {
  test(
    "a read can refresh its stale credential: " + (query ?? "GET"),
    async () => {
      const { http, github, sent } = setup();
      const method = query ? "POST" : "GET";
      http.respond(method, url, denied);
      http.respond(
        method,
        url,
        ok(query ? { data: { found: true } } : { found: true }),
      );
      expect(
        query
          ? await github.graphql(query, {})
          : await github.rest("GET", path, null),
      ).toEqual({ kind: "read", value: { found: true } });
      expect(sent()).toEqual([
        [method, url, "bearer original"],
        [method, url, "bearer replacement"],
      ]);
    },
  );
}

test("a 401 during readback cannot move a lost write to a replacement credential", async () => {
  const { g, http, github, sent } = setup();
  http.respond("POST", target, status(502, [], ""));
  http.respond("GET", target, denied);
  http.respond("GET", target, ok(null));
  http.respond("POST", target, ok({ id: 42 }));
  const result = await drive(
    g,
    github.restWrite("POST", path, payload, {
      kind: "unless",
      landed: () => github.rest("GET", path, null),
    }),
    1000,
    60000,
  );
  expect(result.answer).toEqual({
    kind: "fault",
    fault: { kind: "status", status: 502, message: null },
  });
  expect(sent()).toEqual([
    ["POST", target, "bearer original"],
    ["GET", target, "bearer original"],
  ]);
});

test("a redirected readback cannot confirm the result of a lost write at a different target", async () => {
  const { g, http, github, sent } = setup();
  http.respond("POST", target, status(502, [], ""));
  http.respond("GET", target, status(307, [["location", moved]], ""));
  http.respond("GET", moved, ok({ id: 43 }));
  const result = await drive(
    g,
    github.restWrite("POST", path, payload, {
      kind: "unless",
      landed: () => github.rest("GET", path, null),
    }),
    1000,
    60000,
  );
  expect(result.answer).toEqual({
    kind: "fault",
    fault: { kind: "status", status: 502, message: null },
  });
  expect(sent()).toEqual([
    ["POST", target, "bearer original"],
    ["GET", target, "bearer original"],
  ]);
});

test("an ordinary read still follows a redirect", async () => {
  const { http, github, sent } = setup();
  http.respond("GET", target, status(307, [["location", moved]], ""));
  http.respond("GET", moved, ok({ id: 43 }));
  expect(await github.rest("GET", path, null)).toEqual({
    kind: "read",
    value: { id: 43 },
  });
  expect(sent()).toEqual([
    ["GET", target, "bearer original"],
    ["GET", moved, "bearer original"],
  ]);
});
