import type { Bridge } from "../../packages/client/src/bridge"

export const LINE_BOUND = 64 * 1024 * 1024

export type HotClient = { readonly send: (event: string, data: unknown) => void }

export type HotServer = { readonly on: (event: string, heard: (data: unknown, client: HotClient) => void) => void }

export const servedOver = (hot: HotServer, door: Bridge): void => void [hot, door]

export const doorOver = (socket: string, credential: () => string | null): Bridge => ({
  call: async () => ({ kind: "unreachable", why: [socket, credential] }) as never,
  stream: async () => ({ kind: "unreachable" }),
})
