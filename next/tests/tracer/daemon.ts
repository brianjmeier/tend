import { resolve } from "node:path"

export const MAIN = resolve(import.meta.dir, "../../apps/daemon/src/main.ts")
export const CODE = resolve(import.meta.dir, "../acceptance/code")
export const STAND_IN = resolve(import.meta.dir, "stand-in.ts")
export const ORIGIN = "http://tend.local"

export const PROGRAM = `#!/bin/sh
printf '%s' "$TEND_TENDY_TOKEN" > token.writing
mv token.writing token
printf '%s' "$$" > pid
printf '%s\\n' "$@" > args
exec "${process.execPath}" "${STAND_IN}" "$@"
`

export type Sent = { readonly status: number; readonly body: unknown }

export const sender =
  (socket: string) =>
  async (method: "GET" | "POST", path: string, credential: string | null, body: unknown): Promise<Sent> => {
    const response = await fetch(`${ORIGIN}${path}`, {
      unix: socket,
      method,
      headers: { ...(credential === null ? {} : { authorization: `Bearer ${credential}` }), ...(method === "POST" ? { "content-type": "application/json" } : {}) },
      ...(method === "POST" ? { body: JSON.stringify(body) } : {}),
    })
    const text = await response.text()
    return { status: response.status, body: text === "" ? null : JSON.parse(text) }
  }
