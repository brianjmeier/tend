import { lstatSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { needed, Refused, runCheck } from "./gate";

/**
 * Anyone who can read the repository can download what its jobs hand each other.
 * A Candidate's signed files are sealed before they leave the signer, and opened
 * only by the protected jobs that test and stage them.
 */

const NONCE = 12;
const SEALED = ".sealed";
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

export const transferKey = (hex: string): Promise<CryptoKey> => {
  if (!/^[0-9a-f]{64}$/.test(hex))
    throw new Refused("CANDIDATE_KEY is not 64 lowercase hex characters");
  return crypto.subtle.importKey(
    "raw",
    Uint8Array.fromHex(hex),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
};

/** The file's name is sealed with it, so one file cannot stand in for another. */
const using = (name: string, iv: Uint8Array<ArrayBuffer>) => ({
  name: "AES-GCM",
  iv,
  additionalData: new TextEncoder().encode(name),
});

const sealed = async (key: CryptoKey, name: string, file: Uint8Array) => {
  const iv = crypto.getRandomValues(new Uint8Array(NONCE));
  const body = await crypto.subtle.encrypt(
    using(name, iv),
    key,
    new Uint8Array(file),
  );
  return new Blob([iv, body]);
};

const opened = async (key: CryptoKey, name: string, file: Uint8Array) => {
  const bytes = new Uint8Array(file);
  return new Blob([
    await crypto.subtle
      .decrypt(using(name, bytes.slice(0, NONCE)), key, bytes.subarray(NONCE))
      .catch(() => {
        throw new Refused(`${name} was changed, or sealed with another key`);
      }),
  ]);
};

/** Turn every file of a folder into its sealed or opened form, and touch none if one is refused. */
export const transferred = async (
  verb: "seal" | "open",
  folder: string,
  key: CryptoKey,
): Promise<void> => {
  const names = readdirSync(folder);
  if (names.length === 0) throw new Refused(`${folder} is empty`);
  const made: (readonly [name: string, body: Blob])[] = [];
  for (const name of names) {
    const path = join(folder, name);
    if (
      !NAME.test(name) ||
      !lstatSync(path).isFile() ||
      name.endsWith(SEALED) !== (verb === "open")
    )
      throw new Refused(`${path} is not a file to ${verb}`);
    const plain = verb === "open" ? name.slice(0, -SEALED.length) : name;
    made.push(
      verb === "seal"
        ? [name + SEALED, await sealed(key, plain, readFileSync(path))]
        : [plain, await opened(key, plain, readFileSync(path))],
    );
  }
  for (const [name, body] of made) await Bun.write(join(folder, name), body);
  for (const name of names) rmSync(join(folder, name));
};

if (import.meta.main)
  await runCheck("candidate-transfer", async () => {
    const [verb, folder, ...rest] = process.argv.slice(2);
    if ((verb !== "seal" && verb !== "open") || !folder || rest.length > 0)
      throw new Refused(
        "usage: bun tooling/release/candidate-transfer.ts seal|open <folder>",
      );
    await transferred(verb, folder, await transferKey(needed("CANDIDATE_KEY")));
  });
