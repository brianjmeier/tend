import { sign } from "node:crypto";

export type JwtAlgorithm = "RS256" | "ES256";

const base64Url = (words: string): string =>
  Buffer.from(words).toString("base64url");

export const signedJwt = (
  algorithm: JwtAlgorithm,
  pem: string,
  header: Readonly<Record<string, string>>,
  claims: Readonly<Record<string, string | number>>,
): string => {
  const signing = `${base64Url(JSON.stringify({ ...header, alg: algorithm, typ: "JWT" }))}.${base64Url(JSON.stringify(claims))}`;
  const signature = sign("sha256", Buffer.from(signing), {
    key: pem,
    dsaEncoding: "ieee-p1363",
  });
  return `${signing}.${signature.toString("base64url")}`;
};
