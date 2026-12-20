import { createHash, generateKeyPairSync, sign } from "node:crypto";

const encoded = (text: string): string =>
  Buffer.from(text, "utf8").toString("base64");

export type Signer = {
  readonly pubkey: string;
  signature(data: Uint8Array): string;
};

export const testSigner = (): Signer => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url");
  const id = createHash("sha256").update(raw).digest().subarray(0, 8);
  const pubkey = encoded(
    `untrusted comment: minisign public key\n${Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64")}`,
  );
  const signature = (data: Uint8Array): string => {
    const trusted = "timestamp:1\tfile:x";
    const file = sign(
      null,
      createHash("blake2b512").update(data).digest(),
      privateKey,
    );
    const global = sign(
      null,
      Buffer.concat([file, Buffer.from(trusted)]),
      privateKey,
    );
    return encoded(
      `untrusted comment: signature from tauri secret key\n${Buffer.concat([Buffer.from("ED"), id, file]).toString("base64")}\ntrusted comment: ${trusted}\n${global.toString("base64")}`,
    );
  };
  return { pubkey, signature };
};
