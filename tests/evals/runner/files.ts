import { createHash } from "node:crypto";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function requireEvidence(
  value: unknown,
  message: string,
): asserts value {
  if (!value) throw new Error("Incomplete evidence — " + message);
}

export const hash = (bytes: string | Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
export const digest = (value: unknown) => hash(JSON.stringify(value));
export const same = (a: unknown, b: unknown) =>
  Bun.deepEquals(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));

export function bytes(root: string, name: string, expected?: string) {
  let path = root;
  for (const part of name.split("/")) {
    requireEvidence(
      /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(part),
      "invalid filename",
    );
    path = join(path, part);
    requireEvidence(
      !lstatSync(path).isSymbolicLink(),
      "unexpected link " + name,
    );
  }
  requireEvidence(lstatSync(path).isFile(), name);
  const data = readFileSync(path);
  requireEvidence(
    !expected || hash(data) === expected,
    "digest mismatch " + name,
  );
  return data;
}
export const read = (root: string, name: string, sha?: string) =>
  JSON.parse(bytes(root, name, sha).toString());
export const save = (root: string, name: string, value: unknown) => {
  const data = Buffer.isBuffer(value) ? value : JSON.stringify(value, null, 2);
  writeFileSync(join(root, name), data, { flag: "wx", mode: 0o600 });
  return hash(data);
};
