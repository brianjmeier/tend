/**
 * The slice of Cloudflare's Workers runtime this relay touches, declared
 * here so the repo's type check needs no extra package. Shapes follow
 * developers.cloudflare.com/durable-objects (the Hibernation API).
 */

declare module "cloudflare:workers" {
  export class DurableObject<Env = unknown> {
    constructor(ctx: DurableObjectState, env: Env)
    protected readonly ctx: DurableObjectState
    protected readonly env: Env
    fetch(request: Request): Response | Promise<Response>
    alarm?(): void | Promise<void>
    webSocketMessage?(ws: WebSocket, message: string | ArrayBuffer): void | Promise<void>
    webSocketClose?(ws: WebSocket, code: number, reason: string, wasClean: boolean): void | Promise<void>
    webSocketError?(ws: WebSocket, error: unknown): void | Promise<void>
  }
}

interface DurableObjectState {
  acceptWebSocket(ws: WebSocket, tags?: string[]): void
  getWebSockets(tag?: string): WebSocket[]
  readonly id: { toString(): string }
  readonly storage: DurableObjectStorage
}

interface DurableObjectStorage {
  readonly kv: {
    get<T = unknown>(key: string): T | undefined
    put(key: string, value: unknown): void
    list<T = unknown>(options?: { prefix?: string; limit?: number }): Map<string, T>
  }
  transactionSync<T>(callback: () => T): T
  setAlarm(scheduledTime: number): Promise<void>
  deleteAlarm(): Promise<void>
}

interface WebSocket {
  serializeAttachment(value: unknown): void
  deserializeAttachment(): unknown
  accept(): void
}

declare class WebSocketPair {
  0: WebSocket
  1: WebSocket
}

interface DurableObjectStub {
  fetch(request: Request): Promise<Response>
}

interface DurableObjectNamespace {
  idFromName(name: string): { toString(): string }
  get(id: { toString(): string }): DurableObjectStub
}

interface ResponseInit {
  webSocket?: WebSocket | null
}
