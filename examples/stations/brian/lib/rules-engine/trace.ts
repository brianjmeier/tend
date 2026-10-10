import type { Rule } from "./rules"

export type ReadValue =
  | { path: string; kind: "value"; value: string | number | boolean | null }
  | { path: string; kind: "list"; length: number }
  | { path: string; kind: "record"; size: number }
  | { path: string; kind: "absent" }

export type Traced<T> = { result: T; reads: ReadValue[] }

export const traceRule = <F, I>(check: Rule<F, I>, subject: F, input: I): Traced<boolean> => {
  const skipped = check.skip === null ? { result: false, reads: [] } : trace(check.skip.when, subject, input)
  if (skipped.result) return { result: true, reads: skipped.reads }
  const held = trace(check.holds, subject, input)
  const reads = new Map([...skipped.reads, ...held.reads].map(read => [read.path, read]))
  return { result: held.result, reads: [...reads.values()].sort((left, right) => left.path.localeCompare(right.path)) }
}

const isObject = (value: unknown): value is object => (typeof value === "object" && value !== null) || typeof value === "function"
const isPlain = (value: object) => {
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null || Array.isArray(value)
}

const summaryOf = (path: string, value: unknown): ReadValue => {
  if (value === undefined) return { path, kind: "absent" }
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return { path, kind: "value", value }
  if (Array.isArray(value)) return { path, kind: "list", length: value.length }
  if (isObject(value) && isPlain(value)) return { path, kind: "record", size: Object.keys(value).length }
  if (value instanceof Date) return { path, kind: "value", value: Date.prototype.toString.call(value) }
  if (value instanceof Map) return { path, kind: "value", value: "[object Map]" }
  if (value instanceof Set) return { path, kind: "value", value: "[object Set]" }
  if (typeof value === "function") return { path, kind: "value", value: Function.prototype.toString.call(value) }
  return { path, kind: "value", value: String(value) }
}

const join = (path: string, key: string) => (path === "" ? key : `${path}.${key}`)
const impure = (path: string) => () => { throw new Error(`A rule wrote to ${path === "" ? "its subject" : path}`) }

class Recorder {
  private readonly seen = new Map<string, ReadValue>()
  private readonly proxies = new WeakMap<object, { proxy: object; path: string }>()
  private readonly originals = new WeakMap<object, object>()
  private readonly objects = new Map<string, object>()
  private readonly methods = new WeakMap<object, object>()

  note(path: string, value: unknown) {
    if (!this.seen.has(path)) this.seen.set(path, summaryOf(path, value))
  }

  private descriptorRead(value: object, path: string, key: PropertyKey, descriptor: PropertyDescriptor | undefined) {
    if (typeof key === "symbol") this.note(path, value)
    else if (descriptor === undefined) this.note(join(path, String(key)), undefined)
    else if (Array.isArray(value) && key === "length") this.note(path, value)
    else if ("value" in descriptor) this.note(join(path, String(key)), descriptor.value)
    else this.note(path, value)
  }

