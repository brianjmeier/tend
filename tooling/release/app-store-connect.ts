import { sign } from "node:crypto";
import { readFileSync } from "node:fs";

export const needed = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Error("Missing " + name);
  return value;
};

const token = (key: string, now: number) => {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  const header = encode({
    alg: "ES256",
    kid: needed("ASC_KEY_ID"),
    typ: "JWT",
  });
  const payload =
    header +
    "." +
    encode({
      iss: needed("ASC_ISSUER"),
      iat: now,
      exp: now + 600,
      aud: "appstoreconnect-v1",
    });
  return (
    payload +
    "." +
    sign("sha256", Buffer.from(payload), {
      key,
      dsaEncoding: "ieee-p1363",
    }).toString("base64url")
  );
};

export const appStoreConnect = (key: string) => {
  const request = async (
    method: "GET" | "POST" | "PATCH" | "DELETE",
    path: string,
    data?: object,
  ) => {
    const response = await fetch(
      "https://api.appstoreconnect.apple.com/v1/" + path,
      {
        method,
        headers: {
          Authorization: "Bearer " + token(key, Math.floor(Date.now() / 1000)),
          "Content-Type": "application/json",
        },
        body: data && JSON.stringify({ data }),
        signal: AbortSignal.timeout(30000),
        redirect: "error",
      },
    );
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      const codes = body?.errors
        ?.map((error: { code: string }) => error.code)
        .join(", ");
      throw new Error(
        `App Store Connect ${method} ${path.split("?")[0]} returned HTTP ${response.status} ${codes ?? ""}`,
      );
    }
    return response.status === 204 ? null : response.json();
  };

  const list = async <T>(
    path: string,
    fields: Record<string, string> = {},
  ): Promise<T[]> => {
    const query = new URLSearchParams({ limit: "200", ...fields });
    const body = await request("GET", path + "?" + query);
    if (!Array.isArray(body.data) || body.links?.next)
      throw new Error("Incomplete App Store Connect result for " + path);
    return body.data;
  };

  const app = async () => {
    const bundle = JSON.parse(
      readFileSync("native/shell/tauri.conf.json", "utf8"),
    ).identifier;
    const apps = await list<{ id: string; attributes: { bundleId: string } }>(
      "apps",
      {
        "filter[bundleId]": bundle,
        limit: "2",
      },
    );
    if (apps.length !== 1 || apps[0]?.attributes.bundleId !== bundle)
      throw new Error("Expected one App Store Connect app for " + bundle);
    return apps[0]!.id;
  };

  return { app, list, request };
};
