import { createHash, verify } from "node:crypto";

import { Refusal } from "./run";

export type PublicKey = { readonly id: Buffer; readonly key: Buffer };

const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex");

const keyLine = (text: string): string | undefined =>
  text
    .split("\n")
    .map((line) => line.trim())
    .find((line) => line !== "" && !line.startsWith("untrusted comment:"));

export const minisignPublicKey = (encoded: string): PublicKey | null => {
  const line = keyLine(Buffer.from(encoded, "base64").toString("utf8"));
  const raw =
    line === undefined ? Buffer.alloc(0) : Buffer.from(line, "base64");
  if (raw.length !== 42 || raw.subarray(0, 2).toString() !== "Ed") return null;
  return { id: raw.subarray(2, 10), key: raw.subarray(10) };
};

/** The key every released window trusts, as the repository's variable gives it. */
export const productionKey = (encoded: string): string => {
  if (minisignPublicKey(encoded) === null)
    throw new Refusal(
      "Set TEND_UPDATER_PUBLIC_KEY to a valid production verification key.",
    );
  return encoded.trim();
};

export const verifyMinisign = (
  data: Uint8Array,
  encodedSignature: string,
  publicKey: PublicKey,
): boolean => {
  const lines = Buffer.from(encodedSignature, "base64")
    .toString("utf8")
    .split("\n")
    .map((line) => line.trim());
  const [, signatureLine, trustedLine, globalLine] = lines;
  if (
    signatureLine === undefined ||
    signatureLine === "" ||
    trustedLine === undefined ||
    !trustedLine.startsWith("trusted comment: ") ||
    globalLine === undefined ||
    globalLine === ""
  )
    return false;
  const raw = Buffer.from(signatureLine, "base64");
  const algorithm = raw.subarray(0, 2).toString();
  if (
    raw.length !== 74 ||
    !["Ed", "ED"].includes(algorithm) ||
    !raw.subarray(2, 10).equals(publicKey.id)
  )
    return false;
  const signature = raw.subarray(10);
  const key = {
    key: Buffer.concat([SPKI_ED25519, publicKey.key]),
    format: "der" as const,
    type: "spki" as const,
  };
  const message =
    algorithm === "ED"
      ? createHash("blake2b512").update(data).digest()
      : Buffer.from(data);
  const trusted = Buffer.from(
    trustedLine.slice("trusted comment: ".length),
    "utf8",
  );
  return (
    verify(null, message, key, signature) &&
    verify(
      null,
      Buffer.concat([signature, trusted]),
      key,
      Buffer.from(globalLine, "base64"),
    )
  );
};