  wrap(value: unknown, path: string, leaf: boolean): unknown {
    if (!isObject(value)) return value
    const original = this.originals.get(value)
    if (original !== undefined) return value
    const opaque = leaf || !isPlain(value)
    if (opaque) this.note(path, value)
    const known = this.proxies.get(value)
    if (known !== undefined) {
      if (known.path !== path) { this.note(known.path, value); this.note(path, value) }
      return known.proxy
    }
    let shadow: object = Object.create(Object.getPrototypeOf(value))
    if (Array.isArray(value)) shadow = []
    if (typeof value === "function") shadow = (function () {}).bind(null)
    const forwardDescriptor = (key: PropertyKey): PropertyDescriptor | undefined => {
      const descriptor = Reflect.getOwnPropertyDescriptor(value, key)
      if (descriptor === undefined) return undefined
      const forwarded = { ...descriptor }
      if ("value" in descriptor) forwarded.value = this.wrap(descriptor.value, opaque ? path : join(path, String(key)), opaque)
      return forwarded
    }
    const proxy: object = new Proxy(shadow, {
      apply: (_shadow, receiver, args) => Reflect.apply(value as (...args: unknown[]) => unknown, receiver, args),
      construct: (_shadow, args) => Reflect.construct(value as new (...args: unknown[]) => object, args),
      get: (_shadow, key) => {
        const collection = value instanceof Map || value instanceof Set
        let receiver = proxy
        if (collection && key === "size") {
          let owner: object | null = value
          while (owner !== null && !Object.hasOwn(owner, key)) owner = Object.getPrototypeOf(owner)
          const native = value instanceof Map ? Map.prototype : Set.prototype
          if (owner === native) receiver = value
        }
        const inner = Reflect.get(value, key, receiver)
        if (typeof inner === "function") {
          if (opaque) {
            const mutates = (value instanceof Date && String(key).startsWith("set")) || ((value instanceof Map || value instanceof Set) && ["set", "add", "delete", "clear"].includes(String(key)))
            if (mutates) return impure(path)
            const collectionPrototype = value instanceof Map ? Map.prototype : Set.prototype
            const trusted = value instanceof Date ? Reflect.get(Date.prototype, key) === inner : collection && Reflect.get(collectionPrototype, key) === inner
            if (trusted) return this.method(inner, key, path)
          }
          if (Object.hasOwn(value, key)) this.note(join(path, String(key)), inner)
          if (Object.hasOwn(value, key)) return this.wrap(inner, opaque ? path : join(path, String(key)), opaque)
          return inner
        }
        if (opaque) return this.wrap(inner, path, true)
        if (Array.isArray(value) && key === "length") { this.note(path, value); return inner }
        if (typeof key === "symbol") { this.note(path, value); return this.wrap(inner, path, false) }
        const at = join(path, key)
        if (!isObject(inner)) this.note(at, inner)
        else this.objects.set(at, inner)
        return this.wrap(inner, at, false)
      },
      has: (_shadow, key) => {
        let owner: object | null = value
        let descriptor: PropertyDescriptor | undefined
        while (owner !== null && descriptor === undefined) {
          descriptor = Reflect.getOwnPropertyDescriptor(owner, key)
          owner = Reflect.getPrototypeOf(owner)
        }
        if (!opaque) this.descriptorRead(value, path, key, descriptor)
        return Reflect.has(value, key)
      },
      ownKeys: () => { this.note(path, value); return Reflect.ownKeys(value) },
      getOwnPropertyDescriptor: (_shadow, key) => {
        const descriptor = Reflect.getOwnPropertyDescriptor(value, key)
        if (!opaque && !this.seen.has(path)) this.descriptorRead(value, path, key, descriptor)
        if (descriptor === undefined) return undefined
        const forwarded = forwardDescriptor(key)!
        if (descriptor.configurable === false) Reflect.defineProperty(shadow, key, forwarded)
        return forwarded
      },
      getPrototypeOf: () => Object.getPrototypeOf(value),
      isExtensible: () => {
        this.note(path, value)
        if (!Reflect.isExtensible(value) && Reflect.isExtensible(shadow)) {
          for (const key of Reflect.ownKeys(value)) Reflect.defineProperty(shadow, key, forwardDescriptor(key)!)
          Reflect.preventExtensions(shadow)
        }
        return Reflect.isExtensible(value)
      },
      set: impure(path), defineProperty: impure(path), deleteProperty: impure(path), setPrototypeOf: impure(path), preventExtensions: impure(path),
    })
    this.proxies.set(value, { proxy, path })
    this.originals.set(proxy, value)
    return proxy
  }

  private method(fn: (...args: unknown[]) => unknown, key: PropertyKey, path: string): object {
    const known = this.methods.get(fn)
    if (known !== undefined) return known
    const method = new Proxy(fn, {
      apply: (_fn, receiver: object, args: unknown[]) => {
        const source = this.originals.get(receiver)
        if (source === undefined) return Reflect.apply(fn, receiver, args)
        const at = this.proxies.get(source)!.path
        const collection = source instanceof Map || source instanceof Set
        const unwrap = (value: unknown) => isObject(value) ? this.originals.get(value) ?? value : value
        if (collection && key === "forEach") {
          const callback = args[0] as (value: unknown, key: unknown, collection: object) => void
          return source.forEach((item: unknown, entry: unknown) => callback.call(args[1], this.wrap(item, at, true), this.wrap(entry, at, true), receiver))
        }
        if (collection && (["entries", "keys", "values"].includes(String(key)) || key === Symbol.iterator)) {
          const iterator = Reflect.apply(fn, source, args.map(unwrap)) as Iterable<unknown>
          const protect = this.wrap.bind(this)
          return (function* () { for (const item of iterator) yield protect(item, at, true) })()
        }
        const target = source instanceof Date && (key === "toJSON" || key === Symbol.toPrimitive) ? receiver : source
        return this.wrap(Reflect.apply(fn, target, args.map(unwrap)), at, true)
      },
      set: impure(path), defineProperty: impure(path), deleteProperty: impure(path), setPrototypeOf: impure(path), preventExtensions: impure(path),
    })
    this.methods.set(fn, method)
    return method
  }

  reads(): ReadValue[] {
    for (const [path, value] of this.objects) {
      if (![...this.seen.keys()].some((read) => read === path || read.startsWith(`${path}.`))) this.note(path, value)
    }
    return [...this.seen.values()].sort((left, right) => left.path.localeCompare(right.path))
  }
}

export const trace = <A, B, T>(fn: (subject: A, input: B) => T, subject: A, input: B): Traced<T> => {
  const recorder = new Recorder()
  const result = fn(recorder.wrap(subject, "", false) as A, recorder.wrap(input, "input", false) as B)
  if (!isObject(input) && fn.length >= 2) recorder.note("input", input)
  return { result, reads: recorder.reads() }
}
