import { expect, test } from "bun:test";
import { mcpProposal } from "./mcp-proposal";

const alpha = {
  name: "alpha",
  url: "https://alpha.example/mcp",
  signIn: { kind: "registers" },
  pinned: [],
};
const beta = { ...alpha, name: "beta", url: "https://beta.example/mcp" };
const brought = {
  ...alpha,
  signIn: {
    kind: "brought",
    clientId: "example",
    callback: "http://localhost/return",
  },
};

test("the server list shows additions, removals, changed addresses and reordered pins without hiding any change", () => {
  expect(mcpProposal([], [alpha], null)).toContain("Add alpha");
  expect(mcpProposal([alpha, beta], [beta], null)).toContain("Remove alpha");
  expect(mcpProposal([alpha], null, null)).toContain("Reset");
  expect(mcpProposal([alpha, beta], [beta, alpha], null)).toContain(
    "New order",
  );
  const changed = mcpProposal(
    [{ ...alpha, pinned: ["one", "two"] }],
    [{ ...alpha, url: "https://other.example/mcp", pinned: ["two", "one"] }],
    null,
  );
  for (const value of [
    alpha.url,
    "https://other.example/mcp",
    '"one", "two" → "two", "one"',
  ])
    expect(changed).toContain(value);
});

test("legacy server rows get a readable summary without letting field content add lines", () => {
  const old = { name: alpha.name, url: alpha.url, pinned: alpha.pinned };
  const next = {
    ...brought,
    signIn: { ...brought.signIn, clientId: "user\nScope\tvalue" },
  };
  const words = mcpProposal([old, beta], [next, beta], null);
  expect(words).toContain("Update alpha");
  expect(words).toContain("1 other server unchanged");
  expect(words).not.toContain("beta.example");
  expect(words).not.toContain("\nScope");
  expect(
    mcpProposal([alpha], [{ ...alpha, unexpected: true }], null),
  ).toBeNull();
});
