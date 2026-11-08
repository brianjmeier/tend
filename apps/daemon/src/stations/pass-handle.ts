import type { Tend } from "../../../../packages/tend/src/index"

export class StoppedPassError extends Error {
  constructor(message: string, reason: unknown) {
    super(message, { cause: reason })
    this.name = "StoppedPassError"
  }
}

const isThenable = (value: unknown): value is PromiseLike<unknown> =>
  value !== null && (typeof value === "object" || typeof value === "function") && typeof Reflect.get(value, "then") === "function"

const isPlainObject = (value: unknown): value is object => {
  if (value === null || typeof value !== "object") return false
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

const isFixed = (owner: object, key: string | symbol): boolean => {
  const descriptor = Reflect.getOwnPropertyDescriptor(owner, key)
  return descriptor !== undefined && descriptor.configurable === false && descriptor.writable === false
}

export const passBoundTend = (handle: Tend, signal: AbortSignal, stationId: string): Tend => {
  const refused = () => new StoppedPassError(`The ${stationId} loop pass was stopped; its Tend handle refuses every further call.`, signal.reason)
  const abandoned = () => new StoppedPassError(`The ${stationId} loop pass was stopped, so it no longer waits on this Tend call; a call already sent may still finish where it runs.`, signal.reason)
  const views = new WeakMap<object, unknown>()
  const members = new WeakMap<object, Map<string | symbol, { target: unknown; view: unknown }>>()

  const untilAborted = (pending: PromiseLike<unknown>): Promise<unknown> => new Promise((resolve, reject) => {
    const abort = () => reject(abandoned())
    signal.addEventListener("abort", abort, { once: true })
    Promise.resolve(pending).then(resolve, reject).finally(() => signal.removeEventListener("abort", abort))
  })

  const call = (target: (...args: unknown[]) => unknown, self: unknown, args: unknown[]): unknown => {
    if (signal.aborted) throw refused()
    const result = Reflect.apply(target, self, args)
    return isThenable(result) ? untilAborted(result) : result
  }

  const memberOf = (owner: object, key: string | symbol): unknown => {
    const value = Reflect.get(owner, key)
    if (typeof value === "function") return functionView(value as (...args: unknown[]) => unknown, owner, key)
    if (isPlainObject(value)) return objectView(value)
    return value
  }

  const functionView = (target: (...args: unknown[]) => unknown, owner: object, key: string | symbol): unknown => {
    const held = members.get(owner) ?? new Map<string | symbol, { target: unknown; view: unknown }>()
    members.set(owner, held)
    const known = held.get(key)
    if (known !== undefined && known.target === target) return known.view
    const view = new Proxy(target, {
      apply: (fn, _self, args) => call(fn, owner, args),
      get: (fn, member) => isFixed(fn, member) ? Reflect.get(fn, member) : memberOf(fn, member),
    })
    held.set(key, { target, view })
    return view
  }

  const objectView = (target: object): unknown => {
    const known = views.get(target)
    if (known !== undefined) return known
    const view = new Proxy({}, {
      get: (_shadow, key) => memberOf(target, key),
      has: (_shadow, key) => Reflect.has(target, key),
      ownKeys: () => Reflect.ownKeys(target),
      getOwnPropertyDescriptor: (_shadow, key) => {
        const descriptor = Reflect.getOwnPropertyDescriptor(target, key)
        return descriptor === undefined ? undefined : { enumerable: descriptor.enumerable, configurable: true, writable: false, value: memberOf(target, key) }
      },
      set: () => false,
      defineProperty: () => false,
      deleteProperty: () => false,
    })
    views.set(target, view)
    return view
  }

  return objectView(handle) as Tend
}
