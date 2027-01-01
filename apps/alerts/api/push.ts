import { randomBytes } from "node:crypto";

import { sender } from "../src/sender";

const handle = sender({
  now: Date.now,
  nonce: () => randomBytes(12),
  key: process.env.TEND_ADDRESS_KEY ?? "",
  post: (url, body, bearer) =>
    fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(bearer === null ? {} : { authorization: "Bearer " + bearer }),
      },
      redirect: "error",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    }),
});

export async function POST(request: Request) {
  const result = await handle(
    request,
    request.headers.get("x-vercel-oidc-token") ?? "",
  );
  if (result.status === 503)
    console.error("Tend could not reach or authorize Firebase.");
  return result;
}
